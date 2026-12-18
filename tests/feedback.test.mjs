import test from 'node:test';
import assert from 'node:assert/strict';
import { synthesizeMetal,synthesizeTrain } from '../src/audio.js';
import { rewardFeedback, RewardNotice } from '../src/feedback.js';
const rms=a=>Math.sqrt(a.reduce((sum,v)=>sum+v*v,0)/a.length);
test('所有碰撞音色均有限幅、无直流偏移并在尾部自然衰减',()=>{
  for(const rate of[22050,44100,48000])for(const kind of['coin','lower','ramp','collector','peg','upper','drop','collect','spin','win','hundred'])for(let v=0;v<3;v++){
    const data=synthesizeMetal(kind,rate,v);
    assert.ok(data.every(Number.isFinite));assert.ok(Math.max(...data.map(Math.abs))<.95);
    assert.ok(Math.abs(data.reduce((a,b)=>a+b,0)/data.length)<.001);
    assert.ok(rms(data.slice(-Math.round(rate*.025)))<rms(data.slice(0,Math.round(rate*.025)))*.05,kind);
  }
});
test('轮轨循环在不同采样率下保持响度与余量，循环接缝落在正常相邻样本变化内',()=>{
 for(const rate of[22050,44100,48000]){
  const data=synthesizeTrain(rate);assert.equal(data.length,rate*2);assert.ok(data.every(Number.isFinite));
  assert.ok(Math.abs(rms(data)-.085)<.00001);assert.ok(Math.abs(data.reduce((sum,v)=>sum+v,0)/data.length)<.000001);
  let peak=0,maxStep=0;for(let i=1;i<data.length;i++){peak=Math.max(peak,Math.abs(data[i]));maxStep=Math.max(maxStep,Math.abs(data[i]-data[i-1]));}
  assert.ok(peak<.6);assert.ok(Math.abs(data[0]-data.at(-1))<maxStep);
 }
});
test('SPIN 亮暗交替后结束，大奖持续更长，使用冻结时间可精确暂停',()=>{
  assert.equal(rewardFeedback(10,0,0).spin,0);assert.equal(rewardFeedback(10,0,0).jackpot,0);
  assert.ok(rewardFeedback(2,2).spin>.9);assert.ok(rewardFeedback(2.227,2).spin<.02);assert.ok(rewardFeedback(2.455,2).spin>.6);
  assert.equal(rewardFeedback(3.4,2).spin,0);assert.ok(rewardFeedback(5,-10,2).jackpot>0);
  assert.deepEqual(rewardFeedback(2.7,2,1),rewardFeedback(2.7,2,1));
});

test('开奖与大奖文案保持到期，到账不覆盖，暂停时游戏时间冻结，重开清空',async()=>{
 const {RewardNotice}=await import('../src/feedback.js');const n=new RewardNotice();
 const line=points=>({all:false,jp:[],mini:null,lines:[{type:'row',index:0,symbol:'coin',multiplier:1,points}],points,jpPoints:0,allPoints:0,payout:points,poolsWon:[],at:10});
 assert.equal(n.push({type:'prize',prize:line(8)},10),true);assert.equal(n.message,'连线奖 · 8 分');
 assert.equal(n.push({type:'win',amount:3},10),false);assert.equal(n.push({type:'spin',spinId:4},10.2),false);assert.equal(n.message,'连线奖 · 8 分');
 assert.equal(n.push({type:'jackpot'},10.3),true);assert.equal(n.push({type:'prize',prize:line(3)},11),false);
 assert.equal(n.push({type:'spin',spinId:5},11),false);assert.equal(n.push({type:'spin',spinId:5},12.6),true);
 assert.equal(n.push({type:'info',message:'图形上下文已中断',priority:4},12.7),true);assert.equal(n.message,'图形上下文已中断');
 n.clear();assert.equal(n.message,'');assert.equal(n.until,0);
});

test('常态灯珠按位置轮转，暂停时冻结亮度，奖励双闪与大奖覆盖常态并恢复',async()=>{
 const {cabinetLampState:lamp}=await import('../src/feedback.js');
 const a=lamp(2,.38),b=lamp(2,.75);assert.equal(a.mode,'idle');assert.ok(a.level>b.level+.2);
 assert.ok(lamp(4,.86).level>lamp(4,.38).level+.2);
 assert.deepEqual(lamp(2,.38),a);
 assert.equal(lamp(5.1,.3,{lastPrize:5}).mode,'prize');
 assert.ok(lamp(5.1,.3,{lastPrize:5}).level>lamp(5.3,.3,{lastPrize:5}).level+.5);
 assert.ok(lamp(5.5,.3,{lastPrize:5}).level>lamp(5.3,.3,{lastPrize:5}).level+.5);
 assert.equal(lamp(5.1,.3,{lastPrize:5,lastSpin:5,lastJackpot:5,jackpotActive:true}).mode,'jackpot');
 assert.equal(lamp(30,.3,{lastJackpot:5,jackpotActive:true}).mode,'jackpot');
 assert.equal(lamp(30,.3,{lastJackpot:5}).mode,'idle');
 for(let t=0;t<40;t+=.05)for(const phase of[0,.5,1]){const {level}=lamp(t,phase,{lastSpin:2,lastPrize:5,lastJackpot:10});assert.ok(level>=0&&level<=1);}
});

// 玩家提示使用本轮序号，内部累计身份只用于事件关联。
test('命中提示按本轮序号显示',()=>{
 const n=new RewardNotice();
 n.push({type:'spin',spinId:40,batchIndex:1},0);
 assert.equal(n.message,'SPIN 命中 · 本轮第 1 次');
 n.push({type:'spin',spinId:41,batchIndex:2},1);
 assert.equal(n.message,'SPIN 命中 · 本轮第 2 次');
});
