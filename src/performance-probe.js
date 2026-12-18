/** 复用真实游玩帧，不运行额外跑分。忽略首屏编译、切后台和暂停后的预热帧。
 * 两个连续慢窗口才建议降档；每次进入仅提示一次，保持后续游玩时的慢帧识别。
 */
export class PerformanceProbe {
  constructor(){this.elapsed=0;this.warmup=2;this.frames=[];this.slowWindows=0;this.done=false;}
  interrupt(){this.frames=[];this.slowWindows=0;this.warmup=1;}
  observe(frameMs){
    if(this.done||!Number.isFinite(frameMs)||frameMs<=0)return false;
    if(frameMs>250){this.interrupt();return false;}
    this.elapsed+=frameMs/1000;
    if(this.warmup>0){this.warmup-=frameMs/1000;return false;}
    this.frames.push(frameMs);
    const duration=this.frames.reduce((a,b)=>a+b,0);
    if(duration<2000)return false;
    const slow=this.frames.filter(ms=>ms>25).length/this.frames.length;
    this.slowWindows=slow>.35?this.slowWindows+1:0;this.frames=[];
    if(this.slowWindows>=2){this.done=true;return true;}
    return false;
  }
}
