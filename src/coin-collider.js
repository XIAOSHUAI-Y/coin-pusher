// ExtrudeGeometry 的圆弧每个 curveSegment 产生两段，推台接触轮廓与显示币共用此值。
export const COIN_RIM_SEGMENTS = 40;

// 同一种金币共用网格数据，避免为数百枚初始币重复生成顶点。
const cache=new WeakMap();
/** 连续币面按扇形剖分，让接触求解覆盖币面的大部分支撑范围。
 * FIX_INTERNAL_EDGES 在创建碰撞体时消除共面三角形之间的假边。
 * 8 边币面覆盖圆面约 90.0%，圆柱侧壁补齐圆周；两面之间的实体由内部圆柱提供。
 */
export function coinCaps(shape){
  if(cache.has(shape))return cache.get(shape);
  const points=[],triangles=[],n=8,r=shape.radiusTop,h=shape.height/2;
  for(const sign of[-1,1])for(let i=0;i<n;i++){
    const angle=i*2*Math.PI/n;points.push(r*Math.cos(angle),sign*h,r*Math.sin(angle));
  }
  for(let i=1;i<n-1;i++)triangles.push(0,i,i+1,n,n+i+1,n+i);
  const caps={vertices:new Float32Array(points),indices:new Uint32Array(triangles)};
  cache.set(shape,caps);return caps;
}
