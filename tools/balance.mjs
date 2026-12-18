// 使用真实余额和完整奖励循环；停止投币后可继续结清奖励，区分开局库存与持续回流。
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const base=process.argv[2]?pathToFileURL(process.argv[2]).href:new URL('../src/game.js',import.meta.url).href;
const {Game,CONFIG,initPhysics}=await import(base);await initPhysics();
const seeds=(process.env.SEEDS||'42,73,2026').split(',').map(Number),seconds=Number(process.env.SECONDS||240);
const tailSeconds=Number(process.env.TAIL_SECONDS||0),bank=Number(process.env.BANK||50),paidLimit=Number(process.env.PAID_LIMIT||Infinity);
const roundCount=Number(process.env.ROUNDS||1);assert.ok(Number.isInteger(roundCount)&&roundCount>0);
const randomSource=seed=>{let n=seed>>>0;return()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};};
for(const layoutSeed of seeds){
 const origins=new Map(),collected={seed:0,normal:0,reward:0},lost={seed:0,normal:0,reward:0},prizes={line:0,jp:0,all:0,mini:0,happy:0};let lastRewardDrop=-Infinity;
 const g=new Game({layoutSeed,onEvent:e=>{
  if(e.type==='drop')origins.set(e.id,'normal');
  if(e.type==='reward-drop'){origins.set(e.id,'reward');lastRewardDrop=e.time;}
  if(e.type==='collect'||e.type==='loss'){
   const origin=origins.get(e.id);assert.ok(origin,`缺少硬币来源 ${e.id}`);
   (e.type==='collect'?collected:lost)[origin]++;
  }
  if(e.type==='prize'){const p=e.prize;if(p.all)prizes.all++;else if(p.jp.length)prizes.jp++;if(p.mini)prizes.mini++;if(p.lines.length)prizes.line++;}
  if(e.type==='happy30')prizes.happy++;
 }});
 try{
  for(const c of g.coins)origins.set(c.id,'seed');g.balance=bank;
  // 对照试验从相同独立奖序开始；只影响测试实例，避免布局消耗随机数改变奖序。
  if(process.env.PRIZE_SEED)g.random=randomSource(Number(process.env.PRIZE_SEED));
  const periods=[];let previous={spent:0,won:0,rewardIssued:0,lost:0},paidStoppedAt=null;
  const rewardClear=()=>!g.rewardJob&&!g.spinQueue.length&&!g.cheatQueue.length&&!g.pendingWallet.length;
  const read=()=>{
   const inventory={seed:0,normal:0,reward:0};for(const c of g.coins)inventory[origins.get(c.id)]++;
   const aboveReceiver=g.coins.filter(c=>!c.seed&&c.body.position.y>=CONFIG.gateY-CONFIG.radius).map(c=>({id:c.id,source:c.source,position:c.body.position.toArray(),vertical:c.vertical,sleeping:c.body.native.isSleeping(),spinPassed:c.spinPassed??false}));
   return {snapshot:g.snapshot(),collected:{...collected},lost:{...lost},inventory,prizes:[...prizes],aboveReceiver};
  };
  const rounds=[];let atPaidEnd;
  // 多轮沿用同一币床与钱包，后续轮次用于排除开局回吐和末尾留存对收益的偏差。
  for(let round=1;round<=roundCount;round++){
   const before=read(),startSpent=g.spent;paidStoppedAt=null;atPaidEnd=undefined;
   for(let i=0;i<Math.round((seconds+tailSeconds)/CONFIG.step);i++){
   if(i<Math.round(seconds/CONFIG.step)&&g.spent-startSpent<paidLimit)g.drop();
   else if(paidStoppedAt===null){paidStoppedAt=g.time;atPaidEnd=read();}
   g.step();
   assert.equal(g.balance,bank-g.spent+g.won);
   assert.equal(g.seedCount+g.spent+g.rewardIssued,g.coins.length+g.won-g.credited+g.pendingWallet.length+g.lost);
   assert.equal(g.stats.spinsAccepted,g.stats.spinsDrawn+g.spinQueue.length+(g.rewardJob?.stage==='screen'?1:0));
   assert.equal(collected.seed+collected.normal+collected.reward,g.metrics.collected);
   if((i+1)%3600===0){
    const s=g.snapshot();const p={time:Math.round(s.time),spent:s.spent-previous.spent,won:s.won-previous.won,rewards:s.rewardIssued-previous.rewardIssued,lost:s.lost-previous.lost,balance:s.balance,coins:s.coins,pending:s.spinOutstanding,collected:{...collected}};
    periods.push(p);previous=s;if(process.env.BALANCE_PROGRESS)console.log(JSON.stringify({progress:true,layoutSeed,round,...p}));
   }
   // 静态币拱和平台留存都单列库存；与正式重开入口共用在途定义，不把静态留币算作已回收。
   if(paidStoppedAt!==null&&g.time-paidStoppedAt>40&&g.time-Math.max(g.lastSpin,g.lastDrop,lastRewardDrop)>40&&rewardClear()&&!g.hasIncomingCoins())break;
   }
   const after=read(),result={round,spent:g.spent-startSpent,won:g.won-before.snapshot.won,seedCollected:collected.seed-before.collected.seed,before:before.inventory,after:after.inventory,stationBefore:before.snapshot.station,stationAfter:g.station,spinsDrawn:g.stats.spinsDrawn-before.snapshot.stats.spinsDrawn,rewardIssued:g.rewardIssued-before.snapshot.rewardIssued,rewardSettled:rewardClear(),time:g.time};
   rounds.push(result);if(process.env.BALANCE_PROGRESS)console.log(JSON.stringify({roundComplete:true,layoutSeed,...result}));
   if(process.env.REQUIRE_SETTLED)assert.ok(result.rewardSettled,`布局 ${layoutSeed} 第${round}轮奖励尾段仍有欠账`);
  }
  const report={layoutSeed,bank,paidLimit:Number.isFinite(paidLimit)?paidLimit:null,seconds,tailSeconds,tailPolicy:'native-sleep-inventory',prizeSeed:process.env.PRIZE_SEED??null,screenBases:g.screen.bases,screenPools:g.screen.pools,screenInserted:g.screen.inserted,paidStoppedAt,atPaidEnd,rounds,periods,...read(),rewardSettled:rewardClear()};
  console.log(JSON.stringify(report));
  if(process.env.REQUIRE_SETTLED)assert.ok(report.rewardSettled,`布局 ${layoutSeed} 奖励尾段仍有欠账`);
 }finally{g.world.free();}
}
