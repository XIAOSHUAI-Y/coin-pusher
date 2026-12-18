import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {walletAnchor,flightPosition} from '../src/flight.js';
test('飞币终点在不同分辨率与留边窗口下均落入实际钱包，起终点连续',()=>{
 const camera=new THREE.PerspectiveCamera(19.2,16/9,.1,100);camera.position.set(0,17.4,40);camera.lookAt(0,3.25,-.25);
 for(const [width,height,top]of[[1280,720,0],[1920,1080,0],[3840,2160,0],[1280,720,40]]){
  const viewport={left:0,top,width,height},target={left:width*.88,top:top+height*.31,width:width*.04,height:height*.035};
  const end=walletAnchor(camera,viewport,target),projected=end.clone().project(camera),x=(projected.x+1)/2*width,y=top+(1-projected.y)/2*height;
  assert.ok(Math.abs(x-target.left-target.width/2)<1e-8);assert.ok(Math.abs(y-target.top-target.height/2)<1e-8);
  const start=new THREE.Vector3(-2,-1.28,4.08),point=new THREE.Vector3();assert.ok(flightPosition(start,end,0,point).distanceTo(start)<1e-10);assert.ok(flightPosition(start,end,1,point).distanceTo(end)<1e-10);
 }
});
