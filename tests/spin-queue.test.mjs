import test from 'node:test';
import assert from 'node:assert/strict';
import { Game,CONFIG,initPhysics,spinPosition,gateCrossing } from '../src/game.js';
await initPhysics();
const win=['coin','coin','coin','coin','chest','token','wing','wing','token'];
const noLine=[.2,.55,.85,.4,.7];
function hit(g){const c=g.addCoin(spinPosition(g.time,g.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});g.crossSpin(c);g.crossSpin(c);return c;}
function steps(g,seconds){for(let i=0;i<seconds/CONFIG.step;i++)g.step();}
test('命中即锁定：同一帧后续过孔币不计中奖，同一枚币重复检测只计一次',()=>{
 const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});
 const coins=[hit(g),hit(g),hit(g)];
 assert.equal(g.stats.spinsAccepted,1,'第一枚命中开启奖励，其余过孔币不计中奖');
 assert.equal(g.spinQueue.length,1);
 assert.equal(coins[1].spinChecked,true);assert.equal(coins[2].spinChecked,true);
 g.spinQueue[0].forcedGrid=win;g.rewards=false;
 steps(g,12);
 const prizes=events.filter(e=>e.type==='prize'&&e.coinId===coins[0].id);
 assert.equal(prizes.length,1);assert.equal(prizes[0].prize.payout,3);
 assert.deepEqual(events.filter(e=>e.type==='released'&&e.coinId===coins[0].id).map(e=>e.amount),[3]);
 assert.equal(g.rewardIssued,3);
 assert.ok(!g.rewardLocked,'奖励发完后解锁');
});
test('大奖发放期间过孔币不计中奖且不能投币，暂停冻结，结束后恢复',()=>{
 const g=new Game({seed:0,layoutSeed:42});
 g.startJackpot();
 const ignored=hit(g);assert.equal(g.stats.spinsAccepted,0);assert.equal(g.spinQueue.length,0);
 assert.equal(ignored.spinChecked,true);
 g.time+=CONFIG.cooldown;assert.equal(g.drop(),false,'发放期间不投币');
 const before=g.balance;assert.equal(g.balance,before);
 g.paused=true;const snapshot=g.snapshot();steps(g,2);assert.deepEqual(g.snapshot(),snapshot);g.paused=false;
 // 用不会真的出币的长任务隔离物理投放，验证解锁后的投币与过孔恢复。
 g.rewardJob={stage:'release',direct:true,total:1000,remaining:1000,next:Infinity};
 g.time+=CONFIG.cooldown;assert.equal(g.drop(),false);
 g.rewardJob=null;
 assert.equal(g.rewardLocked,false);
 g.time+=CONFIG.cooldown;assert.equal(g.drop(),true,'解锁后恢复投币');
 const accepted=hit(g);assert.equal(g.stats.spinsAccepted,1,'解锁后过孔币重新计中奖');
 assert.equal(g.spinQueue.length,1);assert.equal(accepted.spinChecked,true);
 g.world.free();
});
test('门口按实际穿越时刻判断，避免帧末横移造成窄开口边界误判',()=>{
 const g=new Game({seed:0,layoutSeed:42}),end=CONFIG.step,mid=end/2,x=spinPosition(mid,g.gatePhase);
 const crossing=gateCrossing({x:x-.2,y:CONFIG.gateY+.1,z:CONFIG.boardZ},{x:x+.2,y:CONFIG.gateY-.1,z:CONFIG.boardZ},end);
 assert.equal(crossing.time,mid);assert.equal(crossing.x,x);
 const c=g.addCoin(x+.2,CONFIG.gateY-.1,CONFIG.boardZ,{vertical:true});g.time=end;g.crossSpin(c,crossing);assert.equal(g.stats.normalHits,1);
 assert.equal(gateCrossing({x:0,y:1,z:0},{x:0,y:2,z:0},end),null);
});

test('奖励发放期间过孔币全部忽略，结束后重新排队逐笔兑现',()=>{
 const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});let i=0;g.random=()=>noLine[i++%noLine.length];
 const first=hit(g).id;assert.equal(g.stats.spinsAccepted,1);
 steps(g,.5);assert.equal(g.rewardJob.stage,'screen');
 const ignored=Array.from({length:10},()=>hit(g).id);
 assert.equal(g.stats.spinsAccepted,1,'开奖与发放期间不计新增中奖');
 assert.ok(ignored.every(id=>g.coins.some(c=>c.id===id&&c.spinChecked)));
 for(let i=0;i<20/CONFIG.step&&g.rewardLocked;i++)g.step();
 assert.ok(!g.rewardLocked);
 const next=hit(g).id;assert.equal(g.spinQueue.length,1);assert.equal(g.spinQueue[0].coinId,next);
 for(let i=0;i<20/CONFIG.step&&events.filter(e=>e.type==='prize').length<2;i++)g.step();
 const prizes=events.filter(e=>e.type==='prize');
 assert.deepEqual(prizes.map(e=>e.coinId),[first,next]);
 assert.deepEqual(prizes.map(e=>e.spinId),[1,2]);
 g.world.free();
});
test('首次擦过未中，反弹后真实穿入口仍记一次，同一币的再次检测不会重复开奖',()=>{
 const g=new Game({seed:0,layoutSeed:42}),c=g.addCoin(3,CONFIG.gateY+.04,CONFIG.boardZ,{vertical:true});
 c.body.velocity.y=-4;g.step();assert.equal(g.stats.spinsAccepted,0);assert.equal(c.spinChecked,false);
 c.body.position.set(spinPosition(g.time+CONFIG.step/2,g.gatePhase),CONFIG.gateY+.04,CONFIG.boardZ);c.body.velocity.set(0,-4,0);g.step();
 assert.equal(g.stats.spinsAccepted,1);assert.equal(g.stats.normalPassed,1);assert.equal(g.stats.normalHits,1);
 g.crossSpin(c);assert.equal(g.stats.spinsAccepted,1);g.world.free();
});
test('命中等于已开奖加全部待开，包含当前转盘；排队、发放和暂停保持守恒',()=>{
 const g=new Game({seed:0,layoutSeed:42,rewards:false});
 // 真实命中每次只排一笔，队列用直接入队模拟“已接受但未开奖”的积压。
 for(let i=0;i<6;i++)g.spinQueue.push({coinId:null,spinId:i+1});
 g.stats.spinsAccepted=6;
 for(let i=0;i<25/CONFIG.step;i++){
  g.step();const s=g.snapshot();
  assert.equal(s.stats.spinsAccepted,s.stats.spinsDrawn+s.spinOutstanding);
  assert.equal(s.spinOutstanding,s.spinPending+s.spinDrawing);
  if(i===0){assert.equal(s.spinOutstanding,6);assert.equal(s.spinPending,5);assert.equal(s.spinDrawing,1);}
 }
 g.world.free();
});

test('本轮命中计数：开奖后下一次命中从零开始，累计账本保持连续',()=>{
 const g=new Game({seed:0,layoutSeed:42});let i=0;
 // 开奖只入账不物理投放，隔离奖励币的额外命中，仍经正式开奖状态机完成本轮。
 g.random=()=>noLine[i++%noLine.length];
 hit(g);
 assert.deepEqual(g.snapshot().spinBatch,{accepted:1,drawn:0});
 for(let i=0;i<600&&g.stats.spinsDrawn<1;i++)g.step();
 assert.deepEqual(g.snapshot().spinBatch,{accepted:1,drawn:1});
 // 发放结束后下一次命中即属于新的开奖批次。
 hit(g);
 assert.deepEqual(g.snapshot().spinBatch,{accepted:1,drawn:0});
 for(let i=0;i<1200&&g.stats.spinsDrawn<2;i++)g.step();
 assert.equal(g.snapshot().spinOutstanding,0);
 assert.deepEqual(g.snapshot().spinBatch,{accepted:1,drawn:1});
 assert.equal(g.stats.spinsAccepted,2);assert.equal(g.stats.spinsDrawn,2);
 g.paused=true;const paused=g.snapshot();steps(g,1);assert.deepEqual(g.snapshot(),paused);
 g.reset();assert.deepEqual(g.snapshot().spinBatch,{accepted:0,drawn:0});
 g.world.free();
});
