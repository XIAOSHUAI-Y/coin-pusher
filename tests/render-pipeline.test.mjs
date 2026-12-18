import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {viewFixture} from './view-fixture.mjs';
import {createCoinShadowProxy,installCoinShadowProxy} from '../src/hardware-shadow.js';
import {trainPose,CONFIG} from '../src/game.js';

test('真实机台使用两组推板材质、三组车轮、轻量玻璃和合批部件',async()=>{
 const f=await viewFixture();try{
  const {view:v}=f;assert.equal(v.pusher.geometry.groups.length,2);assert.equal(v.pusher.material.length,2);
  assert.equal(v.trainWheels.length,18);assert.equal(v.trainWheelBatches.length,3);assert.ok(v.trainWheelBatches.every(m=>m.count===18&&m.castShadow));
  const glasses=[];v.scene.traverse(node=>{if(node.material?.isMeshLambertMaterial)glasses.push(node);if(node.isSprite)assert.equal(node.castShadow,false);});assert.equal(glasses.length,4);
  assert.ok(v.spinCarriage.children.filter(n=>n.isMesh).every(n=>!n.castShadow));assert.equal(v.coins.castShadow,false);assert.equal(v.coins.receiveShadow,true);assert.equal(v.coinShadow.geometry.index.count/3,64);
  assert.ok(v.spin.children.filter(n=>n.isMesh&&!v.spinTrim.includes(n)).length<5);
 }finally{f.close();}
});

test('显式阴影先于全屏快清和裁剪绘制，金币扩容共享缓冲，车厢姿态保持轨道语义',async()=>{
 const f=await viewFixture();try{
  const {view:v,game:g,calls}=f;
  v.render();assert.deepEqual(calls.map(c=>Array.isArray(c)?c.slice(0,2):c),[['scissor',true],['shadow',true],['scissor',false],['clear',false],['scissor',true],['main',false]]);
  assert.equal(v.coinShadow.instanceMatrix,v.coins.instanceMatrix);assert.equal(v.coinShadow.count,516);
  v.ensureCoinCapacity(2049);assert.equal(v.coins.instanceMatrix.count,4096);assert.equal(v.coinShadow.instanceMatrix,v.coins.instanceMatrix);assert.equal(v.coins.castShadow,false);
  calls.length=0;g.trainAngle=1.3;v.render();for(let i=0;i<4;i++){const pose=trainPose(g.trainAngle-i*CONFIG.trainSpacing);assert.deepEqual(v.cars[i].position.toArray(),[pose.x,pose.y,pose.z]);assert.equal(v.cars[i].rotation.y,pose.yaw);}
  const matrix=new THREE.Matrix4();v.trainWheelBatches[0].getMatrixAt(0,matrix);const wheel=v.trainWheels[0];const expected=wheel.matrixWorld.clone();if(wheel.position.z<0)expected.multiply(v.reverseWheelMatrix);assert.deepEqual(matrix.elements,Array.from(new Float32Array(expected.elements)));
  // 背板改为 3×3 画布屏幕：纹理尺寸固定 512，透明底板不写深度。
  assert.equal(v.screenMap?.image?.width,1024);assert.equal(v.screenMap?.image?.height,768);assert.equal(v.screen.children[0].material.depthWrite,false);
 }finally{f.close();}
});

test('阴影代理对软件回退同样生效，失败与图形恢复均恢复隐藏状态',()=>{
 const coins=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial(),8);coins.count=3;
 const view={coins,coinShadow:createCoinShadowProxy(coins,.29,.055)},listeners={};let draws=0;
 view.renderer={domElement:{addEventListener:(key,fn)=>listeners[key]=fn},shadowMap:{render(){draws++;assert.equal(view.coinShadow.visible,true);assert.equal(view.coinShadow.instanceMatrix,coins.instanceMatrix);throw Error('draw failed');}}};
 installCoinShadowProxy(view);assert.throws(()=>view.renderer.shadowMap.render(),/draw failed/);assert.equal(draws,1);assert.equal(view.coinShadow.visible,false);
 view.renderer.shadowMap={render(){assert.equal(view.coinShadow.visible,true);}};listeners.webglcontextrestored();view.renderer.shadowMap.render();assert.equal(view.coinShadow.visible,false);assert.equal(view.coinShadow.count,3);
});

test('紧缩阴影视锥包含整机轮廓、绕轨车厢、侧翼和钱包飞币安全余量',async()=>{
 const f=await viewFixture();try{
  const {view:v}=f,key=new THREE.DirectionalLight();key.position.set(-5,13,7);v.keyLight=key;v.scene.add(key);v.scene.updateMatrixWorld(true);v.fitKeyShadow();
  const point=new THREE.Vector3(),matrix=new THREE.Matrix4();
  for(let phase=0;phase<12;phase++){
   f.game.trainAngle=phase*Math.PI/6;v.render();key.shadow.updateMatrices(key);const camera=key.shadow.camera;
   const check=p=>{p.applyMatrix4(camera.matrixWorldInverse);assert.ok(p.x>=camera.left&&p.x<=camera.right&&p.y>=camera.bottom&&p.y<=camera.top&&-p.z>=camera.near&&-p.z<=camera.far,`阴影投影截断 ${p.toArray()}`);};
   v.scene.traverse(node=>{if(!node.castShadow||!node.geometry)return;const positions=node.geometry.attributes.position;
    if(node.isInstancedMesh){for(let i=0;i<node.count;i++){node.getMatrixAt(i,matrix);matrix.premultiply(node.matrixWorld);for(let j=0;j<positions.count;j++)check(point.fromBufferAttribute(positions,j).applyMatrix4(matrix));}}
    else for(let j=0;j<positions.count;j++)check(point.fromBufferAttribute(positions,j).applyMatrix4(node.matrixWorld));
   });
   check(point.copy(v.walletTarget));check(point.copy(v.walletTarget).add(new THREE.Vector3(0,1.1,0)));
  }
  assert.ok(key.shadow.camera.right-key.shadow.camera.left<18);assert.ok(key.shadow.camera.far-key.shadow.camera.near<39);
 }finally{f.close();}
});

test('侧翼 ORM 共用一张线性纹理，材质钩子只执行一次贴图采样',async()=>{
 const f=await viewFixture();try{
  const load=f.loads.find(item=>item.url.includes('wing-enamel')),map=new THREE.Texture({width:512,height:1024});load.apply(map);
  let enamel;f.view.scene.traverse(node=>{if(node.material?.map===map)enamel=node.material;});assert.ok(enamel);assert.equal(enamel.roughnessMap,enamel.metalnessMap);assert.equal(enamel.roughnessMap.encoding,THREE.LinearEncoding);assert.equal(enamel.normalMap.minFilter,THREE.LinearMipmapLinearFilter);assert.equal(enamel.normalMap.generateMipmaps,true);
  const shader={fragmentShader:'#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>'};enamel.onBeforeCompile(shader);assert.equal((shader.fragmentShader.match(/texture2D/g)??[]).length,1);assert.match(shader.fragmentShader,/wingORM.b/);
 }finally{f.close();}
});
