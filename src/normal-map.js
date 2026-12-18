import * as THREE from 'three';

/** 中心差分以 UV 长度为单位；repeat 在边界取另一侧像素，避免拉丝接缝。 */
export function heightToNormalPixels({data,width,height},{strength=1,repeat=false}={}){
  const output=new Uint8ClampedArray(width*height*4);
  const sample=(x,y)=>data[((repeat?(y+height)%height:Math.max(0,Math.min(height-1,y)))*width+(repeat?(x+width)%width:Math.max(0,Math.min(width-1,x))))*4]/255;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const nx=-(sample(x+1,y)-sample(x-1,y))*width*.5*strength;
    // Canvas 行向下增长，纹理 UV 的 V 轴向上。
    const ny=(sample(x,y+1)-sample(x,y-1))*height*.5*strength,inv=1/Math.hypot(nx,ny,1),i=(y*width+x)*4;
    output[i]=(nx*inv*.5+.5)*255;output[i+1]=(ny*inv*.5+.5)*255;output[i+2]=(inv*.5+.5)*255;output[i+3]=255;
  }
  return output;
}
export function normalMapFromHeight(heightMap,{strength=1,repeat=heightMap.wrapS===THREE.RepeatWrapping}={}){
  const image=heightMap.image,canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
  const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
  pixels.data.set(heightToNormalPixels(pixels,{strength,repeat}));ctx.putImageData(pixels,0,0);
  const map=new THREE.CanvasTexture(canvas);map.encoding=THREE.LinearEncoding;map.wrapS=heightMap.wrapS;map.wrapT=heightMap.wrapT;map.repeat.copy(heightMap.repeat);
  map.generateMipmaps=true;map.minFilter=THREE.LinearMipmapLinearFilter;map.magFilter=THREE.LinearFilter;map.anisotropy=1;return map;
}
