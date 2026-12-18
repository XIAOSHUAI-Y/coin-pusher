import {ShapeUtils,Vector2} from 'three';
import {frontZ} from './experience.js';

export const EDGE_LAMP=Object.freeze({radius:.055,socketRadius:.095,insetRadius:.074});
/** 灯柱向落币立面前伸，尺寸同时约束显示、真实碰撞与 SPIN 两端净空。 */
export const FEED_COLUMN=Object.freeze({x:4,y:4,z:-2.94,halfWidth:.30,halfHeight:2.9,halfDepth:.38});
export const CONTROL_PANEL=Object.freeze({x:4.65,halfWidth:.80,rearZ:2.905,surfaceY:.2075,innerBevel:.65,innerY:.08});
export const wingEnd=config=>config.front-(3.5-CONTROL_PANEL.rearZ);
export const DECK_WIDTHS=Object.freeze({upperHalfWidth:3.10,lowerBackHalfWidth:3.10,lowerHalfWidth:4.24});
// 侧口从一层前缘附近短距起口，后段保留完整金属面；前后用圆滑过渡接入窄槽。
export const SIDE_CHANNEL=Object.freeze({startZ:.25,width:.30,underlap:.32});
/** 接币槽从背板延伸到固定刮边，底部沿用 .005 的活动台净空。 */
export const FEED_RECEIVER=Object.freeze({backZ:-3.12,frontZ:-2.41,innerHalfWidth:2.70,baseY:.655,backY:1.12,frontY:.79,bankRise:.25});
const sectionCache=new WeakMap(),mouthCache=new WeakMap();
const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
/** 侧通道外缘同时约束碰撞板件和侧损身份区域。 */
export const sideChannelOuter=config=>config.halfWidth+.23;

/** 圆弧端部收进侧翼下方，内侧长边与端部相切，外沿藏在壁后。 */
export function sideMouthSections(config){
  if(mouthCache.has(config))return mouthCache.get(config);
  const start=config.drainStart,end=wingEnd(config)-.12,cap=.34,width=SIDE_CHANNEL.width+SIDE_CHANNEL.underlap+.10,rows=[];
  // 端点收在壁后，完整圆弧接到台内边；可见入口由弧线构成，消除横封边端头的小凸点。
  const add=(z,open)=>{
    const outer=wingSection(config,z).inner+SIDE_CHANNEL.underlap+.10;
    rows.push({z,inner:outer-width*open,outer});
  };
  for(let i=0;i<=16;i++){const a=i*Math.PI/32;add(start+cap*(1-Math.cos(a)),Math.sin(a));}
  const run=end-start-2*cap,count=Math.ceil(run/.045);
  for(let i=1;i<count;i++)add(start+cap+run*i/count,1);
  for(let i=0;i<=16;i++){const a=i*Math.PI/32;add(end-cap+cap*Math.sin(a),Math.cos(a));}
  rows.at(-1).inner=rows.at(-1).outer;
  mouthCache.set(config,rows);return rows;
}
/** 实际翻落内沿；闭合开口外的完整承币边界由lowerOuterWidth给出。 */
export function lowerSections(config){
  if(sectionCache.has(config))return sectionCache.get(config);
  const sections=sideMouthSections(config).map(p=>({z:p.z,width:p.inner}));
  sectionCache.set(config,sections);return sections;
}
/** 水平承币边界与侧槽共用分段轮廓，避免饰板盖住实际翻落点。 */
export function lowerWidthAt(config,z){
  const sections=lowerSections(config);if(z<config.drainStart)return lowerOuterWidth(config,z);
  if(z>sideMouthSections(config).at(-1).z)return lowerOuterWidth(config,z);
  if(z>=config.front)return config.lowerHalfWidth;
  let low=0,high=sections.length-1;
  while(high-low>1){const mid=(low+high)>>1;if(z<=sections[mid].z)high=mid;else low=mid;}
  const a=sections[low],b=sections[high];return a.width+(b.width-a.width)*(z-a.z)/(b.z-a.z);
}

/** 闭合孔外的连接边藏在侧翼内部，保持三角化闭合，承币面前端保持完整宽度。 */
function lowerOuterWidth(config,z){
  const allowance=SIDE_CHANNEL.underlap+.18;
  if(z<config.drainStart){const t=Math.max(0,(z-config.floorBack)/(config.drainStart-config.floorBack));return config.lowerBackHalfWidth+(wingSection(config,config.drainStart).inner+allowance-config.lowerBackHalfWidth)*t;}
  const end=wingEnd(config);
  if(z<=end)return wingSection(config,z).inner+allowance;
  return wingSection(config,end).inner+allowance+(config.lowerHalfWidth-wingSection(config,end).inner-allowance)*smooth((z-end)/(config.front-end));
}

/** 凹角轮廓按 XZ 投影耳切，避免扇形三角形跨过侧槽；显示与碰撞共用朝上的顶面。 */
export function plateSurface(top,thickness){
  const n=top.length,vertices=[...top,...top.map(([x,y,z])=>[x,y-thickness,z])].flat(),indices=[];
  for(const face of ShapeUtils.triangulateShape(top.map(([x,,z])=>new Vector2(x,-z)),[])){
    const [a,b,c]=face;indices.push(a,b,c,n+a,n+c,n+b);
  }
  for(let i=0;i<n;i++){const j=(i+1)%n;indices.push(i,n+i,n+j,i,n+j,j);}
  return {vertices,indices,points:top};
}
export function lowerSurface(config){
  const mouth=sideMouthSections(config),last=mouth.at(-1).z;
  const zs=[...Array.from({length:97},(_,i)=>config.floorBack+(config.front-config.floorBack)*i/96),config.drainStart,wingEnd(config)].sort((a,b)=>a-b);
  const rows=zs.filter((z,i)=>!i||z-zs[i-1]>1e-7).map(z=>({z}));
  const left=rows.map(({z})=>[-lowerOuterWidth(config,z),0,z]);
  // 只保留直线段端点，避免Float32耳切把共线采样变成反向碎三角。
  for(let i=left.length-2;i>0;i--){const a=left[i-1],b=left[i],c=left[i+1];if(Math.abs((b[0]-a[0])*(c[2]-b[2])-(b[2]-a[2])*(c[0]-b[0]))<1e-9&&Math.abs(a[1]-b[1])+Math.abs(b[1]-c[1])<1e-9)left.splice(i,1);}
  const outline=[...left,...left.slice().reverse().map(([x,y,z])=>[-x,y,z])];
  const holes=[-1,1].map(side=>{
    const inner=mouth.map(p=>[side*p.inner,0,p.z]);
    // 外沿藏在侧翼后，均匀采样曲线即可；复用内沿圆角的密集点会生成细碎三角。
    const count=Math.ceil((last-mouth[0].z)/.045);
    const outer=Array.from({length:count-1},(_,i)=>{
      const z=last-(last-mouth[0].z)*(i+1)/count;
      return[side*(wingSection(config,z).inner+SIDE_CHANNEL.underlap+.10),0,z];
    });
    const ring=[...inner,...outer];
    const area=ring.reduce((sum,p,i)=>{const q=ring[(i+1)%ring.length];return sum+p[0]*q[2]-q[0]*p[2];},0);
    return area>0?ring:ring.reverse();
  });
  const top=[...outline,...holes.flat()],n=top.length,project=points=>points.map(([x,,z])=>new Vector2(x,-z));
  const indices=ShapeUtils.triangulateShape(project(outline),holes.map(project)).flat();
  const topCount=indices.length;for(let i=0;i<topCount;i+=3){const[a,b,c]=indices.slice(i,i+3);indices.push(n+a,n+c,n+b);}
  let offset=0;
  for(const ring of[outline,...holes]){
    for(let i=0;i<ring.length;i++){const a=offset+i,b=offset+(i+1)%ring.length;indices.push(a,n+a,n+b,a,n+b,b);}
    offset+=ring.length;
  }
  const bottom=outline.map(([x,y,z])=>[x,y-.06,z]);
  for(const ring of holes)for(let i=0;i<ring.length;i++){
    const p=ring[i],a=ring[(i+ring.length-1)%ring.length],b=ring[(i+1)%ring.length],dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz),nx=dz/length,nz=-dx/length;
    // 槽口下方反铣退让，翻转中的币缘不会被板底和坡面钳住；顶面开口仍保持原定净宽。
    bottom.push([p[0]+nx*.02,p[1]-.06,p[2]+nz*.02]);
  }
  return {vertices:[...top,...bottom].flat(),indices,points:top,outline,holes,topIndexCount:topCount};
}

/** 侧翼向外略抬高，上方来币可回到台面；下方净空容许边缘币自然翻落。 */
export function sideCoverSurface(config,side){
  return wingStrip(config,side,config.drainStart,wingEnd(config));
}

/** 上层只收窄活动面；固定侧翼填满至同一机身外沿，和下层外张饰板连续衔接。 */
export function upperWingSurface(config,side){
  return wingStrip(config,side,-2.35,config.drainStart);
}

/** 连续带状网格按相邻截面连面；左右共用同一对角线，避免非共面四边形镜像后扭曲。 */
function wingStrip(config,side,back,front){
  const knots=wingKnots(config,back,front);
  const points=knots.flatMap(z=>{const p=wingSection(config,z);return[[side*p.inner,p.y,z],[side*p.outer,p.outerY,z]];});
  return stripPlate(points,side,.06);
}
/** 双点截面逐段连接，保持曲面本身的折弯方向；裙边下沿可以落进外壳内部。 */
function stripPlate(points,side,thickness,bottom){
  const n=points.length,vertices=[...points,...points.map(([x,y,z])=>[x,bottom??y-thickness,z])].flat(),indices=[];
  for(let i=0;i<n-2;i+=2)indices.push(i,i+2,i+3,i,i+3,i+1);
  const topIndexCount=indices.length;
  for(let i=0;i<topIndexCount;i+=3){const[a,b,c]=indices.slice(i,i+3);indices.push(n+a,n+c,n+b);}
  const border=[...Array.from({length:n/2},(_,i)=>i*2),...Array.from({length:n/2},(_,i)=>n-1-i*2)];
  for(let i=0;i<border.length;i++){const a=border[i],b=border[(i+1)%border.length];indices.push(a,n+a,n+b,a,n+b,b);}
  if(side<0)for(let i=0;i<indices.length;i+=3)[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
  return{vertices,indices,points,topIndexCount};
}
function wingKnots(config,back,front){return[back,...Array.from({length:385},(_,i)=>-.70+(wingEnd(config)+.70)*i/384).filter(z=>z>back+1e-6&&z<front-1e-6),front];}

/** 侧翼使用实机的直折内沿；末端下沉到按钮台内，外轮廓保持等宽。 */
export function wingSection(config,z){
  // 一条成形曲线从直段接到按钮台，首尾水平切线分别接灯柱肩台与操作台面。
  const t=smooth((z+.70)/(wingEnd(config)+.70));
  const inner=config.upperHalfWidth+.045+(CONTROL_PANEL.x-CONTROL_PANEL.halfWidth-config.upperHalfWidth-.045)*t,outer=config.halfWidth+.17,y=1.25+(CONTROL_PANEL.innerY-1.25)*t;
  // 前端与按钮台共用横坡，避免横坡归零后形成能停币的装饰平台。
  const endBank=(CONTROL_PANEL.surfaceY-CONTROL_PANEL.innerY)*(outer-(CONTROL_PANEL.x-CONTROL_PANEL.halfWidth))/CONTROL_PANEL.innerBevel;
  const bank=.28+(endBank-.28)*t;
  return {inner,outer,y,outerY:y+bank};
}

/** 钢壁的下缘沿同一条成形曲线起口、随侧翼下行，再接入操作台内沿。 */
export function wingReturnSurface(config,side){
  const vertices=[],indices=[],end=wingEnd(config),start=config.drainStart-.65;
  const opening=config.drainStart-.03;
  // 直接混合板深，避免把三条独立高度取最小值时切出尖角；两端均保持连续切线。
  // 与珐琅侧翼共用纵向截面，消除混入不同采样网格后形成的针状小三角。
  const knots=wingKnots(config,-2.35,end);
  for(const z of knots){
    // 下缘收在承币面高度；抬到台面上方会在开口端部悬出三角钢片。
    const p=wingSection(config,z),bottom=-.40+.40*smooth((z-start)/(opening-start));
    // 低位折边向壳内退让，保留整币翻转净空；入口上方无需悬挂高而细的钢条。
    const relief=.36*smooth((z-start)/(opening-start))*smooth((end-z)/.12);
    vertices.push(side*p.inner,p.y,z,side*(p.inner+relief),bottom,z);
  }
  for(let n=0;n<knots.length-1;n++){
    const i=n*2;
    // 顶边接入按钮台，下缘在台面高度，交接处保留完整立面。
    indices.push(i,i+3,i+2,i,i+1,i+3);
  }
  if(side<0)for(let i=0;i<indices.length;i+=3)[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
  return {vertices,indices};
}

/** 侧玻璃内面与可见斜框共用轮廓，实体厚度放到机壳外侧。 */
export function sideGlassSurface(config,side){
  const x=sideChannelOuter(config),outline=[[-3.05,.30],[config.front-.50,.30],[-2.30,6.95],[-3.05,6.95]];
  const points=[...outline.map(([z,y])=>[x,y,z]),...outline.map(([z,y])=>[x+.24,y,z])];
  const indices=[0,1,2,0,2,3,4,6,5,4,7,6];
  for(let i=0;i<4;i++){const j=(i+1)%4;indices.push(i,4+i,4+j,i,4+j,j);}
  return mirrorSurface({vertices:points.flat(),indices,points},side);
}

/** 侧槽后封板闭合到承币面，保留口沿上方净空，挡住通向壳内底座的视线。 */
export function sideChannelEndSurface(config,side){
  // 圆弧端点位于壁后；封板仍需覆盖整条开口的内侧投影视线，遮住后方底座。
  const inner=Math.min(...lowerSections(config).map(p=>p.width))-.02,outer=sideChannelOuter(config),front=config.drainStart,back=front-.05;
  const surface=plateSurface([[inner,0,back],[inner,0,front],[outer,0,front],[outer,0,back]],.05);
  for(let i=surface.points.length*3+1;i<surface.vertices.length;i+=3)surface.vertices[i]=-.8;
  return mirrorSurface(surface,side);
}

/** 后框脚先落在固定肩台上，再以直折面接入侧翼；中间仅留与活动台同宽的落币口。 */
export function rearShoulders(config,side){
  const inner=wingSection(config,-2.35).inner,outer=config.halfWidth+.17;
  const points=Array.from({length:25},(_,i)=>{const t=i/24,z=-2.96+.61*t,y=1+.25*smooth(t);return[[side*inner,y,z],[side*outer,y+.28,z]];}).flat();
  // 灯柱脚到主侧翼是一段完整折板，深裙边继续遮住壳内黄色底座。
  return[stripPlate(points,side,.08,-.40)];
}

/** 中央斜底、两侧内收坡与厚实裙边组成一个闭合槽体，顶部网格保留横坡折线。 */
export function feedReceiverSurface(config){
  const f=FEED_RECEIVER,rows=Array.from({length:25},(_,i)=>{const t=i/24;return[f.backZ+(f.frontZ-f.backZ)*t,FEED_COLUMN.x-FEED_COLUMN.halfWidth-(FEED_COLUMN.x-FEED_COLUMN.halfWidth-config.upperHalfWidth)*smooth(t)];}),top=[];
  const banks=12,columns=2*banks+2;
  for(const [z,outer]of rows){
    const y=f.backY+(f.frontY-f.backY)*(z-f.backZ)/(f.frontZ-f.backZ);
    // 收口按实际横向宽度等比例降低抬高量，保持横坡共面；固定抬高会在最后7cm形成反坡楔卡。
    const rise=f.bankRise*(outer-f.innerHalfWidth)/(FEED_COLUMN.x-FEED_COLUMN.halfWidth-f.innerHalfWidth);
    for(let i=banks;i>=0;i--){const t=i/banks;top.push([-f.innerHalfWidth-(outer-f.innerHalfWidth)*t,y+rise*t*t,z]);}
    for(let i=0;i<=banks;i++){const t=i/banks;top.push([f.innerHalfWidth+(outer-f.innerHalfWidth)*t,y+rise*t*t,z]);}
  }
  const n=top.length,vertices=[...top,...top.map(([x,,z])=>[x,f.baseY,z])].flat(),indices=[];
  for(let row=0;row<rows.length-1;row++)for(let col=0;col<columns-1;col++){const a=row*columns+col,b=a+columns;indices.push(a,b,b+1,a,b+1,a+1);}
  const topIndexCount=indices.length;
  for(let i=0;i<topIndexCount;i+=3){const [a,b,c]=indices.slice(i,i+3);indices.push(n+a,n+c,n+b);}
  const border=[...rows.map((_,i)=>i*columns),...Array.from({length:columns-1},(_,i)=>(rows.length-1)*columns+i+1),...rows.map((_,i)=>(rows.length-2-i)*columns+columns-1).slice(0,-1),...Array.from({length:columns-2},(_,i)=>columns-2-i)];
  for(let i=0;i<border.length;i++){const a=border[i],b=border[(i+1)%border.length];indices.push(a,n+a,n+b,a,n+b,b);}
  return {vertices,indices,topIndexCount,points:top};
}

/** 操作台内沿向台面下斜，越边币可自然回落，按钮位置保持原尺寸。 */
export function controlEdgeSurface(config,side){
  return controlPanelPlate(config,side,0);
}

/** 完整圆角按钮台：金色顶面与红色包边共用外轮廓，内侧回流坡直接成形到后侧翼。 */
export function controlPanelRimSurface(config,side){return controlPanelPlate(config,side,.10);}
function controlPanelPlate(config,side,margin){
  const inner=CONTROL_PANEL.x-CONTROL_PANEL.halfWidth-margin,outer=CONTROL_PANEL.x+CONTROL_PANEL.halfWidth+margin,back=wingEnd(config)-margin,front=frontZ(4.755)+margin,r=.08+margin,points=[],columns=3;
  const samples=[back,...Array.from({length:12},(_,i)=>back+r*(1-Math.cos((i+1)*Math.PI/24))),...Array.from({length:24},(_,i)=>back+r+(front-back-2*r)*i/23),...Array.from({length:12},(_,i)=>front-r+r*Math.sin((i+1)*Math.PI/24))].sort((a,b)=>a-b);
  const zs=samples.filter((z,i)=>!i||z-samples[i-1]>1e-8);
  const topY=(x,z)=>{
    const cross=Math.max(0,Math.min(1,(x-(CONTROL_PANEL.x-CONTROL_PANEL.halfWidth))/CONTROL_PANEL.innerBevel));
    return CONTROL_PANEL.innerY+(CONTROL_PANEL.surfaceY-CONTROL_PANEL.innerY)*cross-(margin?.17:0);
  };
  for(const z of zs){
    const d=Math.min(z-back,front-z),inset=d>=r?0:r-Math.sqrt(Math.max(0,r*r-(r-d)**2)),a=inner+inset,b=outer-inset;
    for(const x of[a,Math.max(a,Math.min(b,CONTROL_PANEL.x-CONTROL_PANEL.halfWidth+CONTROL_PANEL.innerBevel)),b])points.push([x,topY(x,z),z]);
  }
  const n=points.length,indices=[];
  for(let row=0;row<zs.length-1;row++)for(let col=0;col<columns-1;col++){const a=row*columns+col,b=a+columns;indices.push(a,b,b+1,a,b+1,a+1);}
  const topIndexCount=indices.length;for(let i=0;i<topIndexCount;i+=3){const[a,b,c]=indices.slice(i,i+3);indices.push(n+a,n+c,n+b);}
  const border=[...zs.map((_,i)=>i*columns),n-2,n-1,...zs.slice(0,-1).map((_,i)=>(zs.length-2-i)*columns+columns-1),1];
  for(let i=0;i<border.length;i++){const a=border[i],b=border[(i+1)%border.length];indices.push(a,n+a,n+b,a,n+b,b);}
  return mirrorSurface({vertices:[...points,...points.map(([x,,z])=>[x,margin?-.12:-.025,z])].flat(),indices,points,topIndexCount},side);
}
function mirrorSurface(surface,side){
  if(side<0){for(let i=0;i<surface.vertices.length;i+=3)surface.vertices[i]=-surface.vertices[i];surface.points=surface.points.map(([x,y,z])=>[-x,y,z]);for(let i=0;i<surface.indices.length;i+=3)[surface.indices[i+1],surface.indices[i+2]]=[surface.indices[i+2],surface.indices[i+1]];}
  return surface;
}
