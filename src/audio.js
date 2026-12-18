import {assetURL,COIN_AUDIO_ASSET} from './asset-paths.js';
import {COIN_SPRITES,COIN_GROUPS} from './coin-samples.js';
import {AUDIO_MIX} from './audio-mix.js';

/** 金属合成保留为加载期间的即时响应，以及奖励提示和旧版听感对照。 */
export function synthesizeMetal(kind, sampleRate=44100, variant=0) {
  const profiles={
    peg:{duration:.34,modes:[[2140,.48,.035],[3473,.32,.07],[5631,.19,.11],[8129,.08,.055]],noise:.30},
    upper:{duration:.28,modes:[[427,.44,.045],[1139,.28,.055],[2711,.17,.08],[4673,.08,.04]],noise:.42},
    coin:{duration:.22,modes:[[2873,.40,.025],[4919,.27,.042],[7543,.11,.036]],noise:.25},
    lower:{duration:.26,modes:[[613,.42,.035],[1537,.26,.046],[3299,.15,.055]],noise:.38},
    ramp:{duration:.20,modes:[[857,.32,.027],[2287,.27,.035],[4721,.13,.04]],noise:.32},
    collector:{duration:.29,modes:[[743,.38,.04],[1927,.26,.053],[4093,.16,.06]],noise:.4},
    drop:{duration:.18,modes:[[1763,.4,.025],[3967,.25,.045],[6571,.12,.035]],noise:.20},
    collect:{duration:.3,modes:[[1261,.42,.035],[2789,.28,.065],[4877,.18,.09]],noise:.25},
    spin:{duration:1.0,modes:[[1047,.34,.20],[1681,.20,.17],[2849,.12,.12],[4319,.07,.08]],noise:.13},
    win:{duration:.55,modes:[[1568,.28,.10],[2531,.17,.09],[4187,.07,.07]],noise:.08},
    hundred:{duration:.8,modes:[[523.25,.42,.14],[1046.5,.16,.11],[1569.75,.06,.07]],noise:.04},
  };
  const p=profiles[kind]||profiles.peg, data=new Float32Array(Math.ceil(sampleRate*p.duration));
  let seed=9277+variant*7919,previous=0;
  const detune=1+(variant-1)*.012;
  for(let i=0;i<data.length;i++){
    const t=i/sampleRate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=seed/2147483648-1;
    let value=(noise-previous)*p.noise*Math.exp(-t/.003);previous=noise;
    for(const[f,a,d]of p.modes)value+=Math.sin(2*Math.PI*f*detune*t)*a*Math.exp(-t/d);
    data[i]=value*Math.min(1,t/.0007)*.56;
  }
  return data;
}

/** 原创轮轨循环：低频滚动、成对轮轨节奏与蒸汽脉冲；首尾交叠消除循环接缝。 */
export function synthesizeTrain(sampleRate=44100){
  const length=Math.round(sampleRate*2),fade=Math.round(sampleRate*.04),raw=new Float32Array(length+fade);
  let seed=6617,low=0;
  for(let i=0;i<raw.length;i++){
    const t=i/sampleRate,phase=t%.5;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=seed/2147483648-1;
    low+=Math.min(1,1800/sampleRate)*(noise-low);
    const wheel=Math.exp(-((phase+.42)%.5)/.018)+.7*Math.exp(-((phase+.31)%.5)/.025);
    const steam=Math.pow(Math.sin(t*Math.PI*4),4);
    raw[i]=low*(.55+.7*steam)+noise*(.018+.18*wheel)+Math.sin(t*Math.PI*180)*.035;
  }
  const data=raw.slice(0,length);
  for(let i=0;i<fade;i++){const p=i/fade;data[i]=raw[length+i]*(1-p)+raw[i]*p;}
  const mean=data.reduce((sum,v)=>sum+v,0)/length;
  const rms=Math.sqrt(data.reduce((sum,v)=>sum+(v-mean)**2,0)/length);
  for(let i=0;i<length;i++)data[i]=(data[i]-mean)*.085/rms;
  return data;
}

/** 缓存撞击音色；接触频率限流，奖励优先，避免密集落币叠成刺耳噪声。 */
export class MachineAudio {
  constructor(context,{recordings=true}={}){
    this.context=context;this.cache=new Map();this.lastImpact=-10;this.priorityUntil=0;this.voices=new Map();this.retiring=new Set();this.variant=0;this.lastCue={};this.received={};this.limited={};this.stolenVoices=0;
    this.useRecordings=recordings;this.recordings=null;this.recordingFailed=false;this.lastSample=new Map();this.recordedPlays=0;
    this.train=null;this.trainStarts=0;
    this.master=context.createGain();this.master.gain.value=AUDIO_MIX.effects;
    this.limiter=context.createDynamicsCompressor();this.limiter.threshold.value=-16;this.limiter.knee.value=16;this.limiter.ratio.value=5;this.limiter.attack.value=.003;this.limiter.release.value=.12;
    // 高音量金币的瞬态可能快于压缩器攻击时间；末端软拐点只收住高峰值，保留常态动态。
    this.peakGuard=context.createWaveShaper();this.peakGuard.oversample='4x';
    this.peakGuard.curve=Float32Array.from({length:4097},(_,i)=>{
      const x=i/2048-1,a=Math.abs(x);
      return a<=.64?x:Math.sign(x)*(.64+.16*Math.tanh((a-.64)/.16));
    });
    // 过采样滤波会轻微抬高瞬态；最终逐采样软上限收住回弹，常态输出保持原值。
    this.outputGuard=context.createWaveShaper();this.outputGuard.oversample='none';
    this.outputGuard.curve=Float32Array.from({length:4097},(_,i)=>{
      const x=i/2048-1,a=Math.abs(x);
      return a<=.94?x:Math.sign(x)*(.94+.04*Math.tanh((a-.94)/.04));
    });
    this.master.connect(this.peakGuard);this.peakGuard.connect(this.limiter);this.limiter.connect(this.outputGuard);this.outputGuard.connect(context.destination);
    this.counts={};this.contactCounts={};
  }
  /** 一次请求解码整组录音；加载失败继续即时合成，异步完成时只供后续真实事件使用。 */
  load(){
    if(!this.useRecordings)return Promise.resolve(false);
    if(this.loading)return this.loading;
    const url=assetURL(COIN_AUDIO_ASSET);
    this.loading=fetch(url).then(r=>!r.ok&&url!==COIN_AUDIO_ASSET?fetch(COIN_AUDIO_ASSET):r).then(r=>{
      if(!r.ok)throw Error('金币录音加载失败');return r.arrayBuffer();
    }).then(bytes=>new Promise((resolve,reject)=>this.context.decodeAudioData(bytes,resolve,reject))).then(atlas=>{
      const data=atlas.getChannelData(0),rate=atlas.sampleRate;
      // 先完整切出全部样本，再一次切换，避免部分解码状态改变同类声音。
      const buffers=COIN_SPRITES.map(([offset,duration])=>{
        const start=Math.round(offset*rate),length=Math.round(duration*rate);
        if(start+length>data.length)throw Error('金币录音片段超出素材范围');
        const b=this.context.createBuffer(1,length,rate);b.getChannelData(0).set(data.subarray(start,start+length));return b;
      });
      this.recordings=buffers;return true;
    }).catch(()=>{this.recordingFailed=true;return false;});
    return this.loading;
  }
  buffer(kind,variant){
    const key=kind==='train'?'train':kind+variant;if(this.cache.has(key))return this.cache.get(key);
    const samples=kind==='train'?synthesizeTrain(this.context.sampleRate):synthesizeMetal(kind,this.context.sampleRate,variant),b=this.context.createBuffer(1,samples.length,this.context.sampleRate);b.getChannelData(0).set(samples);this.cache.set(key,b);return b;
  }
  /** 跟随实际角速度，只在大奖接车时运行；停靠淡出，暂停／静音通过 stop 立即清理。 */
  setTrain(speed=0,pan=0){
    const c=this.context;
    if(!Number.isFinite(speed)||speed<=.001){
      if(this.train){const {source,gain}=this.train;this.train=null;gain.gain.setTargetAtTime(0,c.currentTime,.018);source.stop(c.currentTime+.08);this.voices.delete(source);this.retiring.add(source);}
      return;
    }
    const strength=Math.min(1,speed/.85),rate=.5+.8*strength;
    if(!this.train&&!this.hit('train',0,0,rate,2,pan))return;
    this.train.source.playbackRate.setTargetAtTime(rate,c.currentTime,.06);
    this.train.gain.gain.setTargetAtTime(AUDIO_MIX.train*(.5+.5*strength),c.currentTime,.06);
    this.train.panner?.pan.setTargetAtTime(Math.max(-.65,Math.min(.65,pan)),c.currentTime,.08);
  }
  /** 高优先级提示可淡出旧碰撞声，声部上限始终以可继续发声的声源计数。 */
  hit(kind,volume=1,delay=0,rate=1,priority=0,pan=0){
    const c=this.context;
    // 六类实体金币接触共用增益，音乐、到账提示和两类大奖保留各自的混音基准。
    if(['coin','peg','upper','lower','ramp','collector'].includes(kind))volume*=AUDIO_MIX.coinContact;
    if(this.voices.size>=16){
      const candidates=[...this.voices].filter(([,v])=>v.priority<=priority).sort((a,b)=>a[1].priority-b[1].priority||a[1].started-b[1].started);
      if(!candidates.length)return false;
      const [old,voice]=candidates[0];voice.gain.gain.setTargetAtTime(0,c.currentTime,.003);old.stop(c.currentTime+.012);this.voices.delete(old);this.retiring.add(old);this.stolenVoices++;
    }
    const source=c.createBufferSource(),gain=c.createGain(),profile=this.recordings&&COIN_GROUPS[kind];
    if(profile){
      // 从其余录音中随机选择，防止相邻接触重复同一段；变化只作用于声音。
      const available=profile.samples.filter(i=>i!==this.lastSample.get(kind)),index=available[Math.floor(Math.random()*available.length)];
      this.lastSample.set(kind,index);source.buffer=this.recordings[index];
      source.playbackRate.value=rate*profile.rate*(.975+Math.random()*.05);gain.gain.value=volume*profile.gain*(.92+Math.random()*.16);this.recordedPlays++;
    }else{source.buffer=this.buffer(kind,this.variant++%3);source.playbackRate.value=rate;gain.gain.value=volume;}
    source.connect(gain);const panner=c.createStereoPanner?.();if(panner){panner.pan.value=pan;gain.connect(panner);panner.connect(this.master);}else gain.connect(this.master);this.voices.set(source,{gain,priority,started:c.currentTime});
    if(kind==='train'){source.loop=true;this.train={source,gain,panner};this.trainStarts++;}
    source.onended=()=>{if(this.train?.source===source)this.train=null;this.voices.delete(source);this.retiring.delete(source);source.disconnect();gain.disconnect();panner?.disconnect();};source.start(c.currentTime+delay);return true;
  }
  play(event){
    const t=this.context.currentTime,type=event.type;
    if(!['contact','peg','upper','spin','jackpot','drop','collect','win'].includes(type))return false;
    this.received[type]=(this.received[type]||0)+1;
    const limited=()=>{this.limited[type]=(this.limited[type]||0)+1;return false;};
    let played=0;
    const hit=(kind,volume,delay=0,rate=1,priority=0)=>{if(this.hit(kind,volume,delay,rate,priority))played++;};
    if(type==='contact'){
      const kind=['coin','upper','lower','ramp','collector','peg'].includes(event.surface)?event.surface:null;
      if(!kind||!Number.isFinite(event.impactSpeed)||event.impactSpeed<.45)return limited();
      const key='contact:'+kind,interval=kind==='coin'?.065:.045;
      if(t-(this.lastCue[key]??-10)<interval)return limited();this.lastCue[key]=t;
      const volume=Math.min(.48,.055+Math.sqrt(event.impactSpeed)*.10)*(t<this.priorityUntil?.45:1);
      if(this.hit(kind,volume,0,1,0,event.pan??0)){played++;this.contactCounts[kind]=(this.contactCounts[kind]||0)+1;}
    }else if(type==='peg'||type==='upper'){
      // impactSpeed 是碰撞前相对速度的模长代理；弱接触和密集碰撞共用限频。
      const speed=event.impactSpeed??3;if(t-this.lastImpact<.055||speed<.55)return limited();this.lastImpact=t;
      hit(type,Math.min(.68,.12+speed*.045)*(t<this.priorityUntil?.3:1));
    }else{
      // 同一瞬间多币命中合成一次清楚的确认声；游戏奖励队列仍逐币兑现。
      const interval={spin:.08,jackpot:.15,win:.08,collect:.035,drop:.025}[type];
      if(t-(this.lastCue[type]??-10)<interval)return limited();this.lastCue[type]=t;
      if(type==='spin'){
        this.priorityUntil=t+.7;hit('spin',AUDIO_MIX.spin,0,1,2);hit('spin',AUDIO_MIX.spin*.5,.11,1.25,2);
      }else if(type==='jackpot'){
        this.priorityUntil=t+2.0;
        if(event.direct){
          // 百币奖使用独立的 C–E–G–C 上行钟声和收尾和弦，与专列提示区分。
          [1,Math.pow(2,4/12),Math.pow(2,7/12),2].forEach((r,i)=>hit('hundred',AUDIO_MIX.hundred,i*.16,r,3));
          hit('hundred',AUDIO_MIX.hundred*.55,.72,1,3);hit('hundred',AUDIO_MIX.hundred*.55,.72,1.5,3);
          if(played)this.counts.hundred=(this.counts.hundred||0)+1;
        }else{
          [1,1.25,1.5,2].forEach((r,i)=>hit('spin',AUDIO_MIX.jackpot,i*.16,r,3));
          hit('spin',AUDIO_MIX.jackpot*.5,.65,1,3);hit('spin',AUDIO_MIX.jackpot*.5,.65,1.5,3);
        }
      }else hit(type,AUDIO_MIX[type],0,1,type==='collect'?0:1);
    }
    if(!played)return limited();
    this.counts[type]=(this.counts[type]||0)+1;return true;
  }
  stop(){this.train=null;this.lastImpact=-10;this.lastCue={};this.priorityUntil=0;for(const source of [...this.voices.keys(),...this.retiring])source.stop();this.voices.clear();this.retiring.clear();}

}
