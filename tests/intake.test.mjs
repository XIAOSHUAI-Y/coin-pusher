import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,CONFIG,initPhysics} from '../src/game.js';
import {wingSection,lowerWidthAt} from '../src/deck.js';
await initPhysics();

test('灯柱脚及侧翼上的来币回到承币面，后导轨下的倾斜币自然滑出接币槽',()=>{
 const cases=[];
 for(const side of[-1,1])for(const z of[-2.25,-1.2,.1,1.6,2.6]){
  const p=wingSection(CONFIG,z);cases.push({position:[side*(p.inner+p.outer)/2,(p.y+p.outerY)/2+.20,z],wing:true});
 }
 for(const x of[-2.6,0,2.6])for(const tilt of[0,.7])cases.push({position:[x,1.48,-2.82],tilt,rear:true});
 for(const sample of cases){
  const g=new Game({seed:0,layoutSeed:42,rewards:false});
  try{
   const c=g.addCoin(...sample.position);
   if(sample.rear){c.body.quaternion.setFromEuler(sample.tilt,.2,.1);c.body.velocity.z=-1;}
   for(let i=0;i<900&&g.coins.includes(c);i++)g.step();
   const p=c.body.position;
   if(sample.rear||sample.position[2]<0)assert.ok(c.stages.has('upper'),JSON.stringify({sample,position:p.toArray()}));
   // 平币中心回到承币区即可形成真实支撑，币缘悬出台边仍是正常的待推局面。
   else assert.ok(c.outcome||p.y<.10&&Math.abs(p.x)<lowerWidthAt(CONFIG,p.z),'侧翼来币进入下台或侧槽');
   assert.ok(c.outcome||p.z> -2.35,'灯柱脚和后导轨下没有滞留');
  }finally{g.world.free();}
 }
});

test('落到按钮台内沿的金币沿金属过渡滑回台面或侧槽',()=>{
 for(const side of[-1,1])for(const x of[3.90,4.05,4.45])for(const z of[3.25,3.4,3.582381]){
  const g=new Game({seed:0,layoutSeed:42,rewards:false});
  try{
   const c=g.addCoin(side*x,.75,z);c.body.quaternion.setFromEuler(.2,0,side*.2);
   for(let i=0;i<900&&g.coins.includes(c);i++)g.step();
   const p=c.body.position;
   assert.ok(c.outcome||Math.abs(p.x)<3.85&&p.y<.10,JSON.stringify({side,x,z,position:p.toArray()}));
  }finally{g.world.free();}
 }
});

test('SPIN横移覆盖区内的倾斜币从门壳下方滑出接币槽',()=>{
 for(const side of[-1,1])for(const x of[2.75,3.05])for(const tilt of[.7,1.2])for(const time of[0,2.2]){
  const g=new Game({seed:0,layoutSeed:42,rewards:false});g.time=time;
  try{
   const c=g.addCoin(side*x,1.60,-2.8);c.body.quaternion.setFromEuler(tilt,.2,side*.1);c.body.velocity.z=-.5;
   for(let i=0;i<900&&g.coins.includes(c);i++)g.step();
   assert.ok(c.stages.has('upper')||c.outcome,JSON.stringify({side,x,tilt,time,position:c.body.position.toArray()}));
  }finally{g.world.free();}
 }
});


test('侧槽后封板接合区的来币回到承币面或下落，封口上沿不托币',()=>{
 for(const side of[-1,1])for(const x of[3.10,3.25,3.40])for(const z of[.20,.30,.40]){
  const g=new Game({seed:0,layoutSeed:42,rewards:false});
  try{
   const c=g.addCoin(side*x,1.50,z);
   for(let i=0;i<480&&g.coins.includes(c);i++)g.step();
   assert.ok(c.outcome||c.body.position.y<.90||Math.abs(c.body.position.x)<CONFIG.upperHalfWidth+.04,JSON.stringify({side,x,z,position:c.body.position.toArray()}));
  }finally{g.world.free();}
 }
});
