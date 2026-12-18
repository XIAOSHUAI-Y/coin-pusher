/** 手机触控音频回归；先启动 dev 服务，PLAYWRIGHT_MODULE 指向验收环境的 Playwright。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=user-gesture-required']});
const url=process.env.GAME_URL||'http://127.0.0.1:4173';
try{
  for(const mode of (process.env.AUDIO_CASES||'native,pointerup,touchend,interrupted').split(',')){
    console.log('testing',mode);
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    if(mode!=='native')await page.addInitScript(mode=>{
      // 确定性重放手势限制与系统中断；其余音频节点、解码和输出使用真实 AudioContext。
      let interrupted=false;
      const Native=window.AudioContext;
      window.AudioContext=class extends Native{
        constructor(...args){super(...args);window.testAudio=this;this.suspend();}
        get state(){return interrupted?'interrupted':super.state;}
        resume(){
          const eventType=window.event?.type;
          const permitted=mode==='interrupted'?eventType==='click':eventType===mode;
          if(!permitted)return Promise.resolve();
          interrupted=false;return super.resume();
        }
      };
      window.interruptAudio=async()=>{await window.testAudio.suspend();interrupted=true;window.testAudio.dispatchEvent(new Event('statechange'));};
    },mode);
    await page.goto(`${url}/?layout=42&diagnostics`);
    await page.waitForFunction(()=>window.coinPusherReport?.time>0,null,{timeout:30000});
    if(mode==='interrupted')await page.evaluate(()=>window.interruptAudio());
    if(mode!=='native'){
      for(const id of ['music','sound']){
        assert.equal(await page.locator(`#${id} .toggle-state`).textContent(),'轻触开启');
        assert.equal(await page.locator(`#${id}`).getAttribute('aria-label'),`${id==='music'?'音乐':'音效'}：轻触开启`);
      }
    }
    // 状态切换只更新文字和颜色；按钮、状态行与机台的位置和尺寸保持稳定。
    const layout=()=>page.evaluate(()=>[...document.querySelectorAll('#scene,.utility-controls,#music,#sound,#pause,.controls,.toggle-state')].map(el=>{
      const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height];
    }));
    const waitingLayout=await layout();
    if(mode==='interrupted')await page.locator('#music').tap();
    else await page.locator('#drop').tap();
    await page.waitForFunction(()=>window.coinPusherReport.audio.state==='running'&&window.coinPusherReport.audio.musicReady,{},{timeout:6000});
    let audio=await page.evaluate(()=>window.coinPusherReport.audio);
    assert.equal(audio.effectsEnabled,true);assert.equal(audio.musicEnabled,true);
    assert.equal(await page.locator('#music .toggle-state').textContent(),'开');
    assert.equal(await page.locator('#sound .toggle-state').textContent(),'开');
    assert.deepEqual(await layout(),waitingLayout,'声音从等待操作变为开启时保持布局');
    if(mode==='native'){
      await page.locator('#drop').tap();
      await page.waitForFunction(()=>window.coinPusherReport.audio.played.drop>0);
      await page.locator('#music').tap();
      await page.waitForFunction(()=>!window.coinPusherReport.audio.musicEnabled&&window.coinPusherReport.audio.effectsEnabled);
      assert.deepEqual(await layout(),waitingLayout,'关闭音乐时保持布局');
      await page.locator('#music').tap();
      assert.deepEqual(await layout(),waitingLayout,'重新开启音乐时保持布局');
      await page.locator('#pause').tap();
      await page.waitForFunction(()=>window.coinPusherReport.paused&&window.coinPusherReport.audio.state==='suspended');
      await page.getByRole('button',{name:'返回',exact:true}).tap();
      await page.waitForFunction(()=>!window.coinPusherReport.paused&&window.coinPusherReport.audio.state==='running');
    }
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({mode,passed:true,audio}));
    await context.close();
  }
}finally{await browser.close();}
