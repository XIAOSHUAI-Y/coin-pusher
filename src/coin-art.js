import * as THREE from 'three';
/** 掉落币与奖额图标共用这一块压纹币面，裁成独立纹理以隔离图集相邻素材的 mipmap 渗色。 */
export const COIN_FACE={x:.008,y:.007,width:.484,height:.472};
const steelTextures=new WeakMap();
export function coinFaceTexture(atlas,anisotropy=1){
  const image=atlas.image,c=document.createElement('canvas');c.width=c.height=1024;
  const r=COIN_FACE;c.getContext('2d').drawImage(image,image.width*r.x,image.height*r.y,image.width*r.width,image.height*r.height,0,0,1024,1024);
  const map=new THREE.CanvasTexture(c);map.encoding=THREE.sRGBEncoding;map.generateMipmaps=true;map.minFilter=THREE.LinearMipmapLinearFilter;map.anisotropy=anisotropy;return map;
}

/** 独立钢板纹理避免挤出几何的UV和mipmap采到图集右侧红色车厢。 */
export function steelTexture(atlas){
  // 台面和侧壁裁切同一块钢板，共用画布及GPU纹理，保留同一像素来源。
  if(steelTextures.has(atlas))return steelTextures.get(atlas);
  const image=atlas.image,c=document.createElement('canvas');c.width=c.height=1024;
  c.getContext('2d').drawImage(image,image.width*.015,image.height*.505,image.width*.47,image.height*.48,0,0,1024,1024);
  const map=new THREE.CanvasTexture(c);map.encoding=THREE.sRGBEncoding;map.anisotropy=atlas.anisotropy;steelTextures.set(atlas,map);return map;
}
