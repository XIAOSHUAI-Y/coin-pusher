/** 按实际绘制回调计数；使用同一时钟，暂停和开关切换后重新采样。 */
export class FrameRate {
  constructor(){this.reset();}
  reset(){this.start=null;this.frames=0;this.value=null;}
  frame(now){
    if(!Number.isFinite(now))return;
    if(this.start===null){this.start=now;return;}
    const elapsed=now-this.start;
    if(elapsed<=0){this.reset();this.start=now;return;}
    this.frames++;
    if(elapsed>=1000){this.value=this.frames*1000/elapsed;this.start=now;this.frames=0;}
  }
}
