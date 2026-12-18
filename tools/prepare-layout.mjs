// 验证当前随机布局的初始化和空转结果；可将沉降后的姿态导出用于复核。
// 用法：node tools/prepare-layout.mjs [布局种子=42] [输出JSON路径]
import {writeFile} from 'node:fs/promises';
import {Game,initPhysics} from '../src/game.js';
await initPhysics();
const layoutSeed=Number(process.argv[2]??42);if(!Number.isSafeInteger(layoutSeed))throw Error('布局种子必须是整数');
const g=new Game({layoutSeed,rewards:false});
const describe=()=>({coins:g.coins.length,won:g.won,lost:g.lost,top:[-1,1].map(side=>Math.max(...g.coins.filter(c=>c.body.position.x*side>1&&c.body.position.z>2).map(c=>c.body.position.y)))});
const initial=describe();
if(process.argv[3])await writeFile(process.argv[3],JSON.stringify(g.coins.map(c=>({position:c.body.position.toArray(),rotation:c.body.quaternion.toArray()}))));
for(let i=0;i<7200;i++)g.step();
console.log(JSON.stringify({layoutSeed,initial,after120:describe(),snapshot:g.snapshot()}));g.world.free();
