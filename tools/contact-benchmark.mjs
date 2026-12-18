// 交替推进同一批输入，隔离新增接触观察的成本，声音关时走原事件范围。
import {performance} from 'node:perf_hooks';
import {Game,initPhysics} from '../src/game.js';
await initPhysics();const q=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length*p)];
const samples=[[],[]],counts={};const games=[new Game({layoutSeed:42}),new Game({layoutSeed:42,onImpact:e=>counts[e.surface]=(counts[e.surface]||0)+1})];
for(let i=0;i<2700;i++)for(const index of(i%2?[1,0]:[0,1])){
  const g=games[index];if(i>60&&i%30===0&&g.spent<50)g.drop();const start=performance.now();g.step();if(i>120)samples[index].push(performance.now()-start);
}
console.log(JSON.stringify({modes:samples.map((a,i)=>({contacts:i===1,mean:a.reduce((a,b)=>a+b)/a.length,p95:q(a,.95),snapshot:games[i].snapshot()})),contacts:counts},null,2));for(const g of games)g.world.free();
