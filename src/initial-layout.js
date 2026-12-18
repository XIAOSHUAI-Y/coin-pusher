import {DECK_WIDTHS,lowerWidthAt,wingSection,SIDE_CHANNEL} from './deck.js';
export const INITIAL_COIN_COUNT=456;
/** 48 枚上台双层散铺、160 枚下台散堆与左右各四根 31 枚高柱。
 * 普通铺币各层独立散布，保持同层净空，层间错位交给刚体接触自然沉降。
 */
export function initialLayout(random=Math.random,depth=1){
  const jitter=n=>(random()*2-1)*n,poses=[];
  const shuffle=items=>{for(let i=items.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[items[i],items[j]]=[items[j],items[i]];}return items;};
  const add=(x,y,z)=>{const a=random()*Math.PI*2;poses.push({position:[x,y,z],rotation:[0,Math.sin(a/2),0,Math.cos(a/2)]});};
  const towers=[];
  // 31 枚柱高约 1.72；按侧口实际承币边界留出整柱倒伏的净空。
  for(const row of[3,4])for(const side of[-1,1])for(const x of[.56,1.16])towers.push({x:side*x+jitter(.003),z:.12+row*.60+jitter(.003)});
  for(const c of towers)for(let level=0;level<31;level++)add(c.x+jitter(.001),.0275+level*.0555,c.z+jitter(.001));
  // 每层单独抽样和随机游走；初始同层不穿插，避免依赖预热来排除重叠。
  const scatter=(points,obstacles,bounds,supported=()=>true)=>{
    for(let i=0;i<2000;i++){
      const c=points[Math.floor(random()*points.length)],x=c.x+jitter(.14),z=c.z+jitter(.14);
      if(x<bounds[0]||x>bounds[1]||z<bounds[2]||z>bounds[3]||!supported(x,z))continue;
      if(points.some(o=>o!==c&&Math.hypot(o.x-x,o.z-z)<.588)||obstacles.some(o=>Math.hypot(o.x-x,o.z-z)<.59))continue;
      c.x=x;c.z=z;
    }
  };
  const lowerConfig={...DECK_WIDTHS,drainStart:SIDE_CHANNEL.startZ,floorBack:-2,front:3.5};
  // 闭合台面的外连接边藏在侧翼内部；初始币必须同时落在台面与可见侧墙内沿内。
  // .35 包住整枚 .29 半径的圆币，并给错层预热留出净空，避免从墙背后开始求解。
  const supported=(x,z)=>Math.abs(x)+.35<Math.min(lowerWidthAt(lowerConfig,z),wingSection(lowerConfig,z).inner);
  // 每层抽取不同的平面相位，满铺时也保留可见错位，再各自随机游走。
  const lowerPhases=shuffle([[-.09,-.018],[-.054,.018],[-.018,-.018],[.018,.018],[.054,-.018],[.09,.018]]);
  let lowerSupport;
  // 各层递减并随机抽取上一层支撑，形成高低错落的散堆，保留八根主高柱。
  for(const [level,count]of [41,37,33,28,21].entries()){
    let points;
    if(!lowerSupport){
      const cells=[],phase=lowerPhases[level][0]+jitter(.004),zPhase=lowerPhases[level][1]+jitter(.004);
      const baseSupported=(x,z)=>supported(x,z)&&towers.every(t=>Math.hypot(t.x-x,t.z-z)>.65);
      for(let row=0;row<7;row++)for(let col=0;col<12;col++){
        const x=(col-5.5)*.60+(row%2?.30:0)+phase,z=-.32+row*.53+zPhase;
        if(baseSupported(x,z))cells.push({x,z});
      }
      points=shuffle(cells).slice(0,count);scatter(points,towers,[-3.42,3.42,-.36,2.98],baseSupported);
    }else{
      // 从已有实体支撑出发再逐币错位，随机疏密与层高都由真实接触承接。
      points=shuffle(lowerSupport.slice()).slice(0,count).map(p=>({...p}));
      scatter(points,towers,[-3.42,3.42,-.36,2.98],(x,z)=>supported(x,z)&&lowerSupport.some(p=>{const d=Math.hypot(p.x-x,p.z-z);return d>.045&&d<.115;}));
    }
    for(const c of points)add(c.x,.0275+level*.060,c.z);
    lowerSupport=points.map(p=>({...p}));
  }
  // 48枚分散为两层，每层独立随机取位和游走，摊开覆盖上台并限制局部堆高。
  const upperPhases=shuffle([[-.045,-.035],[-.015,.035],[.015,-.035],[.045,.035]]);
  for(let level=0;level<2;level++){
    const cells=[],phase=upperPhases[level][0]+jitter(.003),zPhase=upperPhases[level][1]+jitter(.005);
    for(let row=0;row<3;row++){const count=row%2?9:10;for(let col=0;col<count;col++)cells.push({x:(col-(count-1)/2)*.60+phase,z:-1.99+row*.53+zPhase});}
    const points=shuffle(cells).slice(0,24);scatter(points,[],[-2.78,2.78,-2.04,-.88]);
    for(const c of points)add(c.x,.6775+level*.056,c.z);
  }
  if(depth!==1)for(const p of poses)p.position[2]=-3.12+(p.position[2]+3.12)*depth;
  if(poses.length!==INITIAL_COIN_COUNT)throw Error('开局布局币数与配置不一致');
  return poses;
}
