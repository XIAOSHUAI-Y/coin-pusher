import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,initPhysics} from '../src/game.js';
import {validGameState} from '../src/game-state.js';
import {loadCheckpoint,saveCheckpoint,sessionKey,CheckpointWriter} from '../src/session/checkpoint.js';
import {bindPageLifecycle} from '../src/session/lifecycle.js';
await initPhysics();
const steps=(g,n)=>{for(let i=0;i<n;i++)g.step();};
const copy=x=>JSON.parse(JSON.stringify(x));
function storage(){const values=new Map();return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};}
function resume(g){const state=copy(g.checkpoint());assert.equal(validGameState(state),true);const restored=new Game({checkpoint:state});assert.equal(restored.paused,true);assert.deepEqual(restored.checkpoint(),state);return restored;}

test('完整币堆存档保留实体姿态、速度、休眠、机构位置和随机序列',()=>{
  const g=new Game({layoutSeed:42});let restored;
  try{
    steps(g,10);g.drop();steps(g,25);g.paused=true;restored=resume(g);
    assert.equal(restored.balance,49);assert.equal(restored.spent,1);
    assert.equal(restored.world.bodies.length,g.world.bodies.length);
    assert.ok(restored.coins.some(c=>c.body.sleepState===2));
    for(const b of [restored.pusher,...restored.gateBodies]){
      const p=b.native.getGlobalPose().p;
      assert.ok(Math.hypot(p.x-b.position.x,p.y-b.position.y,p.z-b.position.z)<1e-6,'原生运动机构直接恢复到当前时刻，避免扫过币堆');
    }
    for(let i=0;i<4;i++)assert.equal(restored.random(),g.random());
    const before=restored.checkpoint();steps(restored,180);assert.deepEqual(restored.checkpoint(),before);
    restored.paused=false;steps(restored,120);assert.ok(restored.time>g.time);
    assert.ok(restored.coins.every(c=>Number.isFinite(c.body.position.length())));
  }finally{g.world.free();restored?.world.free();}
});

test('待入袋金币恢复后只结算一次，重新开局替换旧存档',()=>{
  const g=new Game({seed:0,layoutSeed:42}),store=storage(),key=sessionKey('https://game.test/');let restored;
  try{
    g.drop();g.settle(g.coins[0],'win');restored=resume(g);
    restored.paused=false;steps(restored,90);assert.equal(restored.won,1);assert.equal(restored.balance,50);assert.equal(restored.pendingWallet.length,0);
    steps(restored,90);assert.equal(restored.won,1);
    assert.equal(saveCheckpoint(key,restored,store),true);assert.equal(loadCheckpoint(key,store).game.won,1);
    restored.reset();assert.equal(saveCheckpoint(key,restored,store),true);assert.equal(loadCheckpoint(key,store).game.won,0);assert.equal(loadCheckpoint(key,store).game.spent,0);
  }finally{g.world.free();restored?.world.free();}
});

test('屏幕开奖中和百币投放中恢复，保留队列并只发剩余奖励',()=>{
  const g=new Game({seed:0,layoutSeed:42,rewards:false});let wheel,release;
  try{
    g.startCheatSpin('allJackpot');steps(g,12);wheel=resume(g);
    wheel.paused=false;
    while(wheel.rewardIssued<7)wheel.step();
    const prior=wheel.rewardIssued,emitted=[];release=resume(wheel);release.onEvent=e=>emitted.push(e);release.paused=false;
    for(let i=0;i<1800&&release.rewardJob;i++)release.step();
    assert.equal(release.rewardIssued,100);assert.equal(release.stats.spinsDrawn,1);assert.equal(release.rewardJob,null);assert.equal(release.spinQueue.length,0);
    assert.equal(emitted.filter(e=>e.type==='reward-drop').length,100-prior);
  }finally{g.world.free();wheel?.world.free();release?.world.free();}
});

test('火车卸币和在途载币恢复，保留实体身份并完成一次卸货',()=>{
  const g=new Game({seed:0,layoutSeed:42,rewards:false});let restored;
  try{
    g.startJackpot();for(let i=0;i<1800&&g.rewardIssued<6;i++)g.step();
    assert.equal(g.rewardIssued,6);assert.ok(g.coins.some(c=>c.feeding));
    const ids=g.trainCargo.flat().map(c=>c.id),emitted=[];restored=resume(g);restored.onEvent=e=>emitted.push(e);
    assert.deepEqual(restored.trainCargo.flat().map(c=>c.id),ids);
    restored.paused=false;for(let i=0;i<3600&&restored.rewardJob;i++)restored.step();
    assert.equal(restored.rewardIssued,60);assert.equal(restored.trainCargo.flat().length,0);assert.equal(restored.rewardJob,null);
    assert.equal(emitted.filter(e=>e.type==='reward-drop').length,54);
  }finally{g.world.free();restored?.world.free();}
});

test('损坏、旧格式、异常实体与奖励账本安全拒绝，存储失败保留先前快照',()=>{
  const g=new Game({seed:0,layoutSeed:42}),store=storage(),key=sessionKey('https://game.test/');
  try{
    g.drop();const state=g.checkpoint();assert.ok(validGameState(state));
    const mutations=[s=>s.format++,s=>s.coins[0].body.position[0]=null,s=>s.coins[0].body.quaternion=[0,0,0,0],s=>s.cargo[0][0].id=s.coins[0].id,s=>s.game.spinQueue.push({coinId:1,spinId:1}),s=>s.game.rewardJob={stage:'release',total:100,remaining:-1,next:0},s=>s.game.pendingWallet=[{id:1,at:'tomorrow'}]];
    for(const change of mutations){const bad=copy(state);change(bad);store.setItem(key,JSON.stringify(bad));assert.equal(loadCheckpoint(key,store),null);assert.throws(()=>new Game({checkpoint:bad}),/存档/);}
    store.setItem(key,'{');assert.equal(loadCheckpoint(key,store),null);
    saveCheckpoint(key,g,store);const prior=store.getItem(key);
    g.balance=NaN;assert.equal(saveCheckpoint(key,g,store),false);assert.equal(store.getItem(key),prior);g.balance=49;
    const denied={getItem:store.getItem,setItem(){throw new Error('quota');}};
    g.addCheatCoins();
    assert.equal(saveCheckpoint(key,g,denied),false);assert.equal(store.getItem(key),prior);
    assert.equal(loadCheckpoint(key,{getItem(){throw new Error('blocked');}}),null);
    assert.equal(sessionKey('https://game.test/?demo=wheel'),null);assert.equal(sessionKey('https://game.test/?benchmark'),null);assert.equal(sessionKey('https://game.test/?compare=improved'),null);
    assert.notEqual(sessionKey('https://game.test/?layout=42'),key);
  }finally{g.world.free();}
});

test('快照独立于后续向量与队列变化，相同存档复用已有持久值',()=>{
  const g=new Game({seed:0,layoutSeed:42}),store=storage();let writes=0;
  const set=store.setItem;store.setItem=(...args)=>{writes++;set(...args);};
  try{
    g.drop();g.coins[0].previousPosition={x:1,y:2,z:3};g.settle(g.coins[0],'win');
    const state=g.checkpoint(),frozen=copy(state);
    const restored=new Game({checkpoint:state});
    try{restored.paused=false;restored.step();assert.deepEqual(state,frozen);}finally{restored.world.free();}
    assert.equal(saveCheckpoint('state',g,store),true);assert.equal(saveCheckpoint('state',g,store),true);assert.equal(writes,1);
    g.coins[0].body.position.x+=1;g.coins[0].previousPosition.x+=2;g.pendingWallet[0].at+=1;g.trainCargo[0][0].body.position.x+=1;
    assert.deepEqual(state,frozen);
    store.setItem('state','another tab wrote here');assert.equal(saveCheckpoint('state',g,store),true);assert.equal(writes,3);
  }finally{g.world.free();}
});

test('自动存档使用空闲时段，暂停同步保存取消排队任务，兼容计时器回退',()=>{
  for(const idle of [true,false]){
    const game=new Game({seed:0,layoutSeed:42}),store=storage(),tasks=new Map();let now=0,sequence=0;
    const host={performance:{now:()=>now},setTimeout:run=>{tasks.set(++sequence,run);return sequence;},clearTimeout:id=>tasks.delete(id)};
    if(idle){host.requestIdleCallback=(run,options)=>{assert.equal(options.timeout,1000);tasks.set(++sequence,run);return sequence;};host.cancelIdleCallback=id=>tasks.delete(id);}
    const writer=new CheckpointWriter('state',game,{host,storage:store});
    try{
      assert.equal(writer.save(),true);writer.schedule(4999);assert.equal(tasks.size,0);
      now=5000;writer.schedule(now);writer.schedule(now);assert.equal(tasks.size,1);
      game.addCheatCoins();assert.equal(writer.save(),true);assert.equal(tasks.size,0);assert.equal(loadCheckpoint('state',store).game.balance,150);
      now=10000;writer.schedule(now);game.drop();const [[id,run]]=tasks;tasks.delete(id);run();
      assert.equal(writer.pending,null);assert.equal(loadCheckpoint('state',store).game.balance,149);
    }finally{writer.cancel();game.world.free();}
  }
});

test('作弊入口完整保存且与普通对局隔离，保留无限币、余额及待执行奖励',()=>{
  const store=storage(),normalKey=sessionKey('https://game.test/'),cheatKey=sessionKey('https://game.test/?cheat=1');
  const normal=new Game({seed:0,layoutSeed:42}),cheat=new Game({seed:0,layoutSeed:42});let restored;
  try{
    assert.equal(normalKey,'coin-pusher.session.v1:/:random','普通入口沿用0.5.6的存档键');
    assert.equal(sessionKey('https://game.test/?cheat=0'),normalKey);assert.ok(cheatKey);assert.notEqual(cheatKey,normalKey);
    normal.drop();assert.equal(saveCheckpoint(normalKey,normal,store),true);
    cheat.addCheatCoins();cheat.infiniteCoins=true;cheat.drop();cheat.queueCheatReward('allJackpot');cheat.queueCheatReward('train');
    assert.equal(saveCheckpoint(cheatKey,cheat,store),true);
    restored=new Game({checkpoint:loadCheckpoint(cheatKey,store)});
    assert.equal(restored.paused,true);assert.equal(restored.balance,150);assert.equal(restored.infiniteCoins,true);
    assert.equal(restored.cheatAdded,100);assert.equal(restored.cheatFreeDrops,1);assert.deepEqual(restored.cheatQueue,cheat.cheatQueue);
    assert.equal(loadCheckpoint(normalKey,store).game.balance,49);assert.equal(loadCheckpoint(normalKey,store).game.infiniteCoins,false);
    assert.deepEqual(restored.checkpoint(),cheat.checkpoint());
  }finally{normal.world.free();cheat.world.free();restored?.world.free();}
});

test('切后台、锁屏生命周期立即暂停保存，返回与图形恢复保持暂停',()=>{
  const page=new EventTarget(),document=new EventTarget(),events=[];
  document.hidden=false;
  bindPageLifecycle({page,document,suspend:()=>events.push('save-paused'),resume:()=>events.push('frame'),contextLost:()=>events.push('lost'),contextRestored:()=>events.push('restored'),contextFailed:()=>events.push('failed')});
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));page.dispatchEvent(new Event('pagehide'));page.dispatchEvent(new Event('blur'));
  assert.deepEqual(events,['save-paused','save-paused','save-paused']);
  document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));page.dispatchEvent(new Event('pageshow'));page.dispatchEvent(new Event('game-context-lost'));page.dispatchEvent(new Event('game-context-restored'));
  assert.deepEqual(events.slice(3),['frame','frame','save-paused','lost','restored']);
});


test('旧版480枚对局保持原存档，重新开局使用当前铺币配置',()=>{
 const legacy=new Game({seed:480,layoutSeed:42});let restored;
 try{
  legacy.drop();const state=copy(legacy.checkpoint());restored=new Game({checkpoint:state});
  assert.deepEqual(restored.checkpoint(),state);assert.equal(restored.seedCount,480);assert.equal(restored.spent,1);
  restored.reset();assert.equal(restored.seedCount,456);assert.equal(restored.coins.length,456);assert.equal(restored.balance,50);assert.equal(restored.spent,0);
 }finally{legacy.world.free();restored?.world.free();}
});

test('快照内容变化直接写盘，仅相同内容检查跨页覆盖，失败写入继续重试',()=>{
 const g=new Game({seed:0,layoutSeed:42}),data=new Map();let reads=0,writes=0,blocked=false;
 const store={getItem:key=>{reads++;return data.get(key)??null;},setItem:(key,value)=>{writes++;if(blocked)throw Error('quota');data.set(key,value);}};
 try{
  assert.equal(saveCheckpoint('state',g,store),true);assert.equal(reads,0);g.drop();assert.equal(saveCheckpoint('state',g,store),true);assert.equal(reads,0);
  assert.equal(saveCheckpoint('state',g,store),true);assert.equal(reads,1);assert.equal(writes,2);data.set('state','another tab');saveCheckpoint('state',g,store);assert.equal(reads,2);assert.equal(writes,3);
  g.addCheatCoins();blocked=true;assert.equal(saveCheckpoint('state',g,store),false);blocked=false;assert.equal(saveCheckpoint('state',g,store),true);assert.equal(reads,2);assert.equal(writes,5);
 }finally{g.world.free();}
});
