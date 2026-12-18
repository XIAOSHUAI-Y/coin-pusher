import {assetURL,MUSIC_ASSET} from './asset-paths.js';
import {AUDIO_MIX} from './audio-mix.js';

/** 独立音乐总线：单个可循环声源，AudioContext 暂停时保留播放位置，奖励期间自动让位。 */
export class BackgroundMusic {
  constructor(context,destination,{enabled=true}={}){
    this.context=context;this.source=null;this.enabled=enabled;this.ready=false;this.failed=false;
    this.gain=context.createGain();this.gain.gain.value=0;this.gain.connect(destination);this.duckUntil=0;this.trainMoving=false;
    if(enabled)this.load();
  }
  /** 关闭音乐时保留零请求；首次开启才获取无损素材，之后复用唯一循环声源。 */
  load(){
    if(this.loading)return this.loading;
    const url=assetURL(MUSIC_ASSET);
    this.loading=fetch(url).then(r=>!r.ok&&url!==MUSIC_ASSET?fetch(MUSIC_ASSET):r).then(r=>{if(!r.ok)throw Error('音乐资源加载失败');return r.arrayBuffer();}).then(bytes=>new Promise((resolve,reject)=>this.context.decodeAudioData(bytes,resolve,reject))).then(buffer=>{
      const context=this.context;
      const source=context.createBufferSource();source.buffer=buffer;source.loop=true;source.connect(this.gain);source.start();this.source=source;this.ready=true;this.apply();
    }).catch(()=>{this.failed=true;});
    return this.loading;
  }
  apply(){
    const t=this.context.currentTime,normal=this.trainMoving?AUDIO_MIX.musicTrain:AUDIO_MIX.music;
    this.gain.gain.cancelScheduledValues(t);this.gain.gain.setTargetAtTime(this.enabled?(t<this.duckUntil?AUDIO_MIX.musicDucked:normal):0,t,.12);
    // 异步解码、重新开声也必须恢复 duck 的结束计划，避免音乐永久停在低音量。
    if(this.enabled&&t<this.duckUntil)this.gain.gain.setTargetAtTime(normal,this.duckUntil,.5);
  }
  resetMix(){this.duckUntil=0;this.trainMoving=false;this.apply();}
  setTrainMoving(value){if(this.trainMoving!==value){this.trainMoving=value;this.apply();}}
  setEnabled(enabled){this.enabled=enabled;if(enabled)this.load();this.apply();}
  duck(seconds){const t=this.context.currentTime;this.duckUntil=Math.max(this.duckUntil,t+seconds);this.apply();}
}
