import * as THREE from 'three';

/** 按全部顶点属性的原始位模式去重，保持三角形顺序、UV、法线和材质分组。 */
export function indexExactGeometry(geometry){
  if(geometry.index)return geometry;
  const entries=Object.entries(geometry.attributes);
  const words=entries.map(([,attribute])=>{
    if(attribute.isInterleavedBufferAttribute||!(attribute.array instanceof Float32Array))throw Error('精确索引只接受独立 Float32 顶点属性');
    return new Uint32Array(attribute.array.buffer,attribute.array.byteOffset,attribute.array.length);
  });
  const unique=[],indices=[],lookup=new Map();
  for(let vertex=0;vertex<geometry.attributes.position.count;vertex++){
    let key='';
    for(let a=0;a<entries.length;a++){const size=entries[a][1].itemSize;for(let c=0;c<size;c++)key+=words[a][vertex*size+c]+'/';}
    let index=lookup.get(key);
    if(index===undefined){index=unique.length;lookup.set(key,index);unique.push(vertex);}
    indices.push(index);
  }
  for(const[name,attribute]of entries){
    const array=new Float32Array(unique.length*attribute.itemSize);
    for(let i=0;i<unique.length;i++)for(let c=0;c<attribute.itemSize;c++)array[i*attribute.itemSize+c]=attribute.array[unique[i]*attribute.itemSize+c];
    geometry.setAttribute(name,new THREE.BufferAttribute(array,attribute.itemSize,attribute.normalized));
  }
  geometry.setIndex(indices);return geometry;
}
