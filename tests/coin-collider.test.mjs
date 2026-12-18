import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,CONFIG,initPhysics} from '../src/game.js';
await initPhysics();

test('薄币高速落在硬币或钢板上保持实体支撑，偏心支撑自然倾倒',()=>{
 for(const support of[false,true]){
  const g=new Game({seed:0,rewards:false});
  try{
   if(support)g.addCoin(0,CONFIG.thickness/2,2,{seed:true});
   const c=g.addCoin(0,1,2);c.body.velocity.y=-30;
   for(let i=0;i<180;i++){
    g.world.step(CONFIG.step);assert.ok(c.body.position.y>0,'连续碰撞应阻止穿过钢板');
   }
   assert.ok(c.body.position.y>(support?CONFIG.thickness:0));
   assert.ok(c.body.native.isSleeping());
  }finally{g.world.free();}
 }
 const g=new Game({seed:0,rewards:false});
 try{
  // 币心在支撑币的外沿之外，仍有小块接触面积，应该自然倾斜，最终可由钢板和支撑币共同承重。
  g.addCoin(0,CONFIG.thickness/2,2,{seed:true});
  const c=g.addCoin(CONFIG.radius*1.5,CONFIG.thickness*1.5,2);
  const start=c.body.position.clone();
  for(let i=0;i<240;i++)g.world.step(CONFIG.step);
  assert.ok(c.body.position.y<start.y-.01);assert.ok(Math.abs(c.body.quaternion.z)>.03,'偏心币应倾斜后由底面和支撑币共同承重');assert.ok(c.body.native.isSleeping());
 }finally{g.world.free();}
});
