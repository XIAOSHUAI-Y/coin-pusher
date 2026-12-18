import * as THREE from 'three';

/** 同尺寸灯珠共用原几何，以实例颜色保留逐灯动画；透明光晕仍按原顺序绘制。 */
export function batchLampBulbs(lamps,scene){
  const groups=new Map();scene.updateMatrixWorld(true);
  for(const lamp of lamps){
    const bulb=lamp.bulb,key=bulb.geometry.parameters.radius;
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(lamp);
  }
  const batches=[];
  for(const records of groups.values()){
    const first=records[0].bulb,material=first.material.clone();material.color.setRGB(1,1,1);
    const mesh=new THREE.InstancedMesh(first.geometry,material,records.length);
    mesh.frustumCulled=false;
    for(let i=0;i<records.length;i++){
      const bulb=records[i].bulb;mesh.setMatrixAt(i,bulb.matrixWorld);mesh.setColorAt(i,bulb.material.color);
      bulb.parent.remove(bulb);
      if(bulb.geometry!==first.geometry)bulb.geometry.dispose();
    }
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);scene.add(mesh);batches.push({mesh,records});
  }
  return batches;
}

export function updateLampBulbs(batches){
  for(const {mesh,records} of batches){
    for(let i=0;i<records.length;i++)mesh.setColorAt(i,records[i].bulb.material.color);
    mesh.instanceColor.needsUpdate=true;
  }
}
