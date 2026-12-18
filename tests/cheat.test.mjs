import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,CONFIG,initPhysics,spinPosition} from '../src/game.js';
await initPhysics();
const win=['coin','coin','coin','coin','chest','token','wing','wing','token'];

test('作弊加币、免费投币和重新开局分别记账',()=>{
  const g=new Game({seed:0,layoutSeed:42});
  try{
    g.addCheatCoins();assert.equal(g.balance,150);assert.equal(g.won,0);assert.equal(g.cheatAdded,100);
    g.balance=0;g.infiniteCoins=true;assert.equal(g.drop(),true);assert.equal(g.balance,0);assert.equal(g.spent,1);assert.equal(g.cheatFreeDrops,1);assert.equal(g.snapshot().canRestart,false);
    g.infiniteCoins=false;g.time+=CONFIG.cooldown;assert.equal(g.drop(),false);
    g.queueCheatReward('spin');g.reset();assert.equal(g.balance,50);assert.equal(g.infiniteCoins,false);assert.equal(g.cheatAdded,0);assert.equal(g.cheatFreeDrops,0);assert.equal(g.cheatQueue.length,0);
  }finally{g.world.free();}
});

test('真实命中先兑现，作弊全盘奖与火车大奖依次排队并正常释放',()=>{
  const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});
  try{
    const coin=g.addCoin(spinPosition(g.time,g.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});g.crossSpin(coin);
    g.spinQueue[0].forcedGrid=win;
    g.queueCheatReward('allJackpot');g.queueCheatReward('train');g.paused=true;
    for(let i=0;i<60;i++)g.step();assert.equal(g.cheatQueue.length,2);assert.equal(g.stats.spinsDrawn,0);g.paused=false;
    g.rewards=false;
    for(let i=0;i<160/CONFIG.step&&events.filter(e=>e.type==='released'&&e.amount!==3).length<2;i++)g.step();
    assert.deepEqual(events.filter(e=>e.type==='prize').map(e=>e.prize.all),[false,true]);
    // 真实命中的连线奖 3 分先按实体币投放，之后才是全盘奖 100 枚与专列 60 枚
    assert.deepEqual(events.filter(e=>e.type==='released').map(e=>e.amount),[3,100,60]);
    assert.equal(g.cheatQueue.length,0);assert.equal(g.snapshot().spinOutstanding,0);
    assert.equal(g.stats.spinsAccepted,2);assert.equal(g.stats.spinsDrawn,2);
    assert.equal(g.rewardIssued,163);assert.equal(g.credited,3000);
  }finally{g.world.free();}
});

test('随机作弊 SPIN 沿用随机奖表并保留正常计数',()=>{
  const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});
  try{
    // 0.2→金币、0.55→火车币、0.85→羽翼、0.4→宝箱、0.7→转盘；顶排金币三连，其余打散
    const seq=[.2,.2,.2,.55,.85,.4,.85,.4,.55,.9];
    g.random=()=>seq.length?seq.shift():.9;
    g.queueCheatReward('spin');g.rewards=false;
    for(let i=0;i<15/CONFIG.step&&!events.some(e=>e.type==='prize');i++)g.step();
    const prize=events.find(e=>e.type==='prize').prize;
    assert.equal(prize.all,false);assert.deepEqual(prize.jp,[]);assert.equal(prize.mini,null);
    assert.equal(prize.payout,3);
    assert.equal(g.stats.spinsAccepted,1);assert.equal(g.stats.spinsDrawn,1);
    // 连线奖不直接入账，改为投放 3 枚实体币
    assert.equal(g.won,0);assert.equal(g.balance,50);assert.equal(g.rewardJob?.stage,'release');assert.equal(g.rewardJob?.total,3);
  }finally{g.world.free();}
});
