// 固定种子、12 次同时命中及 40 次普通投币，记录每个物理步与 原生求解耗时。
import {performance} from 'node:perf_hooks';
import {initNodePhysics} from './physx-node.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const base=process.argv[2]||new URL('../src/game.js',import.meta.url).href;
const {Game,CONFIG,initPhysics,spinPosition}=await import(base);await initNodePhysics(initPhysics);
const source=base.startsWith('file:')?base:pathToFileURL(resolve(base)).href;
const {saveCheckpoint}=await import(new URL('./session/checkpoint.js',source));
const samples=[],solver=[];const t=performance.now(),g=new Game({layoutSeed:42});const initMs=performance.now()-t;
const native=g.world.native;
if(native.simulate){
 const simulate=native.simulate.bind(native),fetch=native.fetchResults.bind(native);let started=0;
 native.simulate=(...args)=>{started=performance.now();return simulate(...args);};
 native.fetchResults=(...args)=>{const result=fetch(...args);solver.push(performance.now()-started);return result;};
}else{
 const step=native.step.bind(native);native.step=(...args)=>{const start=performance.now(),result=step(...args);solver.push(performance.now()-start);return result;};
}
for(let i=0;i<12;i++){const c=g.addCoin(spinPosition(g.time,g.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});g.crossSpin(c);}
for(let i=0;i<45/CONFIG.step;i++){if(g.spent<40&&g.time-g.lastDrop>.4)g.drop();const t=performance.now();g.step();samples.push(performance.now()-t);}
const q=(a,p)=>a.slice().sort((a,b)=>a-b)[Math.floor(a.length*p)];
// Node只测快照CPU成本；真实浏览器写盘和空闲调度另做验收。
const capture=[],save=[],store={value:null,getItem(){return this.value;},setItem(key,value){this.value=value;}};
for(let i=0;i<110;i++){
 let t=performance.now();g.checkpoint();if(i>=10)capture.push(performance.now()-t);
 store.value=null;t=performance.now();if(!saveCheckpoint('benchmark',g,store))throw Error('存档校验失败');if(i>=10)save.push(performance.now()-t);
}
const measure=a=>({mean:a.reduce((s,n)=>s+n,0)/a.length,p95:q(a,.95)});
console.log(JSON.stringify({initMs,steps:samples.length,stepMean:measure(samples).mean,stepP50:q(samples,.5),stepP95:q(samples,.95),stepP99:q(samples,.99),nativeMean:measure(solver).mean,nativeP95:q(solver,.95),checkpoint:{bytes:Buffer.byteLength(store.value),capture:measure(capture),save:measure(save)},snapshot:g.snapshot()},null,2));g.world.free();
