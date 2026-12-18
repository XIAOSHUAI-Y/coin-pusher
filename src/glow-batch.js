import * as THREE from 'three';

// 与 Three r128 的透明绘制排序一致；合批节点沿用第一枚原光晕的排序身份。
function transparentOrder(a,b){return a.groupOrder-b.groupOrder||a.renderOrder-b.renderOrder||b.z-a.z||a.id-b.id;}
export class GlowBatch {
  /** 只合并透明排序中连续的灯带光晕，玻璃、文字和活动部件仍保持原来的遮挡次序。 */
  constructor(lamps,scene,camera,renderer){
    this.scene=scene;this.camera=camera;this.sources=new Set(lamps.map(l=>l.sprite));this.pool=[];this.items=[];this.itemPool=[];this.projection=new THREE.Matrix4();this.point=new THREE.Vector3();this.modelView=new THREE.Matrix4();this.dirty=true;this.assignments=[];this.watched=new WeakSet();this.records=[];this.cameraState=[];
    for(const sprite of this.sources)sprite.visible=false;
    this.material=lamps[0].sprite.material.clone();this.material.opacity=1;
    // 继续使用 SpriteMaterial 的贴图解码、色调映射和混合，仅把位置、缩放、透明度改为实例属性。
    this.material.onBeforeCompile=shader=>{
      shader.vertexShader='attribute vec3 glowViewPosition;\nattribute vec2 glowScale;\nattribute float glowOpacity;\nvarying float vGlowOpacity;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('vec4 mvPosition = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );','vec4 mvPosition = vec4( glowViewPosition, 1.0 ); vGlowOpacity = glowOpacity;');
      shader.vertexShader=shader.vertexShader.replace(/vec2 scale;[\s\S]*?#ifndef USE_SIZEATTENUATION/,'vec2 scale = glowScale;\n#ifndef USE_SIZEATTENUATION');
      shader.fragmentShader='varying float vGlowOpacity;\n'+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );','vec4 diffuseColor = vec4( diffuse, vGlowOpacity );');
    };
    this.material.customProgramCacheKey=()=> 'coin-pusher-lamp-glow-v1';
    renderer.setTransparentSort((a,b)=>a.groupOrder-b.groupOrder||a.renderOrder-b.renderOrder||b.z-a.z||(a.object.userData.glowSourceId??a.id)-(b.object.userData.glowSourceId??b.id));
  }
  invalidate(){this.dirty=true;}
  /** 结构变动时主动失效；稳定帧只检查透明节点和祖先，不再次扫描不透明机身。 */
  watch(node){
    if(this.watched.has(node)||node.userData.glowBatch)return;this.watched.add(node);
    const batch=this;
    for(const name of ['add','remove']){
      const prior=node[name];node[name]=function(...children){batch.invalidate();return prior.apply(this,children);};
    }
  }
  unchanged(){
    for(let i=0;i<16;i++)if(this.camera.projectionMatrix.elements[i]!==this.cameraState[i]||this.camera.matrixWorldInverse.elements[i]!==this.cameraState[i+16])return false;
    for(const record of this.records){
      const {node,source,matrix,visible,renderOrder,layer,transparent,materialVisible}=record;
      if(node.visible!==visible||node.renderOrder!==renderOrder||node.layers.mask!==layer||node.material?.transparent!==transparent||node.material?.visible!==materialVisible)return false;
      if(source){const m=node.matrixWorld.elements;if(m[12]!==matrix[12]||m[13]!==matrix[13]||m[14]!==matrix[14])return false;}
    }
    // 活动透明件（如横移 SPIN 光晕与绕轨车头灯）仅在投影深度跨越相邻排序位时才需要重建批次。
    for(const item of this.items){
      if(item.source)continue;
      this.point.setFromMatrixPosition(item.node.matrixWorld).applyMatrix4(this.projection);
      item.z=this.point.z;
    }
    for(let i=1;i<this.items.length;i++)if(transparentOrder(this.items[i-1],this.items[i])>0)return false;
    return true;
  }
  updateDynamic(){
    for(const {sprite,mesh,index}of this.assignments){
      const a=mesh.geometry.attributes,scale=a.glowScale,opacity=a.glowOpacity;
      if(scale.getX(index)!==Math.fround(sprite.scale.x)||scale.getY(index)!==Math.fround(sprite.scale.y)){scale.setXY(index,sprite.scale.x,sprite.scale.y);scale.needsUpdate=true;}
      if(opacity.getX(index)!==Math.fround(sprite.material.opacity)){opacity.setX(index,sprite.material.opacity);opacity.needsUpdate=true;}
    }
  }
  makeBatch(){
    const capacity=this.sources.size,geometry=new THREE.InstancedBufferGeometry();
    geometry.setIndex([0,1,2,0,2,3]);geometry.setAttribute('position',new THREE.Float32BufferAttribute([-.5,-.5,0,.5,-.5,0,.5,.5,0,-.5,.5,0],3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,1,1,0,1],2));
    for(const[name,size]of [['glowViewPosition',3],['glowScale',2],['glowOpacity',1]])geometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(capacity*size),size).setUsage(THREE.DynamicDrawUsage));
    const mesh=new THREE.Mesh(geometry,this.material);mesh.center=new THREE.Vector2(.5,.5);mesh.frustumCulled=false;mesh.userData.glowBatch=true;this.scene.add(mesh);this.pool.push(mesh);return mesh;
  }
  update(){
    const {scene,camera}=this;scene.updateMatrixWorld();camera.updateMatrixWorld();if(!this.dirty&&this.unchanged()){this.updateDynamic();return;}
    this.assignments.length=0;this.records.length=0;const tracked=new Set();
    this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);this.items.length=0;
    const collect=(node,groupOrder)=>{
      if(node.userData.glowBatch)return;
      this.watch(node);
      const source=this.sources.has(node);
      if(source||node.material?.transparent||!node.visible){for(let parent=node;parent;parent=parent.parent)tracked.add(parent);}
      if(!node.visible&&!source)return;
      if(node.isGroup)groupOrder=node.renderOrder;
      if(node.layers.test(camera.layers)&&(node.isMesh||node.isSprite)&&node.material?.transparent&&node.material.visible){
        this.point.setFromMatrixPosition(node.matrixWorld).applyMatrix4(this.projection);
        const index=this.items.length,item=this.itemPool[index]||(this.itemPool[index]={});
        item.node=node;item.source=source;item.groupOrder=groupOrder;item.renderOrder=node.renderOrder;item.z=this.point.z;item.id=node.id;this.items.push(item);
      }
      for(const child of node.children)collect(child,groupOrder);
    };
    collect(scene,0);this.items.sort(transparentOrder);
    for(const node of tracked)this.records.push({node,source:this.sources.has(node),matrix:node.matrixWorld.elements.slice(),visible:node.visible,renderOrder:node.renderOrder,layer:node.layers.mask,transparent:node.material?.transparent,materialVisible:node.material?.visible});
    this.cameraState=[...camera.projectionMatrix.elements,...camera.matrixWorldInverse.elements];
    let batchCount=0,mesh=null,count=0;
    const finish=()=>{if(!mesh)return;mesh.updateMatrixWorld(true);mesh.geometry.instanceCount=count;for(const attr of Object.values(mesh.geometry.attributes))if(attr.isInstancedBufferAttribute){attr.updateRange.offset=0;attr.updateRange.count=count*attr.itemSize;attr.needsUpdate=true;}mesh=null;};
    for(const item of this.items){
      if(!item.source){finish();continue;}
      const sprite=item.node;
      if(!mesh){mesh=this.pool[batchCount]||this.makeBatch();batchCount++;count=0;mesh.visible=true;mesh.position.setFromMatrixPosition(sprite.matrixWorld);mesh.renderOrder=item.renderOrder;mesh.userData.glowSourceId=item.id;}
      this.modelView.multiplyMatrices(camera.matrixWorldInverse,sprite.matrixWorld);const m=this.modelView.elements,a=mesh.geometry.attributes;
      a.glowViewPosition.setXYZ(count,m[12],m[13],m[14]);
      // 机台灯带全部挂在 scene 根节点，世界缩放与灯带缩放一致。
      this.assignments.push({sprite,mesh,index:count});a.glowScale.setXY(count,sprite.scale.x,sprite.scale.y);a.glowOpacity.setX(count,sprite.material.opacity);count++;
    }
    finish();for(let i=batchCount;i<this.pool.length;i++)this.pool[i].visible=false;this.dirty=false;
  }
}
