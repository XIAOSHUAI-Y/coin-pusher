import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import {BufferGeometry,Float32BufferAttribute,Mesh,MeshBasicMaterial,Raycaster,Vector3} from 'three';
import {Game,CONFIG,initPhysics,PEGS,SPIN_FRAME,spinPosition} from '../src/game.js';
import {lowerWidthAt,lowerSurface,lowerSections,sideMouthSections,sideCoverSurface,upperWingSurface,FEED_COLUMN,FEED_RECEIVER,feedReceiverSurface,wingSection,wingEnd,SIDE_CHANNEL,wingReturnSurface,CONTROL_PANEL,sideChannelEndSurface,sideGlassSurface,sideChannelOuter} from '../src/deck.js';
import {drainSurface} from '../src/drain.js';
import {initialLayout} from '../src/initial-layout.js';
import {COIN_RIM_SEGMENTS} from '../src/coin-collider.js';
await initPhysics();
const step=(g,seconds)=>{for(let i=0;i<seconds/CONFIG.step;i++)g.step();};

test('侧槽中段沿真实侧翼保持净宽，台面不会插回侧落入口',()=>{
 for(const p of[sideMouthSections(CONFIG)[0],sideMouthSections(CONFIG).at(-1)]){
  assert.equal(p.inner,p.outer,'圆弧端点闭合');
  assert.ok(p.inner>wingSection(CONFIG,p.z).inner+.40,'端点和封板端头完整收在侧翼壁后，避免露出凸点');
 }
 for(const p of sideMouthSections(CONFIG))assert.ok(p.outer>wingSection(CONFIG,p.z).inner+.40,'包含端部的整条外沿跨过侧翼壁底部，清除外侧残留钢舌');
 const end=wingEnd(CONFIG),length=end-CONFIG.drainStart;
 for(const section of lowerSections(CONFIG)){
  const t=(section.z-CONFIG.drainStart)/length;
  if(t<.16||t>.83)continue;
  assert.ok(Math.abs(wingSection(CONFIG,section.z).inner-section.width-SIDE_CHANNEL.width)<1e-10,'台面和侧翼共用轮廓');
 }
});

test('承币面转成实际Float32顶点后，全部顶三角仍有正面积',()=>{
 const surface=lowerSurface(CONFIG),vertices=new Float32Array(surface.vertices);
 for(let i=0;i<surface.topIndexCount;i+=3){
  const [a,b,c]=surface.indices.slice(i,i+3).map(id=>new Vector3(...vertices.slice(id*3,id*3+3)));
  assert.ok(b.sub(a).cross(c.sub(a)).y>1e-8,`顶三角${i/3}退化或反向`);
 }
});

test('接币槽收口的每个承币三角面持续向前下倾，避免与背板构成反坡楔卡',()=>{
 const surface=feedReceiverSurface(CONFIG),point=i=>new Vector3(...surface.vertices.slice(i*3,i*3+3));
 for(let i=0;i<surface.topIndexCount;i+=3){
  const[a,b,c]=surface.indices.slice(i,i+3).map(point),normal=b.sub(a).cross(c.sub(a)).normalize();
  assert.ok(normal.y>0&&normal.z>0,`顶面三角 ${i/3} 必须朝前下倾`);
 }
});

test('左右曲面保持真实镜像，上台末端的弯折切线连续',()=>{
  const meshes=[];let reference;
  try{
    for(const side of[-1,1]){
      const group=[];
      for(const surface of[upperWingSurface(CONFIG,side),sideCoverSurface(CONFIG,side)]){
        const geometry=new BufferGeometry();geometry.setAttribute('position',new Float32BufferAttribute(surface.vertices,3));geometry.setIndex(surface.indices);const mesh=new Mesh(geometry,new MeshBasicMaterial());mesh.updateMatrixWorld(true);group.push(mesh);meshes.push(mesh);
      }
      const ray=new Raycaster(),heights=[];
      for(const z of[-1,-.5,0,.3,1,1.5,2,2.7]){ray.set(new Vector3(side*4,2,z),new Vector3(0,-1,0));const hit=ray.intersectObjects(group)[0];assert.ok(hit,'连续顶面承接灯座');heights.push(hit.point.y);}
      if(side<0)reference=heights;else heights.forEach((y,i)=>assert.ok(Math.abs(y-reference[i])<1e-6,'左右曲面及灯座高度严格镜像'));
    }
    for(const z of[-.70,.30,1.30]){const e=1e-4,left=(wingSection(CONFIG,z).y-wingSection(CONFIG,z-e).y)/e,right=(wingSection(CONFIG,z+e).y-wingSection(CONFIG,z).y)/e;assert.ok(Math.abs(left-right)<.001,'纵向圆弧无切线跳变');}
    for(let z=-2.35;z<CONFIG.drainStart;z+=.025)assert.ok(wingSection(CONFIG,z).inner-lowerWidthAt(CONFIG,z)<CONFIG.thickness,'侧槽之前的装配缝小于币厚');
  }finally{for(const mesh of meshes){mesh.geometry.dispose();mesh.material.dispose();}}
});

test('灯柱与桩阵、SPIN 端点留出完整币径，接币槽闭合到背板和固定刮边',()=>{
  const inner=FEED_COLUMN.x-FEED_COLUMN.halfWidth;
  assert.ok(inner-Math.max(...PEGS.map(p=>Math.abs(p.x)))-.055>CONFIG.radius*2+.03);
  assert.ok(inner-Math.abs(spinPosition(6.2/4))-CONFIG.gateHalfWidth-SPIN_FRAME.postWidth>CONFIG.radius*2+.03);
  const receiver=feedReceiverSurface(CONFIG);
  assert.ok(Math.min(...receiver.points.map(p=>p[2]))< -2.96,'接币槽延伸至背板内侧');
  assert.equal(Math.max(...receiver.points.map(p=>p[2])),FEED_RECEIVER.frontZ);
  assert.ok(FEED_RECEIVER.baseY-CONFIG.shelfTop>0&&FEED_RECEIVER.baseY-CONFIG.shelfTop<CONFIG.thickness);
  const edgeCount=new Map();for(let i=0;i<receiver.indices.length;i+=3){const t=receiver.indices.slice(i,i+3);for(let j=0;j<3;j++){const key=[t[j],t[(j+1)%3]].sort((a,b)=>a-b).join('/');edgeCount.set(key,(edgeCount.get(key)||0)+1);}}
  assert.ok([...edgeCount.values()].every(count=>count===2),'接币槽网格所有边均由两个面连接');
});

test('凹角承币面三角形朝上且完全落在轮廓内，高柱保留整柱向外倒伏的空间',()=>{
  const surface=lowerSurface(CONFIG),points=surface.points,n=points.length;
  let area=0;
  for(let i=0;i<surface.indices.length;i+=3){
    const ids=surface.indices.slice(i,i+3);if(ids.some(id=>id>=n))continue;
    const [a,b,c]=ids.map(id=>points[id]);
    const normal=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2]);
    assert.ok(normal>0,'顶面法线朝上');area+=normal/2;
    const x=(a[0]+b[0]+c[0])/3,z=(a[2]+b[2]+c[2])/3;
    const inside=(ring,x,z)=>{let yes=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[2]>z)!==(b[2]>z)&&x<(b[0]-a[0])*(z-a[2])/(b[2]-a[2])+a[0])yes=!yes;}return yes;};
    assert.ok(!surface.holes.some(ring=>inside(ring,x,z)),'三角形未跨过真实侧槽开口');
  }
  const outline=surface.outline;
  const ringArea=ring=>Math.abs(ring.reduce((sum,p,i)=>{const q=ring[(i+1)%ring.length];return sum+p[0]*q[2]-q[0]*p[2];},0))/2;
  const polygon=ringArea(outline)-surface.holes.reduce((sum,ring)=>sum+ringArea(ring),0);
  assert.ok(Math.abs(area-polygon)<1e-8,'三角形面积与实际轮廓一致');
  const edges=new Map();
  for(let i=0;i<surface.indices.length;i+=3){const face=surface.indices.slice(i,i+3);for(let j=0;j<3;j++){const key=[face[j],face[(j+1)%3]].sort((a,b)=>a-b).join('/');edges.set(key,(edges.get(key)||0)+1);}}
  assert.ok([...edges.values()].every(count=>count===2),'中心、两侧曲线和厚板边界共享完整闭合接缝');
  const height=.055+30*.0555;
  for(const p of initialLayout(()=>.5).slice(0,248)){
    const [x,,z]=p.position;assert.ok(lowerWidthAt(CONFIG,z)-Math.abs(x)-CONFIG.radius>height+.02,'整柱外倒的台内净空');
  }
});

test('下层水平承币面向前展开并为侧槽让位，上层更窄；碰撞与显示共用顶点',()=>{
  assert.ok(lowerSurface(CONFIG).points.every(p=>p[1]===0),'承币面与完整口沿共面，外缘造型不折弯整个币床');
  assert.ok(CONFIG.upperHalfWidth<CONFIG.lowerHalfWidth);
  assert.ok(lowerWidthAt(CONFIG,CONFIG.floorBack)<lowerWidthAt(CONFIG,CONFIG.front));
  const g=new Game({seed:0,rewards:false});
  try{
    const floor=g.world.bodies.find(b=>b.kind==='floor').shapes[0],surface=lowerSurface(CONFIG);
    assert.deepEqual(Array.from(floor.vertices),Array.from(new Float32Array(surface.vertices)));
    assert.deepEqual(Array.from(floor.indices),surface.indices);
    for(const side of[-1,1]){
      const cover=sideCoverSurface(CONFIG,side);
      assert.ok(cover.points.filter(p=>p[2]<=2.1).every(p=>p[1]-.06>CONFIG.thickness*2),'有效侧槽上方保留两枚币厚净空，前端另接完整按钮台');
    }
  }finally{g.world.free();}
  const upper=initialLayout(()=>.5).filter(c=>c.position[1]>.65&&c.position[2]<0);
  assert.equal(upper.length,48);assert.ok(upper.every(c=>Math.abs(c.position[0])+CONFIG.radius<CONFIG.upperHalfWidth));
});

test('两侧前中后位置的平币和立币自然穿过完整窄口，只记侧损',()=>{
  // 取延长后通道的前中后有效位置；末端圆滑收口另由倾落恢复样本覆盖。
  for(const side of[-1,1])for(const z of[.35,.55,.75,1.4,2.1])for(const upright of[false,true]){
    const g=new Game({seed:0,rewards:false}),x=side*(lowerWidthAt(CONFIG,z)+(upright?.18:.10));
    try{
      const c=g.addCoin(x,upright?CONFIG.radius+.02:CONFIG.thickness/2+.001,z,{seed:true});
      // 立币沿窄口切向进入，避免斜向入口的样本一开始就穿进金属侧壁。
      if(upright){const slope=(wingSection(CONFIG,z+.01).inner-wingSection(CONFIG,z-.01).inner)/.02;c.body.quaternion.setFromEuler(0,side*Math.atan(slope),Math.PI/2,'YXZ');}
      for(let i=0;i<360&&g.coins.includes(c);i++){
        g.step();
      }
      // 新开口先留整币翻转净空，再由深处衬板接币；完整穿口后已按实体上缘回收。
      assert.equal(g.stats.sideLost,1,`${side}/${z}/${upright} 进入侧通道`);assert.equal(g.won,0);assert.equal(g.balance,50);
      c.body.updateAABB();assert.ok(c.body.aabb.upperBound.y<CONFIG.drainMouthY,'整枚真实币体下穿侧口后才吞币');
    }finally{g.world.free();}
  }
});

test('圆弧前端的平币自然回到台面、立币完整侧落',()=>{
  for(const side of[-1,1])for(const upright of[false,true]){
    const z=2.55,g=new Game({seed:0,rewards:false});
    try{
      const c=g.addCoin(side*(lowerWidthAt(CONFIG,z)+(upright?.18:.10)),upright?CONFIG.radius+.02:CONFIG.thickness/2+.001,z,{seed:true});
      if(upright){const slope=(wingSection(CONFIG,z+.01).inner-wingSection(CONFIG,z-.01).inner)/.02;c.body.quaternion.setFromEuler(0,side*Math.atan(slope),Math.PI/2,'YXZ');}
      for(let i=0;i<360&&g.coins.includes(c);i++)g.step();
      if(upright){
        assert.equal(g.stats.sideLost,1);c.body.updateAABB();assert.ok(c.body.aabb.upperBound.y<CONFIG.drainMouthY);
      }else{
        // 平币可由圆角部分支撑并略微倾斜，币缘在孔内低于台面属于自然悬边。
        assert.equal(g.lost,0);assert.ok(g.coins.includes(c)&&c.stages.has('lower'));
        assert.ok(c.body.position.y>.02&&c.body.position.y<.06,'币体保持正常台面支撑');
        assert.ok(c.body.velocity.lengthSquared()<.0001,'回台后稳定停住');
      }
      assert.equal(g.won,0);assert.equal(g.balance,50);
    }finally{g.world.free();}
  }
});

test('侧口后端来币经过完整推台周期后自然离开，二层侧立面挡住完整币缘',()=>{
  const rim=new CANNON.Cylinder(CONFIG.radius,CONFIG.radius,CONFIG.thickness,COIN_RIM_SEGMENTS),axis=new CANNON.Vec3();
  for(const side of[-1,1])for(const phase of[0,1.2,2.4]){
    const g=new Game({seed:0,rewards:false});
    try{
      step(g,phase);
      // 侧口后端的停币姿态覆盖进台、回程与已有穿入恢复；保留真实移动推台参与。
      const c=g.addCoin(side*3.298278331756592,.02749481424689293,.3101964592933655,{seed:true});
      for(let frame=0;frame<480&&g.coins.includes(c);frame++){
        g.step();const box=g.pusher.shapes[0].convexPolyhedronRepresentation;
        const overlap=rim.findSeparatingAxis(box,c.body.position,c.body.quaternion,g.pusher.position,g.pusher.quaternion,axis)?rim.testSepAxis(axis,box,c.body.position,c.body.quaternion,g.pusher.position,g.pusher.quaternion):0;
        if(frame>5)assert.ok(overlap<.00015,`${side}/${phase}/${frame} 二层侧立面穿入 ${overlap}`);
      }
      assert.equal(g.stats.sideLost,1,'完整移动周期后进入侧槽，入口角部没有持续卡币');
      assert.equal(g.won,0);assert.equal(g.balance,50);
    }finally{g.world.free();}
  }
});

test('宽落币立面的边币经后框底部导向进入上台，扩大后的前沿区域提供真实支撑',()=>{
  for(const side of[-1,1])for(const x of[3.0,3.35]){
    const g=new Game({seed:0,layoutSeed:42,rewards:false});
    try{
      const c=g.addCoin(side*x,2.25,CONFIG.boardZ,{vertical:true});let guided=false;
      // 覆盖完整 6.2 秒 SPIN 往返，门柱挡住的边币也应在通道让开后自然进入上台。
      for(let i=0;i<600;i++){g.step();guided ||=g.world.contacts.some(({a,b})=>a.coin===c&&b.kind==='ramp'||b.coin===c&&a.kind==='ramp');}
      assert.ok(guided);assert.ok(c.stages.has('upper'),'边币实际接触上台');assert.ok(Math.abs(c.body.position.x)+CONFIG.radius<CONFIG.upperHalfWidth);assert.equal(g.lost,0);
      const support=g.addCoin(side*3.5,.2,3.1,{seed:true});step(g,1);
      assert.ok(support.body.position.y>0&&support.body.position.y<.06);assert.equal(support.sideDrain,undefined);
    }finally{g.world.free();}
  }
});


test('金属侧壁下缘连续转弯，左右镜像并接入操作台内沿',()=>{
 const left=wingReturnSurface(CONFIG,-1).vertices,right=wingReturnSurface(CONFIG,1).vertices,angles=[];
 for(let i=0;i<right.length;i+=3){assert.equal(left[i],-right[i]);assert.equal(left[i+1],right[i+1]);assert.equal(left[i+2],right[i+2]);}
 for(let i=0;i<right.length;i+=6){
  const p=wingSection(CONFIG,right[i+2]);assert.equal(right[i],p.inner);assert.equal(right[i+1],p.y);
  assert.ok(right[i+1]-right[i+4]>-1e-10,'钢壁下缘始终位于饰板内沿下方');
  if(right[i+2]>=CONFIG.drainStart)assert.ok(Math.abs(right[i+4])<1e-10,'下缘与承币面齐平，避免悬出的金属钢片');
  if(right[i+2]>=CONFIG.drainStart&&right[i+2]<=sideMouthSections(CONFIG).at(-1).z)assert.ok(right[i+3]>=p.inner+SIDE_CHANNEL.underlap+.03,'钢壁下沿保留整币翻转净空');
  if(i+6<right.length)angles.push(Math.atan2(right[i+10]-right[i+4],right[i+11]-right[i+5]));
 }
 assert.ok(angles.slice(1).every((a,i)=>Math.abs(a-angles[i])<8*Math.PI/180),'下缘逐段转向平顺，硬裁切尖折不能回归');
 assert.ok(Math.abs(right.at(-2))<1e-10,'钢壁下缘收在承币面高度');
 assert.ok(Math.abs(right.at(-5)-CONTROL_PANEL.innerY)<1e-10,'侧翼前端与按钮台共用回流坡内沿');
});

test('侧回收坡纵横放样消除大扭曲三角，入口仍与实际台边无缝衔接',()=>{
 for(const side of[-1,1]){
  const surface=drainSurface(CONFIG,side),v=new Float32Array(surface.vertices),point=i=>new Vector3(...v.slice(i*3,i*3+3));
  assert.ok(surface.points.every(([x])=>Math.abs(x)<=sideChannelOuter(CONFIG)),'圆弧端部下方的导槽完整收在外壁内，折板不会反向穿出');
  for(let i=0;i<surface.indices.length;i+=6){
   const normals=[];
   for(let j=0;j<6;j+=3){const[a,b,c]=surface.indices.slice(i+j,i+j+3).map(point),normal=b.sub(a).cross(c.sub(a));assert.ok(normal.length()>1e-8,'真实Float32网格无退化面');normals.push(normal.normalize());}
   assert.ok(normals[0].angleTo(normals[1])<5*Math.PI/180,'同一小段放样面的三角法线连续');
  }
  const entrances=surface.points.filter(p=>p[1]===-.38);assert.ok(entrances.length>0);
  for(const [x,y,z] of entrances){assert.ok(Math.abs(Math.abs(x)-lowerWidthAt(CONFIG,z))<1e-10);assert.equal(y,-.38,'导槽在口下留出翻转空间，防止钳住币缘');}
 }
});


test('左右侧槽后封板配合台面与钢壁遮住机壳底座的观测路径',()=>{
 for(const side of[-1,1]){
  const surface=sideChannelEndSurface(CONFIG,side),edges=new Map();
  for(let i=0;i<surface.indices.length;i+=3){const t=surface.indices.slice(i,i+3);for(let j=0;j<3;j++){const key=[t[j],t[(j+1)%3]].sort((a,b)=>a-b).join('/');edges.set(key,(edges.get(key)||0)+1);}}
  assert.ok([...edges.values()].every(n=>n===2),'后封板为闭合实体');
  const geometry=new BufferGeometry();geometry.setAttribute('position',new Float32BufferAttribute(surface.vertices,3));geometry.setIndex(surface.indices);
  const material=new MeshBasicMaterial(),mesh=new Mesh(geometry,material);mesh.updateMatrixWorld(true);
  const origin=new Vector3(0,23,40),base=new Vector3(side*3.4,-.30,-1.52),direction=base.clone().sub(origin).normalize();
  const others=[lowerSurface(CONFIG),wingReturnSurface(CONFIG,side)].map(surface=>{const g=new BufferGeometry();g.setAttribute('position',new Float32BufferAttribute(surface.vertices,3));g.setIndex(surface.indices);const m=new Mesh(g,material);m.updateMatrixWorld(true);return m;});
  const [hit]=new Raycaster(origin,direction).intersectObjects([mesh,...others]);
  assert.ok(hit&&hit.distance<origin.distanceTo(base),'观察方向先被钢封板遮挡，机壳底座不再透出');
  geometry.dispose();others.forEach(m=>m.geometry.dispose());material.dispose();
 }
});


test('两侧完整玻璃轮廓拦回高位来币，金币不会穿过可见玻璃飞出机壳',()=>{
 for(const side of[-1,1])for(const y of[1.9,3.0,5.2])for(const z of[-2.1,-2.5]){
  const g=new Game({seed:0,layoutSeed:42,rewards:false});
  try{
   const c=g.addCoin(side*4.0,y,z);c.body.velocity.set(side*6,0,0);let outer=0;
   for(let i=0;i<24;i++){g.step();outer=Math.max(outer,Math.abs(c.body.position.x));}
   assert.ok(outer<4.49,JSON.stringify({side,y,z,outer}));
   const surface=sideGlassSurface(CONFIG,side);
   const wall=g.world.bodies.find(b=>b.kind==='wall'&&b.shapes[0].vertices?.length===surface.vertices.length&&b.shapes[0].vertices[0]*side>0);
   assert.ok(wall,'完整侧玻璃使用真实轮廓碰撞');
  }finally{g.world.free();}
 }
});
