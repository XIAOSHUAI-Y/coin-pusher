import {Game,CONFIG,initPhysics} from '../src/game.js';
import {performance} from 'node:perf_hooks';
// 固定种子：先投50枚，运行60秒，统计最后2秒每枚币相对起始姿态的变化。
// 包含推板上的正常搬运，quivering仅筛选位移<0.05而转角>0.02的候选。
await initPhysics();const g=new Game({layoutSeed:42,rewards:false});const starts=new Map(),motion=new Map();const perf=[];
for(let i=0;i<3600;i++){
 if(i<1500&&i%30===0)g.drop();
 const t=performance.now();g.step();perf.push(performance.now()-t);
 if(i>=3480)for(const c of g.coins){const b=c.body;const a=starts.get(c.id);if(!a){starts.set(c.id,{p:b.position.clone(),q:b.quaternion.clone()});motion.set(c.id,{linear:0,angle:0,speed:0});continue;}
 const m=motion.get(c.id);m.linear=Math.max(m.linear,b.position.distanceTo(a.p));m.angle=Math.max(m.angle,2*Math.acos(Math.min(1,Math.abs((b.quaternion.x*a.q.x+b.quaternion.y*a.q.y+b.quaternion.z*a.q.z+b.quaternion.w*a.q.w))/Math.sqrt((b.quaternion.x**2+b.quaternion.y**2+b.quaternion.z**2+b.quaternion.w**2)*(a.q.x**2+a.q.y**2+a.q.z**2+a.q.w**2)))));m.speed=Math.max(m.speed,b.angularVelocity.length());}
}
const rows=[...motion].map(([id,v])=>({id,...v})).sort((a,b)=>b.angle-a.angle),p95=a=>a.sort((a,b)=>a-b)[Math.floor(a.length*.95)];
console.log(JSON.stringify({snapshot:g.snapshot(),motionP95:p95(rows.map(v=>v.linear)),angleP95:p95(rows.map(v=>v.angle)),physicsP95:p95(perf),quivering:rows.filter(v=>v.linear<.05&&v.angle>.02).length,top:rows.slice(0,12)},null,2));g.world.free();
