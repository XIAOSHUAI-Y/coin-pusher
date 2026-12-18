import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {hardwareSoftShadow} from '../src/hardware-shadow.js';

function fixture({extension=true,status=1,error=0,throws=false}={}){
  const light=new THREE.DirectionalLight();light.castShadow=true;light.shadow.mapSize.set(2048,2048);
  const material=new THREE.MeshStandardMaterial(),scene=new THREE.Scene();scene.add(light,new THREE.Mesh(new THREE.BoxGeometry(),material));
  const previous={name:'previous target'},listeners={},calls=[];
  const gl={FRAMEBUFFER:0,FRAMEBUFFER_COMPLETE:1,NO_ERROR:0,getExtension:()=>extension,checkFramebufferStatus:()=>status,getError:()=>{calls.push('error');return error;}};
  let current=previous;
  const renderer={capabilities:{isWebGL2:true},getContext:()=>gl,getRenderTarget:()=>current,setRenderTarget:target=>{calls.push(target);if(throws&&target!==previous)throw Error('unsupported attachment');current=target;},shadowMap:{render:()=>calls.push('draw')},domElement:{addEventListener:(type,fn)=>listeners[type]=fn}};
  return{view:{renderer,scene,keyLight:light},light,material,previous,listeners,calls,current:()=>current};
}

test('旧图形接口和不支持的深度附件保留原阴影路径',()=>{
  assert.equal(hardwareSoftShadow({renderer:{capabilities:{isWebGL2:false}}}),false);
  for(const config of[{extension:false},{status:2},{error:1282},{throws:true}]){
    const f=fixture(config),compile=f.material.onBeforeCompile,draw=f.view.renderer.shadowMap.render;
    assert.equal(hardwareSoftShadow(f.view),false);
    assert.equal(f.light.shadow.map,null);assert.equal(f.current(),f.previous);
    assert.equal(f.material.onBeforeCompile,compile);assert.equal(f.view.renderer.shadowMap.render,draw);
    if(config.extension!==false)assert.equal(f.calls.filter(x=>x==='error').length,1);
  }
  const f=fixture(),second=new THREE.DirectionalLight();second.castShadow=true;f.view.scene.add(second);
  assert.equal(hardwareSoftShadow(f.view),false);assert.equal(f.calls.length,0);
});

test('所有材质程序在画质切换和图形恢复后共用当前深度图，保留已有材质钩子',()=>{
  const f=fixture();let compiled=0;
  f.material.onBeforeCompile=shader=>{compiled++;shader.uniforms.existing={value:7};};
  f.material.customProgramCacheKey=()=> 'existing-shader';
  assert.equal(hardwareSoftShadow(f.view),true);assert.equal(f.current(),f.previous);
  const shaders=Array.from({length:2},()=>({uniforms:{},fragmentShader:'#include <shadowmap_pars_fragment>'}));
  for(const shader of shaders)f.material.onBeforeCompile(shader,f.view.renderer);
  assert.equal(compiled,2);assert.equal(f.material.customProgramCacheKey(),'existing-shader|pcfsoft-hardware-v1');
  const uniform=shaders[0].uniforms.optimizedDirectionalDepth;
  assert.equal(uniform,shaders[1].uniforms.optimizedDirectionalDepth);assert.equal(uniform.value,f.light.shadow.map.depthTexture);
  assert.equal(shaders[0].uniforms.existing.value,7);assert.match(shaders[0].fragmentShader,/sampler2DShadow optimizedDirectionalDepth/);
  const initial=f.light.shadow.map;let disposed=0;initial.addEventListener('dispose',()=>disposed++);
  f.light.shadow.mapSize.set(1024,1024);f.view.renderer.shadowMap.render();
  assert.equal(disposed,1);assert.equal(f.light.shadow.map.width,1024);assert.equal(uniform.value,f.light.shadow.map.depthTexture);
  f.light.shadow.map.dispose();f.light.shadow.map=null;
  let restoredDraws=0;f.view.renderer.shadowMap={render:()=>restoredDraws++};
  f.listeners.webglcontextrestored();f.view.renderer.shadowMap.render();
  assert.equal(restoredDraws,1);assert.equal(uniform.value,f.light.shadow.map.depthTexture);assert.equal(f.light.shadow.map.width,1024);
});

test('硬件阴影锁定纯深度写入，正常和异常退出均恢复颜色状态',()=>{
 for(const fail of [false,true]){
  const f=fixture(),events=[],color={setMask:value=>events.push(['mask',value]),setLocked:value=>events.push(['lock',value])};
  f.view.renderer.state={buffers:{color}};f.view.renderer.getContext().colorMask=(...mask)=>events.push(['gl',...mask]);
  f.view.renderer.shadowMap.render=()=>{events.push('draw');if(fail)throw Error('render failed');};
  assert.equal(hardwareSoftShadow(f.view),true);
  if(fail)assert.throws(()=>f.view.renderer.shadowMap.render(),/render failed/);else f.view.renderer.shadowMap.render();
  assert.deepEqual(events,[['mask',false],['lock',true],['gl',false,false,false,false],'draw',['lock',false],['mask',true],['gl',true,true,true,true]]);
 }
});
