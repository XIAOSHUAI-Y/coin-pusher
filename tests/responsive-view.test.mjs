import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { View } from '../src/view.js';
import { RenderQuality } from '../src/render-quality.js';
import {renderViewport} from '../src/render-viewport.js';
import { EXPERIENCE } from '../src/experience.js';

test('横竖屏使用固定完整缓冲，机台与钱包保持原有屏幕位置', () => {
 const oldDocument=globalThis.document,oldWindow=globalThis.window;
 try{
  for(const [width,height,scene,wallet]of[
   [1280,720,{left:12,top:12,width:894,height:696},{left:1140,top:200,width:40,height:24}],
   [320,568,{left:12,top:63,width:296,height:298},{left:270,top:22,width:24,height:28}],
   [390,660,{left:12,top:63,width:366,height:390},{left:330,top:22,width:24,height:28}],
   [390,844,{left:12,top:97,width:366,height:503},{left:330,top:22,width:24,height:28}],
   [430,932,{left:12,top:119,width:406,height:548},{left:370,top:22,width:24,height:28}],
   [844,390,{left:12,top:12,width:582,height:366},{left:760,top:40,width:30,height:24}],
  ]){
   const rect={left:0,top:0,width,height};
   globalThis.document={getElementById:id=>({getBoundingClientRect:()=>id==='game'?rect:wallet})};globalThis.window={devicePixelRatio:2};
   const camera=new THREE.PerspectiveCamera(19.2,16/9,.1,100);camera.position.set(0,EXPERIENCE.look?23:17.4,40);camera.lookAt(0,3.25,-.25);
   let buffer,anchor,gpuViewport;
   const view={camera,quality:new RenderQuality(),container:{clientWidth:scene.width,clientHeight:scene.height,getBoundingClientRect:()=>scene},renderer:{domElement:{style:{}},setPixelRatio(){},setSize:(w,h)=>{buffer=[w,h];},setViewport:(x,y,w,h)=>{gpuViewport={x,y,width:w,height:h};}}};
   for(const expanded of [false,true]){
    View.prototype.resize.call(view);
    const viewport=view.fullRenderRegion;assert.deepEqual(buffer,[viewport.width,viewport.height]);assert.ok(viewport.width<=width&&viewport.height<=height);
    assert.deepEqual(buffer,[width,height]);if(expanded){assert.ok(view.walletTarget.distanceTo(anchor)<1e-8,'裁切和扩展共用相同飞币终点');}else anchor=view.walletTarget.clone();
    const screen=point=>{const p=point.clone().project(camera);return {x:viewport.left+gpuViewport.x+(p.x+1)*gpuViewport.width/2,y:viewport.top+viewport.height-gpuViewport.y-(p.y+1)*gpuViewport.height/2};};
    const center=screen(new THREE.Vector3(0,3.25,-.25));assert.ok(Math.abs(center.x-(scene.left+scene.width/2))<1e-6);assert.ok(Math.abs(center.y-(scene.top+scene.height/2))<1e-6);
    for(const point of[[0,10.1,-2.8],[0,-1.6,4.8],[-4.75,0,4.8],[4.75,0,4.8]]){const p=screen(new THREE.Vector3(...point));assert.ok(p.x>=scene.left&&p.x<=scene.left+scene.width&&p.y>=scene.top&&p.y<=scene.top+scene.height,'顶部火车、底部与两侧轮廓保持完整');}
    const target=screen(view.walletTarget);assert.ok(Math.abs(target.x-(wallet.left+wallet.width/2))<1e-6);assert.ok(Math.abs(target.y-(wallet.top+wallet.height/2))<1e-6);
    if(expanded){const p=view.walletTarget.clone().project(camera);assert.ok(Math.abs(p.x)<=1&&Math.abs(p.y)<=1,'飞币终点位于扩展画布内');}
   }
  }
 }finally{globalThis.document=oldDocument;globalThis.window=oldWindow;}
});

test('手机常态保留原生采样密度，裁切边界对齐真实像素并包含光晕余量',()=>{
 const game={left:0,top:0,width:402,height:714},scene={left:12,top:71.59375,width:378,height:428.90625};
 const v=renderViewport(scene,game,3);
 assert.equal(v.width,402);assert.ok(v.height<520);assert.ok(v.top<=scene.top-32);assert.ok(v.top+v.height>=scene.top+scene.height+32);
 for(const x of[v.left,v.top,v.width,v.height])assert.ok(Math.abs(x*3-Math.round(x*3))<1e-8);
 assert.deepEqual(renderViewport(scene,game,3,true),game);
 for(const ratio of[1,1.25,1.5,2,2.625,3]){const r=renderViewport(scene,game,ratio);assert.equal((r.left-game.left)*ratio%2,0);assert.equal((game.top+game.height-r.top-r.height)*ratio%2,0,'GPU视口原点对齐导数网格');}
 assert.deepEqual(renderViewport(scene,game,1.234),game,'特殊预算保留完整画布');
});


test('连续飞币、到账与重开只改变绘制区域，完整旧范围清除后复用原缓冲',()=>{
 const oldDocument=globalThis.document,oldWindow=globalThis.window;
 try{
  const full={left:0,top:0,width:402,height:714},scene={left:12,top:72,width:378,height:429};
  globalThis.document={getElementById:id=>({getBoundingClientRect:()=>id==='game'?full:{left:330,top:22,width:24,height:28}})};globalThis.window={devicePixelRatio:3};
  let allocations=0,scissor,enabled;
  const camera=new THREE.PerspectiveCamera(19.2,16/9,.1,100);camera.position.set(0,17.4,40);camera.lookAt(0,3.25,-.25);
  const view={camera,quality:new RenderQuality(),container:{clientWidth:scene.width,clientHeight:scene.height,getBoundingClientRect:()=>scene},renderer:{domElement:{style:{}},setPixelRatio(){},setSize:()=>allocations++,setViewport(){},setScissor:(...rect)=>scissor=rect,setScissorTest:value=>enabled=value}};
  View.prototype.resize.call(view);const draw=hasFlights=>View.prototype.updateDrawRegion.call(view,hasFlights),complete=[0,0,402,714];
  draw(false);assert.deepEqual(scissor,complete,'首帧完整清除');draw(false);assert.ok(scissor[3]<714);assert.equal(enabled,true);
  for(let i=0;i<20;i++){draw(true);assert.deepEqual(scissor,complete);draw(false);assert.deepEqual(scissor,complete,'最后一枚飞币消失后清除旧区域');draw(false);assert.ok(scissor[3]<714);}
  assert.equal(allocations,1,'飞币与到账不重设canvas尺寸');
  View.prototype.resize.call(view);draw(false);assert.deepEqual(scissor,complete,'恢复或重新布局后完整清除');assert.equal(allocations,1,'同尺寸重新布局复用缓冲');
 }finally{globalThis.document=oldDocument;globalThis.window=oldWindow;}
});
