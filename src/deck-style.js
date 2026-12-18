import * as THREE from 'three';
import {normalMapFromHeight} from './normal-map.js';
import {steelTexture} from './coin-art.js';
import {wingSection,wingReturnSurface,wingEnd,EDGE_LAMP,rearShoulders,feedReceiverSurface,controlEdgeSurface,sideCoverSurface,upperWingSurface,sideChannelEndSurface} from './deck.js';
import {drainSurface} from './drain.js';

/** 实机式折板侧翼：直线转折、嵌入前台的平收口和带窄入口的金属内沿。 */
export function buildDeckStyle(view,config){
  const back=-2.35,patternBack=-2.96,front=wingEnd(config);
  // 肩台与侧翼共用展开坐标，纹样跨过后框衔接处连续铺设。
  const patternUV=positions=>{
    const uv=[],profile=wingSection(config,back),width=profile.outer-profile.inner;
    for(let i=0;i<positions.length;i+=3)uv.push(.15+.70*(Math.abs(positions[i])-(profile.outer-width))/width,(positions[i+2]-patternBack+.55*(positions[i+1]-.78))/(front-patternBack+.55*(wingSection(config,front).y-.78)));
    return new THREE.Float32BufferAttribute(uv,2);
  };
  const enamel=new THREE.MeshPhysicalMaterial({color:0x93140d,metalness:.20,roughness:.30,clearcoat:.46,clearcoatRoughness:.18});
  enamel.color.convertSRGBToLinear();
  // 两张标准材质贴图即使绑定同一纹理，默认 shader 仍会采样两次，显式复用一次 ORM 结果。
  enamel.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`float roughnessFactor = roughness;
      #ifdef USE_ROUGHNESSMAP
        vec4 wingORM = texture2D( roughnessMap, vUv );
        roughnessFactor *= wingORM.g;
      #endif`).replace('#include <metalnessmap_fragment>',`float metalnessFactor = metalness;
      #ifdef USE_METALNESSMAP
        metalnessFactor *= wingORM.b;
      #endif`);
  };
  enamel.customProgramCacheKey=()=> 'wing-orm-v1';
  // 色彩、压纹高度、粗糙度与金属度共用同一张生成稿的金色区域，避免只有平涂图案。
  view.assets.load('./assets/wing-enamel-v2.webp',map=>{
    map.encoding=THREE.sRGBEncoding;map.generateMipmaps=true;map.minFilter=THREE.LinearMipmapLinearFilter;map.anisotropy=Math.min(4,view.renderer.capabilities.getMaxAnisotropy());
    const c=document.createElement('canvas');c.width=256;c.height=1024;const ctx=c.getContext('2d');ctx.drawImage(map.image,0,0,c.width,c.height);
    const pixels=ctx.getImageData(0,0,c.width,c.height),height=ctx.createImageData(c.width,c.height),orm=ctx.createImageData(c.width,c.height);
    for(let i=0;i<pixels.data.length;i+=4){
      const r=pixels.data[i],g=pixels.data[i+1],b=pixels.data[i+2],gold=Math.max(0,Math.min(1,(g/Math.max(1,r)-.32)/.40))*(1-b/Math.max(1,r)),grain=((i*13>>>3)%17-8);
      const h=22+gold*170+(r-g)*.18+grain*.4,q=66+gold*43+grain,m=18+gold*220;
      for(let ch=0;ch<3;ch++)height.data[i+ch]=h;height.data[i+3]=255;orm.data[i]=255;orm.data[i+1]=q;orm.data[i+2]=m;orm.data[i+3]=255;
    }
    const mask=data=>{const canvas=document.createElement('canvas');canvas.width=c.width;canvas.height=c.height;canvas.getContext('2d').putImageData(data,0,0);const t=new THREE.CanvasTexture(canvas);t.encoding=THREE.LinearEncoding;t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;t.anisotropy=1;return t;};
    enamel.color.setRGB(1,1,1);enamel.map=map;const heightMap=mask(height);enamel.normalMap=normalMapFromHeight(heightMap,{strength:.004});enamel.normalScale=new THREE.Vector2(1,1/(front-patternBack));heightMap.dispose();const ormMap=mask(orm);enamel.roughnessMap=enamel.metalnessMap=ormMap;enamel.roughness=1;enamel.metalness=1;enamel.needsUpdate=true;
    view.deckStyle.material='embossed-enamel';view.invalidate();
  });
  // 内侧立面有自己的 PBR 钢材响应；直接接入正式钢板贴图，保持金属反射而非自发光白面。
  const steel=new THREE.MeshStandardMaterial({color:0xd5d8d9,metalness:.55,roughness:.36,envMapIntensity:1.2,side:THREE.DoubleSide});steel.color.convertSRGBToLinear();
  // 与台面共用钢材色与贴图；中性遮蔽随深度渐变，避免内腔变成另一种深色材料。
  const lining=view.materials.drainInside;lining.color.setRGB(.95,.96,.98);lining.metalness=.50;lining.roughness=.65;lining.envMapIntensity=1.25;lining.side=THREE.DoubleSide;lining.vertexColors=true;
  const shadeInterior=(mesh,material=lining)=>{
    const geometry=mesh.geometry,positions=geometry.attributes.position,normals=geometry.attributes.normal,uv=[],colors=[],p=new THREE.Vector3(),n=new THREE.Vector3();
    mesh.updateMatrixWorld(true);const normalMatrix=new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    for(let i=0;i<positions.count;i++){
      p.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);n.fromBufferAttribute(normals,i).applyMatrix3(normalMatrix);
      const x=Math.abs(n.x),y=Math.abs(n.y),z=Math.abs(n.z);
      // 立板采用自身平面展开，防止 XZ 投影把整块竖板压成一行纹理。
      const u=y>=x&&y>=z?p.x:x>z?p.z:p.x,v=y>=x&&y>=z?p.z:p.y;
      uv.push((u+config.halfWidth)/(config.halfWidth*2),(v-config.floorBack)/(config.front-config.floorBack));
      const shade=Math.max(.28,Math.min(.68,.65+p.y*.34));let warm=0;
      for(const side of [-1,1]){
        const dx=side*3.90-p.x,dy=.35-p.y,dz=config.drainStart+(front-config.drainStart)*.48-p.z,distance=Math.hypot(dx,dy,dz);
        // 沿用原 PointLight 的有限距离衰减，法线朝向决定内腔受光层次。
        if(distance>0&&distance<2.8)warm+=.18*Math.pow(1-distance/2.8,1.2)*Math.max(0,(n.x*dx+n.y*dy+n.z*dz)/distance);
      }
      colors.push(shade+warm,shade+warm*.776,shade+warm*.503);
    }
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));mesh.material=material;mesh.receiveShadow=Array.isArray(material);return mesh;
  };
  // 后方顶盖与底部机芯也是俯视洞口可见的内腔，和衬板共用完整材质路径。
  for(const mesh of view.scene.children)if(mesh.material===lining)shadeInterior(mesh);
  view.assets.load('./assets/metal-surfaces-v2.webp',atlas=>{const map=steelTexture(atlas);map.anisotropy=Math.min(4,view.renderer.capabilities.getMaxAnisotropy());for(const material of[steel,lining]){material.map=map;material.normalMap=view.materials.floor.normalMap;material.normalScale=view.materials.floor.normalScale.clone().multiplyScalar(material===lining?1/3:5/6);material.needsUpdate=true;}view.invalidate();});
  const metal=(points,material,indices=[0,1,2,0,2,3])=>{
    const positions=points.flatMap(p=>p.toArray()),geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setIndex(indices);geometry.computeVertexNormals();
    const mesh=new THREE.Mesh(geometry,material);mesh.castShadow=mesh.receiveShadow=true;view.scene.add(mesh);return mesh;
  };
  // 承币顶面沿用原材质，垂直面使用漫反射更充分的拉丝钢，消除侧口附近的黑色镜面反射。
  const pusherGeometry=view.pusher.geometry,top=[],sides=[];
  for(const group of pusherGeometry.groups){const target=group.materialIndex===2?top:sides;for(let i=group.start;i<group.start+group.count;i++)target.push(pusherGeometry.index.getX(i));}
  pusherGeometry.setIndex([...top,...sides]);pusherGeometry.clearGroups();pusherGeometry.addGroup(0,top.length,0);pusherGeometry.addGroup(top.length,sides.length,1);view.pusher.material=[view.materials.floor,steel];
  const deckGeometry=view.lowerDeck.geometry,deckTop=[],deckSides=[],deckInside=[];
  for(let i=0;i<deckGeometry.attributes.position.count;i+=3){
    const normal=deckGeometry.attributes.normal.getY(i),z=(deckGeometry.attributes.position.getZ(i)+deckGeometry.attributes.position.getZ(i+1)+deckGeometry.attributes.position.getZ(i+2))/3;
    (normal>.9?deckTop:normal<-.9||z>=config.drainStart-1e-5&&z<=front-.12+1e-5?deckInside:deckSides).push(i,i+1,i+2);
  }
  deckGeometry.setIndex([...deckTop,...deckSides,...deckInside]);deckGeometry.clearGroups();deckGeometry.addGroup(0,deckTop.length,0);deckGeometry.addGroup(deckTop.length,deckSides.length,1);deckGeometry.addGroup(deckTop.length+deckSides.length,deckInside.length,2);shadeInterior(view.lowerDeck,[view.materials.floor,steel,lining]);
  // 接币槽和两侧导向件统一拉丝钢；侧翼的珐琅材质保留。
  const receiver=feedReceiverSurface(config);
  // 顶面共享法线形成真实折弯；底裙边独立保留硬边，两者共用一份碰撞顶点。
  for(const top of[true,false]){
    const mesh=view.surfaceMesh({vertices:receiver.vertices,indices:top?receiver.indices.slice(0,receiver.topIndexCount):receiver.indices.slice(receiver.topIndexCount)},'floor',{smooth:top});mesh.material=steel;
  }
  // 承币板的实体钢边直接构成口沿；另贴窄钢条会在侧壁交界露出碎片状尖边。
  for(const side of[-1,1]){
    const wingTops=[];
    for(const shoulder of rearShoulders(config,side)){
      const mesh=view.surfaceMesh(shoulder,'floor',{smooth:true});mesh.material=steel;mesh.geometry.setAttribute('uv',patternUV(mesh.geometry.attributes.position.array));
    }
    const wingSurfaces=[upperWingSurface(config,side),sideCoverSurface(config,side)],rows=[];
    for(const surface of wingSurfaces){
      const top=metal(surface.points.map(p=>new THREE.Vector3(...p)),enamel,surface.indices.slice(0,surface.topIndexCount));top.geometry.setAttribute('uv',patternUV(top.geometry.attributes.position.array));wingTops.push(top);
      for(let i=0;i<surface.points.length;i+=2){const p=surface.points[i];if(rows.at(-1)!==p[2])rows.push(p[2]);}
    }
    const trim=[],outer=[],outerRail=[],stripIndices=[];
    for(const z of rows){
      const p=wingSection(config,z),rise=.03*(p.outerY-p.y)/(p.outer-p.inner);
      trim.push(new THREE.Vector3(side*(p.inner-.03),p.y+.008-rise,z),new THREE.Vector3(side*(p.inner+.03),p.y+.008+rise,z));
      outer.push(new THREE.Vector3(side*p.outer,p.outerY,z),new THREE.Vector3(side*p.outer,-.08,z));outerRail.push(new THREE.Vector3(side*p.outer,p.outerY,z));
    }
    for(let i=0;i<rows.length-1;i++){const a=i*2;stripIndices.push(a,a+2,a+3,a,a+3,a+1);}
    if(side<0)for(let i=0;i<stripIndices.length;i+=3)[stripIndices[i+1],stripIndices[i+2]]=[stripIndices[i+2],stripIndices[i+1]];
    metal(trim,steel,stripIndices);
    const skirt=metal(outer,enamel,stripIndices);skirt.geometry.setAttribute('uv',patternUV(skirt.geometry.attributes.position.array));
    const rail=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outerRail),96,.012,6,false),view.materials.gold);rail.castShadow=rail.receiveShadow=true;view.scene.add(rail);
    // 下滑面、板厚、腔壁和机芯都使用处于阴影中的同一种台面钢材。
    shadeInterior(view.surfaceMesh(drainSurface(config,side),'floor',{smooth:true}));
    // 侧翼真实板厚的下表面及侧槽内壁均包覆钢板，避免从入口直接看到空壳背景。
    const cover=sideCoverSurface(config,side),lined=[];
    for(let i=0;i<cover.indices.length;i+=3){const face=cover.indices.slice(i,i+3);if(face.some(id=>id>=cover.points.length))lined.push(...face);}
    shadeInterior(view.surfaceMesh({vertices:cover.vertices,indices:lined},'floor'));
    const wall=view.game.world.bodies.find(b=>b.kind==='drainWall'&&b.position.x*side>0),half=wall.shapes[0].halfExtents;
    const innerCase=shadeInterior(view.box([half.x*2,half.y*2,half.z*2],wall.position.toArray(),'floor'));innerCase.castShadow=false;
    // 外壳承重梁的内表面包钢，红金外饰保留；侧槽视线内不会露出黄色梁截面。
    shadeInterior(view.box([.022,.38,front-config.drainStart],[side*(config.halfWidth-.012),.10,(front+config.drainStart)/2],'floor'));
    // 顶面由承币板覆盖，封板只显示侧面，避免共面叠层在洞口后沿形成三角碎边。
    const end=sideChannelEndSurface(config,side),endSides=[];
    for(let i=0;i<end.indices.length;i+=3){const face=end.indices.slice(i,i+3);if(!face.every(id=>end.vertices[id*3+1]===0))endSides.push(...face);}
    shadeInterior(view.surfaceMesh({vertices:end.vertices,indices:endSides},'floor'));
    view.surfaceMesh(controlEdgeSurface(config,side),'yellow');
    // 一二层接触立面使用连续拉丝钢，落币缝藏在立面下缘。
    const returned=wingReturnSurface(config,side),g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(returned.vertices,3));g.setIndex(returned.indices);g.computeVertexNormals();
    g.setAttribute('uv',new THREE.Float32BufferAttribute(returned.vertices.flatMap((n,i)=>i%3===0?[(returned.vertices[i+2]-back)/(front-back),(returned.vertices[i+1]-.115)/(wingSection(config,back).y-.115)]:[]),2));
    const innerWall=new THREE.Mesh(g,steel);innerWall.receiveShadow=false;view.scene.add(innerWall);
    // 灯座贴合真实三角面。插值截面与折板面有高度差，沿全局 Y 装配还会造成斜面穿插。
    const ray=new THREE.Raycaster(),up=new THREE.Vector3(0,1,0);
    for(const top of wingTops)top.updateMatrixWorld(true);
    for(let i=0;i<8;i++){
      const z=back+.22+(front-back-.42)*i/7;
      ray.set(new THREE.Vector3(side*4,2,z),new THREE.Vector3(0,-1,0));const [hit]=ray.intersectObjects(wingTops);
      const mount=new THREE.Group();mount.position.copy(hit.point);mount.quaternion.setFromUnitVectors(up,hit.face.normal);view.scene.add(mount);
      view.cylinder(EDGE_LAMP.socketRadius,.014,[0,.007,0],'gold',mount);view.cylinder(EDGE_LAMP.insetRadius,.014,[0,.016,0],'dark',mount);
      view.lamp([0,.026,0],EDGE_LAMP.radius,mount,.30*(1-i/7));view.lamps[view.lamps.length-1].edgeRun=true;
    }
    // 尾端落进按钮台的面层，直收口两侧由同色封板连接机身。
    // 金属内翼直接落入完整按钮台后沿，装饰包边绕过整块平台，无独立悬空尾片。
  }
  const face=new THREE.Mesh(new THREE.BoxGeometry(config.lowerHalfWidth*2-.12,.90,.035),view.materials.chute);face.position.set(0,-.48,config.front-.035);face.receiveShadow=true;view.scene.add(face);
  view.deckStyle={outline:'folded',drops:'vertical',upperWidth:config.upperHalfWidth*2,upperRatio:config.upperHalfWidth/config.lowerHalfWidth,guidedDrop:'closed-receiver',feedColumn:'projected',sideMouths:'shadowed-deck-steel',lamps:16,pattern:'railway-embossed-v2',patternJoint:'continuous',joint:'control-corner',rearJoint:'boxed-shoulder',lampRadius:EDGE_LAMP.radius,lampRun:'unified'};
}
