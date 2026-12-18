import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,CONFIG,initPhysics,spinPosition} from '../src/game.js';
import {JP_BASE} from '../src/magic-screen.js';
import {RewardNotice} from '../src/feedback.js';
await initPhysics();

function hit(g, grid){
  const coin=g.addCoin(spinPosition(g.time,g.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});
  g.crossSpin(coin);
  if(grid){const item=g.spinQueue.find(entry=>entry.coinId===coin.id);if(item)item.forcedGrid=grid;}
  return coin;
}
const seconds=(g,seconds)=>{for(let i=0;i<Math.ceil(seconds/CONFIG.step);i++)g.step();};

test('JP3：底排三个魔术师拿 2000+ 奖池并触发专列 60 枚，其他奖池不被重置',()=>{
  const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});
  try{
    g.screen.pools.jp3=2005;const before={...g.screen.pools};
    g.screen.bonus=null;
    const coin=hit(g,['coin','chest','token','wing','coin','chest','magician','magician','magician']);g.rewards=false;
    seconds(g,2);
    const prize=events.find(e=>e.type==='prize');
    assert.deepEqual(prize.prize.jp,['jp3']);assert.equal(prize.prize.jpPoints,2005);assert.equal(prize.prize.payout,2005);
    assert.equal(g.won,2005);assert.equal(g.balance,50+2005);
    assert.equal(g.screen.pools.jp3,JP_BASE.jp3);assert.equal(g.screen.pools.jp1,before.jp1);assert.equal(g.screen.pools.jp2,before.jp2);
    assert.equal(g.stats.jackpots,1);assert.equal(g.rewardJob?.stage,'train');assert.equal(g.rewardJob.total,60);
    assert.ok(events.some(e=>e.type==='jackpot'));
    const cargoIds=new Set(g.trainCargo.flat().map(c=>c.id));assert.equal(cargoIds.size,60);
    // 等专列行驶、逐厢卸货结束：60 枚全部来自火车载币身份
    for(let i=0;i<70/CONFIG.step&&g.rewardJob;i++)g.step();
    assert.deepEqual(events.filter(e=>e.type==='released').map(e=>e.amount),[60]);
    assert.equal(g.rewardJob,null);assert.equal(g.trainCargo.flat().length,0);
    const drops=events.filter(e=>e.type==='reward-drop');assert.equal(drops.length,60);assert.ok(drops.every(e=>cargoIds.has(e.id)));
    assert.equal(prize.coinId,coin.id);
  }finally{g.world.free();}
});

test('JP1 与 JP2 按排位拿 500+ / 1000+ 奖池，只入账不触发专列或百币投放',()=>{
  for(const [row,pool,base] of [[0,'jp2',JP_BASE.jp2],[1,'jp1',JP_BASE.jp1]]){
    for(const g of [new Game({seed:0,layoutSeed:42})]){
      try{
        g.screen.pools[pool]=base+3;const events=[];g.onEvent=e=>events.push(e);
        const grid=['coin','chest','token','wing','coin','chest','wing','token','chest'];
        grid[row*3]=grid[row*3+1]=grid[row*3+2]='magician';
        hit(g,grid);g.rewards=false;seconds(g,200);
        const prize=events.find(e=>e.type==='prize');
        assert.deepEqual(prize.prize.jp,[pool]);assert.equal(prize.prize.payout,base+3);
        assert.equal(g.won,base+3);assert.equal(g.screen.pools[pool],base);
        assert.equal(g.stats.jackpots,0);assert.equal(events.filter(e=>e.type==='released').length,0);
        assert.equal(g.rewardJob,null);
      }finally{g.world.free();}
    }
  }
});

test('全盘奖：九格同符号拿全盘奖池并沿用百币大奖 100 枚直接投放',()=>{
  const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});
  try{
    g.screen.pools.all=3012;
    const coin=hit(g,Array(9).fill('chest'));g.rewards=false;
    seconds(g,2);
    const prize=events.find(e=>e.type==='prize');
    assert.equal(prize.prize.all,true);assert.equal(prize.prize.payout,3012);
    assert.equal(g.won,3012);assert.equal(g.balance,50+3012);
    assert.equal(g.screen.pools.all,JP_BASE.all);
    assert.equal(g.stats.jackpots,1);assert.equal(g.rewardJob?.direct,true);assert.equal(g.rewardJob.total,100);
    for(let i=0;i<40/CONFIG.step&&g.rewardJob;i++)g.step();
    assert.deepEqual(events.filter(e=>e.type==='released').map(e=>e.amount),[100]);
    assert.ok(events.some(e=>e.type==='jackpot'&&e.direct===true&&e.amount===100));
    assert.equal(g.rewardIssued,100);assert.equal(prize.coinId,coin.id);
  }finally{g.world.free();}
});

test('小玛丽：斜排三个魔术师进入 1.2 秒自动转盘并结算 20~300 分',()=>{
  const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});
  try{
    hit(g,['magician','coin','chest','token','magician','wing','wheel','chest','magician']);g.rewards=false;
    seconds(g,3); // 1.5s 开奖 + 1.2s 小游戏
    const prize=events.find(e=>e.type==='prize');
    assert.equal(prize.prize.mini,'xiaomali');assert.equal(prize.prize.payout,0);
    const mini=events.find(e=>e.type==='minigame');
    assert.ok(mini);assert.equal(mini.kind,'xiaomali');assert.equal(mini.points,prize.prize.miniPoints);
    assert.ok(mini.points>=20&&mini.points<=300);assert.equal(g.won,mini.points);assert.equal(g.balance,50+mini.points);
    assert.equal(g.rewardJob,null);
  }finally{g.world.free();}
});

test('开心三十秒：开奖后有概率触发，期间每投 1 枚立刻返 2 枚，倒计时结束关闭',()=>{
  const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});
  try{
    // 让 happy30 概率判断必然命中（第一个 random() 用于 5% 判定）
    g.screen.bonus=null;
    const orig=g.random;let first=true;
    g.random=()=>{if(first){first=false;return .01;}return orig();};
    let guard=0;
    const coin=g.addCoin(spinPosition(g.time,g.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});
    g.crossSpin(coin);g.spinQueue[0].forcedGrid=['coin','chest','token','wheel','wing','coin','chest','token','wheel'];
    // 开奖结束（1.5s）后 5% 判定触发；放宽循环，直到进入 bonus
    for(let i=0;i<200&&!g.screen.bonus;i++){g.step();guard++;}
    assert.ok(g.screen.bonus,'应触发开心三十秒');assert.equal(g.screen.bonus.kind,'happy30');
    const bonus=events.find(e=>e.type==='happy30');assert.ok(bonus&&bonus.duration===30&&bonus.rewards===2);
    const before=g.balance;g.time+=CONFIG.cooldown;assert.equal(g.drop(),true);
    assert.equal(g.balance,before-1+2,'投 1 返 2');
    // 时间推过 30 秒后自动结束
    g.time=g.screen.bonus.endsAt-0.01;g.step();const afterBonus=g.screen.bonus;
    assert.ok(!afterBonus||afterBonus.endsAt>g.time);
    g.time+=.05;g.step();assert.equal(g.screen.bonus,null);
    assert.ok(events.some(e=>e.type==='happy30-end'));
    assert.ok(guard>0);
  }finally{g.world.free();}
});

test('奖励发放期间：不能投币，经过中奖孔的币不计中奖，发放完成后恢复',()=>{
  const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});
  try{
    hit(g,['coin','coin','coin','coin','chest','token','wing','wing','token']);g.rewards=false;
    for(let i=0;i<4/CONFIG.step&&!events.some(e=>e.type==='prize');i++)g.step();
    assert.equal(g.rewardLocked,true);
    g.time+=CONFIG.cooldown;assert.equal(g.drop(),false,'发放期间不能投币');
    const crossing=g.addCoin(spinPosition(g.time,g.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});
    g.crossSpin(crossing);
    assert.equal(g.stats.spinsAccepted,1,'发放期间过孔币不计中奖');
    assert.equal(crossing.spinChecked,true);assert.equal(g.spinQueue.length,0);
    for(let i=0;i<12/CONFIG.step&&g.rewardJob;i++)g.step();
    assert.equal(g.rewardJob,null);assert.equal(g.spinQueue.length,0);
    g.time+=CONFIG.cooldown;assert.equal(g.drop(),true,'发放完成后恢复投币');
  }finally{g.world.free();}
});

test('连线奖改为投放等量实体币（横排 ×1、斜排 ×2 叠加），不直接记分，奖池不变',()=>{
  const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});
  try{
    // 顶排金币 ×1 = 3；主对角金币 ×2 = 6；合计 9 分 → 投放 9 枚实体币
    hit(g,['coin','coin','coin','coin','coin','chest','chest','token','coin']);g.rewards=false;
    for(let i=0;i<4/CONFIG.step&&!events.some(e=>e.type==='prize');i++)g.step();
    const prize=events.find(e=>e.type==='prize');
    assert.equal(prize.prize.all,false);assert.deepEqual(prize.prize.jp,[]);assert.equal(prize.prize.mini,null);
    assert.deepEqual(prize.prize.lines.map(l=>[l.type,l.index,l.symbol,l.multiplier,l.points]),[['row',0,'coin',1,3],['diag',0,'coin',2,6]]);
    assert.equal(prize.prize.points,9);assert.equal(prize.prize.payout,9);
    assert.equal(g.won,0);assert.equal(g.balance,50);assert.equal(g.credited,0);
    assert.equal(g.rewardJob?.stage,'release');assert.equal(g.rewardJob?.lineRelease,true);assert.equal(g.rewardJob?.total,9);
    for(let i=0;i<12/CONFIG.step&&g.rewardJob;i++)g.step();
    assert.deepEqual(events.filter(e=>e.type==='released').map(e=>e.amount),[9]);
    assert.equal(g.rewardIssued,9);assert.equal(g.rewardJob,null);
    assert.equal(g.coins.filter(c=>c.source==='bonus').length,9);
  }finally{g.world.free();}
});

test('JP 与连线同时命中：JP 分直接入账，连线分改投实体币',()=>{
  const events=[],g=new Game({seed:0,layoutSeed:42,onEvent:e=>events.push(e)});
  try{
    g.screen.pools.jp1=503;
    // 中排三个魔术师拿 JP1 503 分；顶排金币三连 3 分改投实体币
    hit(g,['coin','coin','coin','magician','magician','magician','wing','chest','token']);g.rewards=false;
    for(let i=0;i<4/CONFIG.step&&!events.some(e=>e.type==='prize');i++)g.step();
    const prize=events.find(e=>e.type==='prize');
    assert.deepEqual(prize.prize.jp,['jp1']);assert.equal(prize.prize.jpPoints,503);
    assert.equal(prize.prize.points,3);assert.equal(prize.prize.payout,506);
    assert.equal(g.won,503);assert.equal(g.balance,50+503);assert.equal(g.credited,503);
    assert.equal(g.rewardJob?.stage,'release');assert.equal(g.rewardJob?.total,3);assert.equal(g.rewardJob?.lineRelease,true);
    for(let i=0;i<12/CONFIG.step&&g.rewardJob;i++)g.step();
    assert.deepEqual(events.filter(e=>e.type==='released').map(e=>e.amount),[3]);
    assert.equal(g.rewardIssued,3);assert.equal(g.rewardJob,null);
  }finally{g.world.free();}
});

test('投币推动基础分与奖池增长：每 10 枚底分 +1、每 100 枚四奖池各 +1',()=>{
  const g=new Game({seed:0,layoutSeed:42,rewards:false});
  try{
    const before={...g.screen.bases},beforePools={...g.screen.pools};g.infiniteCoins=true;
    for(let i=0;i<10;i++){g.time+=CONFIG.cooldown+.01;g.drop();}
    assert.equal(g.screen.inserted,10);assert.equal(g.screen.bases.coin,before.coin+1);
    for(let i=0;i<90;i++){g.time+=CONFIG.cooldown+.01;g.drop();}
    assert.equal(g.screen.inserted,100);
    for(const pool of Object.keys(beforePools))assert.equal(g.screen.pools[pool],beforePools[pool]+1,pool);
  }finally{g.world.free();}
});

test('奖励提示与优先级：全盘 > JP/小玛丽/连线，奖励文案仍按游戏时间保持',()=>{
  const notice=new RewardNotice();
  notice.push({type:'prize',prize:{all:false,jp:['jp1'],jpPoints:503,mini:null,lines:[{type:'row',index:0,symbol:'coin',multiplier:1,points:3}],points:3,allPoints:0,payout:506,poolsWon:['jp1'],at:0}},0);
  assert.equal(notice.message,'JP 中奖 · 503 分 + 连线奖 · 3 分');
  notice.push({type:'prize',prize:{all:true,jp:[],jpPoints:0,mini:null,lines:[],points:0,allPoints:3012,payout:3012,poolsWon:['all'],at:0}},1);
  assert.equal(notice.message,'全盘奖 · 3012 分');
  assert.equal(notice.push({type:'spin',spinId:1},1.1),false);
  assert.equal(notice.message,'全盘奖 · 3012 分');
});
