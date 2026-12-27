const assert = require('node:assert/strict');
global.window = global;
global.document = {addEventListener(){}, querySelector: s => s === 'canvas' ? {
  getBoundingClientRect: () => ({x:0,y:0,width:760,height:700})
} : null};
global.MouseEvent = class {};
require('../engine.js');
class WorkBayFloorObj { constructor(h){this._h=h; this._stateType=0;} dispatchEvent(){} }
class UIServiceMenuHead { _visible=true; }
class TextField { _text='Start'; }
class WorkBayTaskSprite {
  constructor(id,title,x){
    this._task={_workerTaskID:id,_title:title};
    this._children=[Object.assign(new TextField(),{_x:x})];
  }
}
const a=new WorkBayFloorObj(1);
const dice=new WorkBayTaskSprite(2,'Fuzzy Dice',10), wash=new WorkBayTaskSprite(4,'Car Wash',145), oil=new WorkBayTaskSprite(13,'Oil Change',280);
const menu=[new UIServiceMenuHead(),dice,wash,oil];
function tick(){
  global.__ctPlayerState={stage:{_children:[a,...menu]}};
  return __ctAutoTick('2',0,false);
}
function open() {
  global.__ctPlayerState={stage:{_children:[a]}};
  __ctAutoTick('2',0);
}
__ctSetBayJobs({'h:1':['2','bogus','4','4','13'],'h:2':['4']}, '2');
assert.deepEqual(__ctBayJobs['h:1'],['2','4','13']);
const random=Math.random;
for (const [i,x] of [30,30,165,165,300,300].entries()) {
  open();
  Math.random=()=> (i+0.5)/6;
  assert.equal(tick().click.x,x);
  Math.random=()=>0;
  assert.equal(tick().click.x,x);
}
dice._isLocked=true; wash._isLocked=true;
assert.equal(tick().click.x,300);
oil._isLocked=true;
assert.equal(tick().click,null);
dice._isLocked=wash._isLocked=oil._isLocked=false;
a._h=2;
open();
assert.equal(tick().click.x,165);
__ctSetBayJobs({'h:2':[]}, '2');
assert.equal(tick().click.x,30);
Math.random=random;
__ctAutoStop();

// Only available jobs participate, in proportion to the slider shares.
a._h=1;
__ctSetBayJobs({'h:1':{ids:['2','4','13'],shares:[10,70,20]},'h:2':['2','4','5','10','11','12']},'2');
assert.equal(__ctBayJobs['h:2'].length,5);
for(const [draw,x] of [[0,30],[0.099,30],[0.1,165],[0.799,165],[0.8,300],[0.999,300]]) {
  open();
  Math.random=()=>draw;
  assert.equal(tick().click.x,x);
}
oil._isLocked=true;
assert.equal(tick().click.x,165);
for (const [draw,x] of [[0.124,30],[0.125,165]]) {
  open();
  Math.random=()=>draw;
  assert.equal(tick().click.x,x);
}
dice._isLocked=true;
assert.equal(tick().click.x,165);
wash._isLocked=true;
assert.equal(tick().click,null);
Math.random=random;
__ctAutoStop();
