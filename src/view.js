import {COIN_RIM_SEGMENTS} from './coin-collider.js';
import {FastIBL} from './fast-ibl.js';
import {normalMapFromHeight} from './normal-map.js';
import {BufferGeometryUtils} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {hardwareSoftShadow,installCoinShadowProxy,createCoinShadowProxy} from './hardware-shadow.js';
import {getLanguage} from './i18n.js';
import {drawMagicScreen, SCREEN_SIZE} from './magic-art.js';
import {SceneAssets} from './scene-assets.js';
import {EXPERIENCE, frontZ} from './experience.js';
import * as THREE from 'three';
import {batchLampBulbs,updateLampBulbs} from './lamp-batch.js';
import {InstanceWriter} from './instance-writer.js';
import {GlowBatch} from './glow-batch.js';
import {indexExactGeometry} from './index-geometry.js';
import { rewardFeedback, cabinetLampState } from './feedback.js';
import { walletAnchor, flightPosition } from './flight.js';
import { batchRigidMeshes } from './batch.js';
import {buildDeckStyle} from './deck-style.js';
import {CONTROL_PANEL,EDGE_LAMP,sideGlassSurface,FEED_COLUMN,lowerSections,controlPanelRimSurface} from './deck.js';
import { RenderQuality } from './render-quality.js';
import {renderViewport} from './render-viewport.js';
import { coinFaceTexture, steelTexture } from './coin-art.js';
import { CONFIG, SPIN_FRAME, PEGS, spinPosition, trainPose, trainTipAngle, TRAIN_TRACK_LENGTH } from './game.js';

function texture(draw, width = 1024, height = 512) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const map = new THREE.CanvasTexture(canvas); map.encoding = THREE.sRGBEncoding;map.generateMipmaps=false;map.minFilter=THREE.LinearFilter; return map;
}

/** 机台、奖励装置和物理币共享世界坐标；固定相机保持两层台阶与落槽窗口可见。 */
export class View {
  constructor(container, game, invalidate = () => {}, assets = new SceneAssets()) {
    this.assets=assets;
    this.invalidate=()=>{if(this.scene)this.fastIBL?.patchScene(this.scene);this.glowBatch?.invalidate();invalidate();};this.flightRotation=new THREE.Euler();
    this.game = game; this.container = container; this.lamps=[];this.hadFlights=false;this.needsFullClear=true;
    const canvas = document.createElement('canvas');
    const attrs = { alpha: true, antialias: true, powerPreference: 'high-performance' };
    const context = canvas.getContext('webgl2',attrs) || canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
    if (!context) throw new Error('当前环境无法创建 WebGL 图形上下文。');
    this.renderer = new THREE.WebGLRenderer({ canvas, context, ...attrs });
    this.renderer.setClearColor(0x000000, 0); this.quality=new RenderQuality();
    this.renderer.outputEncoding = THREE.sRGBEncoding; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.02;
    this.installFullClear();
    this.fastIBL=new FastIBL(this.renderer);
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(canvas); this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(19.2, 16/9, 0.1, 100);
    this.camera.position.set(0, EXPERIENCE.look?23.0:17.4, 40); this.camera.lookAt(0, 3.25, -0.25);
    this.scene.add(new THREE.HemisphereLight(0xffe6bc, 0x25202a, .25));
    const key = new THREE.DirectionalLight(0xffedcb, 1.12); key.position.set(-5, 13, 7); this.keyLight=key;key.castShadow=true; key.shadow.mapSize.set(2048,2048);Object.assign(key.shadow.camera,{left:-7.2,right:7.7,top:10.6,bottom:-7.3,near:5.5,far:24});key.shadow.bias=-.0007;key.shadow.normalBias=.015;this.scene.add(key);
    const fill=new THREE.DirectionalLight(0xffdfb5,.32);fill.position.set(-3,4,10);this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xc7e5ff, 0.38); rim.position.set(5, 8, -5); this.scene.add(rim);
    const trayLight=new THREE.PointLight(0xffedcf,1.7,10,1.4);trayLight.position.set(0,4.3,1.4);this.scene.add(trayLight);
    this.materials = {
      yellow: new THREE.MeshPhysicalMaterial({ color: 0xe99b0e, metalness: 0.26, roughness: 0.18, clearcoat: .42, clearcoatRoughness: .19 }),
      red: new THREE.MeshPhysicalMaterial({ color: 0xc30c18, metalness: 0.26, roughness: 0.16, clearcoat: .55 }),
      trainDeck: new THREE.MeshStandardMaterial({color:0x321c13,metalness:.35,roughness:.65,envMapIntensity:.4}),
      trainEnamel: new THREE.MeshStandardMaterial({color:0x790e09,metalness:.24,roughness:.42,envMapIntensity:.38}),
      track: new THREE.MeshStandardMaterial({color:0x27190e,metalness:.05,roughness:.8}),
      dark: new THREE.MeshStandardMaterial({ color: 0x110d0a, metalness: 0.4, roughness: 0.35 }),
      chute: new THREE.MeshStandardMaterial({color:0xc5cbd0,metalness:.48,roughness:.34,emissive:0x4b5055,emissiveIntensity:.20}),
      floor: new THREE.MeshStandardMaterial({ color: 0xd5d8d9, metalness: 0.94, roughness: 0.14 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xffb62e, metalness: 0.88, roughness: 0.22 }),
      glow: new THREE.MeshBasicMaterial({ color: 0xffedc1, toneMapped: false }),
      green: new THREE.MeshBasicMaterial({ color: 0x90e1c5 }),
    };
    for(const mat of Object.values(this.materials)){mat.color.convertSRGBToLinear();if(mat.envMapIntensity!==undefined)mat.envMapIntensity=.75;}
    this.materials.drainInside=new THREE.MeshStandardMaterial({color:0x101419,metalness:.15,roughness:.62});
    this.materials.backpanel=this.materials.floor.clone();this.materials.backpanel.color.setRGB(.065,.027,.012);this.materials.backpanel.roughness=.38;
    this.buildEnvironment(); this.buildCabinet(); this.buildCoins(); this.buildTrain(); this.buildDetails(); this.buildSurfaceArt(); this.loadMetalArt(); this.batchCabinet(); this.lampBatches=batchLampBulbs(this.lamps,this.scene); this.coinWriter=new InstanceWriter(this.coins);this.glowBatch=new GlowBatch(this.lamps,this.scene,this.camera,this.renderer);hardwareSoftShadow(this);installCoinShadowProxy(this);this.fastIBL.patchScene(this.scene);this.resize();
    window.addEventListener('resize', () => this.resize());
    // 全屏、横竖屏和提示区换行都可能改变场景尺寸，统一观察最终布局。
    if(window.ResizeObserver){this.resizeObserver=new ResizeObserver(()=>this.resize());this.resizeObserver.observe(this.container);this.resizeObserver.observe(document.getElementById('balance').parentElement);}
    // 跨显示器、页面缩放和预览窗口切换都会改变DPR，重新订阅当前屏幕密度。
    const watchDensity=()=>{const query=window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);const changed=()=>{query.removeListener(changed);this.resize();watchDensity();};query.addListener(changed);};watchDensity();
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();this.contextLost=true;
      // 在旧上下文失效时释放渲染目标，恢复后由正常路径重建；对局与CPU素材继续保留。
      this.disposeEnvironment();
      this.keyLight.shadow.map?.dispose();this.keyLight.shadow.map=null;
      window.dispatchEvent(new CustomEvent('game-context-lost'));
    });
    // Three 重建常规纹理与缓冲；反射环境来自渲染目标，需重新生成内容，原对局继续保留。
    canvas.addEventListener('webglcontextrestored', () => {
      this.refreshEnvironment().then(()=>{
        this.contextLost=false;this.resize();this.invalidate();
        window.dispatchEvent(new CustomEvent('game-context-restored'));
      }).catch(()=>window.dispatchEvent(new CustomEvent('game-context-failed')));
    });
  }
  box(size, position, material = 'yellow', parent = this.scene) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), this.materials[material]); mesh.position.set(...position); parent.add(mesh); mesh.castShadow=true; mesh.receiveShadow=true; return mesh;
  }
  /** 程序化反射环境给银色台面和烤漆壳提供清楚的高光，资源随代码离线运行。 */
  buildEnvironment() {
    this.refreshEnvironment();
    const ground=new THREE.Mesh(new THREE.PlaneGeometry(16,12),new THREE.ShadowMaterial({opacity:.35}));ground.rotation.x=-Math.PI/2;ground.position.set(0,-2.05,.7);ground.receiveShadow=true;this.scene.add(ground);
  }
  disposeEnvironment(){
    if(this.environment!==this.fastIBL.target)this.environment?.dispose();
    this.fastIBL.dispose();this.environment=null;this.scene.environment=null;
  }
  /** GPU 回收后重新绘制环境贴图；CPU 素材复用，释放上一份渲染目标。 */
  refreshEnvironment() {
    const room=new THREE.Scene();room.background=new THREE.Color(0x161616);
    const panels=[
      [[20,2.1,.1],[0,2.8,-10],[7,7,7]],
      [[8,3.5,.1],[-6,4.8,-10],[5,5,5]],
      [[2,7,.1],[-5,-1.7,10],[5,4.4,3.6]],
      [[1.5,7,.1],[5,-1.7,10],[7,6,5]],
      [[.1,10,2],[-10,5,0],[12,9,6]],
      [[.1,10,2],[10,5,0],[10,9,7]],
      [[5,.1,4],[0,10,-3],[6,5,4]],
    ];
    for(const [size,pos,color]of panels){const mat=new THREE.MeshBasicMaterial();mat.color.setRGB(...color.map(n=>n*.30));const m=new THREE.Mesh(new THREE.BoxGeometry(...size),mat);m.position.set(...pos);room.add(m);}
    return this.assets.load('./assets/arcade-background-v1.webp',map=>{
      map.encoding=THREE.sRGBEncoding;
      const sphere=new THREE.Mesh(new THREE.SphereGeometry(12,48,24),new THREE.MeshBasicMaterial({map,side:THREE.BackSide}));sphere.material.color.setScalar(.18);room.add(sphere);
      const generator=new THREE.PMREMGenerator(this.renderer);const source=generator.fromScene(room,.02);this.disposeEnvironment();const next=this.fastIBL.convert(source);this.environment=next;this.scene.environment=next.texture;generator.dispose();
      room.traverse(n=>{n.geometry?.dispose();n.material?.dispose();});map.dispose();this.invalidate();
    });
  }
  label(text,width,height,position,{color='#ffe8ad',font='bold 80px sans-serif',parent=this.scene}={}) {
    // WebGL 1 使用二次幂纹理和 mipmap；以逻辑高度绘字，避免小铭牌的笔画闪烁与字形拉伸。
    const w=1024,logicalH=Math.max(80,Math.round(w*height/width)),h=2**Math.ceil(Math.log2(logicalH));
    const map=texture(ctx=>{
      ctx.scale(1,h/logicalH);let px=logicalH*.8;ctx.font=font.replace(/\d+px/,`${px}px`);
      const measured=ctx.measureText(text).width;if(measured>w*.94){px*=w*.94/measured;ctx.font=font.replace(/\d+px/,`${px}px`);}
      ctx.fillStyle=color;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,w/2,logicalH/2);
    },w,h);map.generateMipmaps=true;map.minFilter=THREE.LinearMipmapLinearFilter;
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(width,height),new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false}));mesh.position.set(...position);parent.add(mesh);return mesh;
  }
  rounded(size,position,material='yellow',radius=.1,parent=this.scene) {
    const [w,h,d]=size,r=Math.min(radius,w/2,h/2),shape=new THREE.Shape();
    shape.moveTo(-w/2+r,-h/2);shape.lineTo(w/2-r,-h/2);shape.quadraticCurveTo(w/2,-h/2,w/2,-h/2+r);shape.lineTo(w/2,h/2-r);shape.quadraticCurveTo(w/2,h/2,w/2-r,h/2);shape.lineTo(-w/2+r,h/2);shape.quadraticCurveTo(-w/2,h/2,-w/2,h/2-r);shape.lineTo(-w/2,-h/2+r);shape.quadraticCurveTo(-w/2,-h/2,-w/2+r,-h/2);
    const geometry=new THREE.ExtrudeGeometry(shape,{depth:d,bevelEnabled:true,bevelSize:.025,bevelThickness:.025,bevelSegments:2,steps:1,curveSegments:5});geometry.translate(0,0,-d/2);
    // ExtrudeGeometry默认UV使用局部长度，归一化后纹理才与部件尺寸无关。
    const uv=geometry.attributes.uv;let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity;
    for(let i=0;i<uv.count;i++){u0=Math.min(u0,uv.getX(i));u1=Math.max(u1,uv.getX(i));v0=Math.min(v0,uv.getY(i));v1=Math.max(v1,uv.getY(i));}
    for(let i=0;i<uv.count;i++)uv.setXY(i,(uv.getX(i)-u0)/(u1-u0||1),(uv.getY(i)-v0)/(v1-v0||1));
    const mesh=new THREE.Mesh(geometry,this.materials[material]);mesh.position.set(...position);mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh;
  }
  /** 板件默认保留硬边；连续放样坡面共享法线，避免露出三角剖分的对角线。 */
  surfaceMesh(surface,material,{smooth=false}={}){
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(surface.vertices,3));geometry.setIndex(Array.from(surface.indices));
    const uv=[];for(let i=0;i<surface.vertices.length;i+=3)uv.push((surface.vertices[i]+CONFIG.halfWidth)/(CONFIG.halfWidth*2),(surface.vertices[i+2]-CONFIG.floorBack)/(CONFIG.front-CONFIG.floorBack));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));const flat=smooth?geometry:geometry.toNonIndexed();if(!smooth)geometry.dispose();flat.computeVertexNormals();
    const mesh=new THREE.Mesh(flat,this.materials[material]);mesh.receiveShadow=true;this.scene.add(mesh);return mesh;
  }
  cylinder(radius,length,position,material='floor',parent=this.scene,axis='y') {
    const m=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,length,20),this.materials[material]);m.position.set(...position);if(axis==='z')m.rotation.x=Math.PI/2;if(axis==='x')m.rotation.z=Math.PI/2;m.castShadow=m.receiveShadow=true;parent.add(m);return m;
  }
  bar(a,b,r,material='red',parent=this.scene) {
    const from=new THREE.Vector3(...a),to=new THREE.Vector3(...b),delta=to.clone().sub(from);
    const mesh=this.cylinder(r,delta.length(),from.clone().add(to).multiplyScalar(.5).toArray(),material,parent);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());return mesh;
  }
  star(radius,position,material='gold',parent=this.scene) {
    const shape=new THREE.Shape();for(let i=0;i<10;i++){const a=Math.PI/2+i*Math.PI/5,r=i%2?radius*.43:radius;const x=Math.cos(a)*r,y=Math.sin(a)*r;if(i===0)shape.moveTo(x,y);else shape.lineTo(x,y);}shape.closePath();
    const mesh=new THREE.Mesh(new THREE.ExtrudeGeometry(shape,{depth:.04,bevelEnabled:true,bevelThickness:.015,bevelSize:.015,bevelSegments:1,steps:1}),this.materials[material]);mesh.position.set(...position);parent.add(mesh);return mesh;
  }
  lamp(position,r=.055,parent=this.scene,stripPhase) {
    const m=new THREE.Mesh(new THREE.SphereGeometry(r,8,6),this.materials.glow.clone());m.position.set(...position);parent.add(m);
    if(!this.haloMap)this.haloMap=texture((ctx,w,h)=>{const g=ctx.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);g.addColorStop(0,'#fff3bd99');g.addColorStop(.2,'#ffc14f44');g.addColorStop(1,'#ff940000');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);},64,64);
    const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:this.haloMap,color:0xffb94d,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));sprite.position.set(...position);sprite.scale.setScalar(r*9);sprite.material.opacity=.38;parent.add(sprite);
    this.lamps.push({bulb:m,sprite,phase:stripPhase??Math.max(0,Math.min(1,(position[1]-.4)/9.2)),baseScale:r*9,power:0,mode:'idle'});
  }
  /** 翼轮徽章沿用铁路主题，轮毂、双圈与阶梯翼片分别形成近看细节和远看轮廓。 */
  railEmblem(radius,position,parent=this.scene) {
    const g=new THREE.Group();g.position.set(...position);parent.add(g);
    this.cylinder(radius,.026,[0,0,0],'gold',g,'z');
    this.cylinder(radius*.79,.032,[0,0,.02],'red',g,'z');
    const ring=new THREE.Mesh(new THREE.TorusGeometry(radius*.62,radius*.08,6,24),this.materials.gold);ring.position.z=.048;g.add(ring);
    this.cylinder(radius*.20,.035,[0,0,.045],'gold',g,'z');
    for(let i=0;i<8;i++){const a=i*Math.PI/4;this.bar([Math.cos(a)*radius*.22,Math.sin(a)*radius*.22,.047],[Math.cos(a)*radius*.57,Math.sin(a)*radius*.57,.047],radius*.045,'gold',g);}
    for(const side of[-1,1])for(let i=0;i<3;i++){
      const length=radius*(1.4-i*.30),y=radius*(.53-i*.40);
      this.bar([side*radius*.85,y,.015],[side*(radius*.85+length),y+radius*.20,.015],radius*.085,'gold',g);
    }
    return g;
  }
  buildCabinet() {
    // 底座按回收口切开：完整实心底座会挡住向外下倾的金属内衬。
    const rearEnd=CONFIG.drainStart-.06,rearStart=-3.95,coreWidth=Math.min(...lowerSections(CONFIG).map(section=>section.width))*2-.16;
    const rearBase=this.rounded([10.5,1.45,rearEnd-rearStart],[0,-1.05,(rearStart+rearEnd)/2],'yellow',.18);
    // 壳内顶面包覆钢板，狭口的斜向视线只见金属内衬，机外金色底座保持完整。
    // 按含挤出倒角的实际包围盒闭合顶盖与端板，内角持续搭接。
    const bounds=new THREE.Box3().setFromObject(rearBase),skin=.025,cladEnd=bounds.max.z+skin;
    this.box([8.50,skin,cladEnd-rearStart],[0,bounds.max.y+skin/2,(rearStart+cladEnd)/2],'drainInside');
    this.box([8.50,bounds.max.y-bounds.min.y+skin,skin],[0,(bounds.max.y+bounds.min.y+skin)/2,bounds.max.z+skin/2],'drainInside');
    // 中央机芯位于外饰以内，整块采用钢材，斜侧视线进入侧槽时也能保持内衬完整。
    this.rounded([coreWidth,1.45,2.15+frontZ(0)-rearEnd],[0,-1.05,(rearEnd+2.15+frontZ(0))/2],'drainInside',.10);
    this.rounded([10.5,.20,8.6+frontZ(0)],[0,-1.78,.18+frontZ(0)/2],'yellow',.10);
    // 承币面自身是闭合厚板。侧槽上方的整片黑内壳会遮住衬板，机芯仅填在承币面内侧。
    // 两侧前伸操作台、红色外包边和独立按钮，与概念图的整机轮廓对齐。
    for(const side of [-1,1]) {
      this.rounded([1.45,1.65,1.3],[side*4.55,-.93,frontZ(4.15)],'yellow',.10);
      this.rounded([1.2,1.22,.08],[side*4.55,-.94,frontZ(4.84)],'red',.12);
      this.rounded([1.01,1.04,.08],[side*4.55,-.94,frontZ(4.9)],'yellow',.09);
      this.rounded([.81,.84,.025],[side*4.55,-.99,frontZ(4.97)],'red',.065);
      for(let n=0;n<4;n++)this.rounded([.56,.035,.025],[side*4.55,-1.16+n*.11,frontZ(5.0)],'dark',.016);
      this.cylinder(.075,.035,[side*4.55,-.64,frontZ(5.01)],'floor',this.scene,'z');
      this.box([.05,.014,.008],[side*4.55,-.64,frontZ(5.035)],'dark');
      // 红色包边收在内沿斜面外侧，避免水平装饰顶面穿出真实回流斜面。
      this.surfaceMesh(controlPanelRimSurface(CONFIG,side),'red');
      // 钢座下伸贴入更宽的回流斜面，按钮顶部高度保持原样。
      this.cylinder(.34,.11,[side*4.75,.23,frontZ(3.9)],'floor');this.cylinder(.28,.1,[side*4.75,.33,frontZ(3.9)],'red');this.cylinder(.21,.03,[side*4.75,.39,frontZ(3.9)],'glow');
      this.cylinder(.18,.36,[side*4.8,-1.98,frontZ(4.1)],'floor');
      this.box([.36,.26,6.6+frontZ(0)],[side*4.43,.12,.15+frontZ(0)/2],'yellow');
      this.bar([side*4.6,.24,frontZ(3.1)],[side*4.6,6.95,-2.28],.16,'gold');
      this.bar([side*4.66,.24,frontZ(3.1)],[side*4.66,6.95,-2.28],.12,'red');
      this.bar([side*4.28,.45,frontZ(2.9)],[side*4.28,6.9,-2.4],.027,'gold');
      const glassSurface=sideGlassSurface(CONFIG,side),glassGeometry=new THREE.BufferGeometry();
      glassGeometry.setAttribute('position',new THREE.Float32BufferAttribute(glassSurface.vertices,3));glassGeometry.setIndex(glassSurface.indices.slice(0,6));glassGeometry.computeVertexNormals();
      const glass=new THREE.Mesh(glassGeometry,new THREE.MeshLambertMaterial({color:0xe0e5e6,transparent:true,opacity:.09,side:THREE.DoubleSide,depthWrite:false}));this.scene.add(glass);
      // 侧舱反光由细白高光表达，保留看币的通透面积。
      this.bar([side*4.49,.55,frontZ(2.5)],[side*4.49,5.6,-1.6],.014,'glow');
      this.box([FEED_COLUMN.halfWidth*2,FEED_COLUMN.halfHeight*2,FEED_COLUMN.halfDepth*2],[side*FEED_COLUMN.x,FEED_COLUMN.y,FEED_COLUMN.z],'yellow');
      this.box([.62,.20,.43],[side*4.0,1.16,-2.9],'red');
      for(let j=0;j<10;j++){const y=1.55+j*.52,z=FEED_COLUMN.z+FEED_COLUMN.halfDepth;this.cylinder(EDGE_LAMP.socketRadius,.045,[side*4,y,z+.02],'gold',this.scene,'z');this.cylinder(EDGE_LAMP.insetRadius,.035,[side*4,y,z+.05],'dark',this.scene,'z');this.lamp([side*4.0,y,z+.10],EDGE_LAMP.radius,this.scene,.34+.66*j/9);this.lamps[this.lamps.length-1].edgeRun=true;}
      for(const y of [-1.57,-.32])for(const x of [side*4.03,side*5.13])this.cylinder(.045,.035,[x,y,frontZ(4.99)],'floor',this.scene,'z');
    }
    this.box([8.5,5.75,.30],[0,4.295,-3.11],'backpanel').receiveShadow=false;
    this.box([8.0,.34,.16],[0,1.24,-3.32],'dark');
    this.box([8.55,.12,.37],[0,1.06,-3.23],'gold');
    // 台面直接读碰撞体尺寸，外壳装饰与物理边缘分开。
    for(const b of this.game.world.bodies){if(b.feedGuide||b.feedBack||!['floor','upper','ramp','back'].includes(b.kind))continue;const shape=b.shapes[0],h=shape.halfExtents;const mesh=h?this.box([h.x*2,h.y*2,h.z*2],b.position.toArray(),b===this.game.upperStripper?'chute':b.kind==='back'?'dark':'floor'):this.surfaceMesh({vertices:shape.vertices,indices:shape.indices},'floor');mesh.quaternion.copy(b.quaternion);if(b.kind==='upper')this.pusher=mesh;if(b.kind==='floor')this.lowerDeck=mesh;}
    // 推台前缘直接使用碰撞体对应的钢质表面，避免额外外伸装饰条覆盖倾落金币。
    this.rounded([CONFIG.lowerHalfWidth*2,.17,.16],[0,-.06,CONFIG.front],'floor',.045);
    // 接币槽、侧翼、入口折边和侧槽共用对应的实体几何。
    buildDeckStyle(this,CONFIG);
    // 中空金属收集槽使前缘落下的币持续可见。
    this.box([8.3,.09,1.15],[0,-1.28,frontZ(4.08)],'floor');
    // 上方落币观察窗、下方深接币盘：卷边/折角/紧固件构成真实装配层次。
    this.rounded([8.45,.18,.22],[0,-1.25,frontZ(4.66)],'floor',.045);
    this.rounded([8.38,.20,.17],[0,-.52,frontZ(4.73)],'red',.05);
    for(const y of[-.60,-.44])this.bar([-4.12,y,frontZ(4.83)],[4.12,y,frontZ(4.83)],.018,'gold');
    this.box([8.12,.42,.035],[0,-1.03,frontZ(3.53)],'chute');
    for(let x=-3.6;x<=3.6;x+=.6)this.bar([x,-1.225,frontZ(3.65)],[x,-1.225,frontZ(4.48)],.012,'floor');
    this.rounded([8.38,.24,.10],[0,-1.55,frontZ(4.68)],'red',.045);
    this.railEmblem(.10,[0,-1.55,frontZ(4.76)]);
    for(const side of[-1,1]){
      this.bar([side*4.12,-1.16,frontZ(3.57)],[side*4.12,-1.16,frontZ(4.64)],.055,'floor');
      for(const x of[side*3.8,side*2.9])this.cylinder(.033,.025,[x,-.52,frontZ(4.83)],'floor',this.scene,'z');
    }
    for(const side of [-1,1])this.box([.12,.77,1.24],[side*4.18,-.88,frontZ(4.1)],'floor');
    const lipGlass=new THREE.Mesh(new THREE.BoxGeometry(8.1,.61,.025),new THREE.MeshLambertMaterial({color:0xbde0f1,transparent:true,opacity:.07,depthWrite:false}));lipGlass.position.set(0,-.86,frontZ(4.66));this.scene.add(lipGlass);

    // 顶部独立普通摆动机构始终保留，中央漏斗用于奖励币。
    this.box([1.20,.16,.26],[0,7.08,-2.84],'dark');
    this.outlet=new THREE.Group();this.scene.add(this.outlet);
    this.cylinder(.14,.10,[0,7.05,CONFIG.boardZ+.17],'gold',this.outlet,'z');
    this.nozzle=new THREE.Group();this.nozzle.position.set(0,6.63,CONFIG.boardZ);this.outlet.add(this.nozzle);
    for(const x of[-.37,.37])this.rounded([.10,.43,.20],[x,-.145,0],'floor',.03,this.nozzle);
    this.rounded([.84,.10,.23],[0,.10,0],'floor',.025,this.nozzle);
    this.box([.66,.40,.035],[0,-.135,-.12],'dark',this.nozzle);

    const funnel=new THREE.Mesh(new THREE.CylinderGeometry(.55,.38,.35,24,1,true),this.materials.floor);funnel.position.set(0,7.32,CONFIG.boardZ);funnel.castShadow=true;this.scene.add(funnel);
    for(const p of PEGS){this.cylinder(.095,.025,[p.x,p.y,-2.88],'gold',this.scene,'z').castShadow=false;this.cylinder(.055,.18,[p.x,p.y,p.z],'floor',this.scene,'z').castShadow=false;const cap=new THREE.Mesh(new THREE.SphereGeometry(.069,10,8),this.materials.floor);cap.position.set(p.x,p.y,p.z+.1);this.scene.add(cap);}
    // 固定的导轨凹槽位于落币平面之后；双滚轮滑座和支臂随 SPIN 同步移动。
    this.rounded([7.65,.24,.07],[0,1.22,-3.14],'gold',.05);
    this.rounded([7.44,.18,.08],[0,1.22,-3.09],'dark',.035);
    for(const y of[1.15,1.29])this.cylinder(.025,7.30,[0,y,-3.02],'floor',this.scene,'x');
    for(const side of[-1,1]){
      this.rounded([.20,.30,.13],[side*3.76,1.22,-3.05],'floor',.025);
      for(const y of[1.13,1.31])this.cylinder(.036,.04,[side*3.76,y,-3.00],'dark',this.scene,'z');
    }
    // 导轨留在背板凹槽内，透明封面与真实背板碰撞同面，接币槽前方的金币完整可见。
    const railCover=new THREE.Mesh(new THREE.BoxGeometry(7.58,.36,.02),new THREE.MeshLambertMaterial({color:0xdce6e3,transparent:true,opacity:.08,depthWrite:false}));railCover.position.set(0,1.23,-2.965);this.scene.add(railCover);
    this.spinCarriage=new THREE.Group();this.spinCarriage.position.set(0,1.22,-3.12);this.scene.add(this.spinCarriage);
    this.rounded([2*(CONFIG.gateHalfWidth+SPIN_FRAME.postWidth),.12,.08],[0,0,0],'floor',.035,this.spinCarriage);
    for(const x of[-.26,.26])for(const y of[-.04,.04]){
      this.cylinder(.05,.04,[x,y,.06],'dark',this.spinCarriage,'z');this.cylinder(.025,.05,[x,y,.09],'gold',this.spinCarriage,'z');
    }
    // 两条支臂接在门框侧柱后方，开口中间留空。
    const spinArmHeight=CONFIG.gateY+SPIN_FRAME.postOffsetY-this.spinCarriage.position.y;
    for(const x of[-1,1].map(side=>side*(CONFIG.gateHalfWidth+SPIN_FRAME.postWidth/2))){
      // 竖臂收在密封背板后，门底上方再水平接出，保持回弹金币路径敞开。
      this.box([.085,spinArmHeight,.08],[x,spinArmHeight/2,0],'floor',this.spinCarriage);
      this.box([.085,.08,.32],[x,spinArmHeight,.16],'floor',this.spinCarriage);
    }
    this.spin=new THREE.Group();this.spin.position.set(0,CONFIG.gateY,CONFIG.boardZ);this.scene.add(this.spin);
    for(const side of [-1,1]){
      const size=[SPIN_FRAME.postWidth,SPIN_FRAME.postHeight,SPIN_FRAME.postDepth];
      const post=this.rounded(size,[side*(CONFIG.gateHalfWidth+SPIN_FRAME.postWidth/2),SPIN_FRAME.postOffsetY,0],'gold',.025,this.spin);
      // 挤出倒角会向外扩展，将含倒角的最终外沿对齐碰撞门柱，保证可见净口宽度一致。
      post.geometry.computeBoundingBox();const bounds=post.geometry.boundingBox.getSize(new THREE.Vector3());
      post.geometry.scale(size[0]/bounds.x,size[1]/bounds.y,size[2]/bounds.z);
    }
    this.rounded([2*CONFIG.gateHalfWidth+.29,.23,.32],[0,.25,0],'red',.04,this.spin);this.box([2*CONFIG.gateHalfWidth-.01,.07,.30],[0,.08,-.1],'dark',this.spin);

    this.spinTrim=[];
    for(const x of[-1,1].map(side=>side*(CONFIG.gateHalfWidth+SPIN_FRAME.postWidth/2))){
      const trim=this.box([.045,.36,.025],[x,-.035,.17],'glow',this.spin);trim.material=trim.material.clone();this.spinTrim.push(trim);
    }
    const headerLight=this.box([.91,.025,.025],[0,.397,.17],'glow',this.spin);headerLight.material=headerLight.material.clone();this.spinTrim.push(headerLight);
    this.spinHalo=new THREE.Sprite(new THREE.SpriteMaterial({map:this.haloMap,color:0xffc433,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));this.spinHalo.position.z=.22;this.spinHalo.scale.set(1.75,.85,1);this.spin.add(this.spinHalo);
    this.buildScreen();
  }
  /** 背板屏幕：3×3 九宫格画布纹理，替代原八格转盘；素材用现有 webp 与新画的魔术师头像。 */
  buildScreen() {
    this.screen=new THREE.Group();this.screen.position.set(0,4.84,-2.97);this.screen.scale.setScalar(1.04);this.scene.add(this.screen);
    const map=texture(()=>{},SCREEN_SIZE,SCREEN_SIZE);
    this.screenMap=map;map.generateMipmaps=true;map.minFilter=THREE.LinearMipmapLinearFilter;
    this.screenImages={};
    const face=new THREE.Mesh(new THREE.PlaneGeometry(3.49,3.49),new THREE.MeshBasicMaterial({map,transparent:true,toneMapped:false,depthWrite:false}));
    face.position.z=.13;this.screen.add(face);
    // 四张现成素材照旧由 SceneAssets 并行加载；币面图来自金属图集，加载完成后补进 screenImages。
    for(const [id,url] of [['chest','./assets/jackpot-chest-v1.webp'],['token','./assets/railway-token-v1.webp'],['wheel','./assets/prize-wheel-v2.webp'],['wing','./assets/wing-enamel-v2.webp']]){
      this.assets.load(url,img=>{this.screenImages[id]=img.image;this.redrawScreen();this.invalidate();});
    }
    this.screenSignature='';this.redrawScreen();
  }
  buildCoins() {
    const relief=texture((ctx,w,h)=>{
      ctx.fillStyle='#333';ctx.fillRect(0,0,w,h);ctx.lineWidth=11;
      for(const [r,c]of[[231,'#ddd'],[209,'#777']]){ctx.beginPath();ctx.arc(256,256,r,0,Math.PI*2);ctx.strokeStyle=c;ctx.stroke();}
      for(let i=0;i<60;i++){const a=i*Math.PI/30;ctx.save();ctx.translate(256,256);ctx.rotate(a);ctx.fillStyle='#bbb';ctx.fillRect(-2,-226,4,9);ctx.restore();}
      ctx.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?73:160,x=256+Math.cos(a)*r,y=256+Math.sin(a)*r;if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.closePath();ctx.fillStyle='#bbb';ctx.fill();ctx.strokeStyle='#eee';ctx.lineWidth=5;ctx.stroke();
    },512,512);relief.encoding=THREE.LinearEncoding;
    const side=new THREE.MeshStandardMaterial({color:0xc58a29,metalness:.98,roughness:.23,envMapIntensity:1.2});
    const cap=new THREE.MeshStandardMaterial({color:0xf4c668,metalness:.92,roughness:.23,envMapIntensity:1.25,normalMap:normalMapFromHeight(relief,{strength:.010/(CONFIG.radius*2)}),normalScale:new THREE.Vector2(1,1)});
    const shape=new THREE.Shape();shape.absarc(0,0,CONFIG.radius-.012,0,Math.PI*2,false);
    this.coinGeometry=new THREE.ExtrudeGeometry(shape,{depth:CONFIG.thickness-.024,bevelEnabled:true,bevelThickness:.012,bevelSize:.012,bevelSegments:2,curveSegments:COIN_RIM_SEGMENTS/2,steps:1});
    this.coinGeometry.translate(0,0,-(CONFIG.thickness-.024)/2);this.coinGeometry.rotateX(-Math.PI/2);
    const uv=this.coinGeometry.attributes.uv,pos=this.coinGeometry.attributes.position,normals=this.coinGeometry.attributes.normal;
    for(let i=0;i<uv.count;i++)if(Math.abs(normals.getY(i))>.99)uv.setXY(i,pos.getX(i)/(CONFIG.radius*2)+.5,pos.getZ(i)/(CONFIG.radius*2)+.5);
    indexExactGeometry(this.coinGeometry);
    this.coinMaterials=[cap,side];
    this.coins=new THREE.InstancedMesh(this.coinGeometry,this.coinMaterials,1024);this.coins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);cap.color.convertSRGBToLinear();side.color.convertSRGBToLinear();this.coins.castShadow=false;this.coins.receiveShadow=true;this.coins.frustumCulled=false;this.scene.add(this.coins);
    this.coinShadow=createCoinShadowProxy(this.coins,CONFIG.radius,CONFIG.thickness);this.scene.add(this.coinShadow);
    relief.dispose();this.transform=new THREE.Object3D();
  }
  /** 实例容量按需倍增，容量属于 GPU 缓冲分配策略，不限制玩家投币和奖励。 */
  ensureCoinCapacity(required){
    if(required<=this.coins.instanceMatrix.count)return;
    const old=this.coins;let capacity=old.instanceMatrix.count;
    while(capacity<required)capacity*=2;
    this.coins=new THREE.InstancedMesh(this.coinGeometry,this.coinMaterials,capacity);
    this.coins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coins.castShadow=false;this.coins.receiveShadow=true;this.coins.frustumCulled=false;
    this.scene.remove(old);old.dispose();this.scene.add(this.coins);this.coinWriter=new InstanceWriter(this.coins);if(this.coinShadow)this.coinShadow.instanceMatrix=this.coins.instanceMatrix;
  }
  /** 显式画质模式共享原材质与物理；仅流畅使用较低的像素及阴影预算。 */
  setQualityMode(mode){
    this.quality.mode=mode;this.quality.key=null;
    const size=mode==='smooth'?1024:2048,shadow=this.keyLight.shadow;
    if(shadow.mapSize.x!==size){shadow.map?.dispose();shadow.map=null;shadow.mapSize.set(size,size);}
    this.resize();
  }
  trackPoint(a) { const p=trainPose(a);return new THREE.Vector3(p.x,p.y,p.z); }
  buildTrain() {
    // 椭圆形外观采用长直线与圆弯相接，给实体车厢留足转弯净空。
    for(const [width,depth,height,y,material]of[[10.6,3.28,.30,7.27,'trainEnamel'],[10.55,3.23,.07,7.46,'gold'],[10.1,2.88,.045,7.53,'track'],[7.7,1.5,.06,7.57,'trainDeck']]){
      // 中央贯穿式检修/落币开口露出接斗与摆嘴；两根轨道跨过开口，车厢仍沿原轨迹运行。
      const w=width/2,d=depth/2,r=d,shape=new THREE.Shape();
      shape.moveTo(-w+r,-d);shape.lineTo(-.90,-d);shape.lineTo(-.90,.50);shape.quadraticCurveTo(-.90,.65,-.75,.65);shape.lineTo(.75,.65);shape.quadraticCurveTo(.90,.65,.90,.50);shape.lineTo(.90,-d);shape.lineTo(w-r,-d);
      shape.quadraticCurveTo(w,-d,w,-d+r);shape.lineTo(w,d-r);shape.quadraticCurveTo(w,d,w-r,d);shape.lineTo(-w+r,d);shape.quadraticCurveTo(-w,d,-w,d-r);shape.lineTo(-w,-d+r);shape.quadraticCurveTo(-w,-d,-w+r,-d);
      const geo=new THREE.ExtrudeGeometry(shape,{depth:height,bevelEnabled:true,bevelSize:.025,bevelThickness:.025,bevelSegments:2,steps:1,curveSegments:12});geo.translate(0,0,-height/2);
      const plate=new THREE.Mesh(geo,this.materials[material]);plate.position.set(0,y,-2.85);plate.rotation.x=-Math.PI/2;plate.castShadow=plate.receiveShadow=true;this.scene.add(plate);
    }
    const point=(phase,offset,y)=>{const p=trainPose(phase);return new THREE.Vector3(p.x+Math.sin(p.yaw)*offset,y,p.z+Math.cos(p.yaw)*offset);};
    for(const offset of[-.40,.40]){
      const points=[];for(let i=0;i<=160;i++)points.push(point(i*Math.PI*2/160,offset,7.60));
      this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),160,.034,6,false),this.materials.floor));
    }
    for(let i=0;i<72;i++){
      const a=i*Math.PI*2/72,p=trainPose(a),sleeper=this.box([.13,.045,.88],[p.x,7.55,p.z],'floor');sleeper.rotation.y=p.yaw;
      const edge=point(a,.47,7.35);if(Math.abs(edge.x)>1.02||edge.z< -3.5)this.lamp(edge.toArray(),.04);
      if(i%3===0)this.bar([edge.x,7.49,edge.z],[edge.x,7.95,edge.z],.017,'floor');
    }
    for(const y of[7.70,7.95]){const points=[];for(let i=0;i<=160;i++)points.push(point(i*Math.PI*2/160,.47,y));this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),160,.016,5,false),this.materials.floor));}
    for(const x of[-3.5,-1.8,1.8,3.5])this.railEmblem(.10,[x,7.30,-1.18]);
    for(const side of[-1,1])for(const y of[7.23,7.38])this.bar([side*1.15,y,-1.20],[side*4.05,y,-1.20],.008,'gold');
    for(const x of[-3.10,3.10])this.bar([x,7.55,-3.20],[x,8.62,-3.20],.065,'gold');
    this.rounded([7.1,1.35,.28],[0,8.97,-3.20],'gold',.18);
    this.rounded([6.94,1.19,.13],[0,8.97,-3.01],'red',.14);

    this.star(.28,[-2.7,8.98,-2.87]);this.star(.28,[2.7,8.98,-2.87]);
    for(let i=0;i<14;i++)this.lamp([-3.18+i*.49,9.52,-2.94],.042);
    for(const side of [-1,1])for(let j=0;j<3;j++)this.lamp([side*3.38,8.55+j*.28,-2.92],.04);
    this.bar([-.34,7.92,-1.66],[-.34,7.42,-2.65],.022,'gold');
    this.bar([.34,7.92,-1.66],[.34,7.42,-2.65],.022,'gold');
    const chute=this.box([.65,.04,1.08],[0,7.65,-2.15],'floor');chute.rotation.x=.44;
    this.cars=[];
    for(let i=0;i<4;i++){
      const group=new THREE.Group();this.scene.add(group);this.cars.push(group);
      this.rounded([i===0?1.64:1.20,.13,.74],[i===0?-.06:0,.16,0],'dark',.04,group);
      this.bar([-.78,.11,0],[.78,.11,0],.045,'floor',group);
      group.userData.wheels=[];
      const axles=i===0?[-.57,-.05,.47]:[-.40,.40];
      for(const x of axles)for(const z of [-.41,.41]){
        const wheel=new THREE.Group();wheel.position.set(x,.04,z);group.add(wheel);group.userData.wheels.push(wheel);
        this.cylinder(.205,.075,[0,0,0],'dark',wheel,'z');
        const rim=new THREE.Mesh(new THREE.TorusGeometry(.18,.019,6,24),this.materials.gold);rim.position.z=z>0?.045:-.045;wheel.add(rim);
        this.cylinder(.056,.10,[0,0,0],'red',wheel,'z');
        for(let spoke=0;spoke<8;spoke++){const a=spoke*Math.PI/4;this.bar([Math.cos(a)*.052,Math.sin(a)*.052,z>0?.045:-.045],[Math.cos(a)*.167,Math.sin(a)*.167,z>0?.045:-.045],.012,'gold',wheel);}
      }
      if(i===0){
        // 机头以圆锅炉和更长的底盘为主，驾驶室后收；避免整个轮廓成为几个等宽方盒。
        this.rounded([.60,.61,.69],[-.54,.54,0],'red',.045,group);
        const roof=new THREE.Mesh(new THREE.CylinderGeometry(.27,.27,.78,24,1,false,0,Math.PI),this.materials.dark);roof.rotation.z=Math.PI/2;roof.position.set(-.54,.85,0);roof.scale.z=1.55;group.add(roof);
        for(const z of[-.365,.365]){
          this.rounded([.45,.34,.025],[-.54,.65,z],'gold',.05,group);
          this.rounded([.36,.25,.03],[-.54,.65,z+(z>0?.02:-.02)],'dark',.04,group);
          this.bar([-.54,.53,z*1.08],[-.54,.77,z*1.08],.014,'gold',group);
          this.rounded([.38,.19,.03],[-.54,.36,z],'gold',.025,group);
          this.rounded([.32,.13,.035],[-.54,.36,z+(z>0?.02:-.02)],'red',.02,group);
          this.bar([-.86,.27,z*1.10],[-.86,.76,z*1.10],.018,'gold',group);
          this.box([.34,.045,.13],[-.59,.20,z*1.1],'floor',group);
        }
        this.engineBoiler=this.cylinder(.285,.91,[.22,.52,0],'red',group,'x');this.engineBoiler.material=this.engineBoiler.material.clone();
        const boilerUV=this.engineBoiler.geometry.attributes.uv;for(let u=0;u<boilerUV.count;u++){const x=boilerUV.getX(u),y=boilerUV.getY(u);boilerUV.setXY(u,y,x);}
        this.cylinder(.288,.20,[.64,.52,0],'dark',group,'x');
        this.cylinder(.278,.035,[.755,.52,0],'gold',group,'x');
        this.cylinder(.24,.043,[.78,.52,0],'dark',group,'x');
        this.cylinder(.075,.05,[.81,.52,0],'gold',group,'x');
        for(const x of[-.20,.10,.41])this.cylinder(.291,.022,[x,.52,0],'gold',group,'x');
        this.cylinder(.10,.27,[.52,.93,0],'dark',group);
        const chimney=new THREE.Mesh(new THREE.CylinderGeometry(.17,.10,.14,20),this.materials.dark);chimney.position.set(.52,1.13,0);group.add(chimney);
        this.cylinder(.174,.026,[.52,1.21,0],'gold',group);this.cylinder(.13,.012,[.52,1.23,0],'dark',group);
        this.cylinder(.105,.12,[.05,.85,0],'gold',group);
        const dome=new THREE.Mesh(new THREE.SphereGeometry(.107,16,10),this.materials.gold);dome.position.set(.05,.91,0);group.add(dome);
        this.cylinder(.10,.09,[.79,.81,0],'gold',group,'x');this.cylinder(.073,.096,[.80,.81,0],'glow',group,'x');
        const beam=new THREE.Sprite(new THREE.SpriteMaterial({map:this.haloMap,color:0xffc365,transparent:true,opacity:.65,depthWrite:false,blending:THREE.AdditiveBlending}));beam.position.set(.87,.81,0);beam.scale.setScalar(.65);group.add(beam);
        for(const z of[-.31,.31]){
          this.bar([-.18,.61,z],[.65,.61,z],.017,'gold',group);this.cylinder(.073,.33,[.48,.25,z*1.15],'dark',group,'x');
          this.bar([.03,.36,z],[.38,.36,z],.035,'gold',group);
        }
        for(let n=0;n<12;n++){const a=n*Math.PI/6;this.cylinder(.015,.04,[.80,.52+Math.cos(a)*.255,Math.sin(a)*.255],'gold',group,'x');}
        group.userData.rods=[];
        for(const side of[-1,1]){const rod=this.bar([-.57,.04,side*.48],[.47,.04,side*.48],.025,'floor',group);group.userData.rods.push(rod);}
        for(let j=0;j<7;j++)this.bar([.77,.15,(j-3)*.10],[1.02,-.02,(j-3)*.13],.016,'gold',group);
        this.bar([1.02,-.02,-.40],[1.02,-.02,.40],.023,'dark',group);
      }else{
        const tip=new THREE.Group();tip.position.y=.30;group.add(tip);group.userData.tip=tip;
        this.rounded([1.30,.07,.75],[0,.035,0],'red',.03,tip);
        for(const z of[-.36,.36])this.rounded([1.30,.43,.055],[0,.25,z],'red',.035,tip);
        for(const x of[-.62,.62])this.box([.055,.43,.75],[x,.25,0],'red',tip);
        for(const z of[-.39,.39])this.box([1.34,.055,.055],[0,.48,z],'gold',tip);
        for(const x of[-.66,.66])this.box([.055,.055,.81],[x,.48,0],'gold',tip);
        for(const z of [-.40,.40]){
          this.rounded([1.14,.34,.012],[0,.27,z],'gold',.055,tip);
          this.rounded([1.08,.28,.014],[0,.27,z+Math.sign(z)*.013],'red',.045,tip);
          this.box([1.00,.035,.025],[0,.075,z],'gold',tip);
          const crest=this.railEmblem(.105,[0,.27,z+(z>0?.025:-.025)],tip);if(z<0)crest.rotation.y=Math.PI;
          for(const x of[-.50,.50])for(const y of[.12,.40])this.cylinder(.018,.03,[x,y,z],'floor',tip,'z');
        }
        for(const x of [-.50,.50])this.box([.045,.43,.79],[x,.25,0],'gold',tip);
        const load=new THREE.Group();tip.add(load);group.userData.load=load;

      }
    }
  }
  buildDetails() {
    // 拉丝微纹与细螺钉让金属保留尺度；凹凸图只改变反射法线，碰撞仍沿用主几何。
    const brushed=texture((ctx,w,h)=>{ctx.fillStyle='#888';ctx.fillRect(0,0,w,h);let seed=71;for(let i=0;i<1800;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const x=seed%w;const gray=105+(seed%55);ctx.strokeStyle=`rgb(${gray},${gray},${gray})`;ctx.lineWidth=.3;ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x+(seed%7),h);ctx.stroke();}},512,512);brushed.encoding=THREE.LinearEncoding;brushed.wrapS=brushed.wrapT=THREE.RepeatWrapping;brushed.repeat.set(5,2);
    this.materials.floor.normalMap=normalMapFromHeight(brushed,{strength:.0018});this.materials.floor.normalScale=new THREE.Vector2(5/(CONFIG.halfWidth*2),2/(CONFIG.front-CONFIG.floorBack));brushed.dispose();this.materials.floor.needsUpdate=true;
    for(const side of[-1,1]){
      this.rounded([.09,5.75,.05],[side*3.65,4.15,-2.89],'gold',.03);
      for(const y of[1.36,6.94])this.cylinder(.042,.05,[side*3.65,y,-2.84],'floor',this.scene,'z');
    }
    // 双层金属立面各保留一道暗接缝与金属压边。
    this.box([CONFIG.lowerHalfWidth*2,.025,.025],[0,-.16,CONFIG.front+.09],'dark');
    for(const side of[-1,1]){
      for(const y of[-1.15,-.64])this.cylinder(.042,.04,[side*4.13,y,frontZ(4.80)],'floor',this.scene,'z');
      for(const z of[-1.8,-.4,1,2.4])this.cylinder(.035,.04,[side*4.35,.29,z],'floor');
      // 玻璃斜边的红色包边有可见宽度，与原图中红/金双层边框对齐。
      this.bar([side*4.62,.29,frontZ(3.05)],[side*4.62,6.95,-2.28],.095,'red');
      this.bar([side*4.67,.29,frontZ(3.05)],[side*4.67,6.95,-2.28],.025,'gold');
    }
    // 招牌两端的金色卷草和压边，使用实体曲线而非一整张静态机台贴图。
    for(const side of[-1,1])for(let n=0;n<3;n++){
      const x=side*(2.75+n*.15),y=8.7+n*.12,points=[];
      for(let i=0;i<28;i++){const t=i/27*Math.PI*2.1,r=.25*(1-i/34);points.push(new THREE.Vector3(x+side*Math.cos(t)*r,y+Math.sin(t)*r,-2.85));}
      this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),28,.018,6,false),this.materials.gold));
    }
    for(const car of this.cars)car.traverse(n=>{n.castShadow=!!n.isMesh&&!n.material?.transparent;});
    this.spinCarriage.traverse(n=>{n.castShadow=false;});
  }
  /** 表面艺术按独立 UV 区域贴到实体部件，轮廓与运动继续由三维模型负责。 */
  buildSurfaceArt() {
    this.assets.load('./assets/machine-surfaces-v1.webp',atlas=>{
      atlas.encoding=THREE.sRGBEncoding;atlas.generateMipmaps=true;atlas.minFilter=THREE.LinearMipmapLinearFilter;atlas.anisotropy=2;
      const decal=(region,size,position,parent=this.scene)=>{
        const geometry=new THREE.PlaneGeometry(...size),uv=geometry.attributes.uv;
        for(let i=0;i<uv.count;i++)uv.setXY(i,region[0]+uv.getX(i)*region[2],1-region[1]-region[3]+uv.getY(i)*region[3]);
        const m=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({map:atlas,toneMapped:false}));m.position.set(...position);parent.add(m);return m;
      };
      decal([0,.002,1,.270],[7.00,1.61],[0,9.00,-2.80]);
      // 英文铭牌覆盖原文字区域，保留原图的灯珠、星饰和金属框。
      this.createEnglishSign=()=>{const english=texture((ctx,w,h)=>{
        const logicalH=334;ctx.scale(1,h/logicalH);
        const background=ctx.createLinearGradient(0,0,0,logicalH);
        background.addColorStop(0,'#ba1013');background.addColorStop(.45,'#a20a0d');background.addColorStop(1,'#72080a');
        ctx.fillStyle=background;ctx.fillRect(0,0,w,logicalH);
        ctx.textAlign='center';ctx.textBaseline='middle';let px=184;
        const font=n=>'900 '+n+'px Impact,"Arial Narrow",sans-serif';ctx.font=font(px);
        const measured=ctx.measureText('COIN PUSHER').width;if(measured>w*.94){px*=w*.94/measured;ctx.font=font(px);}
        ctx.lineJoin='round';ctx.lineWidth=20;ctx.strokeStyle='#2c0a03';ctx.shadowColor='#280400';ctx.shadowOffsetY=9;ctx.shadowBlur=5;
        ctx.strokeText('COIN PUSHER',w/2,logicalH*.51);ctx.shadowColor='transparent';
        const gold=ctx.createLinearGradient(0,logicalH*.2,0,logicalH*.8);gold.addColorStop(0,'#fff3bf');gold.addColorStop(.5,'#f8d879');gold.addColorStop(1,'#c78a2d');
        ctx.fillStyle=gold;ctx.fillText('COIN PUSHER',w/2,logicalH*.51);
      },1024,512);
      this.englishSign=new THREE.Mesh(new THREE.PlaneGeometry(3.62,1.18),new THREE.MeshBasicMaterial({map:english,toneMapped:false}));this.englishSign.position.set(0,8.93,-2.76);this.scene.add(this.englishSign);};this.refreshLanguage();
      decal([0,.278,1,.177],[2*CONFIG.gateHalfWidth+.28,.27],[0,.25,.20],this.spin);

      this.invalidate();
    });
  }
  refreshLanguage(){
    this.titleLanguage=getLanguage();if(this.titleLanguage==='en'&&!this.englishSign)this.createEnglishSign?.();if(this.englishSign)this.englishSign.visible=this.titleLanguage==='en';
    this.redrawScreen();this.invalidate();
  }
  redrawScreen(){
    if(!this.screenMap)return;
    this.screenImages.coin=this.coinFaceImage;
    drawMagicScreen(this.screenMap.image,{screen:this.game.screen,job:this.game.rewardJob,time:this.game.time,images:this.screenImages});
    this.screenMap.needsUpdate=true;
  }
  loadMetalArt(){
    this.assets.load('./assets/metal-surfaces-v2.webp',atlas=>{
      atlas.encoding=THREE.sRGBEncoding;atlas.generateMipmaps=true;atlas.minFilter=THREE.LinearMipmapLinearFilter;atlas.anisotropy=Math.min(4,this.renderer.capabilities.getMaxAnisotropy());
      const coinMap=coinFaceTexture(atlas,atlas.anisotropy);this.coinFaceImage=coinMap.image;this.redrawScreen();
      const face=this.coinMaterials[0];face.map=coinMap;face.color.setRGB(1,1,1);face.metalness=.62;face.roughness=.28;face.envMapIntensity=1.15;face.needsUpdate=true;
      const steel=steelTexture(atlas);this.materials.chute.map=steel;this.materials.chute.needsUpdate=true;this.materials.floor.map=steel;this.materials.floor.color.setRGB(.95,.96,.98);this.materials.floor.metalness=EXPERIENCE.look?.50:.70;this.materials.floor.roughness=EXPERIENCE.look?.39:.23;this.materials.floor.envMapIntensity=1.25;this.materials.floor.needsUpdate=true;
      if(this.engineBoiler){const canvas=document.createElement('canvas');canvas.width=canvas.height=512;const image=atlas.image;canvas.getContext('2d').drawImage(image,image.width*.505,image.height*.505,image.width*.49,image.height*.49,0,0,512,512);
        const map=new THREE.CanvasTexture(canvas);map.encoding=THREE.sRGBEncoding;map.anisotropy=atlas.anisotropy;this.engineBoiler.material.map=map;this.engineBoiler.material.color.setRGB(1,1,1);this.engineBoiler.material.roughness=.3;this.engineBoiler.material.envMapIntensity=.5;this.engineBoiler.material.needsUpdate=true;}
      this.invalidate();

    });
  }
  /** 静态机身和各节车体分别合批，车轮、翻斗、推板和奖励灯仍能独立运动。 */
  batchCabinet(){
    const moving=new Set([this.pusher,this.outlet,this.spin,this.spinCarriage,this.coins,this.coinShadow,this.screen,...this.cars,...this.lamps.map(l=>l.bulb)]);
    this.batchedMeshes=batchRigidMeshes(this.scene,moving);
    for(const car of this.cars){
      const {wheels,rods=[],tip}=car.userData;
      this.batchedMeshes+=batchRigidMeshes(car,new Set([...wheels,...rods,tip].filter(Boolean)));

      if(tip)this.batchedMeshes+=batchRigidMeshes(tip);
    }
    this.batchedMeshes+=batchRigidMeshes(this.spinCarriage);
    this.batchedMeshes+=batchRigidMeshes(this.spin,new Set([...this.spinTrim,this.spinHalo]));
    this.batchedMeshes+=batchRigidMeshes(this.nozzle);
    this.batchedMeshes+=batchRigidMeshes(this.outlet,new Set([this.nozzle]));
    this.buildWheelBatches();
  }
  /** 18 枚轮子的三种材质各共用一个实例批次，反侧轮圈通过刚性旋转保持外向。 */
  buildWheelBatches(){
    this.trainWheels=this.cars.flatMap(car=>car.userData.wheels);
    const template=this.trainWheels.find(w=>w.position.z>0);template.updateMatrixWorld(true);
    const inverse=template.matrixWorld.clone().invert();this.trainWheelBatches=[];
    for(const material of [this.materials.dark,this.materials.gold,this.materials.red]){
      const geometries=template.children.filter(n=>n.material===material).map(n=>{
        const geometry=n.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,n.matrixWorld));
        if(!geometry.index)return geometry;const expanded=geometry.toNonIndexed();geometry.dispose();return expanded;
      });
      const geometry=BufferGeometryUtils.mergeBufferGeometries(geometries);geometries.forEach(g=>g.dispose());
      const mesh=new THREE.InstancedMesh(geometry,material,this.trainWheels.length);mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.castShadow=mesh.receiveShadow=true;mesh.frustumCulled=false;this.scene.add(mesh);this.trainWheelBatches.push(mesh);
    }
    for(const wheel of this.trainWheels)for(const child of [...wheel.children])wheel.remove(child);
    this.wheelInstanceMatrix=new THREE.Matrix4();this.reverseWheelMatrix=new THREE.Matrix4().makeRotationY(Math.PI);
  }
  /** 基础范围包含整机和绕轨火车；布局变化时另包住钱包飞币的弧线及币缘。 */
  fitKeyShadow(){
    const light=this.keyLight;if(!light)return;
    light.updateWorldMatrix(true,false);light.target.updateWorldMatrix(true,false);light.shadow.updateMatrices(light);
    const camera=light.shadow.camera,bounds={left:-7.2,right:7.7,top:10.6,bottom:-7.3,near:5.5,far:24},p=new THREE.Vector3();
    const ends=[[-CONFIG.halfWidth,-1.5,CONFIG.front+1],[CONFIG.halfWidth,-1.5,CONFIG.front+1],this.walletTarget.toArray()];
    for(const point of ends)for(const rise of [0,1.1]){
      p.set(point[0],point[1]+rise,point[2]).applyMatrix4(camera.matrixWorldInverse);
      bounds.left=Math.min(bounds.left,p.x-.6);bounds.right=Math.max(bounds.right,p.x+.6);bounds.bottom=Math.min(bounds.bottom,p.y-.6);bounds.top=Math.max(bounds.top,p.y+.6);bounds.near=Math.max(.1,Math.min(bounds.near,-p.z-.6));bounds.far=Math.max(bounds.far,-p.z+.6);
    }
    Object.assign(camera,bounds);camera.updateProjectionMatrix();
  }
  /** 机台按可用场景区域取景；竖屏保留完整机身，HUD 使用原生 CSS 排版。 */
  resize(){
    const width=Math.max(1,this.container.clientWidth),height=Math.max(1,this.container.clientHeight);
    const sceneRect=this.container.getBoundingClientRect(),gameRect=document.getElementById('game').getBoundingClientRect();
    this.quality.resize(gameRect.width,gameRect.height,window.devicePixelRatio||1);
    const viewport=renderViewport(sceneRect,gameRect,this.quality.ratio);this.sceneRenderRegion=viewport;
    this.fullRenderRegion={left:gameRect.left,top:gameRect.top,width:gameRect.width,height:gameRect.height};this.needsFullClear=true;
    if(this.renderRatio!==this.quality.ratio){this.renderer.setPixelRatio(this.quality.ratio);this.renderRatio=this.quality.ratio;}
    // 缓冲固定覆盖整个游戏；飞币和常态只切换裁剪区域，避免重建颜色、深度和抗锯齿缓冲。
    const canvas=this.renderer.domElement;
    canvas.style.position='absolute';
    canvas.style.left=`${gameRect.left-sceneRect.left}px`;
    canvas.style.top=`${gameRect.top-sceneRect.top}px`;
    canvas.style.width=`${gameRect.width}px`;
    canvas.style.height=`${gameRect.height}px`;
    canvas.style.pointerEvents='none';
    if(this.renderWidth!==gameRect.width||this.renderHeight!==gameRect.height){this.renderer.setSize(gameRect.width,gameRect.height,false);this.renderWidth=gameRect.width;this.renderHeight=gameRect.height;}
    // 机台取景和钱包锚点沿用完整画布坐标，采样位置保持一致。
    this.renderer.setViewport(0,0,gameRect.width,gameRect.height);
    this.camera.aspect=width/height;
    // 手机竖屏收紧机台两侧留白，并与增加后的机台区高度共同限制完整取景。
    const silhouetteAspect = gameRect.width <= 600 && gameRect.width / gameRect.height < .8 ? .8 : .9;
    this.camera.fov=2*Math.atan(Math.tan((EXPERIENCE.depth>1?20.3:EXPERIENCE.look?18.8:19.2)*Math.PI/360)*Math.max(1,silhouetteAspect/this.camera.aspect))*180/Math.PI;
    this.camera.setViewOffset(width,height,gameRect.left-sceneRect.left,gameRect.top-sceneRect.top,gameRect.width,gameRect.height);
    this.camera.updateProjectionMatrix();
    this.walletTarget=walletAnchor(this.camera,gameRect,document.getElementById('won').getBoundingClientRect());
    this.fitKeyShadow?.();this.glowBatch?.invalidate();this.invalidate?.();
  }
  /** 默认帧缓冲清屏前关闭子矩形裁剪，使移动端 TBDR 走全屏快清并在同一 RenderPass 恢复裁剪绘制。 */
  installFullClear(){
    const renderer=this.renderer,clear=renderer.clear.bind(renderer);
    renderer.clear=(color=true,depth=true,stencil=true)=>{
      const restore=renderer.getRenderTarget()===null&&renderer.getScissorTest();
      if(restore)renderer.setScissorTest(false);
      try{clear(color,depth,stencil);}finally{if(restore)renderer.setScissorTest(true);}
    };
  }
  /** 飞币结束的首帧清理完整旧范围，随后裁掉透明留白；重开和图形恢复同样清除旧像素。 */
  updateDrawRegion(hasFlights){
    const full=this.fullRenderRegion,region=this.needsFullClear||hasFlights||this.hadFlights?full:this.sceneRenderRegion;
    this.renderer.setScissor(region.left-full.left,full.top+full.height-region.top-region.height,region.width,region.height);
    this.renderer.setScissorTest(true);this.hadFlights=hasFlights;this.needsFullClear=false;
    this.renderRegion=region;
  }
  render(){
    if(this.contextLost)return;const g=this.game;
    this.pusher.position.copy(g.pusher.position);
    const outlet=g.outletPose();this.outlet.position.x=outlet.x;this.nozzle.position.y=outlet.y;this.nozzle.rotation.z=outlet.angle;
    this.spin.position.x=spinPosition(g.time,g.gatePhase);this.spinCarriage.position.x=this.spin.position.x;
    const feedback=rewardFeedback(g.time,g.lastSpin,g.lastJackpot);
    this.spinHalo.material.opacity=feedback.spin*.95;this.spinHalo.visible=this.spinHalo.material.opacity>.001;
    this.spinTrim.forEach(trim=>trim.material.color.setRGB(1,.48+feedback.spin*.52,.12+feedback.spin*.78));
    // 常态灯带沿两侧同步上行；结果双闪和大奖交替追逐使用独立优先级。
    for(const lamp of this.lamps){
      const state=cabinetLampState(g.time,lamp.phase,{lastSpin:g.lastSpin,lastPrize:g.screen.result?.at??-100,lastJackpot:g.lastJackpot,jackpotActive:g.rewardJob?.total===60||g.rewardJob?.direct===true});
      const power=state.level;lamp.power=power;lamp.mode=state.mode;
      lamp.sprite.material.opacity=.08+power*.78;
      lamp.sprite.scale.setScalar(lamp.baseScale*(.72+power*.65));
      if(lamp.edgeRun){const level=.50+power*.50;lamp.bulb.material.color.setRGB(level,level*.88,level*.65);}
      else lamp.bulb.material.color.setRGB(.28+power*.72,.13+power*.81,.025+power*.65);
    }
    updateLampBulbs(this.lampBatches);
    // 屏幕画布只在状态变化或滚动/小游戏/倒计时更新时重绘；暂停时时间不动，画面也保持。
    const screen=g.screen,job=g.rewardJob,spinJob=job?.stage==='screen'?job:null,miniJob=job?.stage==='xiaomali'?job:null;
    const bonusLeft=screen.bonus?Math.ceil(screen.bonus.endsAt-g.time):null;
    const signature=spinJob?`spin:${Math.round((g.time-spinJob.started)/spinJob.duration*100)}`
      :miniJob?`mini:${Math.round((g.time-miniJob.started)/miniJob.duration*100)}`
      :`${screen.inserted}:${screen.result?.at??-1}:${bonusLeft??-1}:${getLanguage()}`+
        `:${screen.grid.join(',')}:${['coin','chest','token','wheel','wing'].map(k=>screen.bases[k]).join(',')}`+
        `:${['jp1','jp2','jp3','all'].map(k=>screen.pools[k]).join(',')}`;
    if(signature!==this.screenSignature){this.screenSignature=signature;this.redrawScreen();}
    this.ensureCoinCapacity(g.coins.length+g.trainCargo.reduce((n,c)=>n+c.length,0)+g.flights.length);
    const writer=this.coinWriter;writer.begin();
    for(const coin of g.coins)writer.write(coin.body.position,coin.body.quaternion);
    for(const car of g.trainCargo)for(const cargo of car)writer.write(cargo.body.position,cargo.body.quaternion);
    for(const f of g.flights){const t=(g.time-f.start)/.7;flightPosition(f.position,this.walletTarget,t,this.transform.position);this.flightRotation.set(t*5,0,t*4);this.transform.quaternion.setFromEuler(this.flightRotation);writer.write(this.transform.position,this.transform.quaternion,1-t*.8);}
    writer.end();this.coinShadow.instanceMatrix=this.coins.instanceMatrix;this.coinShadow.count=this.coins.count;
    this.cars.forEach((car,i)=>{const a=(g.trainAngle??g.time*.22)-i*CONFIG.trainSpacing;const pose=trainPose(a);car.position.set(pose.x,pose.y,pose.z);car.rotation.y=pose.yaw;car.userData.wheels.forEach(w=>w.rotation.z=-(g.trainAngle??0)*TRAIN_TRACK_LENGTH/(Math.PI*2*.205));car.userData.rods?.forEach(r=>{r.position.x=-.015+Math.sin((g.trainAngle??0)*TRAIN_TRACK_LENGTH/(Math.PI*2*.205))*.045;r.position.y=.04+Math.cos((g.trainAngle??0)*TRAIN_TRACK_LENGTH/(Math.PI*2*.205))*.045;});if(i>0){const tip=car.userData.tip;tip.rotation.x=g.trainUnloadCar===i?trainTipAngle(g.unloadProgress??0):0;car.userData.load.children.forEach((c,n)=>c.visible=n<(g.trainLoads?.[i-1]??20));}});
    // 光晕排序已更新整棵场景矩阵，绘制直接复用，避免同帧重复遍历。
    this.glowBatch.update();this.scene.autoUpdate=false;
    for(let i=0;i<this.trainWheels.length;i++){
      const wheel=this.trainWheels[i];this.wheelInstanceMatrix.copy(wheel.matrixWorld);
      if(wheel.position.z<0)this.wheelInstanceMatrix.multiply(this.reverseWheelMatrix);
      for(const batch of this.trainWheelBatches)batch.setMatrixAt(i,this.wheelInstanceMatrix);
    }
    for(const batch of this.trainWheelBatches)batch.instanceMatrix.needsUpdate=true;
    this.updateDrawRegion(g.flights.length>0);
    this.renderer.render(this.scene,this.camera);
  }
}
