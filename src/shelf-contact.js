import * as CANNON from 'cannon-es';

// 低于币厚的 0.3%，容许静止接触的数值误差。
const CONTACT_TOLERANCE = 0.00015;

/** 补齐薄币在移动台沿翻转时的连续接触：沿真实相对轨迹停在接触点，并求解法向冲量。
 * PhysX 的离散接触和线性 CCD 会遗漏求解过程中产生的旋转；显示与存档共用修正后的原生状态。
 */
export class ShelfContact {
  constructor(api,world){
    this.api=api;this.world=world;this.supports=new Map();this.entries=[];
    this.boxPose=new api.PxTransform(api.PxIDENTITYEnum.PxIdentity);this.result=new api.PxGjkQueryProximityInfoResult();
    for(const name of ['start','end','normal','point','arm','cross','angular','relative'])this[name]=new CANNON.Vec3();
    this.endQ=new CANNON.Quaternion();this.inverse=new CANNON.Quaternion();
  }
  shape(body,geometry){
    const P=this.api,s=body.shapes[0];body.shelfSupport=null;
    if(body.coin&&s instanceof CANNON.Cylinder){
      const mesh=P.wrapPointer(P.getPointer(geometry),P.PxConvexMeshGeometry).convexMesh,key=`coin/${P.getPointer(mesh)}`;
      if(!this.supports.has(key)){
        const scale=new P.PxVec3(1,1,1),q=new P.PxQuat(0,0,0,1);
        this.supports.set(key,new P.ConvexMeshSupport(mesh,scale,q,0));P.destroy(scale);P.destroy(q);
      }
      body.shelfSupport=this.supports.get(key);
    }else if(body.kind==='upper'&&s instanceof CANNON.Box){
      const h=s.halfExtents,key=`shelf/${h.x}/${h.y}/${h.z}`;
      if(!this.supports.has(key))this.supports.set(key,new P.BoxSupport(this.world.setVec(h),0));
      body.shelfSupport=this.supports.get(key);
    }
  }
  capture(dt){
    this.entries.length=0;this.upper=this.world.upperBody?.shelfSupport?this.world.upperBody:null;
    if(!this.upper)return;
    const u=this.upper,h=u.shapes[0].halfExtents;this.startZ=u.position.z;
    for(const b of this.world.dynamicCoins){
      if(!b.coin||!b.shelfSupport||b.type!==CANNON.Body.DYNAMIC||!b.mass||!(b.collisionFilterGroup&u.collisionFilterMask)||!(u.collisionFilterGroup&b.collisionFilterMask))continue;
      // 用整块移动推台的包围盒筛选。球半径包住薄币任意转角，速度覆盖本步相对位移。
      const radius=b.shapes[0].boundingSphereRadius+.01,p=b.position,v=b.velocity;
      if(Math.abs(p.z-u.position.z)>h.z+radius+dt*Math.abs(v.z-u.velocity.z) ||
         Math.abs(p.x-u.position.x)>h.x+radius+dt*Math.abs(v.x) ||
         Math.abs(p.y-u.position.y)>h.y+radius+dt*Math.abs(v.y))continue;
      const prior=b.shelfPrevious??(b.shelfPrevious={body:b,p:new CANNON.Vec3(),q:new CANNON.Quaternion()});
      prior.p.copy(p);prior.q.copy(b.quaternion);this.entries.push(prior);
    }
  }
  separation(body,p,q){
    const P=this.api,r=this.result;
    return P.PxGjkQuery.prototype.proximityInfo(body.shelfSupport,this.upper.shelfSupport,this.world.setPose(p,q),this.boxPose,.005,1,r)&&r.success?r.separation:Infinity;
  }
  resolve(){
    const u=this.upper;if(!u)return;
    // WASM 按值返回的临时变换会复用地址；台面姿态必须复制到独立对象。
    this.boxPose.p=this.world.setVec(u.position);this.world.setPose(u.position,u.quaternion);this.boxPose.q=this.world.quat;
    const top=u.position.y+u.shapes[0].halfExtents.y;
    for(const prior of this.entries){
      const b=prior.body,p=b.position,q=b.quaternion,shape=b.shapes[0];
      // 按本步实际倾角算圆柱竖直半径；平放、叠放的币大多可在进入 WASM 前排除。
      const tilt=q.x*q.x+q.z*q.z;
      const reachY=shape.height/2*Math.abs(1-2*tilt)+2*shape.radiusTop*Math.sqrt(tilt*(q.y*q.y+q.w*q.w));
      if(p.y-reachY>=top-CONTACT_TOLERANCE)continue;
      if(this.separation(b,p,q)>=-CONTACT_TOLERANCE)continue;
      this.end.copy(p);this.endQ.copy(q);this.start.copy(prior.p);this.start.z+=u.position.z-this.startZ;
      let swept=false;
      if(this.separation(b,this.start,prior.q)>=0){
        // 相对台面插值，同时保留平移和转动；避免把倾落金币直接挪到台面上方。
        let lo=0,hi=1;
        for(let i=0;i<10;i++){
          const t=(lo+hi)/2;this.start.lerp(this.end,t,p);prior.q.slerp(this.endQ,t,q);
          if(this.separation(b,p,q)>=0)lo=t;else hi=t;
        }
        this.start.lerp(this.end,lo,p);prior.q.slerp(this.endQ,lo,q);swept=true;
      }else{p.copy(this.end);q.copy(this.endQ);}
      const depth=this.separation(b,p,q),r=this.result;this.normal.copy(r.separatingAxis);this.point.copy(r.pointA);this.point.vsub(p,this.arm);
      // 已有存档可能从穿入姿态继续；按真实几何的最小分离方向恢复有效接触。
      if(!swept&&depth<0)p.addScaledVector(-depth,this.normal,p);
      b.angularVelocity.cross(this.arm,this.relative);this.relative.vadd(b.velocity,this.relative);this.relative.vsub(u.velocity,this.relative);
      const closing=this.relative.dot(this.normal);
      if(closing<0){
        this.arm.cross(this.normal,this.cross);q.conjugate(this.inverse);this.inverse.vmult(this.cross,this.angular);
        const inertia=b.native.getMassSpaceInvInertiaTensor();this.angular.x*=inertia.x;this.angular.y*=inertia.y;this.angular.z*=inertia.z;q.vmult(this.angular,this.angular);
        const impulse=-closing/(1/b.mass+this.cross.dot(this.angular));
        b.velocity.addScaledVector(impulse/b.mass,this.normal,b.velocity);b.angularVelocity.addScaledVector(impulse,this.angular,b.angularVelocity);
      }
      // 回写已求解的接触，沿用原生休眠计时。非零速度和运动推台的接触由 PhysX 唤醒。
      b.native.setGlobalPose(this.world.setPose(p,q),false);
      b.native.setLinearVelocity(this.world.setVec(b.velocity),false);
      b.native.setAngularVelocity(this.world.setVec(b.angularVelocity),false);
      b.sleepState=b.native.isSleeping()?CANNON.Body.SLEEPING:CANNON.Body.AWAKE;
      this.world.remember(b);
    }
  }
  free(){for(const value of[this.boxPose,this.result,...this.supports.values()])this.api.destroy(value);this.supports.clear();this.entries.length=0;this.upper=null;}
}
