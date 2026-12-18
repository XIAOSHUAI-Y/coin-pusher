import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import { Game, initPhysics, CONFIG, outletPose, pusherPosition, PEGS, trainPose } from '../src/game.js';
await initPhysics();
function simulate(game,seconds){for(let i=0;i<Math.round(seconds/CONFIG.step);i++)game.step();}

test('点击瞬间的出口姿态、币的生成点和初速度完全对应；消耗、冷却与暂停共用入口',()=>{
  const g=new Game({seed:0,layoutSeed:42,rewards:false});const pose=outletPose(g.time,g.phase);
  assert.equal(g.drop(),true);const c=g.coins.at(-1);assert.equal(c.body.position.x,pose.releaseX);assert.equal(c.body.position.y,pose.releaseY);assert.equal(c.body.velocity.x,pose.vx);assert.equal(c.body.velocity.y,pose.vy);
  assert.equal(g.balance,49);assert.equal(g.drop(),false);simulate(g,.25);assert.equal(g.drop(),true);
  g.paused=true;const before=g.snapshot();simulate(g,2);assert.deepEqual(g.snapshot(),before);assert.equal(g.drop(),false);
  g.paused=false;g.balance=0;simulate(g,.25);assert.equal(g.drop(),false);
});

test('真实重力、薄币堆叠与往复推板传力',()=>{
  const g=new Game({seed:0,layoutSeed:42,rewards:false});const bottom=g.addCoin(0,.1,1,{seed:true}),top=g.addCoin(0,.5,1,{seed:true});
  simulate(g,2);assert.ok(bottom.body.position.y>0&&bottom.body.position.y<.06);assert.ok(top.body.position.y-bottom.body.position.y>CONFIG.thickness*.8);
  const pushing=new Game({seed:0,layoutSeed:42,rewards:false});const pushed=pushing.addCoin(0,.04,CONFIG.pusherBack+CONFIG.shelfHalfDepth+.30,{seed:true});const start=pushed.body.position.z;simulate(pushing,CONFIG.period/2);assert.ok(pushed.body.position.z>start+.7);assert.ok(Math.abs(pushing.pusher.position.z-pusherPosition(pushing.time))<1e-8);
});

test('圆形桩阵产生实际碰撞，硬币随后接触上层台面',()=>{
  const g=new Game({seed:0,layoutSeed:42,rewards:false});g.drop();simulate(g,6);
  assert.equal(g.metrics.pegs,1);assert.ok(g.metrics.upper>=1);
  const impacts=g.events.filter(e=>e.type==='peg');assert.ok(impacts.length>0);assert.ok(impacts.every(e=>Number.isFinite(e.impactSpeed)&&e.impactSpeed>0));
  assert.ok(g.world.bodies.filter(b=>b.kind==='peg').every(b=>b.aabb.lowerBound.y>2));assert.ok(4.11-Math.max(...PEGS.map(p=>Math.abs(p.x)))-.055>CONFIG.radius*2);
});

test('落槽和到账分开；暂停冻结飞币；每枚仅到账一次并回收刚体',()=>{
  const events=[],g=new Game({seed:0,layoutSeed:42,rewards:false,onEvent:e=>events.push(e)});
  const c=g.addCoin(0,-1.215,CONFIG.front+.4,{seed:true});g.step();assert.equal(g.metrics.collected,1);assert.equal(g.balance,50);assert.equal(g.pendingWallet.length,1);
  g.paused=true;simulate(g,2);assert.equal(g.balance,50);g.paused=false;simulate(g,.8);
  assert.equal(g.won,1);assert.equal(g.balance,51);assert.ok(!g.world.bodies.includes(c.body));simulate(g,3);assert.equal(g.won,1);assert.equal(events.filter(e=>e.type==='win').reduce((n,e)=>n+e.amount,0),1);
});

test('侧槽先锁定流失身份，之后越过前缘仍不会获奖',()=>{
  const g=new Game({seed:0,layoutSeed:42,rewards:false});const c=g.addCoin(CONFIG.halfWidth+.5,-.2,2,{seed:true});g.step();assert.equal(g.lost,1);c.body.position.set(0,-1,6);simulate(g,1);assert.equal(g.won,0);
});

test('SPIN 仅认向下穿过净开口一次，擦边无奖，命中后进入大魔术师屏幕开奖',()=>{
  const g=new Game({seed:0,layoutSeed:42});let k=0;g.random=()=>[.2,.55,.85,.4,.7][k++%5];
  const gate=(g.gateBodies[0].position.x+g.gateBodies[1].position.x)/2;
  const hit=g.addCoin(gate,CONFIG.gateY-.01,CONFIG.boardZ);g.crossSpin(hit);g.crossSpin(hit);
  // crossSpin is called only by the descending plane crossing; duplicate safety also lives here.
  assert.equal(g.stats.normalHits,1);const edge=g.addCoin(gate+.4,CONFIG.gateY-.01,CONFIG.boardZ);g.crossSpin(edge);assert.equal(g.stats.normalHits,1);
  simulate(g,6);assert.ok(g.stats.spinsDrawn>=1);assert.ok(g.screen.result);assert.ok(g.spinQueue.length<5);
});

test('60 枚载荷逐厢停靠，从同一刚体经中央接斗转入桩阵，超过旧容量继续投币和发奖',()=>{
  const events=[],g=new Game({seed:0,layoutSeed:42,rewards:false,onEvent:e=>events.push(e)});
  g.startJackpot();g.balance=0;const cargoIds=new Set(g.trainCargo.flat().map(c=>c.id));
  for(let i=0;i<Math.round(35/CONFIG.step);i++){g.step();if(!g.rewardJob)break;}
  assert.equal(g.rewardIssued,60);assert.equal(g.trainCargo.flat().length,0);assert.equal(events.filter(e=>e.type==='released').length,1);
  const released=events.filter(e=>e.type==='reward-drop');assert.equal(released.length,60);assert.ok(released.every(c=>cargoIds.has(c.id)));assert.ok(released.every(e=>Math.abs(Math.sin(e.trainAngle-e.car*CONFIG.trainSpacing))<.02));
  simulate(g,6);assert.ok(g.metrics.pegs>=55,JSON.stringify(g.snapshot()));assert.ok(g.coins.every(c=>!c.feeding));
  const crowded=new Game({seed:0,layoutSeed:43,rewards:false});try{for(let i=0;i<1100;i++)crowded.addCoin(0,4,1,{seed:true});assert.equal(crowded.drop(),true);crowded.rewardJob={stage:'release',total:3,remaining:3,next:0};crowded.advanceRewards(CONFIG.step);assert.equal(crowded.rewardJob.remaining,2);assert.equal(crowded.rewardIssued,1);assert.equal(crowded.coins.length,1102);}finally{crowded.world.free();}
});

test('三组投币相位投入 50 枚后推动整床硬币迁移并自然回收，账本守恒',()=>{
  const reports=[];
  for(const layoutSeed of[42,73,2026]){
    const g=new Game({layoutSeed,rewards:false});
    for(let i=0;i<Math.round(120/CONFIG.step);i++){if(g.time>2&&g.spent<50&&g.time-g.lastDrop>.5)g.drop();g.step();}
    console.log('loop-sample',JSON.stringify({layoutSeed,...g.snapshot()}));assert.equal(g.spent,50);assert.ok(g.metrics.pegs>=45);assert.ok(g.metrics.upper>30);assert.ok(g.metrics.transferred>8);assert.ok(g.won>2);assert.equal(g.balance,50-g.spent+g.won);
    assert.equal(g.seedCount+g.spent+g.rewardIssued,g.coins.length+g.won-g.credited+g.pendingWallet.length+g.lost);assert.ok(g.coins.every(c=>Number.isFinite(c.body.position.x+c.body.position.y+c.body.position.z)));
    reports.push({layoutSeed,...g.snapshot()});
  }
  console.log('physical-loop',JSON.stringify(reports));
});


test('余额归零等待在途币与奖励，稳定三个周期后提供重开，晚到账自动恢复',()=>{
  const g=new Game({seed:0,layoutSeed:42,rewards:false});g.balance=0;simulate(g,15);assert.equal(g.snapshot().canRestart,true);
  g.pendingWallet.push({id:999,at:g.time+.7});assert.equal(g.snapshot().canRestart,false);simulate(g,.8);assert.equal(g.balance,1);assert.equal(g.snapshot().canRestart,false);
  g.balance=0;g.time+=15;g.rewardJob={stage:'release',total:3,remaining:3,next:g.time+10};assert.equal(g.snapshot().canRestart,false);
  g.rewardJob=null;g.addCoin(0,5,CONFIG.boardZ,{vertical:true});assert.equal(g.snapshot().canRestart,false);
});


test('真实导向钉静态币拱保留库存且不阻塞零余额重开，受撞后恢复在途判断',()=>{
 const g=new Game({seed:0,layoutSeed:42,rewards:false});g.balance=0;
 try{
  const coins=[[2.73096466,6.26114845],[2.15386033,6.20364237]].map(([x,y])=>{
   const c=g.addCoin(x,y,CONFIG.boardZ,{vertical:true});c.body.velocity.setZero();return c;
  });
  simulate(g,20);
  assert.ok(coins.every(c=>g.coins.includes(c)&&c.body.native.isSleeping()),'原生接触形成静态币拱，未删除或结算硬币');
  assert.equal(g.won,0);assert.equal(g.lost,0);assert.equal(g.hasIncomingCoins(),false);assert.equal(g.snapshot().canRestart,true);
  coins[0].body.velocity.set(1,-1,0);coins[0].body.wakeUp();g.step();
  assert.equal(g.hasIncomingCoins(),true);assert.equal(g.snapshot().canRestart,false);
 }finally{g.world.free();}
});

test('环轨车距按弧长保持，四车在前后与两侧弯道都有净空',()=>{
  function overlaps(a,b){
    const dx=b.x-a.x,dz=b.z-a.z;
    for(const yaw of[a.yaw,b.yaw])for(const normal of[false,true]){
      const ax=normal?Math.sin(yaw):Math.cos(yaw),az=normal?Math.cos(yaw):-Math.sin(yaw);
      const extent=p=>.68*Math.abs(ax*Math.cos(p.yaw)-az*Math.sin(p.yaw))+.42*Math.abs(ax*Math.sin(p.yaw)+az*Math.cos(p.yaw));
      if(Math.abs(dx*ax+dz*az)>=extent(a)+extent(b))return false;
    }return true;
  }
  for(let k=0;k<360;k++){const phase=k/360*Math.PI*2;for(let i=0;i<3;i++)assert.equal(overlaps(trainPose(phase-i*CONFIG.trainSpacing),trainPose(phase-(i+1)*CONFIG.trainSpacing)),false,`弯道车厢重叠 ${k}/${i}`);}
  const p=trainPose(0);assert.ok(Math.abs(p.x)<1e-8);assert.ok(Math.abs(p.z+1.68)<1e-8);
});


test('投币口固定在中央只改变朝向，释放方向在两侧对称',()=>{
  const left=outletPose(0,-Math.PI/2),right=outletPose(0,Math.PI/2);
  for(let t=0;t<5;t+=.05)assert.equal(outletPose(t).x,0);
  assert.ok(left.angle<0&&right.angle>0);assert.ok(left.releaseX<0&&right.releaseX>0);assert.ok(Math.abs(left.vx+right.vx)<1e-8);
});

test('无遮挡下落遵循固定重力加速，薄币连续碰撞后稳定叠放',()=>{
  const g=new Game({seed:0,rewards:false});const c=g.addCoin(0,12,2);simulate(g,.2);
  assert.ok(Math.abs(c.body.velocity.y+4.8)<.08);assert.ok(c.body.position.y<11.55&&c.body.position.y>11.45);g.world.free();
});

test('随机厚币床有真实支撑，双高堆在两分钟推台运行后保留结构与计分守恒',()=>{
  for(const layoutSeed of [42,2026]){
  const g=new Game({layoutSeed,rewards:false});
  for(const side of[-1,1]){
    const pile=g.coins.filter(c=>c.body.position.x*side>1&&c.body.position.z>2);
    assert.ok(Math.max(...pile.map(c=>c.body.position.y))>1.30,'左右高堆应高于前版约1.085的基线');
    assert.ok(pile.filter(c=>c.body.position.y>.85).length>=5,'高处保留多枚真实金币');
  }
  assert.ok(g.seedCount>250);assert.ok(g.coins.filter(c=>c.body.position.y>.1&&c.body.position.y<.4).length>25);
  assert.ok(g.coins.filter(c=>c.body.position.y>CONFIG.shelfTop+.10).length>15);
  assert.ok(CONFIG.pusherBack+CONFIG.stroke-CONFIG.shelfHalfDepth< -3.32);
  simulate(g,120);
  // 新需求加厚币床后，空转也会挤落边缘币；检查自然掉币的数量上界和逐枚守恒。
  assert.ok(g.won+g.lost<CONFIG.seedCoins*.2,JSON.stringify(g.snapshot()));
  assert.equal(g.coins.length+g.won+g.lost+g.pendingWallet.length,CONFIG.seedCoins);
  for(const side of[-1,1])assert.ok(Math.max(...g.coins.filter(c=>c.body.position.x*side>1&&c.body.position.z>2).map(c=>c.body.position.y))>1.20,'运行后高币堆仍有真实支撑');assert.ok(g.coins.filter(c=>c.body.angularVelocity.length()>1).length<8);
  g.world.free();
  }
});


test('机车反向巡航时，前排货厢仍朝中央接斗倾倒',()=>{
  const g=new Game({seed:0,rewards:false});g.trainAngle=CONFIG.trainSpacing;g.trainUnloadCar=1;g.unloadProgress=.5;g.updateCargo();
  assert.ok(g.trainCargo[0].at(-1).body.position.z<trainPose(0).z-.2);g.world.free();
});


test('奖励投放与普通币共用当前摆嘴的释放点和方向',()=>{
  const g=new Game({seed:0,layoutSeed:42,rewards:false}),mouth=outletPose(g.time,g.phase);
  g.rewardJob={stage:'release',total:3,remaining:3,next:0};g.advanceRewards(CONFIG.step);
  const coin=g.coins.at(-1);assert.equal(coin.source,'bonus');assert.equal(coin.body.position.x,mouth.releaseX);assert.equal(coin.body.position.y,mouth.releaseY);assert.equal(coin.body.velocity.x,mouth.vx);assert.equal(coin.body.velocity.y,mouth.vy);g.world.free();
});
