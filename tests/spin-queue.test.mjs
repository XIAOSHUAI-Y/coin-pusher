import test from 'node:test';
import assert from 'node:assert/strict';
import { Game,CONFIG,initPhysics,spinPosition,gateCrossing } from '../src/game.js';
await initPhysics();
const win=['coin','coin','coin','coin','chest','token','wing','wing','token'];
const noLine=[.2,.55,.85,.4,.7];
function hit(g){const c=g.addCoin(spinPosition(g.time,g.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});g.crossSpin(c);g.crossSpin(c);return c;}
function steps(g,seconds){for(let i=0;i<seconds/CONFIG.step;i++)g.step();}
test('同一帧连续三次命中逐次排队开奖，同一枚币重复检测只计一次',()=>{
 const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});
 const ids=[hit(g).id,hit(g).id,hit(g).id];assert.equal(g.spinQueue.length,3);assert.equal(g.stats.spinsAccepted,3);
 for(const item of g.spinQueue)item.forcedGrid=win;
 g.rewards=false;
 // 连线奖不再直接记分，三笔按原币身份依次开奖并各投放 3 枚实体币。
 steps(g,12);const prizes=events.filter(e=>e.type==='prize'&&ids.includes(e.coinId));assert.equal(prizes.length,3);assert.deepEqual(prizes.map(e=>e.coinId),ids);assert.deepEqual(prizes.map(e=>e.spinId),[1,2,3]);
 const started=events.filter(e=>e.type==='spin-start'&&ids.includes(e.coinId));
 assert.deepEqual(started.map(e=>e.coinId),ids);assert.deepEqual(prizes.map(e=>e.prize.payout),[3,3,3]);
 assert.deepEqual(events.filter(e=>e.type==='released'&&ids.includes(e.coinId)).map(e=>e.amount),[3,3,3]);
 assert.equal(g.credited,0);assert.equal(g.rewardIssued,9);
 assert.ok(g.spinQueue.every(job=>!ids.includes(job.coinId)));assert.ok(!ids.includes(g.rewardJob?.coinId));
});
test('大奖期间的新命中保留，暂停冻结队列，恢复后按顺序兑现',()=>{
 const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});g.startJackpot();
 const first=hit(g).id;steps(g,.5);const second=hit(g).id;
 for(const item of g.spinQueue)item.forcedGrid=win;
 g.paused=true;const snapshot=g.snapshot();steps(g,2);assert.deepEqual(g.snapshot(),snapshot);g.paused=false;
 steps(g,55);const prizes=events.filter(e=>[first,second].includes(e.coinId)&&e.type==='prize');
 assert.deepEqual(prizes.map(e=>e.coinId),[first,second]);
 // 奖励币继续经过入口可产生新的真实命中；核对原始两笔完成，而非要求所有连锁队列为空。
 assert.ok(g.spinQueue.every(job=>![first,second].includes(job.coinId)));
 assert.ok(![first,second].includes(g.rewardJob?.coinId));
 assert.deepEqual(events.filter(e=>e.type==='released'&&[first,second].includes(e.coinId)).map(e=>e.amount),[3,3]);
});
test('门口按实际穿越时刻判断，避免帧末横移造成窄开口边界误判',()=>{
 const g=new Game({seed:0,layoutSeed:42}),end=CONFIG.step,mid=end/2,x=spinPosition(mid,g.gatePhase);
 const crossing=gateCrossing({x:x-.2,y:CONFIG.gateY+.1,z:CONFIG.boardZ},{x:x+.2,y:CONFIG.gateY-.1,z:CONFIG.boardZ},end);
 assert.equal(crossing.time,mid);assert.equal(crossing.x,x);
 const c=g.addCoin(x+.2,CONFIG.gateY-.1,CONFIG.boardZ,{vertical:true});g.time=end;g.crossSpin(c,crossing);assert.equal(g.stats.normalHits,1);
 assert.equal(gateCrossing({x:0,y:1,z:0},{x:0,y:2,z:0},end),null);
});

test('连续三十次命中全部保留，开奖中继续命中仍按先后逐笔兑现',()=>{
 const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});let i=0;g.random=()=>noLine[i++%noLine.length];
 const ids=Array.from({length:20},()=>hit(g).id);assert.equal(g.spinQueue.length,20);
 steps(g,.5);assert.equal(g.rewardJob.stage,'screen');
 ids.push(...Array.from({length:10},()=>hit(g).id));assert.equal(g.stats.spinsAccepted,30);
 for(let i=0;i<160/CONFIG.step&&events.filter(e=>e.type==='prize'&&ids.includes(e.coinId)).length<30;i++)g.step();
 const prizes=events.filter(e=>e.type==='prize'&&ids.includes(e.coinId));
 assert.equal(prizes.length,30);assert.deepEqual(prizes.map(e=>e.coinId),ids);
 assert.deepEqual(prizes.map(e=>e.spinId),Array.from({length:30},(_,i)=>i+1));
 assert.ok(g.spinQueue.every(job=>!ids.includes(job.coinId)));
 assert.ok(!ids.includes(g.rewardJob?.coinId));
});
test('首次擦过未中，反弹后真实穿入口仍记一次，同一币的再次检测不会重复开奖',()=>{
 const g=new Game({seed:0,layoutSeed:42}),c=g.addCoin(3,CONFIG.gateY+.04,CONFIG.boardZ,{vertical:true});
 c.body.velocity.y=-4;g.step();assert.equal(g.stats.spinsAccepted,0);assert.equal(c.spinChecked,false);
 c.body.position.set(spinPosition(g.time+CONFIG.step/2,g.gatePhase),CONFIG.gateY+.04,CONFIG.boardZ);c.body.velocity.set(0,-4,0);g.step();
 assert.equal(g.stats.spinsAccepted,1);assert.equal(g.stats.normalPassed,1);assert.equal(g.stats.normalHits,1);
 g.crossSpin(c);assert.equal(g.stats.spinsAccepted,1);g.world.free();
});
test('命中等于已开奖加全部待开，包含当前转盘；连击、大奖等待和暂停保持守恒',()=>{
 const g=new Game({seed:0,layoutSeed:42});g.random=()=>0;
 for(let i=0;i<6;i++)hit(g);
 for(let i=0;i<25/CONFIG.step;i++){
  g.step();const s=g.snapshot();
  assert.equal(s.stats.spinsAccepted,s.stats.spinsDrawn+s.spinOutstanding);
  assert.equal(s.spinOutstanding,s.spinPending+s.spinDrawing);
  if(i===0){assert.equal(s.spinOutstanding,6);assert.equal(s.spinPending,5);assert.equal(s.spinDrawing,1);}
 }
 g.world.free();
});

test('本轮连续命中合并计数，全部开奖后下一次命中从零开始，累计账本保持连续',()=>{
 const g=new Game({seed:0,layoutSeed:42});let i=0;
 // 开奖只入账不物理投放，隔离奖励币的额外命中，仍经正式开奖状态机完成本轮。
 g.random=()=>noLine[i++%noLine.length];
 hit(g);hit(g);
 assert.deepEqual(g.snapshot().spinBatch,{accepted:2,drawn:0});
 for(let i=0;i<600&&g.stats.spinsDrawn<1;i++)g.step();
 assert.deepEqual(g.snapshot().spinBatch,{accepted:2,drawn:1});
 hit(g);
 assert.deepEqual(g.snapshot().spinBatch,{accepted:3,drawn:1});
 for(let i=0;i<1200&&g.stats.spinsDrawn<3;i++)g.step();
 assert.equal(g.snapshot().spinOutstanding,0);
 assert.deepEqual(g.snapshot().spinBatch,{accepted:3,drawn:3});
 // 最后一笔奖励仍可处于进站展示，下一次命中即属于新的待开奖批次。
 hit(g);
 assert.deepEqual(g.snapshot().spinBatch,{accepted:1,drawn:0});
 assert.equal(g.stats.spinsAccepted,4);assert.equal(g.stats.spinsDrawn,3);
 g.paused=true;const paused=g.snapshot();steps(g,1);assert.deepEqual(g.snapshot(),paused);
 g.reset();assert.deepEqual(g.snapshot().spinBatch,{accepted:0,drawn:0});
 g.world.free();
});
