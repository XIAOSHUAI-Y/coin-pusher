/** 真实 Chrome 的双语与转盘回归；先启动 dev 服务，PLAYWRIGHT_MODULE 由验收环境提供。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=process.env.GAME_URL||'http://127.0.0.1:4173';
const output=process.env.OUTPUT_DIR||path.resolve('.agent/local/language');
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true}),reports=[];
const keys=['time','balance','won','spent','lost','infiniteCoins','cheatAdded','cheatFreeDrops','cheatPending','coins','active','aim','canRestart','paused','walletPending','metrics','stats','spinBatch','spinPending','spinOutstanding','spinDrawing','rewardStage','rewardRemaining','rewardIssued','station','cargo','feeding','layoutSeed'];
const snapshot=page=>page.evaluate(keys=>Object.fromEntries(keys.map(key=>[key,coinPusherReport[key]])),keys);
const menuLayout=page=>page.evaluate(()=>{const card=document.querySelector('.menu-card').getBoundingClientRect(),back=document.querySelector('#menu-actions > button:last-child').getBoundingClientRect();return {top:card.top,height:card.height,backTop:back.top};});
async function ready(page){await page.waitForFunction(()=>window.coinPusherReport?.time>.2);await page.evaluate(()=>document.querySelector('#diagnostics').style.display='none');}
async function chooseLanguage(page,value){
  const before=await menuLayout(page);
  await page.locator('#language').click();
  assert.deepEqual(await menuLayout(page),before,'展开语言选项保留设置高度和返回按钮位置');
  await page.getByRole('option',{name:value==='en'?'English':'中文',exact:true}).click();
}
async function noChinese(page){
  const found=await page.evaluate(()=>{
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),found=[];
    while(walker.nextNode()){
      const node=walker.currentNode,parent=node.parentElement;if(!/\p{Script=Han}/u.test(node.textContent)||parent.tagName==='OPTION'||parent.closest('.language-option')||parent.closest('[hidden]'))continue;
      const range=document.createRange();range.selectNodeContents(node);const rect=range.getBoundingClientRect();
      if(rect.width&&rect.height)found.push(node.textContent.trim());
    }
    return found;
  });
  assert.deepEqual(found,[],'英文界面仍有中文文案');
}
try{
  for(const [name,width,height,mobile]of [['desktop',1440,900,false],['phone',390,844,true]]){
    const context=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,locale:'en-US',deviceScaleFactor:1});
    await context.addInitScript(()=>{if(!localStorage.getItem('coin-pusher.settings.v1'))localStorage.setItem('coin-pusher.settings.v1',JSON.stringify({performanceNeverRemind:true}));});
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url+'/?layout=42&cheat=1&diagnostics');await ready(page);
    assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN','首次进入始终默认中文');
    assert.equal(await page.locator('#drop-title').textContent(),'投入一枚');
    for(let i=0;i<3;i++){
      if(mobile)await page.locator('#drop').tap();else await page.locator('#drop').click();
      await page.waitForFunction(n=>coinPusherReport.spent>=n,i+1);
      const time=await page.evaluate(()=>coinPusherReport.time);await page.waitForFunction(time=>coinPusherReport.time>=time+.3,time);
    }
    await page.locator('#pause').click();await page.getByRole('button',{name:'背景音乐：开启',exact:true}).click();
    await page.getByRole('button',{name:'作弊菜单',exact:true}).click();
    await page.getByRole('button',{name:'转盘百币大奖',exact:true}).click();
    await page.waitForFunction(()=>coinPusherReport.cheatPending===1);
    await page.getByRole('button',{name:'返回',exact:true}).click();
    await page.getByRole('button',{name:'高级设置',exact:true}).click();
    await page.getByRole('button',{name:/画质模式/}).click();await page.getByRole('radio',{name:/^流畅/}).click();await page.getByRole('button',{name:'返回',exact:true}).click();
    await page.waitForFunction(()=>coinPusherReport.paused&&coinPusherReport.qualityMode==='smooth');
    const before=await snapshot(page);
    await chooseLanguage(page,'en');
    await page.waitForFunction(()=>coinPusherReport.language==='en'&&coinPusherReport.visual.machineTitleLanguage==='en');
    assert.deepEqual(await snapshot(page),before,'切换语言保留对局与待执行奖励');
    await noChinese(page);
    const settings=await page.evaluate(()=>JSON.parse(localStorage.getItem('coin-pusher.settings.v1')));
    assert.equal(settings.language,'en');assert.equal(settings.musicEnabled,false);assert.equal(settings.soundEnabled,true);assert.equal(settings.qualityMode,'smooth');
    await page.screenshot({path:path.join(output,name+'-advanced-en.png')});
    if(!mobile){
      await page.locator('#language').focus();await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Back');
      await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'language');
      await page.keyboard.press('ArrowDown');await page.keyboard.press('Home');await page.keyboard.press('Enter');await page.waitForFunction(()=>coinPusherReport.language==='zh');
      await page.keyboard.press('ArrowDown');await page.keyboard.press('End');await page.keyboard.press('Enter');await page.waitForFunction(()=>coinPusherReport.language==='en');
      await page.keyboard.press('ArrowDown');await page.keyboard.press('Escape');assert.equal(await page.locator('#language').getAttribute('aria-expanded'),'false');
      assert.deepEqual(await snapshot(page),before);
    }
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await page.getByRole('button',{name:'Cheat menu',exact:true}).click();await noChinese(page);
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await page.getByRole('button',{name:'New game',exact:true}).click();await noChinese(page);
    assert.equal(await page.locator('#menu-title').textContent(),'Start a new game?');
    await page.getByRole('button',{name:'Back',exact:true}).click();await page.getByRole('button',{name:'Back',exact:true}).click();
    await page.waitForFunction(()=>coinPusherReport.stats.jackpots>=1&&coinPusherReport.rewardIssued>=100,{},{timeout:45000});
    await noChinese(page);await page.locator('#pause').click();
    const prizes=await page.evaluate(()=>coinPusherReport.visual.wheelLabels);
    assert.deepEqual(prizes.map(p=>p.icon),['coin','train','coin','jackpot','coin','train','coin','train']);
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await page.locator('#version-button').click();await noChinese(page);
    assert.match(await page.locator('#version-content').innerText(),/Prize icons and language options/);
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await page.screenshot({path:path.join(output,name+'-playing-en.png')});
    await page.reload();await ready(page);
    assert.equal(await page.locator('html').getAttribute('lang'),'en');assert.equal(await page.locator('#drop-title').textContent(),'Drop a coin');
    assert.equal(await page.locator('#music .toggle-state').textContent(),'Off');
    await page.locator('#pause').click();await page.getByRole('button',{name:'Advanced settings',exact:true}).click();
    assert.equal(await page.getByRole('switch').getAttribute('aria-checked'),'true');
    await chooseLanguage(page,'zh');await page.waitForFunction(()=>coinPusherReport.language==='zh'&&coinPusherReport.visual.machineTitleLanguage==='zh');
    assert.equal(await page.locator('#menu-title').textContent(),'高级设置');
    assert.deepEqual(errors,[]);reports.push({name,settings,prizes,errors,preserved:true});await context.close();
  }
  for(const [width,height]of [[320,568],[844,390],[768,1024]]){
    const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});
    await context.addInitScript(()=>localStorage.setItem('coin-pusher.settings.v1',JSON.stringify({language:'en',performanceNeverRemind:true})));
    const page=await context.newPage();await page.goto(url+'/?layout=42&diagnostics');await ready(page);await noChinese(page);
    const controls=await page.locator('#music,#sound,#pause,#drop,#fullscreen').evaluateAll(elements=>elements.filter(e=>!e.hidden).map(e=>{const r=e.getBoundingClientRect();return{id:e.id,x:r.x,y:r.y,width:r.width,height:r.height};}));
    for(const r of controls){assert.ok(r.x>=0&&r.x+r.width<=width+1,r.id+' 水平可见');assert.ok(r.y>=0&&r.y+r.height<=height+1,r.id+' 纵向可见');assert.ok(r.height>=44,r.id+' 触控高度');}
    await page.locator('#pause').click();await page.getByRole('button',{name:'Advanced settings',exact:true}).click();await noChinese(page);
    await page.locator('#language').scrollIntoViewIfNeeded();const box=await page.locator('#language').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width&&box.height>=44);
    const closed=await menuLayout(page);await page.locator('#language').click();
    assert.deepEqual(await menuLayout(page),closed);
    for(const option of await page.getByRole('option').all()){const r=await option.boundingBox();assert.ok(r.width>=44&&r.height>=44&&r.x>=0&&r.x+r.width<=width);}
    await page.screenshot({path:path.join(output,'advanced-'+width+'x'+height+'.png')});
    if(width===320){
      await page.getByRole('heading',{name:'Advanced settings',exact:true}).click();
      // 仅测试列表容量：追加未启用的语言占位项，验证多选项滚动和面板几何。
      await page.evaluate(()=>{const list=document.querySelector('#language-options');for(let i=0;i<12;i++){const option=document.createElement('button');option.textContent='Test language '+(i+1);list.appendChild(option);}});
      const before=await menuLayout(page);await page.locator('#language').click();assert.deepEqual(await menuLayout(page),before);
      const list=await page.locator('#language-options').evaluate(e=>({height:e.clientHeight,scrollHeight:e.scrollHeight}));
      assert.ok(list.height<=200&&list.scrollHeight>list.height,'较多语言在浮层内部滚动');
      await page.locator('#language-options').evaluate(e=>e.scrollTop=e.scrollHeight);
      await page.screenshot({path:path.join(output,'many-language-options.png')});
    }
    reports.push({width,height,controls});await context.close();
  }
  const slow=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await slow.addInitScript(()=>{
    localStorage.setItem('coin-pusher.settings.v1',JSON.stringify({language:'en'}));
    window.requestAnimationFrame=callback=>setTimeout(()=>callback(performance.now()),45);
    window.cancelAnimationFrame=clearTimeout;
  });
  const slowPage=await slow.newPage();await slowPage.goto(url+'/?layout=42&diagnostics');await ready(slowPage);
  await slowPage.waitForFunction(()=>coinPusherReport.performancePromptShown,{timeout:30000});await noChinese(slowPage);
  assert.equal(await slowPage.evaluate(()=>coinPusherReport.qualityMode),'high','慢帧提示保留玩家选择');
  assert.equal(await slowPage.evaluate(()=>coinPusherReport.paused),false,'提示保持游玩继续');
  reports.push({name:'performance-notice-en',passed:true});await slow.close();
  const context=await browser.newContext({userAgent:'Mozilla/5.0 (Linux; Android 13) Chrome/73.0 Mobile Safari/537.36'});
  await context.addInitScript(()=>localStorage.setItem('coin-pusher.settings.v1',JSON.stringify({language:'en'})));
  const page=await context.newPage();await page.goto(url+'/');await page.waitForSelector('#error',{state:'visible'});
  assert.match(await page.locator('#error-message').textContent(),/Update/);assert.equal(await page.locator('#error h2').textContent(),'Unable to start the game');await context.close();
  await writeFile(path.join(output,'report.json'),JSON.stringify({passed:true,reports},null,2));console.log(JSON.stringify({passed:true,cases:reports.length,output}));
}finally{await browser.close();}
