import test from 'node:test';
import assert from 'node:assert/strict';
import {MotionAudit} from '../tools/motion-audit.mjs';
import {Game,CONFIG,initPhysics} from '../src/game.js';
await initPhysics();
test('倾斜金币落在多枚金币支撑面后能稳定，受撞后仍可重新运动',()=>{
 const g=new Game({seed:0,rewards:false});
 try{
  for(const [x,z]of[[-.3,1.4],[.3,1.4],[0,1.95]])g.addCoin(x,.028,z,{seed:true});
  const c=g.addCoin(0,.40,1.65);c.body.quaternion.setFromEuler(.25,0,.08);c.body.angularVelocity.set(2,3,1);
  for(let i=0;i<300;i++)g.world.step(CONFIG.step);
  assert.ok(c.body.angularVelocity.length()<.03,'停止输入后摆动应收敛');assert.ok(c.body.velocity.length()<.03);
  const x=c.body.position.x;c.body.velocity.x=3;c.body.wakeUp();for(let i=0;i<30;i++)g.world.step(CONFIG.step);
  assert.ok(Math.abs(c.body.position.x-x)>.1,'休眠体受力后必须恢复真实运动');
 }finally{g.world.free();}
});

test('密集币床停止输入后自然收敛并保持静止，受撞后继续运动',()=>{
 for(const layoutSeed of[42,73,2026,811]){
  const g=new Game({layoutSeed,rewards:false}),audit=new MotionAudit();
  try{
   for(let i=0;i<1800;i++){if(i%30===0&&g.spent<50)g.drop();g.step();audit.observe(g.coins.map(c=>c.body),CONFIG.step);}
   g.pusher.velocity.setZero();for(const b of g.gateBodies)b.velocity.setZero();
   // 不同落币路径会改变整个接触岛的休眠时刻；以有界的原生收敛判定替代固定等10秒。
   // 保留4K币缘运动门槛，避免用提前休眠掩盖可见摆动；随后仍检查保持与受撞唤醒。
   for(let i=0;i<3600;i++){
    g.world.step(CONFIG.step);audit.observe(g.coins.map(c=>c.body),CONFIG.step);
    if(i>=599&&i%60===59&&g.coins.filter(c=>!c.vertical&&c.body.position.y>0&&c.body.position.z<CONFIG.front).every(c=>c.body.native.isSleeping()))break;
   }
   assert.ok(audit.transitions.length>0);
   assert.ok(audit.transitions.every(t=>t.previousOutlinePixels4k<1),`布局 ${layoutSeed} 仍在可见运动时休眠`);
   const bed=g.coins.filter(c=>!c.vertical&&c.body.position.y>0&&c.body.position.z<CONFIG.front);
   assert.ok(bed.length>100);
   assert.ok(bed.every(c=>c.body.native.isSleeping()),`布局 ${layoutSeed} 的拥挤币床应进入自然休眠`);
   const poses=bed.map(c=>[...c.body.position.toArray(),...c.body.quaternion.toArray()]);
   for(let i=0;i<120;i++)g.world.step(CONFIG.step);
   assert.deepEqual(bed.map(c=>[...c.body.position.toArray(),...c.body.quaternion.toArray()]),poses,'休眠后不应周期性自激');
   // 沿用完整物理验收的取样：选有前向净空的台沿币，堆内被邻币挡住属于正常碰撞。
   const front=g.pusher.position.z+CONFIG.shelfHalfDepth;
   const exposed=bed.filter(c=>c.body.position.y>CONFIG.shelfTop&&Math.abs(c.body.position.x)<CONFIG.upperHalfWidth-.5&&c.body.position.z<front+CONFIG.radius/2&&c.body.position.z>front-CONFIG.radius*2);
   assert.ok(exposed.length>0,'台沿有可受撞的休眠币');
   const top=exposed.reduce((a,b)=>a.body.position.z>b.body.position.z?a:b),start=top.body.position.clone();let travel=0,woke=false;
   top.body.velocity.set(0,1,3);top.body.wakeUp();
   for(let i=0;i<30;i++){g.world.step(CONFIG.step);travel=Math.max(travel,top.body.position.distanceTo(start));woke ||=!top.body.native.isSleeping();}
   assert.ok(woke&&travel>.1,`布局 ${layoutSeed} 休眠币受撞后继续真实运动`);
  }finally{g.world.free();}
 }
});

test('空中翻转和接触后的姿态逐步等于原生求解结果，桥接层没有额外止摆',()=>{
 const g=new Game({seed:0,rewards:false}),raw=new Game({seed:0,rewards:false});
 try{
  const setup=game=>{const c=game.addCoin(0,4,1);c.body.quaternion.setFromEuler(.3,.2,.1);c.body.angularVelocity.set(2,3,1);for(const body of game.world.bodies)game.world.sync(body);return c;};
  const c=setup(g),body=setup(raw).body.native;
  raw.world.captureContacts=()=>{}; // 原生对照只验证姿态，不消费游戏事件。
  for(let i=0;i<300;i++){
   g.world.step(CONFIG.step);raw.world.native.simulate(CONFIG.step);raw.world.native.fetchResults(true);
   const pose=body.getGlobalPose(),v=body.getAngularVelocity();
   assert.deepEqual(c.body.position.toArray(),[pose.p.x,pose.p.y,pose.p.z]);
   assert.deepEqual(c.body.quaternion.toArray(),[pose.q.x,pose.q.y,pose.q.z,pose.q.w]);
   assert.deepEqual(c.body.angularVelocity.toArray(),[v.x,v.y,v.z]);
  }
 }finally{raw.world.free();g.world.free();}
});

test('薄币受冲击靠近推板底沿时被前面推出，接缝不会夹住金币',()=>{
 for(const speed of [3,7,14]){
  const g=new Game({seed:0,rewards:false});
  try{
   const front=g.pusher.position.z+CONFIG.shelfHalfDepth,c=g.addCoin(0,.07,front+.32,{seed:true});
   c.body.quaternion.setFromEuler(.15,0,0);c.body.velocity.set(0,0,-speed);
   for(let i=0;i<360;i++)g.world.step(CONFIG.step);
   assert.ok(c.body.position.z>front+.2,'金币应留在推板前侧');
   assert.ok(c.body.position.y>.02,'金币应位于底板上方');
   assert.equal(c.body.native.isSleeping(),true,'底沿接触应能稳定');
  }finally{g.world.free();}
 }
});

test('接触预热后八根高柱保持高度，开局金币不会先塌成低堆',()=>{
 for(const layoutSeed of[42,73,2026,811]){
  const g=new Game({layoutSeed,rewards:false});
  try{
   for(const x of[-1.16,-.56,.56,1.16])for(const z of[1.92,2.52]){
    const column=g.coins.filter(c=>Math.hypot(c.body.position.x-x,c.body.position.z-z)<.2);
    assert.ok(column.some(c=>c.body.position.y>1.60),`布局 ${layoutSeed} 高柱 ${x}/${z} 应在预热后保持高度`);
   }
   assert.equal(g.coins.length,CONFIG.seedCoins);assert.equal(g.won,0);assert.equal(g.lost,0);
  }finally{g.world.free();}
 }
});
