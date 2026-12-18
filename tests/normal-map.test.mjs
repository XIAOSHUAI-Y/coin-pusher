import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {heightToNormalPixels,normalMapFromHeight} from '../src/normal-map.js';
const pixels=(width,height,value)=>{const data=new Uint8ClampedArray(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;data[i]=data[i+1]=data[i+2]=value(x,y);data[i+3]=255;}return {width,height,data};};

test('高度转换的平面、横纵坡度保持切线空间方向与单位法线',()=>{
 const flat=heightToNormalPixels(pixels(4,4,()=>100));for(let i=0;i<flat.length;i+=4)assert.deepEqual([...flat.slice(i,i+4)],[128,128,255,255]);
 const slope=heightToNormalPixels(pixels(8,8,(x,y)=>x*10+y*10),{strength:.1}),i=(3*8+3)*4;
 assert.ok(slope[i]<128);assert.ok(slope[i+1]>128);assert.ok(slope[i+2]>250);
 const x=slope[i]/255*2-1,y=slope[i+1]/255*2-1,z=slope[i+2]/255*2-1;assert.ok(Math.abs(Math.hypot(x,y,z)-1)<.01);
});

test('周期拉丝在左右与上下边界使用相邻周期像素',()=>{
 const data=pixels(4,4,(x,y)=>x*30+y*20),wrapped=heightToNormalPixels(data,{repeat:true,strength:.1}),clamped=heightToNormalPixels(data,{strength:.1});
 assert.ok(wrapped[0]>128&&clamped[0]<128);assert.ok(wrapped[1]<128&&clamped[1]>128);
});

test('生成纹理保持线性编码、周期重复及三线性 mipmap，原高度纹理保持不变',()=>{
 const previous=globalThis.document,p=pixels(4,4,()=>100),canvas={width:4,height:4,getContext:()=>({drawImage(){},getImageData:()=>({...p,data:p.data.slice()}),putImageData(){}})};
 globalThis.document={createElement:()=>canvas};
 try{
  const height=new THREE.Texture({width:4,height:4});height.wrapS=height.wrapT=THREE.RepeatWrapping;height.repeat.set(5,2);
  const map=normalMapFromHeight(height);assert.equal(map.type,THREE.UnsignedByteType);assert.equal(map.encoding,THREE.LinearEncoding);assert.equal(map.generateMipmaps,true);assert.equal(map.minFilter,THREE.LinearMipmapLinearFilter);assert.equal(map.anisotropy,1);assert.deepEqual(map.repeat.toArray(),[5,2]);assert.equal(map.wrapS,THREE.RepeatWrapping);assert.notEqual(map.image,height.image);
 }finally{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}
});
