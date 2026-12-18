import {sideMouthSections,sideChannelOuter} from './deck.js';
/** 窄口下先留出整币翻转空间，再由等坡度钢槽接入机壳；显示与碰撞共用网格。 */
export function drainSurface(config,side){
  const outer=sideChannelOuter(config),sections=sideMouthSections(config),points=[];
  // 圆弧端部伸入侧翼后，按最窄处约束整条折板的横向展开，避免末端越过外壁后反折。
  const span=Math.min(.32,outer-Math.max(...sections.map(p=>p.inner))-.04);
  for(const p of sections)points.push([p.inner,-.38,p.z],[p.inner+span*.375,-.50,p.z],[p.inner+span,-.90,p.z],[outer,-.90,p.z]);
  const vertices=points.flatMap(([x,y,z])=>[side*x,y,z]),indices=[],columns=4;
  // 每段采用平行的局部截面，四边形共面；深处平底接到壳壁，消除原先大扭曲坡面。
  for(let row=0;row<sections.length-1;row++)for(let col=0;col<columns-1;col++){
    const a=row*columns+col,b=a+columns;indices.push(a,b,b+1,a,b+1,a+1);
  }
  if(side<0)for(let i=0;i<indices.length;i+=3)[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
  return {vertices,indices,points:points.map(([x,y,z])=>[side*x,y,z])};
}
