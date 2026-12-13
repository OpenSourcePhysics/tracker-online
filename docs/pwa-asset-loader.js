/* Shared page/worker validation for the exact shipped build. */
(function () {
  'use strict';
  function canonical(value, base) {
    const url = new URL(value, base);
    url.search = ''; url.hash = '';
    url.pathname = url.pathname.replace(/\/{2,}/g, '/');
    return url;
  }
  function metadata(value, base) {
    const url = canonical(value, base), root = new URL('./', base);
    if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) return null;
    return self.TRACKER_ASSET_INFO && self.TRACKER_ASSET_INFO['./' + url.pathname.slice(root.pathname.length)];
  }
  async function read(response, value, base) {
    if (!response || !response.ok || response.status !== 200) throw new Error('Asset unavailable: ' + value);
    const bytes = await response.arrayBuffer();
    const expected = metadata(value, base);
    if (expected) {
      if (bytes.byteLength !== expected.size) throw new Error('Incorrect asset size: ' + value);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
      if (hash !== expected.sha256) throw new Error('Incorrect asset content: ' + value);
    } else if (!bytes.byteLength) {
      throw new Error('Empty asset: ' + value);
    }
    return {bytes, type:response.headers.get('content-type') || 'application/octet-stream'};
  }
  async function download(value, base, signal) {
    let failure;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal && signal.aborted) throw new Error('Asset download cancelled');
      const url = canonical(value, base);
      url.searchParams.set('tracker-build', self.TRACKER_BUILD);
      if (attempt) url.searchParams.set('tracker-retry', Date.now() + '-' + Math.random().toString(36).slice(2));
      const controller = new AbortController();
      const abort = () => controller.abort();
      if (signal) signal.addEventListener('abort', abort, {once:true});
      const timer = setTimeout(abort, 30000);
      try {
        const response = await fetch(url.href, {cache:'no-store', signal:controller.signal});
        const loaded = await read(response.clone(), value, base);
        return {response, loaded};
      } catch (error) { failure = error; }
      finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', abort);
      }
    }
    throw failure;
  }
  self.TrackerAssets = {canonical, read, download};
})();
