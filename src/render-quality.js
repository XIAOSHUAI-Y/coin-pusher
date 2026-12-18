/** 优先匹配屏幕像素；总像素预算约4K，缩放只影响3D画布，HUD继续由浏览器排字。 */
export class RenderQuality {
  constructor(){this.mode='high';this.ratio=1;this.ceiling=1;this.good=0;this.bad=0;this.frames=[];}
  resize(width,height,dpr=1){
    const key=`${width}/${height}/${dpr}`;if(key===this.key)return;this.key=key;
    // 普通画质跟随原生像素密度，以总像素预算控制成本；流畅模式单独限制采样密度。
    this.ceiling=Math.min(this.mode==='smooth'?1.5:Infinity,Math.max(1,dpr),Math.sqrt((this.mode==='smooth'?1920*1080:3840*2160)/Math.max(1,width*height)));
    this.floor=Math.min(1,this.ceiling,Math.sqrt(1920*1080/Math.max(1,width*height)));this.ratio=this.ceiling;this.frames=[];this.good=this.bad=0;
  }
  /** 按单个固定物理步判断CPU负担，避免把绘制慢帧后的补算误认成物理瓶颈。 */
  observe(frameMs,physicsMs,active=true,physicsSteps=1){
    if(this.mode!=='auto')return false;
    if(!active){this.frames=[];this.good=this.bad=0;return false;}
    if(frameMs>100)return false;
    const stepMs=physicsSteps>0?physicsMs/physicsSteps:0;
    this.frames.push({frameMs,physicsMs:stepMs});if(this.frames.length<120)return false;
    const late=this.frames.filter(s=>s.frameMs>25&&s.physicsMs<10).length;
    const healthy=this.frames.filter(s=>s.frameMs<20).length;this.frames=[];
    this.bad=late>24?this.bad+1:0;this.good=healthy>114?this.good+1:0;
    const previous=this.ratio;
    if(this.bad>=2){this.ratio=Math.max(this.floor,this.ratio-.25);this.bad=this.good=0;}
    else if(this.good>=5){this.ratio=Math.min(this.ceiling,this.ratio+.25);this.good=0;}
    return Math.abs(previous-this.ratio)>.001;
  }
}

/** 慢帧后的下一次回调可直接绘制，避免帧率限制器再次空等一个完整周期。 */
export function nextFrameDeadline(previous,now){return Math.max(previous+1000/60,now);}

/** 允许 60Hz 回调的 Safari 时序抖动，120/90Hz 的中间回调仍被过滤。 */
export const FRAME_EARLY_TOLERANCE_MS=3.5;
export function shouldRenderFrame(now,deadline){return now>=deadline-FRAME_EARLY_TOLERANCE_MS;}
