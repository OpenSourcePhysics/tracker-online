// Run after every website sync or PWA change. No packages required.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.resolve(__dirname, '..');
const exclude = new Set(['.DS_Store', 'precache-manifest.js', 'service-worker.js', 'sw.js', 'README.md', 'VALIDATION.md', 'package.json', 'TrackerPWA.zip']);
function list(dir) {
  return fs.readdirSync(path.join(root, dir), {withFileTypes: true}).flatMap(entry => {
    if ((!dir && /^tracker[-_]?pwa.*\.zip$/i.test(entry.name)) || entry.name.startsWith('.') || exclude.has(entry.name) || ['help', 'help_images'].includes(entry.name) || /_help\.html$/i.test(entry.name) || ['tools', 'tests', 'node_modules'].includes(entry.name)) return [];
    const name = path.posix.join(dir, entry.name);
    return entry.isDirectory() ? list(name) : [name];
  });
}
// SwingJS evaluates MediaInfo as a script, so its default WASM URL can point
// outside the deployed Tracker directory. Restore the locator after a core rebuild.
const trackerCorePath = path.join(root, 'swingjs/j2s/core/core_tracker.z.js');
const trackerCore = fs.readFileSync(trackerCorePath, 'utf8');
const mediaInfoOptions = 'MediaInfo.mediaInfoFactory({format:"JSON"},';
const mediaInfoWithLocator = 'MediaInfo.mediaInfoFactory({format:"JSON",locateFile:function(file){return new URL("swingjs/j2s/core/ES6/"+file,document.baseURI).href}},';
// Recreating a SwingJS HTML pane clears its DOM. Invalidate the cached HTML
// before the renderer checks it, so it populates the new body on first open.
const htmlPaneRebuild = /if\(this\.isHtmlKit\)\{this\.mytext=[\w$]+;this\.isHTML=!0;(?!this\.currentHTML=null;)/g;
// Ignore document updates delivered after SwingJS detaches the text UI.
const detachedTextUpdate = /("(?:insertUpdate|removeUpdate|changedUpdate)\$javax_swing_event_DocumentEvent",\s*function\(\w*\)\{)this\.working\|\|(?!\!this\.ui\|\|)/g;
// Network changes must never open blocking native dialogs in installed iOS apps.
// Preserve this correction when a freshly compiled Tracker core is synced.
const connectionAlert = /alert\("Internet (?:Disconnected\.|reconnected\.)"\)/g;
let correctedCore = trackerCore.split(mediaInfoOptions).join(mediaInfoWithLocator)
  .replace(htmlPaneRebuild, match => match + 'this.currentHTML=null;')
  .replace(detachedTextUpdate, '$1this.working||!this.ui||!this.ui.c||')
  .replace(connectionAlert, message => message.replace('alert(', 'console.info('));
// Match TrackerIO.finalizeVideoLoading after a core sync. Only new bare-video
// tabs need a deferred layout; imported videos and saved project layouts retain theirs.
const finalizeVideo = /("finalizeVideoLoading\$org_opensourcephysics_media_core_Video",function\((\w+)\)\{)([\s\S]*?this\.checkDone\$Z\(!1\))(?=},\w+\);)/;
correctedCore = correctedCore.replace(finalizeVideo, (match, header, video, body) => {
  if (body.includes('/* startup-video-layout */')) return match;
  // Current Java builds include the deferred layout and nested-pane validation.
  if (body.includes('.arrangeViews$org_opensourcephysics_cabrillo_tracker_TrackerPanel$Z$Z') &&
      body.includes('.getSplitPanes$org_opensourcephysics_cabrillo_tracker_TrackerPanel') &&
      body.includes('.invalidate$') && body.includes('.validate$')) return match;
  const selected = body.match(/this\.frame\.setSelectedTab\$org_opensourcephysics_cabrillo_tracker_TrackerPanel\((\w+)\)\);/);
  const runtime = body.match(/(\w+)\(26\)\.warnVariableDuration/);
  if (!selected || !runtime) throw new Error('Unrecognized Tracker video loader; update startup layout patch');
  const panel = selected[1], imports = runtime[1];
  const fix = '/* startup-video-layout */if('+imports+'(23).isJS&&null==this.existingPanelID&&this.frame){let videoFrame=this.frame,videoPanel='+panel+',loadedVideo='+video+';setTimeout(function(){if(videoFrame.getTab$Integer(videoPanel.getID$())<0||videoPanel.getVideo$()!==loadedVideo)return;videoFrame.validate$();videoFrame.arrangeViews$org_opensourcephysics_cabrillo_tracker_TrackerPanel$Z$Z(videoPanel,true,false);videoFrame.validate$();if('+imports+'(23).isSmallScreen$java_awt_Container(videoFrame))videoFrame.maximizeView$org_opensourcephysics_cabrillo_tracker_TrackerPanel$I(videoPanel,4);for(let pane of videoFrame.getSplitPanes$org_opensourcephysics_cabrillo_tracker_TrackerPanel(videoPanel)){pane.invalidate$();pane.validate$();}videoFrame.repaint$();},0);}';
  return header + body.replace(selected[0], selected[0] + fix);
});
// Reparenting views invalidates their bounds before proportional divider placement.
correctedCore = correctedCore.replace(/("arrangeViews\$org_opensourcephysics_cabrillo_tracker_TrackerPanel\$Z\$Z",[\s\S]*?\.setToolbarVisible\$Z\(!0\);)(?:this\.validate\$\(\);)?/, '$1this.validate$();');
if (correctedCore !== trackerCore) fs.writeFileSync(trackerCorePath, correctedCore);

const files = list('').sort();
const hash = crypto.createHash('sha256');
for (const file of [...files, 'service-worker.js', 'tools/build-precache.cjs']) hash.update(file).update('\0').update(fs.readFileSync(path.join(root, file)));
const assetInfo = Object.fromEntries(files.map(file => {
  const bytes = fs.readFileSync(path.join(root, file));
  return ['./' + file, {size:bytes.length, sha256:crypto.createHash('sha256').update(bytes).digest('hex')}];
}));
fs.writeFileSync(path.join(root, 'precache-manifest.js'), '/* Generated by tools/build-precache.cjs; do not edit. */\nself.TRACKER_BUILD = ' + JSON.stringify(hash.digest('hex').slice(0, 16)) + ';\nself.TRACKER_PRECACHE = ' + JSON.stringify([...files, 'precache-manifest.js'].sort().map(file => './' + file), null, 2) + ';\nself.TRACKER_ASSET_INFO = ' + JSON.stringify(assetInfo, null, 2) + ';\n');
console.log('Precache: ' + (files.length + 1) + ' files, ' + (files.reduce((n,file) => n + fs.statSync(path.join(root,file)).size,0) / 1048576).toFixed(1) + ' MiB');
