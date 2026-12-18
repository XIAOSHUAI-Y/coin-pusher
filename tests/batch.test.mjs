import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {batchRigidMeshes} from '../src/batch.js';
test('合批保留世界空间几何与材质，车轮等活动部件保持独立',()=>{
 const root=new THREE.Group();root.position.set(3,4,5);root.rotation.y=.4;
 const nested=new THREE.Group();nested.position.set(2,0,0);root.add(nested);
 const material=new THREE.MeshStandardMaterial();
 const a=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),material),b=a.clone();a.position.x=-1;b.position.y=2;nested.add(a,b);
 const wheel=new THREE.Group(),moving=a.clone();wheel.add(moving);root.add(wheel);
 root.updateWorldMatrix(true,true);const before=new THREE.Box3().setFromObject(nested),worldBefore=moving.matrixWorld.clone();
 assert.equal(batchRigidMeshes(root,new Set([wheel])),1);root.updateWorldMatrix(true,true);
 const combined=root.children.find(n=>n.isMesh);const after=new THREE.Box3().setFromObject(combined);
 assert.ok(before.min.distanceTo(after.min)<1e-5);assert.ok(before.max.distanceTo(after.max)<1e-5);
 assert.equal(combined.material,material);assert.equal(moving.parent,wheel);assert.deepEqual(moving.matrixWorld.elements,worldBefore.elements);
 wheel.rotation.z=.6;root.updateWorldMatrix(true,true);assert.notDeepEqual(moving.matrixWorld.elements,worldBefore.elements);
});

test('合批保留材质使用的顶点色，孔内遮蔽不会退回亮钢',()=>{
 const root=new THREE.Group(),material=new THREE.MeshStandardMaterial({vertexColors:true});
 for(const shade of[.25,.625]){
  const geometry=new THREE.BoxGeometry(1,1,1),colors=new Float32Array(geometry.attributes.position.count*3).fill(shade);
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  const mesh=new THREE.Mesh(geometry,material);mesh.position.x=shade*4;root.add(mesh);
 }
 assert.equal(batchRigidMeshes(root),1);
 const geometry=root.children[0].geometry;
 assert.equal(geometry.attributes.color.count,geometry.attributes.position.count);
 assert.deepEqual([...new Set(geometry.attributes.color.array)].sort(),[.25,.625]);
});
