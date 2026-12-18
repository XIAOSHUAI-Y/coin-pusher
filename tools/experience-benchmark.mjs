// 同一布局和输入对照新声音观察、碰撞候选与加深台面；原始报告写到调用者指定路径。
import {performance} from 'node:perf_hooks';
const mode=process.argv[2]||'improved';globalThis.location={search:`?compare=${mode}`};
const {Game,CONFIG,initPhysics}=await import('../src/game.js');await initPhysics();
const q=(v,p)=>v.slice().sort((a,b)=>a-b)[Math.min(v.length-1,Math.floor(v.length*p))];
const reports=[];
for(const seed of(process.argv[3]?process.argv[3].split(',').map(Number):[42,73,2026])){
  const contacts={},g=new Game({layoutSeed:seed,rewards:false,onImpact:mode==='classic'?null:e=>contacts[e.surface]=(contacts[e.surface]||0)+1});
  let firstWin=null;const samples=[];
  for(let i=0;i<7200;i++){
    if(g.time>2&&g.spent<50&&g.time-g.lastDrop>.5)g.drop();
    const start=performance.now();g.step();samples.push(performance.now()-start);
    if(firstWin===null&&g.won>0)firstWin=g.time;
    if(g.seedCount+g.spent+g.rewardIssued!==g.coins.length+g.won-g.credited+g.pendingWallet.length+g.lost)throw Error('ledger');
  }
  reports.push({seed,firstWin,contacts,stepP95:q(samples,.95),stepMean:samples.reduce((a,b)=>a+b)/samples.length,...g.snapshot()});g.world.free();
}
console.log(JSON.stringify({mode,reports},null,2));
