import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,CONFIG,initPhysics,spinPosition} from '../src/game.js';
import {SYMBOLS,SCORE_BASE,JP_BASE,drawGrid} from '../src/magic-screen.js';
import {lowerWidthAt} from '../src/deck.js';
await initPhysics();
const step=(g,seconds)=>{for(let i=0;i<Math.round(seconds/CONFIG.step);i++)g.step();};
test('大魔术师奖表固定权重：横排 ×1、斜排 ×2、JP 按排位，期望可解析计算',()=>{
 const p=Object.fromEntries(SYMBOLS.map(s=>[s.id,s.weight/100]));
 assert.equal(SYMBOLS.reduce((sum,s)=>sum+s.weight,0),100);
 const lineExpected=7*Object.entries(SCORE_BASE).reduce((sum,[id,base])=>sum+p[id]**3*base,0);
 assert.ok(Math.abs(lineExpected-1.489964)<1e-6);
 const jpExpected=p.magician**3*(JP_BASE.jp1+JP_BASE.jp2+JP_BASE.jp3);
 assert.ok(Math.abs(jpExpected-.4375)<1e-9);
 assert.deepEqual(drawGrid(()=>0),Array(9).fill('magician'));
 assert.deepEqual(drawGrid(()=>1-1e-12),Array(9).fill('wing'));
});
test('左右侧槽有真实开口且只流失，正面落槽正常入袋，逐币总数与余额守恒',()=>{
 const events=[],g=new Game({seed:0,rewards:false,onEvent:e=>events.push(e)});
 for(const side of[-1,1]){
  const c=g.addCoin(side*(lowerWidthAt(CONFIG,2)+.16),CONFIG.radius+.02,2,{seed:true});
  c.body.quaternion.setFromEuler(0,0,Math.PI/2);
 }
 g.addCoin(0,.25,CONFIG.front+.4,{seed:true});step(g,2);
 assert.equal(g.lost,2);assert.equal(g.stats.sideLost,2);assert.equal(g.won,1);assert.equal(g.balance,51);assert.equal(g.coins.length,0);
 assert.equal(events.filter(e=>e.type==='collect').length,1);assert.equal(events.filter(e=>e.type==='loss').length,2);g.world.free();
});
test('已穿入侧槽的币即使移入正面收集槽也保持流失身份',()=>{
 const g=new Game({seed:0,rewards:false});const c=g.addCoin(lowerWidthAt(CONFIG,2)+.12,-.2,2,{seed:true});g.step();assert.equal(c.sideDrain,true);
 c.body.position.set(0,-1.215,CONFIG.front+.4);g.step();step(g,1);assert.equal(g.won,0);assert.equal(g.lost,1);assert.equal(g.stats.sideLost,1);g.world.free();
});
test('普通币和奖励币共享开口规则，门外经过保持无奖',()=>{
 // 每次命中会进入奖励锁定，三个来源各用独立对局验证同一套开口规则。
 for(const source of['normal','bonus','train']){
  const g=new Game({seed:0,layoutSeed:42}),x=spinPosition(g.time,g.gatePhase),clearance=CONFIG.gateHalfWidth;
  const c=g.addCoin(x,CONFIG.gateY-.01,CONFIG.boardZ,{source});g.crossSpin(c);g.crossSpin(c);
  for(const side of[-1,1]){const outside=g.addCoin(x+side*(clearance+.01),CONFIG.gateY-.01,CONFIG.boardZ);g.crossSpin(outside);}
  assert.equal(g.stats.spinsAccepted,1,source);assert.equal(g.spinQueue.length,1);
  assert.equal(g.stats[source==='normal'?'normalHits':'rewardHits'],1,source);
  g.world.free();
 }
});
test('两侧漏斗真实向外下倾，硬币接触后向机壳侧面滑落并只计流失',()=>{
 for(const side of[-1,1]){
  const g=new Game({seed:0,rewards:false}),start=lowerWidthAt(CONFIG,2.1)+.10;
  const c=g.addCoin(side*start,-.35,2.1,{seed:true});let outward=0,contacted=false;
  // 此项单测位于完整穿口后的深槽，先观察原生碰撞，随后交给Game核对同一枚币的账本。
  // 游戏会在完整穿口时立即移除金币，因此入口/计分用例与深槽接触分别验证。
  for(let i=0;i<120&&c.body.position.y>-.85;i++){
   g.world.step(CONFIG.step);outward=Math.max(outward,side*c.body.position.x-start);
   contacted ||=g.world.contacts.some(({a,b})=>a.coin===c&&b.kind==='drain'||b.coin===c&&a.kind==='drain');
  }
  assert.ok(contacted,'实际原生接触钢质回收坡');g.step();
  assert.ok(outward>.01,`应沿斜板外滑，实际位移 ${outward}`);
  assert.equal(g.stats.sideLost,1);assert.equal(g.won,0);assert.equal(g.balance,50);g.world.free();
 }
});
