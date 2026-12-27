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
const a=new WorkBayFloorObj(1), b=new WorkBayFloorObj(2);
const dice=new WorkBayTaskSprite(2,'Fuzzy Dice',10), wash=new WorkBayTaskSprite(4,'Car Wash',145);
const menu=[new UIServiceMenuHead(),dice,wash];
function tick(cards=[], scan=false, workers=0){
  global.__ctPlayerState={stage:{_children:[b,a,...cards]}};
  return __ctAutoTick('2',workers,scan);
}
assert.equal(typeof global.__ctSetBayJobs,'function');
__ctSetBayJobs({'h:1':'4','h:2':'bogus','n:3':'2','n:4':'999999'});
assert.deepEqual({...__ctBayJobs},{'h:1':'4','n:3':'2'});
tick();
assert.equal(__ctPendingBay,'h:1');
tick([],true);
assert.equal(tick(menu).click.x,165);
global.__ctPlayerState={stage:{_children:menu}};
assert.equal(__ctAutoTick('2',0).click,null);
assert.equal(tick(menu).click.x,165);
assert.equal(tick([new UIServiceMenuHead(),dice,wash]).click.x,30);
tick();
wash._isLocked=true;
assert.match(tick(menu).action,/Car Wash.*locked/);
wash._isLocked=false;
assert.equal(tick(menu.slice(0,2)).click,null);
__ctSetBayJobs({});
assert.equal(tick(menu).click.x,30);
a._stateType=1;
__ctSetBayJobs({'h:2':'4'});
assert.equal(tick([],false,1).click,null);
assert.equal(__ctPendingBay,null);
assert.equal(tick(menu).click.x,30);
tick();
assert.equal(__ctPendingBay,'h:2');
assert.equal(tick(menu).click.x,165);
__ctAutoStop();
assert.equal(__ctPendingBay,null);
