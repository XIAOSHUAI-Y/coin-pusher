import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,initPhysics,CONFIG} from '../src/game.js';
import {ContactMixer,normalImpact} from '../src/contact.js';
import {experienceOptions,bedZ} from '../src/experience.js';
await initPhysics();
const run=(g,seconds)=>{for(let i=0;i<seconds*60;i++)g.step();};

test('预置币落钢板、币碰币都会产生真实接触声音，静止后安静',()=>{
  const events=[],g=new Game({seed:0,rewards:false,onImpact:e=>events.push(e)});
  try{
    g.addCoin(0,.028,1,{seed:true});g.addCoin(.06,1,1,{seed:true});
    g.addCoin(2,1,1,{seed:true});run(g,2);
    assert.ok(events.some(e=>e.surface==='coin'),JSON.stringify(events));assert.ok(events.some(e=>e.surface==='lower'));
    assert.ok(events.every(e=>e.impactSpeed>=.45&&Number.isFinite(e.pan)));
    const count=events.length;run(g,2);assert.equal(events.length,count);
    g.world.setImpactEnabled(false);g.addCoin(-2,1,1,{seed:true});run(g,1);assert.equal(events.length,count);
    g.world.setImpactEnabled(true);g.addCoin(-1,1,1,{seed:true});run(g,1);assert.ok(events.length>count);
  }finally{g.world.free();}
});

test('接触声音观察保持密集币堆逐步姿态、账本与业务事件完全相同',()=>{
  let contacts=0;const before=new Game({layoutSeed:42}),after=new Game({layoutSeed:42,onImpact:()=>contacts++});
  const pose=g=>g.coins.map(c=>[c.id,c.body.position.toArray(),c.body.quaternion.toArray(),c.body.velocity.toArray(),c.body.angularVelocity.toArray()]);
  try{
    for(let i=0;i<900;i++){
      for(const g of[before,after]){if(i%30===0&&i<600)g.drop();g.step();}
      assert.deepEqual(pose(after),pose(before));assert.deepEqual(after.events,before.events);
    }
    assert.ok(contacts>10);assert.deepEqual(after.snapshot(),before.snapshot());
  }finally{before.world.free();after.world.free();}
});

test('碰撞音量看法向接近速度与转动，平滑侧移不会误触发',()=>{
  const still=[0,0,0,0,0,0,0,0,0],p={x:1,y:0,z:0},n={x:0,y:1,z:0};
  assert.equal(normalImpact([5,0,0,0,0,0,0,0,0],still,p,n),0);
  assert.equal(normalImpact([0,-3,0,0,0,0,0,0,0],still,p,n),3);
  assert.equal(normalImpact([0,0,0,0,0,2,0,0,0],still,p,n),2);
});

test('密集碰撞按材质保留最强声并限频，独立落台声音保留',()=>{
  const m=new ContactMixer(),out=[];
  for(let i=0;i<100;i++)m.offer({surface:'coin',impactSpeed:i/20});m.offer({surface:'lower',impactSpeed:5});
  m.flush(1,e=>out.push(e));assert.equal(out.length,2);assert.equal(out[0].impactSpeed,4.95);
  m.offer({surface:'coin',impactSpeed:5});m.flush(1.01,e=>out.push(e));assert.equal(out.length,2);
  assert.equal(m.pending.size,0);m.clear();assert.equal(m.last.size,0);
});

test('对照入口只接受有限方案，原台面数值逐位保持，实验深度按锚点增加20%',()=>{
  assert.equal(experienceOptions('?compare=unknown').mode,'improved');
  assert.equal(experienceOptions('?compare=classic').contacts,false);
  assert.equal(experienceOptions('?compare=physics').physics,true);
  assert.equal(experienceOptions('?compare=deep').depth,1.2);
  assert.equal(bedZ(.85,1),.85);assert.equal(bedZ(-2.85,1),-2.85);
  assert.ok(Math.abs((bedZ(3.5,1.2)-bedZ(.65,1.2))/(3.5-.65)-1.2)<1e-12);
  assert.equal(CONFIG.seedCoins,456);
});
