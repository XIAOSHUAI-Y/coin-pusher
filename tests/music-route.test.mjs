import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {createHash} from 'node:crypto';
import { Game,initPhysics,CONFIG } from '../src/game.js';
import { BackgroundMusic } from '../src/music.js';
import {AUDIO_MIX} from '../src/audio-mix.js';
import { routeState } from '../src/route-view.js';
await initPhysics();
const step=(g,seconds)=>{for(let i=0;i<Math.ceil(seconds/CONFIG.step);i++)g.step();};
test('屏幕开出 JP3 触发六站专列，路线保持终点并逐厢卸货',()=>{
 const g=new Game({seed:0,layoutSeed:42});
 g.spinQueue.push({coinId:null,spinId:1,forcedGrid:['coin','chest','token','wing','coin','chest','magician','magician','magician']});
 g.stats.spinsAccepted++;g.spinBatch.accepted++;
 step(g,2);assert.equal(g.stats.jackpots,1);assert.equal(g.rewardJob?.stage,'train');
 assert.deepEqual(routeState(g),{value:6,moving:false,jackpot:true});
 g.paused=true;const frozen=routeState(g);step(g,2);assert.deepEqual(routeState(g),frozen);g.paused=false;
 step(g,35);assert.ok(g.rewardIssued>=60);assert.equal(g.stats.jackpots,1);
});
test('大奖行驶和逐厢卸货均保持终点灯，普通奖励与待机显示实际站数',()=>{
 for(const stage of['train','release'])assert.deepEqual(routeState({time:0,station:1,rewardJob:{stage,total:60}}),{value:6,moving:false,jackpot:true});
 assert.equal(routeState({time:0,station:4,rewardJob:{stage:'release',total:3}}).value,4);
});
test('原创音乐为立体声完整 16 小节，幅度留有混音余量，循环接缝连续',async()=>{
 const wav=await readFile(new URL('../assets/midnight-railway.wav',import.meta.url));assert.equal(wav.toString('ascii',0,4),'RIFF');assert.equal(wav.readUInt16LE(22),2);
 const sr=wav.readUInt32LE(24),frames=(wav.length-44)/4;assert.ok(Math.abs(frames/sr-16*4*60/104)<1/sr);
 let peak=0,energy=0;for(let i=44;i<wav.length;i+=2){const x=wav.readInt16LE(i)/32768;peak=Math.max(peak,Math.abs(x));energy+=x*x;}
 assert.ok(peak>.65&&peak<.71);assert.ok(Math.sqrt(energy/((wav.length-44)/2))>.04);
 for(let c=0;c<2;c++)assert.ok(Math.abs(wav.readInt16LE(44+c*2)-wav.readInt16LE(wav.length-4+c*2))/32768<.03);
});
test('运行音乐无损压缩保留母版的声道、采样数和PCM校验值',async()=>{
 const wav=await readFile(new URL('../assets/midnight-railway.wav',import.meta.url)),flac=await readFile(new URL('../assets/midnight-railway.flac',import.meta.url));
 assert.equal(flac.toString('ascii',0,4),'fLaC');assert.equal(flac[4]&127,0);
 const info=flac.readBigUInt64BE(18);
 assert.equal(Number(info>>44n),wav.readUInt32LE(24));assert.equal(Number((info>>41n)&7n)+1,2);assert.equal(Number((info>>36n)&31n)+1,16);
 assert.equal(Number(info&((1n<<36n)-1n)),(wav.length-44)/4);
 assert.deepEqual(flac.subarray(26,42),createHash('md5').update(wav.subarray(44)).digest());assert.ok(flac.length<wav.length*.5);
});

test('音乐异步加载遇到奖励压低仍恢复音量，开关只保留一个循环声源',async()=>{
 const previousFetch=globalThis.fetch;const schedule=[];let starts=0;
 globalThis.fetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)});
 const context={currentTime:0,createGain:()=>({gain:{value:0,cancelScheduledValues(){schedule.length=0;},setTargetAtTime(value,time){schedule.push([value,time]);}},connect(){}}),decodeAudioData(bytes,resolve){context.currentTime=.2;resolve({});},createBufferSource:()=>({connect(){},start(){starts++;}})};
 try{
   const music=new BackgroundMusic(context,{});music.duck(3);await music.loading;
   assert.equal(music.ready,true);assert.equal(starts,1);assert.deepEqual(schedule.at(-1),[AUDIO_MIX.music,3]);
   context.currentTime=1;music.setEnabled(false);assert.deepEqual(schedule,[[0,1]]);
   music.setEnabled(true);assert.deepEqual(schedule.at(-1),[AUDIO_MIX.music,3]);assert.equal(starts,1);
   music.setTrainMoving(true);assert.deepEqual(schedule,[[AUDIO_MIX.musicDucked,1],[AUDIO_MIX.musicTrain,3]]);
   context.currentTime=4;music.setTrainMoving(false);assert.deepEqual(schedule,[[AUDIO_MIX.music,4]]);
   music.setTrainMoving(true);assert.deepEqual(schedule,[[AUDIO_MIX.musicTrain,4]]);
   music.setEnabled(false);music.setTrainMoving(false);assert.deepEqual(schedule,[[0,4]]);
   music.resetMix();assert.deepEqual(schedule,[[0,4]]);
   music.setEnabled(true);assert.deepEqual(schedule,[[AUDIO_MIX.music,4]]);
 }finally{globalThis.fetch=previousFetch;}
});

test('关闭音乐时零请求，首次开启才解码并复用循环声源',async()=>{
 const old=globalThis.fetch;let requests=0,starts=0;
 globalThis.fetch=async()=>{requests++;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(1)};};
 const context={currentTime:0,createGain:()=>({gain:{cancelScheduledValues(){},setTargetAtTime(){}},connect(){}}),decodeAudioData(bytes,resolve){resolve({});},createBufferSource:()=>({connect(){},start(){starts++;}})};
 try{
  const music=new BackgroundMusic(context,{},{enabled:false});assert.equal(requests,0);
  music.setEnabled(true);await music.loading;music.setEnabled(false);music.setEnabled(true);await music.loading;
  assert.equal(requests,1);assert.equal(starts,1);
 }finally{globalThis.fetch=old;}
});
