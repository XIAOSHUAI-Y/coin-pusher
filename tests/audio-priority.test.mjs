import test from 'node:test';
import assert from 'node:assert/strict';
import {MachineAudio} from '../src/audio.js';
import {COIN_SPRITES,COIN_GROUPS} from '../src/coin-samples.js';
import {AUDIO_MIX} from '../src/audio-mix.js';
function context(){
 const sources=[],param=()=>({value:0,setTargetAtTime(value){this.value=value;}}),node=()=>({connect(){},disconnect(){}});
 return {currentTime:0,sampleRate:22050,sources,createGain:()=>({...node(),gain:param()}),createDynamicsCompressor:()=>({...node(),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()}),createWaveShaper:()=>({...node(),curve:null,oversample:'none'}),createBuffer:(channels,length,sampleRate=22050)=>{const data=new Float32Array(length);return {sampleRate,length,getChannelData:()=>data};},createBufferSource:()=>{const s={...node(),playbackRate:param(),start(at){this.at=at;},stop(at){this.stopped=at??true;}};sources.push(s);return s;},destination:{}};
}
test('峰值保护保留常态信号，曲线连续单调且高峰值留出输出余量',()=>{
 const a=new MachineAudio(context());
 assert.equal(a.peakGuard.oversample,'4x');assert.equal(a.outputGuard.oversample,'none');
 for(const [node,linear,ceiling]of[[a.peakGuard,.6,.81],[a.outputGuard,.9,.98]]){
  const curve=node.curve;assert.equal(curve[2048],0);
  for(let i=0;i<curve.length;i++){
   const input=i/2048-1;assert.ok(Number.isFinite(curve[i])&&Math.abs(curve[i])<ceiling);
   if(Math.abs(input)<linear)assert.ok(Math.abs(curve[i]-input)<.000001);
   if(i)assert.ok(curve[i]>=curve[i-1]);
  }
 }
});
test('同帧多次命中合并声响，大奖仍能发声，诊断区分事件与实际播放',()=>{
 const c=context(),a=new MachineAudio(c);for(let i=0;i<12;i++)a.play({type:'spin'});
 assert.equal(a.received.spin,12);assert.equal(a.counts.spin,1);assert.equal(a.limited.spin,11);assert.equal(c.sources.length,2);
 assert.equal(a.play({type:'jackpot'}),true);assert.equal(a.counts.jackpot,1);assert.equal(c.sources.length,8);
});
test('声部满载时大奖替换低优先级声音，后续碰撞无法抢占大奖，暂停清理全部声源',()=>{
 const c=context(),a=new MachineAudio(c);for(let i=0;i<16;i++)a.hit('peg',.4);
 a.play({type:'jackpot'});assert.equal(a.voices.size,16);assert.equal(a.stolenVoices,6);assert.equal([...a.voices.values()].filter(v=>v.priority===3).length,6);
 // 填满高优先级声源后，碰撞应限流且不误计已播放。
 for(let i=0;i<10;i++)a.hit('spin',.4,0,1,3);
 c.currentTime=.2;assert.equal(a.play({type:'peg',impactSpeed:4}),false);assert.equal(a.counts.peg,undefined);assert.equal(a.limited.peg,1);
 a.stop();assert.equal(a.voices.size,0);assert.equal(a.retiring.size,0);assert.ok(c.sources.every(s=>s.stopped!==undefined));
});

test('录音只加载一次，解码期间即时合成，暂停后解码完成保持安静，后续接触使用不连续重复的录音',async t=>{
 let fetches=0,finish;
 t.mock.method(globalThis,'fetch',async()=>{fetches++;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(1)};});
 const c=context(),a=new MachineAudio(c),last=COIN_SPRITES.at(-1);
 const atlas=c.createBuffer(1,Math.ceil((last[0]+last[1]+.03)*c.sampleRate));
 atlas.getChannelData(0).fill(.123);
 c.decodeAudioData=(_,resolve)=>{finish=()=>resolve(atlas);};
 const loading=a.load();assert.equal(a.load(),loading);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(fetches,1);
 assert.equal(a.play({type:'drop'}),true);assert.equal(a.recordedPlays,0);
 a.stop();const before=c.sources.length;finish();assert.equal(await loading,true);
 assert.equal(c.sources.length,before,'解码完成不补播旧事件');assert.equal(a.voices.size,0);
 let previous;
 for(let i=0;i<20;i++){
  a.hit('coin',.3);const source=c.sources.at(-1);
  assert.ok(COIN_GROUPS.coin.samples.some(index=>a.recordings[index]===source.buffer));
  assert.notEqual(source.buffer,previous);previous=source.buffer;
  assert.ok(source.playbackRate.value>=.975&&source.playbackRate.value<=1.025);
  assert.ok(source.buffer.getChannelData(0).every(v=>Math.abs(v-.123)<.00001),'保留解码 PCM，不把录音替换成合成');
 }
 assert.equal(a.recordedPlays,20);assert.ok(a.voices.size<=16);
 a.stop();assert.equal(a.voices.size,0);assert.equal(a.retiring.size,0);
});

test('录音下载或解码失败保留合成响应，旧版对照零录音请求',async t=>{
 let requests=0;t.mock.method(globalThis,'fetch',async()=>{requests++;throw Error('offline');});
 const a=new MachineAudio(context());assert.equal(await a.load(),false);
 assert.equal(a.recordingFailed,true);assert.equal(a.recordings,null);assert.equal(a.play({type:'drop'}),true);
 const classic=new MachineAudio(context(),{recordings:false});assert.equal(await classic.load(),false);
 assert.equal(requests,1);assert.equal(classic.play({type:'drop'}),true);assert.equal(classic.recordedPlays,0);
});

test('百币大奖使用独立钟声音色与旋律，专列大奖保留自己的提示',()=>{
 const c=context(),a=new MachineAudio(c);
 assert.equal(a.play({type:'jackpot',direct:true,amount:100}),true);
 assert.equal(a.counts.hundred,1);assert.equal(c.sources.length,6);
 for(let i=0;i<6;i++)assert.equal(c.sources[i].buffer,a.buffer('hundred',i%3));
 assert.ok(c.sources[3].playbackRate.value>c.sources[0].playbackRate.value);
 a.stop();c.currentTime=2;a.play({type:'jackpot'});
 assert.equal(a.counts.hundred,1);assert.equal(c.sources.at(-1).buffer,a.buffer('spin',2));
});

test('专列只保留一个循环声源，减速跟随实际运动，停靠淡出且暂停和静音清理',()=>{
 const c=context(),a=new MachineAudio(c);
 a.setTrain(.85,-.3);const source=a.train.source;
 assert.equal(source.loop,true);assert.equal(a.trainStarts,1);assert.equal(a.voices.size,1);
 const fastRate=source.playbackRate.value,fastGain=a.train.gain.gain.value;
 for(let i=0;i<120;i++)a.setTrain(.08,.4);
 assert.equal(a.train.source,source);assert.equal(a.trainStarts,1);assert.equal(c.sources.length,1);
 assert.ok(source.playbackRate.value<fastRate);assert.ok(a.train.gain.gain.value<fastGain);
 a.setTrain(0);assert.equal(a.train,null);assert.equal(a.voices.size,0);assert.equal(a.retiring.size,1);assert.equal(source.stopped,.08);
 a.setTrain(.3);assert.equal(a.trainStarts,2);assert.equal(a.voices.size,1);
 a.stop();assert.equal(a.train,null);assert.equal(a.voices.size,0);assert.equal(a.retiring.size,0);
 assert.ok(c.sources.every(s=>s.stopped!==undefined));assert.equal(a.master.gain.value,AUDIO_MIX.effects);
});

test('音效经过过采样峰值保护，音乐入口仅经过混音限幅与输出保护',()=>{
 const c=context(),connections=[];
 for(const name of ['createGain','createDynamicsCompressor','createWaveShaper']){const prior=c[name];c[name]=(...args)=>{const node=prior(...args);node.connect=target=>connections.push([node,target]);return node;};}
 const a=new MachineAudio(c);assert.ok(connections.some(([from,to])=>from===a.master&&to===a.peakGuard));assert.ok(connections.some(([from,to])=>from===a.peakGuard&&to===a.limiter));assert.ok(connections.some(([from,to])=>from===a.limiter&&to===a.outputGuard));assert.ok(connections.some(([from,to])=>from===a.outputGuard&&to===c.destination));assert.equal(a.peakGuard.oversample,'4x');assert.equal(a.outputGuard.oversample,'none');
});
