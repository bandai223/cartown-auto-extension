const assert = require('node:assert/strict');
const bg = require('fs').readFileSync(require.resolve('../background.js'),'utf8');
assert.ok(bg.includes("msg.type === 'bayJobs'"));
assert.ok(bg.includes('__ctSetBayJobs') && bg.includes('msg.bayJobs'));
const version = require('../manifest.json').version;
assert.ok(bg.includes(`__ctEngineVer === '${version}'`));
assert.ok(require('fs').readFileSync(require.resolve('../engine.js'),'utf8').includes(`__ctEngineVer = '${version}'`));
const src = require('fs').readFileSync(require.resolve('../content.js'),'utf8');
assert.ok(src.includes('width: min(clamp(420px, 29vw, 480px), 100vw - 16px)'));
assert.ok(!src.includes('Raise priority') && !src.includes("new Option('Random'"));
const jobs = [...src.split('const CT_JOBS = [')[1].split('];')[0].matchAll(/\[(\d+),'/g)];
global.window = global;
global.document = {addEventListener(){}};
require('../engine.js');
for (const [,id] of jobs) {
  __ctSetBayJobs({'h:1':id});
  assert.equal(__ctBayJobs['h:1'],id);
}
