import * as CANNON from 'cannon-es';
import {EXPERIENCE} from './experience.js';
import {SYMBOL_IDS, BASE_ORDER, POOL_IDS} from './magic-screen.js';

// 存档是玩法层的完整状态契约。几何或计分语义不兼容时升级格式，避免跨规则恢复。
const FORMAT=2;
const GAME_FIELDS=['requestedSeed','seedCount','activeLayoutSeed','sequence','time','outletTime','outletPaused','balance','won','spent','lost','credited','infiniteCoins','cheatAdded','cheatFreeDrops','cheatQueue','lastProgress','lastDrop','phase','gatePhase','metrics','pendingWallet','flights','spinBatch','spinQueue','spinEntries','spinSequence','rewardJob','refillAt','station','lastSpin','lastJackpot','screen','rewardMessage','rewardIssued','trainAngle','trainLoads','trainUnloadCar','unloadProgress','stats','aim','stepSize','rewards'];
const COIN_FIELDS=['id','outcome','seed','source','vertical','receiverEntering','spinChecked','lastContact','mode','car','slot','localX','localHeight','localZ','transferred','sideDrain','spinPassed','previousY','previousPosition'];
const VECTORS=['position','velocity','angularVelocity','linearFactor','angularFactor'];
const METRICS=['pegs','upper','lower','collected','paid','transferred'];
const STATS=['spinsAccepted','spinsStarted','spinsDrawn','normalPassed','normalHits','rewardPassed','rewardHits','queuePeak','coinPeak','jackpots','sideLost'];
function pick(object,fields){const value={};for(const key of fields)if(object[key]!==undefined)value[key]=object[key];return value;}
const vector=v=>[v.x,v.y,v.z];
const rotation=q=>[q.x,q.y,q.z,q.w];
function bodyState(body){return {position:vector(body.position),velocity:vector(body.velocity),angularVelocity:vector(body.angularVelocity),linearFactor:vector(body.linearFactor),angularFactor:vector(body.angularFactor),quaternion:rotation(body.quaternion),type:body.type,sleepState:body.sleepState,collisionFilterGroup:body.collisionFilterGroup,collisionFilterMask:body.collisionFilterMask};}
function coinState(coin){
  const state={...pick(coin,COIN_FIELDS),stages:[...coin.stages],body:bodyState(coin.body),...(coin.feeding?{feeding:{start:coin.feeding.start,duration:coin.feeding.duration,from:vector(coin.feeding.from),rotation:rotation(coin.feeding.rotation)}}:{})};
  if(state.previousPosition)state.previousPosition={...state.previousPosition};
  return state;
}

/** 生成独立、可 JSON 序列化的快照；包含待入袋和未发完奖励，避免恢复后重复结算。 */
export function createGameState(game){
  // 实体记录与向量已独立复制，只深拷贝小型玩法队列，避免整份币堆再编码和解析一次。
  return {format:FORMAT,mode:EXPERIENCE.mode,...(game.random.state===undefined?{}:{randomState:game.random.state}),game:JSON.parse(JSON.stringify(pick(game,GAME_FIELDS))),moving:[game.pusher,...game.gateBodies].map(bodyState),coins:game.coins.map(coinState),cargo:game.trainCargo.map(car=>car.map(coinState))};
}

const number=(n,min=-1e12,max=1e12)=>Number.isFinite(n)&&n>=min&&n<=max;
const integer=(n,min=0,max=1e12)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const list=(a,check,max=10000)=>Array.isArray(a)&&a.length<=max&&a.every(check);
const tuple=(a,size)=>Array.isArray(a)&&a.length===size&&a.every(n=>number(n));
const position=p=>p&&['x','y','z'].every(k=>number(p[k]));
const counts=(object,fields)=>object&&fields.every(k=>integer(object[k]));
const optional=(object,key,check)=>object[key]===undefined||check(object[key]);
function validBody(b){return b&&VECTORS.every(k=>tuple(b[k],3))&&tuple(b.quaternion,4)&&Math.abs(Math.hypot(...b.quaternion)-1)<.01&&[1,2,4].includes(b.type)&&[0,1,2].includes(b.sleepState)&&integer(b.collisionFilterGroup,1,65535)&&integer(b.collisionFilterMask,-1,65535);}
function validCoin(c){
  return c&&integer(c.id,1)&&list(c.stages,s=>['upper','lower','pegs'].includes(s),3)&&validBody(c.body)&&
    optional(c,'seed',v=>typeof v==='boolean')&&optional(c,'source',v=>['normal','bonus','train'].includes(v))&&
    optional(c,'outcome',v=>v===null||['win','loss'].includes(v))&&
    ['vertical','receiverEntering','spinChecked','transferred','sideDrain','spinPassed'].every(k=>optional(c,k,v=>typeof v==='boolean'))&&
    ['lastContact','localX','localHeight','localZ','previousY'].every(k=>optional(c,k,number))&&
    optional(c,'previousPosition',position)&&optional(c,'mode',v=>['cargo','feeding','dynamic'].includes(v))&&optional(c,'car',v=>integer(v,1,3))&&optional(c,'slot',v=>integer(v,0,19))&&
    (!c.feeding||(number(c.feeding.start,0)&&number(c.feeding.duration,.001,60)&&tuple(c.feeding.from,3)&&tuple(c.feeding.rotation,4)));
}
function validScreenResult(r){
  return r&&typeof r==='object'&&typeof r.all==='boolean'&&list(r.jp,p=>['jp1','jp2','jp3'].includes(p),3)&&
    (r.mini===null||r.mini==='xiaomali')&&list(r.lines,l=>l&&['row','diag'].includes(l.type)&&integer(l.index,0,2)&&SYMBOL_IDS.includes(l.symbol)&&[1,2].includes(l.multiplier)&&integer(l.points,0),6)&&
    integer(r.points,0)&&integer(r.jpPoints,0)&&integer(r.allPoints,0)&&integer(r.payout,0)&&list(r.poolsWon,p=>POOL_IDS.includes(p),4)&&
    number(r.at,0)&&optional(r,'miniPoints',v=>integer(v,0));
}
function validScreen(s){
  return s&&typeof s==='object'&&list(s.grid,id=>SYMBOL_IDS.includes(id),9)&&s.grid.length===9&&
    s.bases&&BASE_ORDER.every(k=>integer(s.bases[k],0))&&s.pools&&POOL_IDS.every(k=>integer(s.pools[k],0))&&
    integer(s.inserted,0)&&integer(s.baseCursor,0)&&
    (s.result===null||validScreenResult(s.result))&&
    (s.bonus===null||(s.bonus&&s.bonus.kind==='happy30'&&number(s.bonus.started,0)&&number(s.bonus.endsAt,0)));
}
function validReward(job){
  if(job===null)return true;if(!job)return false;
  const line=optional(job,'lineCoins',v=>integer(v,1,10000))&&optional(job,'lineRelease',v=>typeof v==='boolean');
  if(job.stage==='screen')return list(job.grid,id=>SYMBOL_IDS.includes(id),9)&&job.grid.length===9&&number(job.started,0)&&number(job.duration,.001,60);
  if(job.stage==='xiaomali')return number(job.started,0)&&number(job.duration,.001,60)&&integer(job.points,0)&&line;
  if(!['train','release'].includes(job.stage)||!integer(job.total,1,10000)||!integer(job.remaining,1,job.total))return false;
  const fromTrain=job.direct!==true&&job.car!==undefined;
  if(fromTrain&&(job.total!==60||!integer(job.car,1,3)||!number(job.targetAngle)))return false;
  return line&&(job.stage==='train'?fromTrain:number(job.next,0));
}

/** 本地存储也会损坏或来自旧版本；在创建物理世界前校验全部结构和奖励账本。 */
export function validGameState(data){
  try{
    if(data?.format!==FORMAT||data.mode!==EXPERIENCE.mode||!integer(data.randomState,0,0xffffffff))return false;
    const g=data.game;
    if(!g||!counts(g,['requestedSeed','seedCount','activeLayoutSeed','sequence','balance','won','spent','lost','credited','cheatAdded','cheatFreeDrops','spinSequence','rewardIssued'])||!number(g.time,0)||!number(g.lastProgress,0))return false;
    if(!['phase','gatePhase','lastSpin','lastJackpot','trainAngle','aim'].every(k=>number(g[k]))||!(g.lastDrop===null||number(g.lastDrop))||!(g.refillAt===null||number(g.refillAt)))return false;
    if(![1/60,1/30].includes(g.stepSize)||typeof g.infiniteCoins!=='boolean'||typeof g.rewards!=='boolean'||!integer(g.station,0,5)||!integer(g.trainUnloadCar,0,3)||!number(g.unloadProgress,0,1))return false;
    if(!optional(g,'outletTime',v=>number(v,0,g.time))||!optional(g,'outletPaused',v=>typeof v==='boolean'))return false;
    if(!counts(g.metrics,METRICS)||!counts(g.stats,STATS)||!counts(g.spinBatch,['accepted','drawn'])||g.spinBatch.drawn>g.spinBatch.accepted||g.stats.spinsDrawn>g.stats.spinsStarted||g.stats.spinsStarted>g.stats.spinsAccepted)return false;
    if(!list(g.trainLoads,n=>integer(n,0,20),3)||g.trainLoads.length!==3||typeof g.rewardMessage!=='string'||g.rewardMessage.length>300||!validReward(g.rewardJob))return false;
    if(!validScreen(g.screen))return false;
    if(!list(g.pendingWallet,p=>integer(p.id,1)&&number(p.at,0))||!list(g.flights,f=>integer(f.id,1)&&number(f.start,0)&&position(f.position)))return false;
    if(!list(g.spinQueue,s=>integer(s.spinId,1)&&optional(s,'coinId',id=>id===null||integer(id,1))&&optional(s,'forced',v=>v==='all')&&optional(s,'forcedSymbol',v=>SYMBOL_IDS.includes(v))&&optional(s,'forcedGrid',g=>list(g,id=>SYMBOL_IDS.includes(id),9)&&g.length===9))||!list(g.spinEntries,s=>integer(s.coinId,1)&&number(s.time,0)&&number(s.offsetX)&&number(s.offsetZ)&&['hit','outside-opening','outside-depth'].includes(s.reason),24))return false;
    if(!list(g.cheatQueue,c=>['spin','allJackpot','train'].includes(c.kind)&&integer(c.afterSpinId)))return false;
    if(g.spinQueue.length+(g.rewardJob?.stage==='screen'?1:0)!==g.stats.spinsAccepted-g.stats.spinsDrawn)return false;
    if(!list(data.moving,b=>validBody(b)&&b.type===4,3)||data.moving.length!==3||!list(data.coins,c=>validCoin(c)&&typeof c.seed==='boolean'&&['normal','bonus','train'].includes(c.source)&&c.body.type===(c.feeding?4:1))||!list(data.cargo,car=>list(car,c=>validCoin(c)&&c.mode==='cargo'&&c.body.type===4&&integer(c.car,1,3)&&integer(c.slot,0,19)),3)||data.cargo.length!==3)return false;
    if(data.cargo.some((car,i)=>car.length!==g.trainLoads[i]||car.some(c=>c.car!==i+1)||new Set(car.map(c=>c.slot)).size!==car.length))return false;
    if(new Set(g.pendingWallet.map(p=>p.id)).size!==g.pendingWallet.length)return false;
    const ids=[...data.coins,...data.cargo.flat()].map(c=>c.id);
    return new Set(ids).size===ids.length&&ids.every(id=>id<=g.sequence);
  }catch{return false;}
}

/** 静态机台由 Game 创建；动态实体和奖励时钟恢复到原时刻，后台经过的时间不补算。 */
export function restoreGameState(game,data){
  game.restoring=true;
  try{
    // 实体数组只读并逐项写入新刚体；玩法队列与上一帧位置独立复制，避免再次编码整份币堆。
    const state={...data,game:JSON.parse(JSON.stringify(data.game))};
    Object.assign(game,pick(state.game,GAME_FIELDS));game.lastDrop??=-Infinity;game.random.state=state.randomState;
    // 旧存档沿用整局时钟的摆动相位；新增字段保留定点角度与继续后的运动方向。
    game.outletTime=state.game.outletTime??game.time;game.outletPaused=state.game.outletPaused??false;
    game.coins=[];
    for(const saved of state.coins){
      const coin=game.addCoin(...saved.body.position,{seed:saved.seed,source:saved.source,vertical:saved.vertical});
      Object.assign(coin,pick(saved,COIN_FIELDS));coin.stages=new Set(saved.stages);
      if(saved.previousPosition)coin.previousPosition={...saved.previousPosition};
      if(saved.feeding)coin.feeding={...saved.feeding,from:new CANNON.Vec3(...saved.feeding.from),rotation:new CANNON.Quaternion(...saved.feeding.rotation)};
      game.world.restoreBody(coin.body,saved.body);
    }
    game.loadCargo();
    game.trainCargo=state.cargo.map((records,i)=>records.map(saved=>{
      const coin=game.trainCargo[i][saved.slot];Object.assign(coin,pick(saved,COIN_FIELDS));coin.stages=new Set(saved.stages);
      if(saved.previousPosition)coin.previousPosition={...saved.previousPosition};return coin;
    }));
    game.trainLoads=state.game.trainLoads;game.sequence=state.game.sequence;game.cargoPose=null;game.updateCargo();
    [game.pusher,...game.gateBodies].forEach((body,i)=>game.world.restoreBody(body,state.moving[i]));
    game.paused=true;
  }finally{game.restoring=false;}
}
