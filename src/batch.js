import * as THREE from 'three';
import {indexExactGeometry} from './index-geometry.js';
import { BufferGeometryUtils } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 按材质合并同一刚性部件；活动子部件作为边界保留独立变换和材质引用。 */
export function batchRigidMeshes(root, excluded=new Set()){
  root.updateWorldMatrix(true,true);
  const inverse=new THREE.Matrix4().copy(root.matrixWorld).invert(),groups=new Map();
  function collect(node){
    if(excluded.has(node))return;
    if(node.isMesh&&!node.isInstancedMesh&&!Array.isArray(node.material)&&!node.material.transparent){
      const key=`${node.material.uuid}/${node.castShadow}/${node.receiveShadow}`;
      if(!groups.has(key))groups.set(key,[]);groups.get(key).push(node);
    }
    for(const child of node.children)collect(child);
  }
  for(const child of root.children)collect(child);
  let removed=0;
  for(const nodes of groups.values()){
    if(nodes.length<2)continue;
    const geometries=nodes.map(node=>{
      const geometry=indexExactGeometry(node.geometry.clone());
      geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,node.matrixWorld));
      // 顶点色承载内腔遮蔽；使用顶点色的材质在合批后仍需保留该属性。
      for(const key of Object.keys(geometry.attributes))if(!['position','normal','uv'].includes(key)&&!(key==='color'&&node.material.vertexColors))geometry.deleteAttribute(key);
      geometry.clearGroups();return geometry;
    });
    let geometry=BufferGeometryUtils.mergeBufferGeometries(geometries,false);geometries.forEach(g=>g.dispose());
    if(!geometry)continue;
    // 大批次保留 WebGL 1 的 16 位索引兼容性；三角形顺序保持原样。
    if(geometry.attributes.position.count>65535){const expanded=geometry.toNonIndexed();geometry.dispose();geometry=expanded;}
    const mesh=new THREE.Mesh(geometry,nodes[0].material);mesh.castShadow=nodes[0].castShadow;mesh.receiveShadow=nodes[0].receiveShadow;
    // 合批网格的局部变换固定为单位矩阵；活动父部件仍正常传播世界变换。
    mesh.updateMatrix();mesh.matrixAutoUpdate=false;
    nodes.forEach(node=>node.parent.remove(node));root.add(mesh);removed+=nodes.length-1;
  }
  return removed;
}
