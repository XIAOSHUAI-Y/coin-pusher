import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,CONFIG,initPhysics,spinPosition} from '../src/game.js';
await initPhysics();

test('SPIN横移全程只有两根实体门柱，净口持续开放且容纳完整币径',()=>{
 const g=new Game({seed:0,layoutSeed:42,rewards:false}),width=CONFIG.gateHalfWidth*2;
 try{
  assert.ok(width>CONFIG.radius*2);
  for(let i=0;i<400;i++){
   g.step();if(i%30)continue;
   const posts=g.world.bodies.filter(b=>b.kind==='gate').sort((a,b)=>a.position.x-b.position.x);
   assert.equal(posts.length,2);
   const opening=posts[1].position.x-posts[1].shapes[0].halfExtents.x-posts[0].position.x-posts[0].shapes[0].halfExtents.x;
   assert.ok(Math.abs(opening-width)<1e-5,'实体门柱与固定可见净口保持一致');
  }
 }finally{g.world.free();}
});

// 从门口上方释放真实刚体：允许门柱碰撞改变路线，测试全程不直接调用 crossSpin。
function fall({phase=0,offset=.25,vx=0,source='normal'}={}){
 const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});g.gatePhase=phase;let k=0;g.random=()=>[.2,.55,.85,.4,.7][k++%5];
 const c=g.addCoin(spinPosition(0,phase)+offset,CONFIG.gateY+.7,CONFIG.boardZ,{vertical:true,source});c.body.velocity.set(vx,-3.6,0);
 let contacts=0;c.body.addEventListener('collide',e=>{if(e.body.kind==='gate')contacts++;});
 for(let i=0;i<300;i++)g.step();
 const hits=events.filter(e=>e.type==='spin'&&e.id===c.id),prizes=events.filter(e=>e.type==='prize'&&e.coinId===c.id);
 const result={contacts,hits:hits.length,prizes:prizes.length};g.world.free();return result;
}
test('贴门柱滑入开口的真实落币全部记账，普通币和奖励币使用同一入口',()=>{
 for(const input of [{},{phase:Math.PI,offset:-.25},{phase:Math.PI/2,offset:.45,vx:-5},{source:'wheel'}]){
  const result=fall(input);assert.ok(result.contacts>0,'复现路径必须真实碰到门柱');
  assert.equal(result.hits,1,JSON.stringify(input));assert.equal(result.prizes,1,JSON.stringify(input));
 }
});
test('门框外侧经过的真实落币保持未命中',()=>{
 for(const input of [{offset:-1},{phase:Math.PI,offset:1}]){
  const result=fall(input);assert.equal(result.hits,0);assert.equal(result.prizes,0);
 }
});

test('真实落币：命中后进入奖励，期间穿过中奖孔的币不计中奖',()=>{
 const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});g.gatePhase=0;
 const spawn=()=>{const c=g.addCoin(spinPosition(g.time,g.gatePhase),CONFIG.gateY+.7,CONFIG.boardZ,{vertical:true});c.body.velocity.set(3.2*Math.PI*2/6.2*Math.cos(g.time*Math.PI*2/6.2),-3.6,0);return c;};
 const first=spawn();
 for(let frame=0;frame<120&&!events.some(e=>e.type==='spin');frame++)g.step();
 assert.equal(g.stats.spinsAccepted,1);assert.equal(first.spinChecked,true);
 const second=spawn();
 for(let frame=0;frame<120;frame++)g.step();
 assert.equal(second.spinChecked,true,'奖励期间过孔的币被忽略并标记');
 assert.equal(g.stats.spinsAccepted,1,'奖励期间不产生新中奖');
 assert.deepEqual(events.filter(e=>e.type==='spin').map(e=>e.id),[first.id]);
 g.world.free();
});
test('高速整步越过入口仍计一次，上行或从门框前方经过保持无奖',()=>{
 for(const [vy,z,expected] of [[-80,CONFIG.boardZ,1],[80,CONFIG.boardZ,0],[-80,CONFIG.boardZ+.5,0]]){
  const g=new Game({seed:0,layoutSeed:42});g.gatePhase=0;
  const c=g.addCoin(0,CONFIG.gateY+(vy<0?.5:-.1),z,{vertical:true});c.body.velocity.set(0,vy,0);
  g.step();assert.equal(g.stats.spinsAccepted,expected,`vy=${vy},z=${z}`);g.world.free();
 }
});
