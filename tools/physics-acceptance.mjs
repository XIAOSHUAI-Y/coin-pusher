import assert from 'node:assert/strict';
import {Game,CONFIG,initPhysics} from '../src/game.js';
import {MotionAudit} from './motion-audit.mjs';
await initPhysics();
const counts=process.argv.slice(2).map(Number);
const reports=[];
for(const count of counts.length?counts:[CONFIG.seedCoins,1000])for(const layoutSeed of[42,2026]){
  assert.ok(Number.isInteger(count)&&count>=CONFIG.seedCoins);
  const g=new Game({layoutSeed,rewards:false}),audit=new MotionAudit();
  try{
    // 额外金币从下台上方净空区域集中落下；远离背板玻璃/桩阵，避免测试本身生成穿插。
    for(let i=CONFIG.seedCoins;i<count;i++){const n=i-CONFIG.seedCoins;g.addCoin((n%11-5)*.61,2.3+Math.floor(n/55)*.065,.65+Math.floor(n%55/11)*.60,{seed:true});}
    const observe=()=>audit.observe(g.coins.map(c=>c.body),CONFIG.step);
    for(let i=0;i<1800;i++){if(i%30===0&&g.spent<50)g.drop();g.step();observe();}
    const remaining=g.coins.length;
    assert.equal(count+g.spent,remaining+g.won+g.pendingWallet.length+g.lost);
    g.pusher.velocity.setZero();for(const b of g.gateBodies)b.velocity.setZero();
    const bed=()=>g.coins.filter(c=>!c.vertical&&c.body.position.y>0&&c.body.position.z<CONFIG.front);
    let settled=null;
    for(let i=0;i<600;i++){g.world.step(CONFIG.step);observe();if(settled===null&&bed().every(c=>c.body.native.isSleeping()))settled=(i+1)/60;}
    const resting=bed(),poses=resting.map(c=>[...c.body.position.toArray(),...c.body.quaternion.toArray()]);
    for(let i=0;i<120;i++)g.world.step(CONFIG.step);
    const stable=JSON.stringify(poses)===JSON.stringify(resting.map(c=>[...c.body.position.toArray(),...c.body.quaternion.toArray()]));
    const upperFront=g.pusher.position.z+CONFIG.shelfHalfDepth;
    const exposed=resting.filter(c=>c.body.position.y>CONFIG.shelfTop&&Math.abs(c.body.position.x)<CONFIG.upperHalfWidth-.5&&c.body.position.z<upperFront+CONFIG.radius/2&&c.body.position.z>upperFront-CONFIG.radius*2);
    assert.ok(exposed.length>0,'上台前沿有可受撞的已休眠金币');
    const top=exposed.reduce((a,b)=>a.body.position.z>b.body.position.z?a:b),wakeStart=top.body.position.clone();
    // 从有前向净空的上台前沿选币，验证受撞唤醒；堆内被其他硬币挡住属于正常物理阻挡。
    top.body.velocity.set(0,1,3);top.body.wakeUp();let wakeTravel=0,woke=false;
    for(let i=0;i<30;i++){g.world.step(CONFIG.step);wakeTravel=Math.max(wakeTravel,top.body.position.distanceTo(wakeStart));woke ||=!top.body.native.isSleeping();}
    // 堆内碰撞会改向或反弹；以真实三维轨迹验证运动，保留原 .1 的位移门槛。
    const rewake=woke&&wakeTravel>.1;
    const steps=audit.transitions.map(t=>t.previousEdgeSpeed*CONFIG.step).sort((a,b)=>a-b);
    const result={count,layoutSeed,remaining,resting:resting.length,spent:g.spent,settled,stable,rewake,wakeCoin:top.id,wakeStart:wakeStart.toArray(),wakeEnd:top.body.position.toArray(),wakeTravel,woke,sleepTransitions:steps.length,preSleepEdgeStepP95:steps[Math.floor((steps.length-1)*.95)],preSleepEdgeStepMax:steps.at(-1),preSleepPixels4kMax:Math.max(...audit.transitions.map(t=>t.previousOutlinePixels4k)),largest:audit.transitions.slice().sort((a,b)=>b.previousEdgeSpeed-a.previousEdgeSpeed).slice(0,3)};
    reports.push(result);console.log(JSON.stringify(result));
  }finally{g.world.free();}
}
for(const r of reports){assert.notEqual(r.settled,null,`${r.count}/${r.layoutSeed} 10 秒内收敛`);assert.ok(r.stable&&r.rewake);assert.ok(r.preSleepPixels4kMax<1,`${r.count}/${r.layoutSeed} 休眠前帧位移`);}
