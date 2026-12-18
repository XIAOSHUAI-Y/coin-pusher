import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import {PhysicsWorld,initPhysics} from '../src/physics.js';
await initPhysics();

// 连续投币第 945 帧的真实失败姿态：币已近乎竖直、落在下台，台沿继续向玩家移动。
const original={p:[-1.1434465646743774,.2911963164806366,.10911239683628082],q:[.7195398807525635,-.032842010259628296,-.056877877563238144,.6913384199142456],v:[-.2154942899942398,-.032003093510866165,-.4026658535003662],w:[-2.045452117919922,-4.210635185241699,.5094190835952759]};
const hull=new CANNON.Cylinder(.29,.29,.055,24),axis=new CANNON.Vec3();
function fixture(x,speed=0.94,embedded=false){
 const world=new PhysicsWorld({x:0,y:-24,z:0});
 const floor=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(5,.1,6)),position:new CANNON.Vec3(0,-.1,0)});floor.kind='floor';world.addBody(floor);
 const upper=new CANNON.Body({mass:0,type:CANNON.Body.KINEMATIC,shape:new CANNON.Box(new CANNON.Vec3(3.1,.5,2.05)),position:new CANNON.Vec3(0,.15,-1.9837236445595194)});upper.kind='upper';upper.velocity.z=speed;world.addBody(upper);
 const coin=new CANNON.Body({mass:.045,shape:new CANNON.Cylinder(.29,.29,.055,24),linearDamping:.015,angularDamping:1.2});coin.kind='coin';coin.coin={seed:true};coin.position.set(...original.p);coin.position.x=x;coin.quaternion.set(...original.q);coin.velocity.set(...original.v);coin.angularVelocity.set(...original.w);if(embedded)coin.position.z-=.04;world.addBody(coin);
 return{world,upper,coin};
}
function penetration({upper,coin}){const box=upper.shapes[0].convexPolyhedronRepresentation;return hull.findSeparatingAxis(box,coin.position,coin.quaternion,upper.position,upper.quaternion,axis)?hull.testSepAxis(axis,box,coin.position,coin.quaternion,upper.position,upper.quaternion):0;}

test('倾落薄币在二层前沿左中右及往返方向均保持实体接触，原生姿态与显示状态一致',()=>{
 for(const x of[-2.4,0,2.4])for(const speed of[.94,-.94]){
  const f=fixture(x,speed);try{
   for(let frame=0;frame<60;frame++){
    f.world.step(1/60);assert.ok(penetration(f)<.0012,`${x}/${speed}/${frame} 台沿穿入 ${penetration(f)}`);
    const pose=f.coin.native.getGlobalPose();for(const k of['x','y','z'])assert.ok(Math.abs(pose.p[k]-f.coin.position[k])<1e-6);
    assert.ok(f.coin.velocity.length()<10&&f.coin.angularVelocity.length()<50,'接触冲量保持有限');
   }
   assert.equal(f.world.bodies.length,3);assert.ok(f.coin.position.y<.65,'金币在下台继续自然运动');
  }finally{f.world.free();}
 }
});

test('已有穿入姿态按最小分离接触恢复，碰撞过滤仍控制台沿相互作用',()=>{
 const f=fixture(0,0,true);try{
  assert.ok(penetration(f)>.015);f.world.step(1/60);assert.ok(penetration(f)<.0012);
  f.coin.collisionFilterMask=0;f.coin.position.set(0,.3,.04);f.coin.quaternion.set(...original.q);f.coin.velocity.setZero();f.coin.angularVelocity.setZero();f.world.step(1/60);
  assert.ok(penetration(f)>.01,'关闭碰撞的载币不会被接触约束拉回');
 }finally{f.world.free();}
});

// 布局 42 的第 781、743、664 帧。重放 PhysX 求解前后姿态，独立检验移动推台的接触处理。
const shelfImpacts = [
  { name: '台面内部', front: 0.11264380769912097, nextFront: 0.09732227193626564,
    p: [-0.81389564, 0.70609212, -1.8676573], q: [0.5013175, -0.03645273, 0.86426532, 0.01993679],
    v: [0.81283545, -3.2035532, 2.29106665], afterP: [-0.80035156, 0.64924073, -1.82948267], afterQ: [0.51972395, -0.08771299, 0.84559399, -0.08464231] },
  { name: '侧边', front: 0.568082854054125, nextFront: 0.5606268978878539,
    p: [-2.8554821, 0.71492463, -1.78515208], q: [-0.64912605, -0.01215767, -0.75790817, -0.0637411],
    v: [0.0127621, -2.89627647, 1.76048398], afterP: [-2.85539246, 0.6664753, -1.7568599], afterQ: [-0.6522305, 0.05308153, -0.7557568, 0.02468478] },
  { name: '前沿币边', front: 0.15804361234490738, nextFront: 0.17296460391122626,
    p: [-0.49281856, 0.02749888, 0.44559222], q: [-0.75119871, -6.2e-06, 0.66007608, 1.102e-05],
    v: [-0.25243691, -0.00312453, 0.85155362], afterP: [-0.49337098, 0.02752667, 0.46038094], afterQ: [-0.75075656, 1.094e-05, 0.66057903, 0.00010411] }
];

test('同局真实姿态：二层表面、侧边和正面均挡住完整显示币轮廓', () => {
  const rim = new CANNON.Cylinder(.29, .29, .055, 40);
  for (const hit of shelfImpacts) {
    const f = fixture(0);
    try {
      const {world, upper, coin} = f;
      upper.position.z = hit.front - upper.shapes[0].halfExtents.z;
      upper.velocity.z = (hit.nextFront - hit.front) * 60;
      coin.position.set(...hit.p);
      coin.quaternion.set(...hit.q);
      coin.velocity.set(...hit.v);
      world.shelfContact.capture(1/60);
      upper.position.z = hit.nextFront - upper.shapes[0].halfExtents.z;
      coin.position.set(...hit.afterP);
      coin.quaternion.set(...hit.afterQ);
      const box = upper.shapes[0].convexPolyhedronRepresentation;
      const overlap = () => rim.findSeparatingAxis(box, coin.position, coin.quaternion, upper.position, upper.quaternion, axis)
        ? rim.testSepAxis(axis, box, coin.position, coin.quaternion, upper.position, upper.quaternion) : 0;
      assert.ok(overlap() > .002, hit.name+' 复现原始穿入');
      world.shelfContact.resolve();
      assert.ok(overlap() < .00025, hit.name+' 修正后轮廓穿入 '+overlap());
    } finally {
      f.world.free();
    }
  }
});

test('金币从左右越过二层侧立面时，在侧壁接触处停住', () => {
  for (const side of [-1, 1]) {
    const {world, upper, coin} = fixture(0, 0);
    try {
      const sideX = upper.shapes[0].halfExtents.x;
      coin.quaternion.set(0, 0, 0, 1);
      coin.position.set(side*(sideX+.31), .30, upper.position.z);
      coin.velocity.set(-side*4, 0, 0);
      world.shelfContact.capture(1/60);
      coin.position.x = side*(sideX+.25);
      world.shelfContact.resolve();
      const gap = side*coin.position.x - sideX - .29;
      assert.ok(gap >= -.00025 && gap < .00025, '侧壁间距 '+gap);
    } finally {
      world.free();
    }
  }
});
