import * as THREE from 'three';

/** 缓存按实例槽位存储，删除/重排硬币后仍按当前姿态覆盖，支持休眠和飞币缩放。 */
export class InstanceWriter {
  constructor(mesh){this.mesh=mesh;this.cache=new Float64Array(mesh.instanceMatrix.count*8);this.cache.fill(NaN);this.matrix=new THREE.Matrix4();this.rotation=new THREE.Quaternion();this.scale=new THREE.Vector3();this.begin();}
  begin(){this.count=0;this.first=Infinity;this.last=-1;}
  write(position,rotation,scale=1){
    const index=this.count++,offset=index*8,c=this.cache;
    if(c[offset]===position.x&&c[offset+1]===position.y&&c[offset+2]===position.z&&c[offset+3]===rotation.x&&c[offset+4]===rotation.y&&c[offset+5]===rotation.z&&c[offset+6]===rotation.w&&c[offset+7]===scale)return;
    c[offset]=position.x;c[offset+1]=position.y;c[offset+2]=position.z;c[offset+3]=rotation.x;c[offset+4]=rotation.y;c[offset+5]=rotation.z;c[offset+6]=rotation.w;c[offset+7]=scale;
    this.scale.setScalar(scale);this.rotation.copy(rotation);this.matrix.compose(position,this.rotation,this.scale);this.mesh.setMatrixAt(index,this.matrix);this.first=Math.min(this.first,index);this.last=index;
  }
  end(){
    this.mesh.count=this.count;
    if(this.last<0)return;
    const attribute=this.mesh.instanceMatrix;attribute.updateRange.offset=this.first*16;attribute.updateRange.count=(this.last-this.first+1)*16;attribute.needsUpdate=true;
  }
}
