import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {Game,CONFIG,initPhysics} from '../src/game.js';
import {wingSection,wingEnd,FEED_RECEIVER} from '../src/deck.js';
import {onControlPanel} from './receiver-regions.mjs';
await initPhysics();const reports=[],seconds=Number(process.env.RECEIVER_SECONDS??120);
// 来币路径会改变真实 SPIN 排队长度；延长观察窗口仍保留全部结算和滞留断言。
assert.ok(Number.isFinite(seconds)&&seconds>=120,'完整路径观察至少运行120秒');
for(const layoutSeed of[42,2026]){
 const released=[],collected=new Set(),sideLost=new Set(),g=new Game({layoutSeed,onEvent:e=>{if(e.type==='released')released.push(e.amount);if(e.type==='collect')collected.add(e.id);if(e.type==='loss'&&e.sideDrain)sideLost.add(e.id);}});
 const streaks=new Map(),stalls=new Map(),escapes=[];
 try{
  for(let i=0;i<Math.round(seconds/CONFIG.step);i++){
   if(i===120)g.queueCheatReward('wheelJackpot');if(i===2100)g.queueCheatReward('train');
   if(g.time>2&&g.spent<50&&g.time-g.lastDrop>.4)g.drop();
   g.step();
   for(const c of g.coins){
    if(c.feeding)continue;const p=c.body.position,ax=Math.abs(p.x);let region=null;
    // 接币槽上的短时排队属于有效承币；背板封面后方及槽体下方才是禁止进入的空腔。
    if(!c.vertical&&p.y>.65&&p.y<1.8&&p.z< -2.975)region='protected-rail-cavity';
    if(p.z> -2.96&&p.z<FEED_RECEIVER.frontZ&&ax<CONFIG.upperHalfWidth&&p.y<FEED_RECEIVER.baseY-CONFIG.thickness&&p.y>0)region='under-receiver';
    if(ax>3.15&&p.z>=-2.96&&p.z<=wingEnd(CONFIG)){
     const w=wingSection(CONFIG,p.z),t=(ax-w.inner)/(w.outer-w.inner),y=w.y+(w.outerY-w.y)*t;
     if(ax>w.inner+.12&&ax<w.outer+.03&&p.y>y-.01&&p.y<y+.20)region='enamel-wing';
    }
    if(onControlPanel(CONFIG,p))region='control-panel';
    const still=region&&c.body.velocity.length()<.035&&c.body.angularVelocity.length()<.07;
    const n=still?(streaks.get(c.id)||0)+1:0;streaks.set(c.id,n);
    if(n>=60&&!stalls.has(c.id))stalls.set(c.id,{id:c.id,seed:c.seed,region,position:p.toArray(),time:g.time});
    if(p.y<2&&p.y>-.14&&(ax>4.80||p.z< -3.03))escapes.push({id:c.id,position:p.toArray(),time:g.time});
   }
   if(i%240===0){assert.equal(g.seedCount+g.spent+g.rewardIssued,g.coins.length+g.won-g.credited+g.pendingWallet.length+g.lost);assert.equal(g.balance,50-g.spent+g.won);}
  }
  const report={layoutSeed,...g.snapshot(),released,sideLosses:sideLost.size,sideLossAwarded:[...sideLost].filter(id=>collected.has(id)),stalls:[...stalls.values()],escapes:escapes.slice(0,10)};
  reports.push(report);console.log(JSON.stringify(report));
 }finally{g.world.free();}
}
const output=new URL(process.env.RECEIVER_OUTPUT??'../.agent/local/receiver-acceptance/',import.meta.url);await mkdir(output,{recursive:true});
await writeFile(new URL('gameplay-paths.json',output),JSON.stringify(reports,null,2));
for(const r of reports){assert.equal(r.spent,50);assert.ok(r.released.includes(100)&&r.released.includes(60),'百币与火车奖实际发放');assert.equal(r.sideLossAwarded.length,0);assert.equal(r.stalls.length,0,`${r.layoutSeed} 意外位置滞留`);assert.equal(r.escapes.length,0,`${r.layoutSeed} 机壳外越界`);}
