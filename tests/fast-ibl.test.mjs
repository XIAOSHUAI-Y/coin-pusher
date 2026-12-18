import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {FastIBL,linearCubeUVChunk} from '../src/fast-ibl.js';
import {hardwareSoftShadow} from '../src/hardware-shadow.js';
function fixture({webgl2=true,complete=true,renderError=false,glError=0}={}){
 const previous={name:'prior'},viewport=new THREE.Vector4(1,2,3,4),scissor=new THREE.Vector4(5,6,7,8),seen=[];let target=previous,test=true;
 const renderer={capabilities:{isWebGL2:webgl2},autoClear:true,getContext:()=>({FRAMEBUFFER:1,FRAMEBUFFER_COMPLETE:2,NO_ERROR:0,getExtension:()=>true,checkFramebufferStatus:()=>complete?2:0,getError:()=>glError}),getRenderTarget:()=>target,setRenderTarget:value=>target=value,getViewport:out=>out.copy(viewport),getScissor:out=>out.copy(scissor),getScissorTest:()=>test,setViewport:value=>viewport.copy(value),setScissor:value=>scissor.copy(value),setScissorTest:value=>test=value,render:scene=>{seen.push(scene.children[0].material);if(renderError)throw Error('driver');}};
 const source=new THREE.WebGLRenderTarget(768,768);let disposed=0;source.addEventListener('dispose',()=>disposed++);
 return {renderer,source,seen,previous,viewport,scissor,current:()=>target,scissorTest:()=>test,disposed:()=>disposed};
}

test('WebGL2 一次解码 PMREM 为可线性过滤 HalfFloat 目标并完整恢复渲染状态',()=>{
 const f=fixture(),ibl=new FastIBL(f.renderer),target=ibl.convert(f.source);
 assert.notEqual(target,f.source);assert.equal(f.disposed(),1);assert.equal(ibl.enabled.value,true);
 assert.equal(target.width,768);assert.equal(target.height,768);assert.equal(target.texture.type,THREE.HalfFloatType);assert.equal(target.texture.format,THREE.RGBAFormat);assert.equal(target.texture.encoding,THREE.LinearEncoding);assert.equal(target.texture.mapping,THREE.CubeUVReflectionMapping);assert.equal(target.texture.minFilter,THREE.LinearFilter);assert.equal(target.texture.magFilter,THREE.LinearFilter);assert.equal(target.texture.generateMipmaps,false);assert.equal(target.depthBuffer,false);assert.equal(target.stencilBuffer,false);
 assert.equal(f.current(),f.previous);assert.equal(f.scissorTest(),true);assert.deepEqual(f.viewport.toArray(),[1,2,3,4]);assert.deepEqual(f.scissor.toArray(),[5,6,7,8]);assert.equal(f.renderer.autoClear,true);
 assert.match(f.seen[0].fragmentShader,/exp2\(rgbe.a\*255.0-128.0\)/);let released=0;target.addEventListener('dispose',()=>released++);ibl.dispose();assert.equal(released,1);assert.equal(ibl.enabled.value,false);
});

test('WebGL1、附件不完整、绘制异常和驱动错误保留 RGBE 软件采样回退',()=>{
 for(const options of [{webgl2:false},{complete:false},{renderError:true},{glError:1282}]){
  const f=fixture(options),ibl=new FastIBL(f.renderer);assert.equal(ibl.convert(f.source),f.source);assert.equal(f.disposed(),0);assert.equal(ibl.enabled.value,false);assert.equal(f.current(),f.previous);assert.equal(f.scissorTest(),true);
 }
});

test('CubeUV 单次采样保持原半像素与各 mip 瓦片偏移，回退着色器完整保留',()=>{
 const fast=linearCubeUVChunk.slice(linearCubeUVChunk.indexOf('if ( fastIblEnabled )'),linearCubeUVChunk.indexOf('float face = getFace( direction );',linearCubeUVChunk.indexOf('return texture2D')));
 assert.equal((fast.match(/texture2D\(/g)??[]).length,1);assert.doesNotMatch(fast,/envMapTexelToLinear/);assert.match(fast,/\( faceSize - 1.0 \) \+ 0.5/);assert.match(linearCubeUVChunk,/vec3 tl = envMapTexelToLinear/);
 // 双线性采样的四点权重在 tile 边缘同样保持在同一面的像素中心范围。
 for(const size of [16,32,64,128,256])for(const u of [0,.01,.23,.5,.999,1]){
  const original=u*(size-1),hardware=original+.5,left=Math.floor(hardware-.5),fraction=hardware-.5-left;
  assert.equal(left,Math.floor(original));assert.ok(Math.abs(fraction-(original-Math.floor(original)))<1e-12);assert.ok(hardware>=.5&&hardware<=size-.5);
 }
});

test('IBL 与硬件阴影钩子链式叠加，上下文重建仍共享同一启用 uniform',()=>{
 const f=fixture(),ibl=new FastIBL(f.renderer),scene=new THREE.Scene(),light=new THREE.DirectionalLight();light.castShadow=true;scene.add(light);
 const material=new THREE.MeshPhysicalMaterial();let prior=0;material.onBeforeCompile=()=>prior++;material.customProgramCacheKey=()=> 'original';scene.add(new THREE.Mesh(new THREE.BoxGeometry(),material));
 f.renderer.shadowMap={render(){}};f.renderer.domElement={addEventListener(){}};
 ibl.patchScene(scene);assert.equal(hardwareSoftShadow({scene,keyLight:light,renderer:f.renderer}),true);ibl.patchScene(scene);
 const shader={uniforms:{},fragmentShader:'#include <cube_uv_reflection_fragment>\n#include <shadowmap_pars_fragment>'};material.onBeforeCompile(shader,f.renderer);
 assert.equal(prior,1);assert.equal(shader.uniforms.fastIblEnabled,ibl.enabled);assert.ok(shader.uniforms.optimizedDirectionalDepth);assert.equal(material.customProgramCacheKey(),'original|linear-cubeuv-v1|pcfsoft-hardware-v1');
 ibl.convert(f.source);assert.equal(shader.uniforms.fastIblEnabled.value,true);ibl.dispose();assert.equal(shader.uniforms.fastIblEnabled.value,false);ibl.convert(new THREE.WebGLRenderTarget(768,768));assert.equal(shader.uniforms.fastIblEnabled.value,true);
});
