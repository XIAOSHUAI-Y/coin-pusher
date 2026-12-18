import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,CONFIG,initPhysics,spinPosition} from '../src/game.js';
await initPhysics();

test('电视 30Hz 使用真实步长判定 SPIN 并按大魔术师屏幕兑现',()=>{
 const g=new Game({seed:0,layoutSeed:42,stepSize:1/30});let k=0;g.random=()=>[.2,.55,.85,.4,.7][k++%5];
 try{const c=g.addCoin(spinPosition(g.time+1/60,g.gatePhase),CONFIG.gateY+.12,CONFIG.boardZ,{vertical:true});c.body.velocity.set(0,-6,0);g.step();assert.equal(g.stats.spinsAccepted,1);g.rewards=false;
 for(let i=0;i<180;i++)g.step();assert.equal(g.stats.spinsDrawn,1);assert.equal(g.screen.result.payout,0);assert.equal(g.rewardIssued,0);assert.ok(Math.abs(g.time-181/30)<1e-9);assert.throws(()=>g.step(1/60),/固定步长/);
 g.reset();assert.equal(g.stepSize,1/30);assert.equal(g.balance,50);g.paused=true;g.step();assert.equal(g.time,0);
 }finally{g.world.free();}
});

test('电视 30Hz 余额归零后落槽与钱包延迟继续结算',()=>{
 const g=new Game({seed:0,layoutSeed:42,stepSize:1/30,rewards:false});g.balance=0;
 try{const c=g.addCoin(0,-.4,4.08);c.body.velocity.set(0,-2,0);for(let i=0;i<15;i++)g.step();assert.equal(g.metrics.collected,1);assert.equal(g.balance,0);assert.equal(g.pendingWallet.length,1);assert.equal(g.snapshot().canRestart,false);
 for(let i=0;i<30;i++)g.step();assert.equal(g.balance,1);assert.equal(g.won,1);assert.equal(g.metrics.paid,1);assert.equal(g.pendingWallet.length,0);
 }finally{g.world.free();}
});
