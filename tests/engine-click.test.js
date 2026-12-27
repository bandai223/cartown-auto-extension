const assert = require('node:assert/strict');
global.window = global;
const sent=[], bridged=[], attrs={}, root={dataset:{},setAttribute(k,v){attrs[k]=v}};
const canvas={getBoundingClientRect:()=>({x:0,y:0,width:760,height:700}),dispatchEvent(e){sent.push(e)}};
global.document={documentElement:root,addEventListener(){},removeEventListener(){},dispatchEvent(e){bridged.push(e)},querySelector:s=>s==='canvas'?canvas:null};
global.MouseEvent=class{};
global.PointerEvent=class{constructor(type,o){Object.assign(this,o,{type})}};
global.CustomEvent=class{constructor(type,o){Object.assign(this,o,{type})}};
let next; global.setTimeout=fn=>{next=fn;return 1}; global.clearTimeout=()=>{}; global.clearInterval=()=>{};
let now=1e6; Date.now=()=>now;
require('../engine.js');
class WorkBayFloorObj { _h=1; _stateType=0; dispatchEvent(){} }
class UIServiceMenuHead { _visible=true; }
class TextField { _text='Start'; _x=145; }
class WorkBayTaskSprite { _task={_workerTaskID:4,_title:'Car Wash'}; _children=[new TextField()]; }
const bay=new WorkBayFloorObj(), menu=[new UIServiceMenuHead(),new WorkBayTaskSprite()];
const tick=()=>{now+=8000;next()};
global.__ctPlayerState={stage:{_children:[bay]}};
__ctAutoRun('4',0,8000,8000);
assert.equal(sent.length,0);
__ctPlayerState.stage._children=[bay,...menu];
tick();
// Default: a canvas press, nothing sent to the debugger bridge.
assert.deepEqual(sent.map(e=>[e.type,e.clientX,e.clientY]),[['pointerdown',165,30],['pointerup',165,30]]);
assert.equal(bridged.length,0); assert.equal(attrs['data-ct-click'],undefined);
tick(); tick();
assert.match(__ctAutoStatus.action,/Could not press/);
// Opt-in backup uses the bridge only.
root.dataset.ctBackup='1'; sent.length=0; tick();
assert.equal(sent.length,0); assert.equal(bridged.length,1);
__ctAutoStop();
