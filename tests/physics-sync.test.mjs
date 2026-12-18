import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import {PhysicsWorld,initPhysics} from '../src/physics.js';
await initPhysics();

test('固定碰撞体缓存仍响应位移、碰撞组、形状和刚体类型变化',()=>{
  const world=new PhysicsWorld({x:0,y:-24,z:0});
  try{
    const body=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(1,1,1))});body.kind='floor';world.addBody(body);world.step(1/60);
    body.position.set(2,3,4);body.collisionFilterMask=0;world.step(1/60);
    assert.deepEqual(Object.fromEntries(['x','y','z'].map(k=>[k,body.native.getGlobalPose().p[k]])),{x:2,y:3,z:4});assert.equal(body.collider.getSimulationFilterData().word1,0);
    body.removeShape(body.shapes[0]);body.addShape(new CANNON.Sphere(.5));world.step(1/60);assert.equal(body.nativeShape.radius,.5);
    body.type=CANNON.Body.KINEMATIC;body.velocity.set(1,0,0);world.step(1/60);assert.ok(body.native.getGlobalPose().p.x>2);
    world.removeBody(body);assert.equal(world.bodies.length,0);assert.equal(world.byCollider.size,0);
  }finally{world.free();}
});


test('金币凸包碰撞体在导槽切换、隐藏载币、音效开关和回收时保持身份与过滤一致',()=>{
 const world=new PhysicsWorld({x:0,y:-24,z:0},{onImpact:()=>{}});
 try{
  const shape=new CANNON.Cylinder(.3,.3,.055,24),body=new CANNON.Body({mass:.045,shape});
  body.kind='coin';body.coin={seed:true};body.collisionFilterGroup=2;body.collisionFilterMask=0;
  world.addBody(body);
  const check=()=>{for(const collider of[body.collider,body.shelfCollider].filter(Boolean)){
   const filter=collider.getSimulationFilterData();
   assert.equal(filter.word0,body.collisionFilterGroup);assert.equal(filter.word1,body.collisionFilterMask);
   assert.ok([...world.byCollider.values()].includes(body));assert.ok(filter.word2);
  }};
  check();assert.ok(Math.abs(body.native.getMass()-.045)<1e-7);
  const inertia=body.native.getMassSpaceInertiaTensor();
  assert.ok(Math.abs(inertia.y-.045*.3*.3/2)<1e-8);
  assert.ok(Math.abs(inertia.x-.045*(3*.3*.3+.055*.055)/12)<1e-8);
  body.velocity.set(2,0,0);world.sync(body);check();assert.equal(world.impactEnabled,true);
  world.setImpactEnabled(false);check();assert.equal(world.impactEnabled,false);
  body.removeShape(shape);body.addShape(new CANNON.Box(new CANNON.Vec3(.3,.0275,.3)));world.sync(body);
  check();assert.equal(body.shelfCollider,null);assert.equal(world.byCollider.size,1);
  body.removeShape(body.shapes[0]);body.addShape(shape);world.sync(body);check();assert.ok(body.shelfCollider);assert.equal(world.byCollider.size,2);
  body.collisionFilterGroup=1;body.collisionFilterMask=0xffff;world.sync(body);check();
  world.setImpactEnabled(true);check();assert.equal(world.impactEnabled,true);
  world.removeBody(body);assert.equal(world.byCollider.size,0);assert.equal(world.byActor.size,0);
 }finally{world.free();}
});
