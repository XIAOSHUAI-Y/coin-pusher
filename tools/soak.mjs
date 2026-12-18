// 持续投币压力验收：测试钱包提供足量输入，正式游戏的钱包与奖表保持原样。
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {Game,CONFIG,initPhysics} from '../src/game.js';
const seconds=Number(process.argv[2]||3600);if(!Number.isFinite(seconds)||seconds<=0)throw Error('持续时间必须为正数');
await initPhysics();const game=new Game({layoutSeed:42});game.balance=10000;
const fixtures=game.world.bodies.length-game.coins.length,start=performance.now();let queuePeak=0;
for(let i=0;i<Math.round(seconds/CONFIG.step);i++){
  if(game.time-game.lastDrop>.48)game.drop();game.step();queuePeak=Math.max(queuePeak,game.spinQueue.length);
  assert.equal(game.seedCount+game.spent+game.rewardIssued,game.coins.length+game.won-game.credited+game.pendingWallet.length+game.lost);
  assert.equal(game.world.bodies.length,fixtures+game.coins.length);
  if((i+1)%3600===0){
    globalThis.gc?.();const memory=process.memoryUsage();console.log(JSON.stringify({simulatedSeconds:Math.round(game.time),wallSeconds:(performance.now()-start)/1000,coins:game.coins.length,queue:game.spinQueue.length,queuePeak,events:game.events.length,flights:game.flights.length,heapMiB:memory.heapUsed/1048576,rssMiB:memory.rss/1048576,arrayBuffersMiB:memory.arrayBuffers/1048576,spent:game.spent,won:game.won,spins:game.stats.spinsAccepted}));
  }
}
console.log(JSON.stringify({complete:true,simulatedSeconds:seconds,wallSeconds:(performance.now()-start)/1000,snapshot:game.snapshot()}));game.world.free();
