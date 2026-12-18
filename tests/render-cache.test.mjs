import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {InstanceWriter} from '../src/instance-writer.js';
import {batchLampBulbs,updateLampBulbs} from '../src/lamp-batch.js';

test('实例缓存保留完整姿态，处理不变、移位删除、唤醒和飞币缩放',()=>{
  const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial(),8),writer=new InstanceWriter(mesh);
  const a=new THREE.Object3D(),b=new THREE.Object3D();a.position.set(1,2,3);a.rotation.set(.3,.2,.9);b.position.set(-2,3,1);
  const read=index=>{const matrix=new THREE.Matrix4();mesh.getMatrixAt(index,matrix);return matrix.elements;};
  const expected=(obj,scale=1)=>{obj.scale.setScalar(scale);obj.updateMatrix();return Array.from(new Float32Array(obj.matrix.elements));};
  writer.begin();writer.write(a.position,new CANNON.Quaternion(a.quaternion.x,a.quaternion.y,a.quaternion.z,a.quaternion.w));writer.write(b.position,b.quaternion);writer.end();
  assert.deepEqual(read(0),expected(a));assert.deepEqual(read(1),expected(b));const version=mesh.instanceMatrix.version;
  writer.begin();writer.write(a.position,new CANNON.Quaternion(a.quaternion.x,a.quaternion.y,a.quaternion.z,a.quaternion.w));writer.write(b.position,b.quaternion);writer.end();assert.equal(mesh.instanceMatrix.version,version);
  writer.begin();writer.write(b.position,b.quaternion);writer.end();assert.equal(mesh.count,1);assert.deepEqual(read(0),expected(b));
  b.position.x+=.01;writer.begin();writer.write(b.position,b.quaternion,.7);writer.end();assert.deepEqual(read(0),expected(b,.7));assert.equal(mesh.instanceMatrix.updateRange.offset,0);assert.equal(mesh.instanceMatrix.updateRange.count,16);
  writer.begin();writer.end();assert.equal(mesh.count,0);
});

test('灯珠实例化保留原几何、世界变换和逐灯线性颜色，光晕留在原场景',()=>{
  const scene=new THREE.Scene(),parent=new THREE.Group();parent.position.set(1,2,3);scene.add(parent);
  const lamps=[];
  for(let i=0;i<5;i++){const bulb=new THREE.Mesh(new THREE.SphereGeometry(i<3?.04:.065,8,6),new THREE.MeshBasicMaterial({color:0xffeedd,toneMapped:false}));bulb.position.set(i,i*.3,-2);parent.add(bulb);const sprite=new THREE.Sprite();parent.add(sprite);lamps.push({bulb,sprite});}
  scene.updateMatrixWorld(true);const matrices=lamps.map(l=>Array.from(new Float32Array(l.bulb.matrixWorld.elements)));const batches=batchLampBulbs(lamps,scene);assert.equal(batches.length,2);
  for(const {mesh,records} of batches){assert.equal(mesh.geometry,records[0].bulb.geometry);assert.equal(mesh.material.toneMapped,false);assert.deepEqual(mesh.material.color.toArray(),[1,1,1]);for(let i=0;i<records.length;i++){const matrix=new THREE.Matrix4();mesh.getMatrixAt(i,matrix);assert.deepEqual(matrix.elements,matrices[lamps.indexOf(records[i])]);assert.equal(records[i].sprite.parent,parent);records[i].bulb.material.color.setRGB(.2,.4,.8);}}
  updateLampBulbs(batches);for(const {mesh} of batches){const color=new THREE.Color();mesh.getColorAt(0,color);assert.ok(Math.abs(color.r-.2)<1e-7);assert.ok(Math.abs(color.b-.8)<1e-7);}
});


test('光晕合批保留玻璃前后次序，活动遮挡变化时复用有界批次',async()=>{
  const {GlowBatch}=await import('../src/glow-batch.js');
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(45,1,.1,100);camera.position.z=10;camera.updateMatrixWorld();
  const lamps=[-5,-3,-1].map(z=>{const sprite=new THREE.Sprite(new THREE.SpriteMaterial({transparent:true,blending:THREE.AdditiveBlending,depthWrite:false}));sprite.position.z=z;sprite.scale.setScalar(.3);scene.add(sprite);return {sprite};});
  const glass=new THREE.Mesh(new THREE.PlaneGeometry(),new THREE.MeshBasicMaterial({transparent:true,opacity:.1}));glass.position.z=-4;scene.add(glass);
  let sort;const batch=new GlowBatch(lamps,scene,camera,{setTransparentSort:fn=>{sort=fn;}});batch.update();
  assert.deepEqual(batch.pool.map(m=>m.geometry.instanceCount),[1,2]);assert.ok(lamps.every(l=>!l.sprite.visible));
  glass.position.z=-2;batch.update();assert.deepEqual(batch.pool.map(m=>m.geometry.instanceCount),[2,1]);
  for(let i=0;i<100;i++)batch.update();assert.equal(batch.pool.length,2);
  const a={groupOrder:0,renderOrder:0,z:.5,id:100,object:{userData:{glowSourceId:2}}},b={...a,id:3,object:{userData:{}}};assert.ok(sort(a,b)<0);
});


test('精确索引逐位保留展开后的所有顶点属性、三角形顺序和材质组',async()=>{
  const {indexExactGeometry}=await import('../src/index-geometry.js');
  const shape=new THREE.Shape();shape.absarc(0,0,.28,0,Math.PI*2,false);
  const geometry=new THREE.ExtrudeGeometry(shape,{depth:.03,bevelEnabled:true,bevelThickness:.012,bevelSize:.012,bevelSegments:2,curveSegments:20,steps:1});
  const before=geometry.clone(),groups=structuredClone(geometry.groups),count=geometry.attributes.position.count;
  indexExactGeometry(geometry);assert.ok(geometry.attributes.position.count<count);assert.equal(geometry.index.count,count);assert.deepEqual(geometry.groups,groups);
  const expanded=geometry.toNonIndexed();for(const key of Object.keys(before.attributes))assert.deepEqual(expanded.attributes[key].array,before.attributes[key].array,key);
});
test('同一图集的钢板只裁切一次并共用纹理，独立场景互不保留',async()=>{
 const {steelTexture}=await import('../src/coin-art.js');const old=globalThis.document;let draws=0;
 globalThis.document={createElement:()=>({getContext:()=>({drawImage(){draws++;}})})};
 try{
  const atlas=new THREE.Texture({width:1254,height:1254});atlas.anisotropy=8;
  const first=steelTexture(atlas),second=steelTexture(atlas);assert.equal(first,second);assert.equal(draws,1);assert.equal(first.anisotropy,8);
  assert.notEqual(steelTexture(new THREE.Texture({width:1254,height:1254})),first);assert.equal(draws,2);
 }finally{if(old===undefined)delete globalThis.document;else globalThis.document=old;}
});

test('光晕稳定帧只上传变化的缩放与透明度，结构、相机和遮挡移动重新分配',async()=>{
 const {GlowBatch}=await import('../src/glow-batch.js'),scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(45,1,.1,100);camera.position.z=10;
 const lamps=[-5,-1].map(z=>{const sprite=new THREE.Sprite(new THREE.SpriteMaterial({transparent:true,opacity:.3}));sprite.position.z=z;scene.add(sprite);return {sprite};});
 const batch=new GlowBatch(lamps,scene,camera,{setTransparentSort(){}});batch.update();const mesh=batch.pool[0],a=mesh.geometry.attributes,version=a.glowViewPosition.version,scaleVersion=a.glowScale.version,opacityVersion=a.glowOpacity.version;
 const assignments=batch.assignments;let projections=0;batch.projection.multiplyMatrices=()=>{projections++;return batch.projection;};
 lamps[0].sprite.scale.setScalar(2);lamps[0].sprite.material.opacity=.6;batch.update();assert.equal(projections,0);assert.equal(batch.assignments,assignments);assert.equal(a.glowViewPosition.version,version);assert.ok(a.glowScale.version>scaleVersion);assert.ok(a.glowOpacity.version>opacityVersion);
 const unchangedScale=a.glowScale.version,unchangedOpacity=a.glowOpacity.version;batch.update();assert.equal(a.glowScale.version,unchangedScale);assert.equal(a.glowOpacity.version,unchangedOpacity);
 const glass=new THREE.Mesh(new THREE.PlaneGeometry(),new THREE.MeshBasicMaterial({transparent:true}));glass.position.z=-3;scene.add(glass);batch.update();assert.equal(projections,1);assert.equal(batch.pool.filter(m=>m.visible).length,2);
 const movedXVersion=batch.pool[0].geometry.attributes.glowViewPosition.version;glass.position.x=1.5;batch.update();assert.equal(projections,1,'横向平移未跨越灯带深度时继续命中缓存');assert.equal(batch.pool[0].geometry.attributes.glowViewPosition.version,movedXVersion);
 glass.position.z=-6;batch.update();assert.equal(projections,2);scene.remove(glass);batch.update();assert.equal(projections,3);camera.position.x=1;batch.update();assert.equal(projections,4);batch.invalidate();batch.update();assert.equal(projections,5);
});
