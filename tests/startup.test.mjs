import test from 'node:test';
import assert from 'node:assert/strict';
import {Vec3} from 'cannon-es';
import {Game,CONFIG,initPhysics} from '../src/game.js';
await initPhysics();

// 在实际侧墙三角形的 YZ 投影内求 X；洞口下方没有墙，侧落币应能正常通过。
function wallX(vertices,y,z){
  let lo=0,hi=vertices.length/6-1;
  if(z<vertices[2]||z>vertices[hi*6+2])return Infinity;
  while(hi-lo>1){const m=(lo+hi)>>1;if(z<=vertices[m*6+2])hi=m;else lo=m;}
  const a=lo*2;
  for(const ids of[[a,a+3,a+2],[a,a+1,a+3]]){
    const [p,q,r]=ids.map(i=>vertices.slice(i*3,i*3+3));
    const d=(q[1]-r[1])*(p[2]-r[2])+(r[2]-q[2])*(p[1]-r[1]);
    const u=((q[1]-r[1])*(z-r[2])+(r[2]-q[2])*(y-r[1]))/d;
    const v=((r[1]-p[1])*(z-r[2])+(p[2]-r[2])*(y-r[1]))/d,w=1-u-v;
    if(u>=-1e-7&&v>=-1e-7&&w>=-1e-7)return u*p[0]+v*q[0]+w*r[0];
  }
  return Infinity;
}

test('全新开局及前两个推台周期，左右侧口后端的显示币缘均在真实侧墙内',()=>{
  const local=new Vec3(),point=new Vec3();
  for(const layoutSeed of[42,73,2026,811]){
    const g=new Game({layoutSeed,rewards:false});
    try{
      assert.equal(g.coins.length,CONFIG.seedCoins);
      const wall=g.world.bodies.find(b=>b.kind==='wingReturn'&&b.shapes[0].vertices[0]>0).shapes[0].vertices;
      for(let frame=0;frame<=576;frame++){
        for(const c of g.coins){
          const p=c.body.position;
          if(p.z<-.9||p.z>.65||Math.abs(p.x)+CONFIG.radius<3.145)continue;
          for(const y of[-CONFIG.thickness/2,CONFIG.thickness/2])for(let i=0;i<40;i++){
            const angle=i*Math.PI/20;
            local.set(CONFIG.radius*Math.cos(angle),y,CONFIG.radius*Math.sin(angle));
            c.body.quaternion.vmult(local,point);point.vadd(p,point);
            const penetration=Math.sign(p.x)*point.x-wallX(wall,point.y,point.z);
            assert.ok(penetration<.0003,`布局 ${layoutSeed} 帧 ${frame} 币 ${c.id} 穿入侧墙 ${penetration}`);
          }
        }
        g.step();
      }
    }finally{g.world.free();}
  }
});

test('双高堆首帧已有支撑，开局首两秒保持高度且开局账本干净',()=>{
  for(const layoutSeed of[42,2026])for(const contactProfile of[false,true]){
    const impacts=[],g=new Game({layoutSeed,contactProfile,onImpact:e=>impacts.push(e)});
    try{
      assert.equal(g.time,0);assert.equal(g.balance,50);assert.equal(g.coins.length,CONFIG.seedCoins);
      assert.equal(g.won,0);assert.equal(g.lost,0);assert.deepEqual(g.events.map(e=>e.type),['reset']);assert.equal(impacts.length,0);
      const towers=[-1,1].map(side=>g.coins.filter(c=>c.body.position.x*side>1&&c.body.position.z>2&&c.body.position.y>.85));
      assert.ok(towers.every(a=>a.length>=5));
      const starts=towers.map(a=>Math.max(...a.map(c=>c.body.position.y)));
      for(let step=0;step<120;step++){
        g.step();
        towers.forEach((a,i)=>assert.ok(Math.abs(Math.max(...a.map(c=>c.body.position.y))-starts[i])<CONFIG.thickness*.5,`初始高堆在 ${step} 步跳变`));
      }
      const top=towers[0].reduce((a,b)=>a.body.position.y>b.body.position.y?a:b),x=top.body.position.x;
      // 沿外侧净空施力，避免把相邻高柱的正常阻挡误判为刚体锁死。
      top.body.velocity.set(top.body.position.x<0?-3:3,1,0);top.body.wakeUp();for(let i=0;i<30;i++)g.step();
      assert.ok(Math.abs(top.body.position.x-x)>.1,'高堆硬币继续作为动态刚体响应外力');
      g.reset();assert.equal(g.time,0);assert.equal(g.coins.length,CONFIG.seedCoins);assert.equal(g.balance,50);
    }finally{g.world.free();}
  }
});

test('布局种子复现位置与厚薄，普通重新开局采用新随机种子', async()=>{
  const {mock}=await import('node:test');
  let randomValue=.123;const random=mock.method(Math,'random',()=>randomValue);
  const a=new Game({layoutSeed:42}),b=new Game({layoutSeed:42}),c=new Game({layoutSeed:73}),normal=new Game();
  const poses=g=>g.coins.map(c=>[...c.body.position.toArray(),...c.body.quaternion.toArray()]);
  try{
    assert.deepEqual(poses(a),poses(b));assert.notDeepEqual(poses(a),poses(c));
    const before=poses(normal),seed=normal.activeLayoutSeed;randomValue=.789;normal.reset();
    assert.notEqual(normal.activeLayoutSeed,seed);assert.notDeepEqual(poses(normal),before);
    assert.equal(normal.coins.length,CONFIG.seedCoins);assert.equal(normal.balance,50);
  }finally{random.mock.restore();for(const g of[a,b,c,normal])g.world.free();}
});
