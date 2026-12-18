import * as THREE from 'three';
// 4K 高度的机台取景；比常用 720/1080p 更严格，保持正式机位与视角。
const camera=new THREE.PerspectiveCamera(18.8,.9,.1,100);camera.position.set(0,23,40);camera.lookAt(0,3.25,-.25);camera.updateMatrixWorld();
const point=new THREE.Vector3(),rotation=new THREE.Quaternion();
function outlinePixels(a,b){
  if(!a)return 0;let maximum=0;
  for(const y of[-.0275,.0275])for(let i=0;i<24;i++){
    const angle=i*Math.PI/12,x=.29*Math.cos(angle),z=.29*Math.sin(angle);
    const project=s=>{point.set(x,y,z).applyQuaternion(rotation.fromArray(s.q).normalize()).add(new THREE.Vector3(...s.p)).project(camera);return[point.x*1944/2,point.y*2160/2];};
    const first=project(a),last=project(b);maximum=Math.max(maximum,Math.hypot(last[0]-first[0],last[1]-first[1]));
  }
  return maximum;
}
/** 用连续帧真实姿态测量可见运动。TGS 返回的残余速度不等于已求解的位置变化。 */
export class MotionAudit {
  constructor(){this.previous=new Map();this.transitions=[];this.step=0;}
  observe(bodies,dt){
    this.step++;const live=new Set();
    for(const b of bodies){
      if(!b.coin||b.mass===0)continue;live.add(b);const p=b.position,q=b.quaternion,old=this.previous.get(b);
      const state={p:[p.x,p.y,p.z],q:[q.x,q.y,q.z,q.w],sleep:b.native.isSleeping(),linear:b.velocity.length(),angular:b.angularVelocity.length()};
      if(old){
        const qNorm=Math.hypot(...state.q),oldNorm=Math.hypot(...old.q),sign=state.q.reduce((s,v,i)=>s+v*old.q[i],0)<0?-1:1;
        const chord=Math.hypot(...state.q.map((v,i)=>v/qNorm-sign*old.q[i]/oldNorm));
        state.edgeStep=Math.hypot(...state.p.map((v,i)=>v-old.p[i]))+.29*4*Math.asin(Math.min(1,chord/2));
        state.before={p:old.p,q:old.q};
        state.history=[...(old.history??[]),state.edgeStep/dt].slice(-6);
        if(state.sleep&&!old.sleep)this.transitions.push({id:b.coin.id,step:this.step,linear:old.linear,angular:old.angular,previousEdgeSpeed:old.edgeStep/dt||0,previousOutlinePixels4k:outlinePixels(old.before,old),last100ms:Math.max(...state.history),sleepEdgeStep:state.edgeStep});
      }
      this.previous.set(b,state);
    }
    for(const b of this.previous.keys())if(!live.has(b))this.previous.delete(b);
  }
}
