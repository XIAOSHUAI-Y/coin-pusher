import {COIN_RIM_SEGMENTS} from './coin-collider.js';
import PhysX from 'physx-js-webidl';
import * as CANNON from 'cannon-es';
import {contactSurface, normalImpact} from './contact.js';
import {ShelfContact} from './shelf-contact.js';
import {assetURL,PHYSICS_ASSET} from './asset-paths.js';
let P, shared, ready;

/** 浏览器和测试使用同一个 WASM；测试只注入加载器，不替换求解器。 */
export function initPhysics({factory=PhysX,wasmBinary}={}) {
  if(!ready)ready=factory({wasmBinary,locateFile:()=>new URL(assetURL(PHYSICS_ASSET),globalThis.location?.href??'http://localhost/').href}).then(api=>{
    P=api;const allocator=new P.PxDefaultAllocator(),errors=new P.PxDefaultErrorCallback();
    const foundation=P.CreateFoundation(P.PHYSICS_VERSION,allocator,errors),scale=new P.PxTolerancesScale();
    const physics=P.CreatePhysics(P.PHYSICS_VERSION,foundation,scale),dispatcher=P.DefaultCpuDispatcherCreate(0);
    shared={allocator,errors,foundation,scale,physics,dispatcher,meshes:new Map(),materials:new Map()};
  });
  return ready;
}
// 每个原生形状的额外配对规则独立于业务碰撞组；同一对刚体只产生一套接触。
const SHELF=1, COIN=2, SHELF_RIM=3;
const changed=(v,a)=>!a||v.x!==a[0]||v.y!==a[1]||v.z!==a[2];
const copy=(a,v)=>{a[0]=v.x;a[1]=v.y;a[2]=v.z;};
const pointer=x=>P.getPointer(x);

/** 保留原来的金币记录和 ID，PhysX 独立管理求解；事件在读回姿态后派发，保证计分看到接触后的坐标。 */
export class PhysicsWorld {
  constructor(gravity,{onImpact=null,contactProfile=false,solverIterations=24,sleepThreshold=.0025}={}) {
    if(!shared)throw Error('物理引擎尚未初始化');
    this.onImpact=onImpact;this.impactEnabled=!!onImpact;this.contactProfile=contactProfile;
    // 高堆需要充分传播支撑约束；较低的原生休眠动能阈值让局部运动先自然耗散，
    // 新槽沿以4K币缘单帧位移校验，将原阈值 .005 降到 .0025，
    // 让倾落币进一步减速后再自然休眠；休眠仍采用原生判定。
    this.solverIterations=solverIterations;this.sleepThreshold=sleepThreshold;this.bodies=[];this.dynamicCoins=new Set();this.upperBody=null;this.byActor=new Map();this.byCollider=new Map();this.contacts=[];this.dt=1/60;
    this.vec=new P.PxVec3(0,0,0);this.quat=new P.PxQuat(0,0,0,1);this.pose=new P.PxTransform(P.PxIDENTITYEnum.PxIdentity);
    this.shapeFlags=new P.PxShapeFlags(P.PxShapeFlagEnum.eSIMULATION_SHAPE|P.PxShapeFlagEnum.eSCENE_QUERY_SHAPE);
    this.filter=new P.PxFilterData(1,0xffff,0,0);this.points=new P.PxArray_PxContactPairPoint(16);
    this.callback=new P.PxSimulationEventCallbackImpl();
    for(const name of ['onConstraintBreak','onWake','onSleep','onTrigger'])this.callback[name]=()=>{};
    this.callback.onContact=(header,pairs,count)=>this.captureContacts(header,pairs,count);
    const desc=new P.PxSceneDesc(shared.scale);desc.gravity=this.setVec(gravity);desc.cpuDispatcher=shared.dispatcher;
    // 显式双向过滤：导槽球体与玻璃、隐藏载币必须由双方 mask 同时允许。
    this.shader=new P.PassThroughFilterShaderImpl();
    this.shader.filterShader=(a,g0,m0,f0,w0,b,g1,m1,f1,w1)=>{
      this.shader.outputPairFlags=P.PxPairFlagEnum.eCONTACT_DEFAULT|f0|f1;
      if(w0===SHELF_RIM&&w1!==SHELF || w1===SHELF_RIM&&w0!==SHELF ||
         w0===COIN&&w1===SHELF || w1===COIN&&w0===SHELF)return P.PxFilterFlagEnum.eSUPPRESS;
      return (g0&m1)&&(g1&m0)?P.PxFilterFlagEnum.eDEFAULT:P.PxFilterFlagEnum.eSUPPRESS;
    };
    P.setupPassThroughFilterShader(desc,this.shader);desc.simulationEventCallback=this.callback;desc.solverType=P.PxSolverTypeEnum.eTGS;
    desc.flags.raise(P.PxSceneFlagEnum.eENABLE_CCD);desc.flags.raise(P.PxSceneFlagEnum.eENABLE_PCM);
    this.native=shared.physics.createScene(desc);P.destroy(desc);this.shelfContact=new ShelfContact(P,this);
  }
  setVec(v){this.vec.x=v.x;this.vec.y=v.y;this.vec.z=v.z;return this.vec;}
  setPose(p,q){this.pose.p=this.setVec(p);this.quat.x=q.x;this.quat.y=q.y;this.quat.z=q.z;this.quat.w=q.w;this.pose.q=this.quat;return this.pose;}
  material(kind){
    const profile=this.contactProfile?({coin:[.32,.05],floor:[.24,.07],upper:[.28,.07],collection:[.24,.09]}[kind]):null;
    // 钢质内壁与回收坡共用低摩擦；侧壁使用普通台面的摩擦会把倾斜币夹停在口沿。
    const [friction,restitution]=profile??[['peg','ramp','drain','wingReturn','sideCover','rearHousing'].includes(kind)?.04:.32,kind==='peg'?.14:.015],key=`${friction}/${restitution}`;
    if(!shared.materials.has(key))shared.materials.set(key,shared.physics.createMaterial(friction,friction,restitution));
    return shared.materials.get(key);
  }
  geometry(shape, rimSegments = 24){
    if(shape instanceof CANNON.Box)return new P.PxBoxGeometry(shape.halfExtents.x,shape.halfExtents.y,shape.halfExtents.z);
    if(shape instanceof CANNON.Sphere)return new P.PxSphereGeometry(shape.radius);
    let key,vertices,indices;
    if(shape instanceof CANNON.Cylinder){
      key=`coin/${shape.radiusTop}/${shape.height}/${rimSegments}`;vertices=[];
      for(const y of[-shape.height/2,shape.height/2])for(let i=0;i<rimSegments;i++){
        const angle=i*2*Math.PI/rimSegments;
        vertices.push(shape.radiusTop*Math.cos(angle),y,shape.radiusTop*Math.sin(angle));
      }
    }else if(shape instanceof CANNON.Trimesh){vertices=shape.vertices;indices=shape.indices;key=`mesh/${Array.from(vertices)}/${Array.from(indices)}`;}
    else throw Error('未支持的物理碰撞形状');
    if(!shared.meshes.has(key)){
      const vs=new P.PxArray_PxVec3(),cooking=new P.PxCookingParams(shared.scale);
      for(let i=0;i<vertices.length;i+=3)vs.pushBack(this.setVec({x:vertices[i],y:vertices[i+1],z:vertices[i+2]}));
      const desc=indices?new P.PxTriangleMeshDesc():new P.PxConvexMeshDesc();desc.points.count=vs.size();desc.points.stride=12;desc.points.data=vs.begin();
      let mesh;
      if(indices){const ids=new P.PxArray_PxU32();for(const i of indices)ids.pushBack(i);desc.triangles.count=ids.size()/3;desc.triangles.stride=12;desc.triangles.data=ids.begin();mesh=P.CreateTriangleMesh(cooking,desc);P.destroy(ids);}
      else{const flags=new P.PxConvexFlags(P.PxConvexFlagEnum.eCOMPUTE_CONVEX);desc.flags=flags;mesh=P.CreateConvexMesh(cooking,desc);P.destroy(flags);}
      shared.meshes.set(key,mesh);P.destroy(desc);P.destroy(cooking);P.destroy(vs);
    }
    return indices?new P.PxTriangleMeshGeometry(shared.meshes.get(key)):new P.PxConvexMeshGeometry(shared.meshes.get(key));
  }
  attachCollider(b,geometry){
    const collider=shared.physics.createShape(geometry,this.material(b.kind),true,this.shapeFlags);
    collider.setContactOffset(.002);collider.setRestOffset(0);
    b.native.attachShape(collider);collider.release();this.byCollider.set(pointer(collider),b);
    return collider;
  }
  forgetColliders(b){
    if(b.collider)this.byCollider.delete(pointer(b.collider));
    if(b.shelfCollider)this.byCollider.delete(pointer(b.shelfCollider));
  }
  createActor(b){
    b.native=b.type===CANNON.Body.STATIC?shared.physics.createRigidStatic(this.setPose(b.position,b.quaternion)):shared.physics.createRigidDynamic(this.setPose(b.position,b.quaternion));
    b.kinematicTarget=null;b.ccdEnabled=undefined;b.nativeStatic=b.type===CANNON.Body.STATIC;b.physicsState=null;b.nativeShape=null;b.shelfCollider=null;b.collider=null;b.core=null;
    if(!b.nativeStatic){b.native.setRigidBodyFlag(P.PxRigidBodyFlagEnum.eKINEMATIC,b.type===CANNON.Body.KINEMATIC);b.native.setSolverIterationCounts(this.solverIterations,4);b.native.setSleepThreshold(b.allowSleep?this.sleepThreshold:0);b.native.setLinearDamping(b.linearDamping);b.native.setAngularDamping(b.angularDamping);}
    // 限制接触穿透修正引入的额外速度，防止薄币在高堆中被位置偏差突然弹开。
    // 真实碰撞冲量、重力速度与角速度仍由原生求解器处理。
    if(b.mass>0)b.native.setMaxDepenetrationVelocity(4);
    this.byActor.set(pointer(b.native),b);this.native.addActor(b.native);
  }
  addBody(b){this.createActor(b);this.bodies.push(b);this.sync(b);b.updateAABB();}
  sync(b){
    // 类型切换很少发生；集合始终保持 bodies 的原遍历顺序，接触求解次序保持一致。
    const dynamicCoin=!!b.coin&&b.type===CANNON.Body.DYNAMIC;
    if(dynamicCoin!==this.dynamicCoins.has(b)){
      if(!dynamicCoin)this.dynamicCoins.delete(b);
      else if(this.bodies[this.bodies.length-1]===b)this.dynamicCoins.add(b);
      else this.dynamicCoins=new Set(this.bodies.filter(body=>body.coin&&body.type===CANNON.Body.DYNAMIC));
    }
    if(b.kind==='upper'&&b.type===CANNON.Body.KINEMATIC)this.upperBody=b;
    else if(this.upperBody===b)this.upperBody=null;
    let old=b.physicsState;
    // 非运动学体的原生结果已在上一轮读回。状态全同则保持原生状态，省去重复同步和缓存拷贝。
    if(old&&b.type!==CANNON.Body.KINEMATIC&&old.type===b.type&&b.nativeShape===b.shapes[0]&&old.group===b.collisionFilterGroup&&old.mask===b.collisionFilterMask&&old.sleep===b.sleepState&&
      !changed(b.position,old.p)&&!changed(b.quaternion,old.q)&&b.quaternion.w===old.q[3]&&!changed(b.velocity,old.v)&&!changed(b.angularVelocity,old.w)&&!changed(b.linearFactor,old.linear)&&!changed(b.angularFactor,old.angular)&&
      (b.nativeStatic||b.ccdEnabled===!!(b.coin?.vertical||b.position.y>1.2||Math.abs(b.velocity.y)>1.4)))return false;
    if(b.nativeStatic!==(b.type===CANNON.Body.STATIC)){
      this.byActor.delete(pointer(b.native));this.forgetColliders(b);b.native.release();this.createActor(b);old=null;
    }
    const r=b.native,kinematic=b.type===CANNON.Body.KINEMATIC,shapeChanged=b.nativeShape!==b.shapes[0];
    if(!b.nativeStatic&&old&&old.type!==b.type){r.setRigidBodyFlag(P.PxRigidBodyFlagEnum.eKINEMATIC,kinematic);b.kinematicTarget=null;b.ccdEnabled=undefined;}
    if(shapeChanged){
      this.forgetColliders(b);
      if(b.collider)r.detachShape(b.collider);
      if(b.shelfCollider){r.detachShape(b.shelfCollider);b.shelfCollider=null;}
      const shape=b.shapes[0],geometry=this.geometry(shape);
      b.collider=this.attachCollider(b,geometry);b.nativeShape=shape;
      // 推台的原生接触和连续检测共用高精度凸包，币堆、侧翼继续用原碰撞体。
      if(b.coin&&shape instanceof CANNON.Cylinder){
        const rim=this.geometry(shape,COIN_RIM_SEGMENTS);
        b.shelfCollider=this.attachCollider(b,rim);this.shelfContact.shape(b,rim);P.destroy(rim);
      }else this.shelfContact.shape(b,geometry);
      P.destroy(geometry);
      if(!b.nativeStatic&&b.mass>0){
        r.setMass(b.mass);const s=b.shapes[0];
        // 显示圆币与凸包共用真实圆柱惯量，导槽球体切换后恢复完整质量。
        if(s instanceof CANNON.Cylinder){const x=b.mass*(3*s.radiusTop*s.radiusTop+s.height*s.height)/12;r.setMassSpaceInertiaTensor(this.setVec({x,y:b.mass*s.radiusTop*s.radiusTop/2,z:x}));}
        else if(s instanceof CANNON.Sphere){const v=2*b.mass*s.radius*s.radius/5;r.setMassSpaceInertiaTensor(this.setVec({x:v,y:v,z:v}));}
        else if(s instanceof CANNON.Box){const {x,y,z}=s.halfExtents;r.setMassSpaceInertiaTensor(this.setVec({x:b.mass*(y*y+z*z)/3,y:b.mass*(x*x+z*z)/3,z:b.mass*(x*x+y*y)/3}));}
      }
    }
    if(shapeChanged||!old||old.type!==b.type||old.group!==b.collisionFilterGroup||old.mask!==b.collisionFilterMask){
      this.filter.word0=b.collisionFilterGroup&0xffff;this.filter.word1=b.collisionFilterMask&0xffff;
      // 保持报告标记固定，声音开关只改变观察，避免 resetFiltering 扰动已经稳定的接触缓存。
      this.filter.word2=P.PxPairFlagEnum.eDETECT_CCD_CONTACT|P.PxPairFlagEnum.eNOTIFY_TOUCH_FOUND|P.PxPairFlagEnum.eNOTIFY_CONTACT_POINTS;
      this.filter.word3=b.kind==='upper'&&kinematic?SHELF:b.shelfCollider?COIN:0;
      b.collider.setSimulationFilterData(this.filter);
      if(b.shelfCollider){this.filter.word3=SHELF_RIM;b.shelfCollider.setSimulationFilterData(this.filter);}
      if(old&&!shapeChanged)this.native.resetFiltering(r);
    }
    if(kinematic){
      // 缓存按引擎 float32 精度比较，防止不可表达的微小目标差持续唤醒接触岛。
      const target={x:Math.fround(b.position.x+b.velocity.x*this.dt),y:Math.fround(b.position.y+b.velocity.y*this.dt),z:Math.fround(b.position.z+b.velocity.z*this.dt)};
      const previous=b.kinematicTarget;
      // 相同目标也会唤醒运动学刚体及相邻币床；静止推板必须停止提交目标，让接触岛自然收敛。
      if(changed(target,previous?.p)||changed(b.quaternion,previous?.q)||b.quaternion.w!==previous?.q[3]){
        r.setKinematicTarget(this.setPose(target,b.quaternion));const cache=previous??(b.kinematicTarget={p:[],q:[]});copy(cache.p,target);copy(cache.q,b.quaternion);cache.q[3]=b.quaternion.w;
      }
    }else{
      if(changed(b.position,old?.p)||changed(b.quaternion,old?.q)||b.quaternion.w!==old?.q[3])r.setGlobalPose(this.setPose(b.position,b.quaternion),true);
      if(!b.nativeStatic){
        if(changed(b.velocity,old?.v))r.setLinearVelocity(this.setVec(b.velocity),true);
        if(changed(b.angularVelocity,old?.w))r.setAngularVelocity(this.setVec(b.angularVelocity),true);
        if(old&&old.sleep!==b.sleepState){if(b.sleepState===CANNON.Body.SLEEPING)r.putToSleep();else r.wakeUp();}
      }
    }
    if(!b.nativeStatic){
      if(!old||changed(b.linearFactor,old.linear)||changed(b.angularFactor,old.angular)){
        const f=P.PxRigidDynamicLockFlagEnum;let locks=0;
        for(const [v,prefix]of[[b.linearFactor,'LINEAR'],[b.angularFactor,'ANGULAR']])for(const axis of['x','y','z'])if(!v[axis])locks|=f[`eLOCK_${prefix}_${axis.toUpperCase()}`];
        const flags=new P.PxRigidDynamicLockFlags(locks);r.setRigidDynamicLockFlags(flags);P.destroy(flags);
      }
      const ccd=!kinematic&&(b.coin?.vertical||b.position.y>1.2||Math.abs(b.velocity.y)>1.4);
      if(ccd!==b.ccdEnabled){r.setRigidBodyFlag(P.PxRigidBodyFlagEnum.eENABLE_CCD,ccd);b.ccdEnabled=ccd;}
    }
    this.remember(b);return true;
  }
  remember(b){
    const s=b.physicsState??(b.physicsState={p:[],q:[],v:[],w:[],linear:[],angular:[]});
    copy(s.p,b.position);copy(s.q,b.quaternion);s.q[3]=b.quaternion.w;copy(s.v,b.velocity);copy(s.w,b.angularVelocity);copy(s.linear,b.linearFactor);copy(s.angular,b.angularFactor);
    s.type=b.type;s.sleep=b.sleepState;s.group=b.collisionFilterGroup;s.mask=b.collisionFilterMask;
  }
  /** 恢复当前姿态及原生休眠；运动学体直接定位，下一步再提交目标，避免从新局位置扫过币堆。 */
  restoreBody(body,state){
    for(const key of ['position','quaternion','velocity','angularVelocity','linearFactor','angularFactor'])body[key].set(...state[key]);
    for(const key of ['type','sleepState','collisionFilterGroup','collisionFilterMask'])body[key]=state[key];
    this.sync(body);body.native.setGlobalPose(this.setPose(body.position,body.quaternion),false);body.kinematicTarget=null;
    if(body.type===CANNON.Body.DYNAMIC&&body.sleepState===CANNON.Body.SLEEPING)body.native.putToSleep();
    body.aabbNeedsUpdate=true;body.updateAABB();this.remember(body);
  }
  setImpactEnabled(value){this.impactEnabled=!!value&&!!this.onImpact;}
  captureContacts(headerPtr,pairsPtr,count){
    const header=P.wrapPointer(headerPtr,P.PxContactPairHeader),pairs=P.wrapPointer(pairsPtr,P.PxContactPair);
    const a=this.byActor.get(pointer(header.get_actors(0))),b=this.byActor.get(pointer(header.get_actors(1)));if(!a||!b)return;
    for(let i=0;i<count;i++){
      const pair=P.NativeArrayHelpers.prototype.getContactPairAt(pairs,i);
      if(!pair.events.isSet(P.PxPairFlagEnum.eNOTIFY_TOUCH_FOUND))continue;
      const av=a.impactVelocity,bv=b.impactVelocity;const impactSpeed=Math.hypot(av[0]-bv[0],av[1]-bv[1],av[2]-bv[2]);
      let strength=0,pan=0;const surface=contactSurface(a.kind,b.kind);
      if(this.impactEnabled&&surface){
        const n=pair.extractContacts(this.points.begin(),this.points.size());
        for(let j=0;j<n;j++){const point=this.points.get(j),v=normalImpact(av,bv,point.position,point.normal);if(v>strength){strength=v;pan=Math.max(-.8,Math.min(.8,point.position.x/5));}}
      }
      this.contacts.push({a,b,impactSpeed,surface,strength,pan});
    }
  }
  /** 固定步长原生求解后补齐台沿连续接触，再派发业务事件。 */
  step(dt){
    this.dt=dt;this.contacts.length=0;
    for(const b of this.bodies){const changed=this.sync(b);if(!changed&&b.nativeStatic&&b.impactVelocity)continue;const v=b.impactVelocity??(b.impactVelocity=[]);v[0]=b.velocity.x;v[1]=b.velocity.y;v[2]=b.velocity.z;v[3]=b.angularVelocity.x;v[4]=b.angularVelocity.y;v[5]=b.angularVelocity.z;v[6]=b.position.x;v[7]=b.position.y;v[8]=b.position.z;}
    this.shelfContact.capture(dt);this.native.simulate(dt);this.native.fetchResults(true);
    for(const b of this.bodies){
      if(b.nativeStatic)continue;const r=b.native,sleep=r.isSleeping();if(sleep&&b.sleepState===CANNON.Body.SLEEPING)continue;
      const pose=r.getGlobalPose();b.position.copy(pose.p);b.quaternion.copy(pose.q);
      // 运动学速度属于游戏指定的驱动输入，不能用求解读回值反向改写下一步指令。
      if(b.type!==CANNON.Body.KINEMATIC){b.velocity.copy(r.getLinearVelocity());b.angularVelocity.copy(r.getAngularVelocity());}b.sleepState=sleep?CANNON.Body.SLEEPING:CANNON.Body.AWAKE;this.remember(b);
    }
    this.shelfContact.resolve();
    for(const {a,b,impactSpeed,surface,strength,pan}of this.contacts){
      if(this.impactEnabled&&strength>.45)this.onImpact({surface,impactSpeed:strength,pan,ids:[a.coin?.id??null,b.coin?.id??null]});
      if(!a.coin?.seed||b.kind==='collection')a.dispatchEvent({type:'collide',body:b,impactSpeed});
      if(!b.coin?.seed||a.kind==='collection')b.dispatchEvent({type:'collide',body:a,impactSpeed});
    }
  }
  removeBody(b){this.dynamicCoins.delete(b);if(this.upperBody===b)this.upperBody=null;this.byActor.delete(pointer(b.native));this.forgetColliders(b);b.native.release();this.bodies.splice(this.bodies.indexOf(b),1);b.native=null;b.collider=null;b.shelfCollider=null;b.nativeShape=null;}
  free(){for(const b of this.bodies)b.native.release();this.bodies.length=0;this.dynamicCoins.clear();this.upperBody=null;this.byActor.clear();this.byCollider.clear();this.shelfContact.free();this.native.release();for(const value of[this.shader,this.callback,this.points,this.vec,this.quat,this.pose,this.shapeFlags,this.filter])P.destroy(value);}
}
