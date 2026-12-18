import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,CONFIG,initPhysics,outletPose} from '../src/game.js';
import {validGameState} from '../src/game-state.js';
import {loadCheckpoint,saveCheckpoint,sessionKey} from '../src/session/checkpoint.js';
await initPhysics();
const steps=(game,count)=>{for(let i=0;i<count;i++)game.step();};

test('定点跨完整摆动周期保持方向，普通与奖励出币一致，继续时沿原相位运动',()=>{
  const game=new Game({seed:0,layoutSeed:42,rewards:false});
  try{
    steps(game,37);assert.deepEqual(game.outletPose(),outletPose(game.time,game.phase));
    const fixed=game.outletPose(),clock=game.outletTime,pusher=game.pusher.position.z;
    assert.equal(game.toggleOutlet(),true);steps(game,330);
    assert.deepEqual(game.outletPose(),fixed);assert.deepEqual(game.outletPose(CONFIG.step),fixed);
    assert.equal(game.outletTime,clock);assert.ok(game.time>clock+5);assert.notEqual(game.pusher.position.z,pusher);
    assert.equal(game.drop(),true);
    const normal=game.coins.at(-1);
    assert.deepEqual(normal.body.position.toArray(),[fixed.releaseX,fixed.releaseY,fixed.z]);
    assert.deepEqual(normal.body.velocity.toArray(),[fixed.vx,fixed.vy,0]);
    game.rewardJob={stage:'release',total:2,remaining:2,next:game.time};game.advanceRewards(0);
    const reward=game.coins.at(-1);assert.equal(reward.source,'bonus');assert.equal(game.rewardIssued,1);
    assert.deepEqual(reward.body.position.toArray(),normal.body.position.toArray());
    assert.deepEqual(reward.body.velocity.toArray(),normal.body.velocity.toArray());
    assert.equal(game.toggleOutlet(),true);assert.deepEqual(game.outletPose(),fixed);
    game.step();assert.deepEqual(game.outletPose(),outletPose(clock+CONFIG.step,game.phase));
    game.paused=true;const before=game.snapshot();assert.equal(game.toggleOutlet(),false);steps(game,60);assert.deepEqual(game.snapshot(),before);
    game.reset();assert.equal(game.outletPaused,false);assert.equal(game.outletTime,0);
  }finally{game.world.free();}
});

test('火车载币经导槽抵达固定出币口，出口速度沿同一方向',()=>{
  const exits=[],game=new Game({seed:0,layoutSeed:42,rewards:false,onEvent:event=>{
    if(event.type==='feed-exit'){
      const body=game.coins.find(coin=>coin.id===event.id).body;
      exits.push({position:body.position.toArray(),velocity:body.velocity.toArray()});
    }
  }});
  try{
    steps(game,41);game.toggleOutlet();const mouth=game.outletPose();steps(game,180);
    const cargo=game.trainCargo[0].pop();game.trainLoads[0]--;
    game.addCoin(0,0,0,{source:'train',cargo});steps(game,120);
    assert.equal(exits.length,1);assert.deepEqual(game.outletPose(),mouth);
    const {position,velocity}=exits[0];
    assert.ok(Math.abs(position[0]-mouth.releaseX)<1e-8);assert.ok(Math.abs(position[1]-mouth.releaseY)<1e-8);
    assert.ok(velocity[1]<0);assert.ok(Math.abs(velocity[0]/-velocity[1]-Math.tan(mouth.angle))<1e-8);
  }finally{game.world.free();}
});

test('普通和作弊存档保留定点相位，旧存档恢复原摆动，异常时钟安全拒绝',()=>{
  const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
  for(const mode of ['', '?cheat=1']){
    const game=new Game({seed:0,layoutSeed:42,rewards:false});let restored,legacy;
    try{
      steps(game,43);game.toggleOutlet();steps(game,190);game.drop();
      const key=sessionKey('https://game.test/'+mode),fixed=game.outletPose();
      assert.equal(saveCheckpoint(key,game,storage),true);const state=loadCheckpoint(key,storage);
      restored=new Game({checkpoint:state});assert.equal(restored.outletPaused,true);assert.deepEqual(restored.outletPose(),fixed);
      assert.equal(restored.balance,49);assert.deepEqual(restored.checkpoint(),state);
      restored.paused=false;steps(restored,80);assert.deepEqual(restored.outletPose(),fixed);
      restored.toggleOutlet();assert.deepEqual(restored.outletPose(),fixed);restored.step();
      assert.deepEqual(restored.outletPose(),outletPose(state.game.outletTime+CONFIG.step,state.game.phase));
      for(const change of [s=>s.game.outletTime=-1,s=>s.game.outletTime=s.game.time+1,s=>s.game.outletPaused='false']){
        const bad=structuredClone(state);change(bad);assert.equal(validGameState(bad),false);
      }
      const old=structuredClone(state);delete old.game.outletTime;delete old.game.outletPaused;
      assert.equal(validGameState(old),true);legacy=new Game({checkpoint:old});
      assert.equal(legacy.outletPaused,false);assert.deepEqual(legacy.outletPose(),outletPose(old.game.time,old.game.phase));
    }finally{game.world.free();restored?.world.free();legacy?.world.free();}
  }
  assert.equal(values.size,2);
});
