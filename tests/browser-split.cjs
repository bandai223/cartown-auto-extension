// Optional Edge check: run from the repository root with playwright-core available.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
 const p=await browser.newPage({viewport:{width:1050,height:950}});
 p.setDefaultTimeout(3000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<body style="background:#888"></body>'}));
 await p.addInitScript(()=>{
   window.chrome.runtime={getURL:()=>'',onMessage:{addListener(){}},sendMessage(m,cb){
    if(cb)cb({ok:true,status:{baysDetailed:[1,2,3,4,5,6,7,8,9,10].map(h=>({bay:h,h:h===10?77:h,label:h===1?'Working':'Empty',state:h===1?1:0}))}});
    (window.messages ||= []).push(m.type);
    if(m.type==='bayJobs')window.last=m.bayJobs;
    return Promise.resolve({ok:true});
   }};
 });
 await p.goto('https://cartown.fbgamesweb.com/');
 await p.addScriptTag({path:'content.js'});
 const bay=p.locator('.ct-bay').first(), dots=bay.locator('.ct-dot');
 await bay.locator('summary').click();
 const search=bay.locator('input[type=search]');
 assert.equal(await search.count(),1);
 await search.fill('car wash');
 assert.equal(await bay.locator('label:visible').count(),1);
 await search.fill('xxxxx');
 assert.equal(await bay.getByText('No matching jobs').isVisible(),true);
 await search.fill('');
 for(const [i,id] of ['2','4','13','35','19'].entries()){
   await bay.locator(`input[value="${id}"]`).check();
   assert.equal(await dots.count(),i);
 }
 assert.equal(await bay.locator('input[type=checkbox]:not(:checked):enabled').count(),0);
 await bay.locator('summary').click();
 assert.equal(await bay.locator('.ct-split').isVisible(),false);
 assert.ok((await bay.boundingBox()).height<=36);
 await bay.locator('summary').click();
 await dots.first().scrollIntoViewIfNeeded();
 const track=await bay.locator('.ct-split').boundingBox();
 const pos=await dots.first().boundingBox();
 await p.mouse.move(pos.x+12,pos.y+13);
 await p.mouse.down();
 await p.mouse.move(track.x+track.width*.3,pos.y+13,{steps:8});
 await p.mouse.up();
 const split=()=>p.evaluate(()=>last['h:1'].shares);
 assert.deepEqual(await split(),[30,10,20,20,20]);
 await dots.first().press('ArrowLeft');
 assert.deepEqual(await split(),[29,11,20,20,20]);
 const second=p.locator('.ct-bay').last();
 await second.locator('summary').click();
 assert.equal(await p.locator('.ct-bay-job[open]').count(),1);
 await second.locator('input[value="4"]').check();
 await second.locator('input[value="2"]').uncheck();
 assert.equal(await second.locator('.ct-split').count(),0);
 assert.equal(await p.evaluate(()=>last['h:77']),'4');
 assert.deepEqual(await split(),[29,11,20,20,20]);
 await p.reload();
 await p.addScriptTag({path:'content.js'});
 assert.deepEqual(await bay.locator('strong').allTextContents(),['29%','11%','20%','20%','20%']);
 if (process.env.CT_SCREENSHOT) await p.locator('#ct-auto-overlay').screenshot({path:process.env.CT_SCREENSHOT});
 await bay.locator('summary').click();
 if (process.env.CT_SCREENSHOT) await p.locator('#ct-auto-overlay').screenshot({path:process.env.CT_SCREENSHOT.replace('.png','-open.png')});
 await bay.locator('.ct-equal').click();
 assert.deepEqual(await split(),[20,20,20,20,20]);
 await p.click('#ct-tab-race');
 if (process.env.CT_SCREENSHOT) await p.locator('#ct-auto-overlay').screenshot({path:process.env.CT_SCREENSHOT.replace('.png','-race.png')});
 await p.click('#ct-race-scan');
 assert.ok(await p.locator('#ct-log').innerText());
 await p.click('#ct-clear-log');
 const say=line=>p.evaluate(line=>document.dispatchEvent(new CustomEvent('ctRaceEvent',{detail:{type:'log',line}})),line);
 for(const line of ['collected finished job on bay h=77','opened Service Menu on empty bay h=77','all bays busy, waiting','finished job on bay h=77 - waiting briefly','waiting: worker limit reached (2/2 jobs running)',
   'requesting trusted click on Car Wash Start at 412,530 for bay h:77 [trusted click bridged to extension]','Trusted click: 412,530',
   'selected job "Neon" is locked (unlock Lv 17) - pick an unlocked job','scan error: x','scan error: x']) await say(line);
 assert.deepEqual(await p.locator('.ct-log-line span:last-child').allTextContents(),
   ['Scan error: x \u00d72','Neon is locked until level 17','Bay 10: Starting Car Wash','Bay 10: Job collected']);
 if (process.env.CT_SCREENSHOT) await p.locator('#ct-auto-overlay').screenshot({path:process.env.CT_SCREENSHOT.replace('.png','-log.png')});
 await p.click('#ct-clear-log');
 assert.equal(await p.locator('#ct-log').textContent(),'');
 await p.click('#ct-emergency-all');
 assert.ok(await p.evaluate(()=>messages.includes('stopRun') && messages.includes('raceStop')));
 await p.locator('#ct-tab-race').press('ArrowRight');
 const theme=p.locator('#ct-theme'),glass=p.locator('#ct-glass');
 assert.equal(await theme.inputValue(),'modern');
 assert.equal(await glass.isVisible(),false);
 await theme.selectOption('aero');
 const activeBorder=()=>p.locator('[role=tab][aria-selected=true]').evaluate(el=>getComputedStyle(el).borderTopWidth);
 assert.equal(await activeBorder(),'3px');
 await glass.fill('38');
 assert.equal(await p.locator('#ct-glass-value').textContent(),'38%');
 const screenshot=async name=>{
   if(process.env.CT_SCREENSHOT) await p.locator('#ct-auto-overlay').screenshot({path:process.env.CT_SCREENSHOT.replace('.png','-'+name+'.png')});
 };
 await screenshot('aero');
 await p.locator('#ct-tab-settings').press('ArrowRight');
 assert.equal(await p.locator('#ct-panel-jobs').isVisible(),true);
 await screenshot('aero-jobs');
 await bay.locator('summary').click();
 assert.equal(await bay.locator('.ct-metric').innerText(),'20% 20% 20% 20% 20%');
 assert.ok(await bay.locator('summary').evaluate(el=>parseFloat(getComputedStyle(el,'::after').height)>=7));
 await screenshot('aero-compact');
 const grip=p.locator('#ct-resize');
 const resize=async (dx,dy)=>{
   const rect=await grip.boundingBox();
   await p.mouse.move(rect.x+10,rect.y+10);
   await p.mouse.down();
   await p.mouse.move(rect.x+10+dx,rect.y+10+dy,{steps:6});
   await p.mouse.up();
 };
 const size=()=>p.locator('#ct-auto-overlay').evaluate(el=>[el.offsetWidth,el.offsetHeight]);
 const [w,h]=await size();
 await resize(112,-90);
 assert.deepEqual(await size(),[w+112,h-90]);
 // Game handlers may consume mouse events before they bubble to document.
 await p.evaluate(()=>document.addEventListener('mousemove',e=>e.stopImmediatePropagation(),true));
 const title=p.locator('#ct-auto-bar');
 const move=async(dx,dy)=>{
   const {x,y}=await title.boundingBox();
   await p.mouse.move(x+40,y+15);
   await p.mouse.down();
   await p.mouse.move(x+40+dx,y+15+dy,{steps:8});
   await p.mouse.up();
   const end=await title.boundingBox();
   assert.deepEqual([end.x,end.y],[x+dx,y+dy]);
 };
 await move(120,40);
 await move(-120,-40);
 // A page transition on layout coordinates must not rewind the drop.
 const pageStyle=await p.addStyleTag({content:'body > div { transition: left .5s, top .5s; }'});
 await move(95,24);
 const dropped=await p.evaluate(()=>JSON.parse(localStorage.ctAutoOverlayV2));
 assert.deepEqual([dropped.x,dropped.y],[115,84]);
 await move(-95,-24);
 await pageStyle.evaluate(el=>el.remove());
 await p.click('#ct-auto-hide');
 await move(32,360);
 await move(-32,-360);
 await p.click('#ct-auto-hide');
 assert.deepEqual(await size(),[w+112,h-90]);
 await p.locator('#ct-tab-jobs').press('End');
 await theme.selectOption('aero-dark');
 await p.reload();
 await p.addScriptTag({path:'content.js'});
 assert.equal(await theme.isVisible(),true);
 assert.equal(await theme.inputValue(),'aero-dark');
 assert.equal(await activeBorder(),'3px');
 assert.equal(await glass.inputValue(),'38');
 assert.deepEqual(await size(),[w+112,h-90]);
 await p.setViewportSize({width:340,height:480});
 assert.ok((await size())[0]<=340 && (await size())[1]<=480);
 await p.setViewportSize({width:1050,height:950});
 await p.waitForFunction(width=>document.querySelector('#ct-auto-overlay').offsetWidth===width,w+112);
 await grip.dblclick();
 assert.equal((await size())[0],w);
 await screenshot('dark');
 await p.click('#ct-tab-jobs');
 await bay.locator('summary').click();
 await screenshot('dark-jobs');
 await p.click('#ct-tab-race');
 await screenshot('dark-race');
 await p.click('#ct-tab-settings');
 for(const name of ['modern','aero','aero-dark']){
   await p.click('#ct-tab-settings');
   await theme.selectOption(name);
   for(const [width,height] of [[280,480],[320,568],[390,844],[640,320],[1366,768],[1920,1080],[3840,2160]]){
     await p.setViewportSize({width,height});
     for(const tab of ['settings','race','jobs']){
       await p.click('#ct-tab-'+tab);
       const issues=await p.evaluate(()=>{
         const host=document.querySelector('#ct-auto-overlay');
         document.querySelector('#ct-next').textContent='Interval 600.0 sec';
         const problems=[];
         for(const row of host.querySelectorAll('.ct-bay')){
           const state=row.querySelector('.ct-state').getBoundingClientRect();
           const job=row.querySelector('.ct-job-name').getBoundingClientRect();
           if(job.width && job.left < state.right - 1 && job.top < state.bottom - 1)problems.push('job overlaps status');
         }
         for(const el of [host,...host.querySelectorAll('#ct-auto-panel,[role=tabpanel],.ct-field,.ct-activity,#ct-bays,.ct-bay,.ct-state,button,#ct-log')]){
           if(!el.clientWidth)continue;
           if(el.scrollWidth>el.clientWidth+1)problems.push(el.id||el.className);
         }
         const box=host.getBoundingClientRect(),stop=document.querySelector('#ct-emergency-all').getBoundingClientRect();
         if(box.bottom>innerHeight+1||box.right>innerWidth+1||box.left<0||box.top<0)problems.push('offscreen');
         if(stop.bottom>innerHeight || !document.elementFromPoint(stop.x+6,stop.y+6)?.closest('#ct-emergency-all'))problems.push('stop unreachable');
         if(getComputedStyle(document.querySelector('#ct-glass-row')).display!=='none' && host.dataset.theme==='modern')problems.push('glass');
         return problems;
       });
       assert.deepEqual(issues,[],`${name} ${width}x${height} ${tab}: ${issues}`);
       if(width===320 || width===1366)await screenshot(`${name}-${tab}-${width}`);
     }
   }
 }
 assert.deepEqual(errors,[]);
 console.log('Edge slider checks passed');
 } finally {await browser.close()}
})();
