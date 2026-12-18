import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {initialLayout,INITIAL_COIN_COUNT} from '../src/initial-layout.js';
import {View} from '../src/view.js';
import {InstanceWriter} from '../src/instance-writer.js';
const random=seed=>()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
test('开局为两组四柱高堆，随机铺币保留净空和固定种子可复现',()=>{
 for(const seed of [42,73,2026,811]){
  const poses=initialLayout(random(seed));assert.equal(poses.length,456);assert.equal(poses.length,INITIAL_COIN_COUNT);assert.deepEqual(poses,initialLayout(random(seed)));
  const tops=poses.filter(p=>p.position[1]>1.65);assert.equal(tops.length,8);assert.equal(tops.filter(p=>p.position[0]<0).length,4);
  const base=poses.filter(p=>p.position[1]<.03);assert.equal(base.length,49);
  for(let i=0;i<base.length;i++)for(let j=0;j<i;j++)assert.ok(Math.hypot(base[i].position[0]-base[j].position[0],base[i].position[2]-base[j].position[2])>.58);
  assert.ok(new Set(base.map(p=>p.position[2].toFixed(2))).size>25,'下层行列已打散');
  const ordinary=poses.filter(p=>p.position[1]>.03&&p.position[1]<.5&&Math.abs((p.position[1]-.0275)/.060-Math.round((p.position[1]-.0275)/.060))<1e-6);
  assert.ok(ordinary.filter(p=>base.every(b=>Math.hypot(p.position[0]-b.position[0],p.position[2]-b.position[2])>.04)).length>ordinary.length*.8,'普通铺币各层独立错位');
  const lower=poses.slice(248,408);
  assert.equal(lower.length,160);
  const counts=Array.from({length:5},(_,level)=>lower.filter(p=>Math.abs(p.position[1]-(.0275+level*.060))<1e-8).length);
  assert.ok(counts.slice(1).every((count,i)=>count<counts[i]),'下台散堆逐层疏开，形成不同叠币高度');
  for(let level=1;level<5;level++){
   const layer=lower.filter(p=>Math.abs(p.position[1]-(.0275+level*.060))<1e-8),support=lower.filter(p=>Math.abs(p.position[1]-(.0275+(level-1)*.060))<1e-8);
   assert.ok(layer.every(p=>support.some(q=>Math.hypot(p.position[0]-q.position[0],p.position[2]-q.position[2])<.29)),'高层散币的重心落在下层实体币面以内');
   for(let i=0;i<layer.length;i++)for(let j=0;j<i;j++)assert.ok(Math.hypot(layer[i].position[0]-layer[j].position[0],layer[i].position[2]-layer[j].position[2])>.58,'同层散币保留完整币径净空');
  }
 }
 assert.notDeepEqual(initialLayout(random(42)),initialLayout(random(43)));
});
test('显示实例超过旧上限和缓冲容量后扩容，金币材质保留且全部姿态可写入',()=>{
 const geometry=new THREE.BoxGeometry(),materials=[new THREE.MeshStandardMaterial()],old=new THREE.InstancedMesh(geometry,materials,1024);
 const view={coins:old,coinGeometry:geometry,coinMaterials:materials,scene:new THREE.Scene()};view.scene.add(old);let disposed=false;old.addEventListener('dispose',()=>disposed=true);
 View.prototype.ensureCoinCapacity.call(view,2200);assert.equal(view.coins.instanceMatrix.count,4096);assert.equal(disposed,true);assert.equal(view.coins.material,materials);assert.equal(view.coins.geometry,geometry);
 const q=new THREE.Quaternion(),p=new THREE.Vector3();view.coinWriter.begin();for(let i=0;i<2200;i++){p.set(i,0,0);view.coinWriter.write(p,q);}view.coinWriter.end();assert.equal(view.coins.count,2200);
 const matrix=new THREE.Matrix4();view.coins.getMatrixAt(2199,matrix);assert.equal(matrix.elements[12],2199);
 View.prototype.ensureCoinCapacity.call(view,100);assert.equal(view.coins.instanceMatrix.count,4096);
 view.coins.dispose();geometry.dispose();materials.forEach(m=>m.dispose());
});

test('上台普通铺币各层独立错位，币面坐标不会整列复用',()=>{
 const p=initialLayout(random(2026)),upper=p.filter(c=>c.position[1]>.65&&c.position[2]<0),bottom=upper.filter(c=>c.position[1]<.70),higher=upper.filter(c=>c.position[1]>.70);
 assert.equal(upper.length,48);assert.equal(bottom.length,24);assert.equal(higher.length,24);
 assert.ok(upper.every(c=>c.position[1]<.74),'二层金币摊为两层散铺，保持低矮轮廓');
 for(const layer of[bottom,higher])for(let i=0;i<layer.length;i++)for(let j=0;j<i;j++)assert.ok(Math.hypot(layer[i].position[0]-layer[j].position[0],layer[i].position[2]-layer[j].position[2])>.58,'同层金币保持实体净空');
 const offset=higher.filter(c=>bottom.every(b=>Math.hypot(c.position[0]-b.position[0],c.position[2]-b.position[2])>.035));
 assert.ok(offset.length>higher.length*.75,`${offset.length}/${higher.length} 上台随机错位`);
});
