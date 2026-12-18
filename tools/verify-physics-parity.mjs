// 与指定基线源码逐步比较；用于优化验收，不把旧实现复制进正式运行代码。
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Game,CONFIG,initPhysics,spinPosition} from '../src/game.js';
import {initNodePhysics} from './physx-node.mjs';
if(!process.argv[2])throw Error('用法：node tools/verify-physics-parity.mjs /基线项目/src/game.js');
const baseline=await import(pathToFileURL(resolve(process.argv[2])).href);await initPhysics();await initNodePhysics(baseline.initPhysics);
const pose=g=>g.coins.map(c=>[c.id,c.body.position.toArray(),c.body.quaternion.toArray(),c.body.velocity.toArray(),c.body.angularVelocity.toArray()]);
for(const scenario of ['normal','spin','jackpot','screen-all']){
  const before=new baseline.Game({layoutSeed:42}),after=new Game({layoutSeed:42,onImpact:process.argv.includes('--contacts')?()=>{}:null});
  assert.deepEqual(after.checkpoint(),before.checkpoint(),`${scenario} 初始完整快照变化`);
  for(const g of[before,after]){
    if(scenario==='spin')for(let i=0;i<12;i++){const c=g.addCoin(spinPosition(g.time,g.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});g.crossSpin(c);}
    if(scenario==='jackpot')g.startJackpot();
    if(scenario==='screen-all'){
      const coin=g.addCoin(spinPosition(g.time,g.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});g.crossSpin(coin);
      const item=g.spinQueue.find(entry=>entry.coinId===coin.id);if(item)item.forcedGrid=Array(9).fill('chest');
      g.rewards=false;
    }
  }
  for(let step=0;step<2700;step++){
    for(const g of[before,after]){if(g.spent<40&&g.time-g.lastDrop>.4)g.drop();g.step();}
    assert.deepEqual(pose(after),pose(before),`${scenario} 第 ${step+1} 步逐币姿态/速度变化`);
    assert.deepEqual(after.events,before.events,`${scenario} 第 ${step+1} 步事件变化`);
  }
  assert.deepEqual(after.snapshot(),before.snapshot());assert.deepEqual(after.checkpoint(),before.checkpoint(),`${scenario} 最终完整快照变化`);console.log(JSON.stringify({scenario,steps:2700,exact:true,snapshot:after.snapshot()}));before.world.free();after.world.free();
}
