import * as THREE from 'three';

/** 将钱包的屏幕中心反投影到飞币终点所在平面；只在布局变化时计算。 */
export function walletAnchor(camera, viewport, target, z=0){
  camera.updateMatrixWorld(true);
  const ndc=new THREE.Vector3(((target.left+target.width/2-viewport.left)/viewport.width)*2-1,1-((target.top+target.height/2-viewport.top)/viewport.height)*2,.5);
  const ray=ndc.unproject(camera).sub(camera.position).normalize();
  return camera.position.clone().addScaledVector(ray,(z-camera.position.z)/ray.z);
}

/** 收集槽至钱包的轻弧线；终点与到账时刻一致，最后一段收拢到钱包内。 */
export function flightPosition(start,target,progress,out){
  const t=Math.max(0,Math.min(1,progress)),ease=t*t*(3-2*t);
  out.set(start.x+(target.x-start.x)*ease,start.y+(target.y-start.y)*ease+Math.sin(t*Math.PI)*1.1,start.z+(target.z-start.z)*ease);
  return out;
}
