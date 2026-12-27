const assert = require('node:assert/strict');
const src = require('fs').readFileSync(require.resolve('../content.js'),'utf8');
for (const name of ['jobs','race','settings']) {
  assert.ok(src.includes(`id="ct-tab-${name}"`),name);
  assert.ok(src.includes(`id="ct-panel-${name}"`));
}
assert.ok(!src.includes('id="ct-job"') && !src.includes("new Option('Default'"));
const offsets=['ct-panel-jobs','ct-sort','ct-bays','ct-startstop','ct-panel-race','ct-race-car','ct-race-btn','ct-launch-btn','ct-clear-log','ct-emergency-all','ct-log'].map(id=>src.indexOf(`id="${id}"`));
assert.ok(offsets.every((x,i)=>x>=0 && (!i || x>offsets[i-1])));
for(const term of ['ctActiveTab','ctBayJobs','ct-bay-job',"type: 'bayJobs'",'bayJobs: ctBayJobsPayload()']) assert.ok(src.includes(term),term);
assert.ok(src.includes('>Job interval</label>'));
assert.ok(src.includes('>sec</span>'));
assert.ok(!src.includes('>sec –</span>'));
