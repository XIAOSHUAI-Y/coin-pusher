// 比较首十秒双高堆高度变化；同一布局、零投入，固定镜头下突出开局支撑问题。
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
const modulePath=process.argv[2]?pathToFileURL(resolve(process.argv[2])).href:new URL('../src/game.js',import.meta.url).href;
const {Game,initPhysics}=await import(modulePath);await initPhysics();
for(const layoutSeed of[42,2026]){
  const start=performance.now(),g=new Game({layoutSeed,rewards:false}),startupMs=performance.now()-start;
  const towers=[-1,1].map(side=>g.coins.filter(c=>c.body.position.x*side>1&&c.body.position.z>2&&c.body.position.y>.85));
  const initial=towers.map(a=>Math.max(...a.map(c=>c.body.position.y))),min=initial.slice(),max=initial.slice();
  for(let i=0;i<600;i++){g.step();towers.forEach((a,n)=>{const y=Math.max(...a.map(c=>c.body.position.y));min[n]=Math.min(min[n],y);max[n]=Math.max(max[n],y);});}
  console.log(JSON.stringify({layoutSeed,startupMs,initial,min,max,range:max.map((y,n)=>y-min[n]),won:g.won,lost:g.lost,coins:g.coins.length}));g.world.free();
}
