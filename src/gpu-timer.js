/** 异步 GPU 计时仅用于诊断，disjoint 时丢弃旧结果；兼容 WebGL 1 和 2。 */
export class GpuTimer{
 constructor(renderer){
  const gl=this.gl=renderer.getContext();this.webgl2=renderer.capabilities.isWebGL2;
  this.ext=gl.getExtension(this.webgl2?'EXT_disjoint_timer_query_webgl2':'EXT_disjoint_timer_query');
  this.pending=[];this.samples=[];this.disjointCount=0;
 }
 destroy(q){if(this.webgl2)this.gl.deleteQuery(q);else this.ext.deleteQueryEXT(q);}
 begin(collect){
  if(!this.ext)return;const e=this.ext,g=this.gl;
  if(g.getParameter(e.GPU_DISJOINT_EXT)){for(const q of this.pending)this.destroy(q);this.pending=[];this.samples=[];this.disjointCount++;return;}
  const available=q=>this.webgl2?g.getQueryParameter(q,g.QUERY_RESULT_AVAILABLE):e.getQueryObjectEXT(q,e.QUERY_RESULT_AVAILABLE_EXT);
  while(this.pending.length&&available(this.pending[0])){
   const q=this.pending.shift(),ns=this.webgl2?g.getQueryParameter(q,g.QUERY_RESULT):e.getQueryObjectEXT(q,e.QUERY_RESULT_EXT);
   this.samples.push(ns/1e6);if(this.samples.length>1800)this.samples.shift();this.destroy(q);
  }
  if(collect&&this.pending.length<8){this.current=this.webgl2?g.createQuery():e.createQueryEXT();if(this.webgl2)g.beginQuery(e.TIME_ELAPSED_EXT,this.current);else e.beginQueryEXT(e.TIME_ELAPSED_EXT,this.current);}
 }
 end(){if(!this.current)return;if(this.webgl2)this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);else this.ext.endQueryEXT(this.ext.TIME_ELAPSED_EXT);this.pending.push(this.current);this.current=null;}
}
