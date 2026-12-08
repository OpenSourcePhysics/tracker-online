const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = fs.readFileSync(path.join(__dirname, '../swingjs/j2s/core/core_tracker.z.js'), 'utf8');
const listeners = [...core.matchAll(/window\.addEventListener\("(online|offline)",function\(\)\{[^{}]*\}\)/g)];
assert.equal(listeners.length, 2, 'Exercise the actual compiled connection handlers');
const handlers = new Map();
let alerts = 0, ticks = 0;
const context = {window:{addEventListener(type, fn){handlers.set(type, fn);}},
  alert(){alerts++;throw new Error('Connection changes must not block on a native alert');},
  console:{info(){}},tick(){ticks++;}};
vm.createContext(context);
for (const [source] of listeners) vm.runInContext(source, context);
for (const type of ['offline', 'online', 'offline', 'online']) {
  handlers.get(type)();
  vm.runInContext('tick()', context);
}
assert.equal(alerts, 0);
assert.equal(ticks, 4, 'Execution continues after each connection change');
console.log('PASS: actual compiled offline/online handlers never alert; execution continues through repeated connection changes');
