import test from 'node:test';
import assert from 'node:assert/strict';
import {RenderQuality,nextFrameDeadline} from '../src/render-quality.js';
const windowOf=(q,frame=16.7,physics=5)=>{let changed=false;for(let i=0;i<120;i++)changed=q.observe(frame,physics)||changed;return changed;};
test('屏幕像素密度改变后同步画布，超大屏遵守4K像素预算',()=>{
 const q=new RenderQuality();q.resize(427,240,1);assert.equal(q.ratio,1);q.resize(427,240,2);assert.equal(q.ratio,2);
 q.resize(1920,1080,2);assert.equal(q.ratio,2);q.resize(7680,4320,2);assert.ok(7680*4320*q.ratio*q.ratio<=3840*2160+1);
});
test('高密度手机普通画质按屏幕像素绘制，流畅模式保留独立预算',()=>{
 const q=new RenderQuality();q.resize(402,874,3);
 assert.equal(q.ratio,3);assert.equal(402*q.ratio,1206);assert.equal(874*q.ratio,2622);
 q.resize(874,402,3);assert.equal(q.ratio,3,'横屏同样保留原生清晰度');
 q.mode='smooth';q.key=null;q.resize(402,874,3);assert.equal(q.ratio,1.5);
});
test('持续绘制超时才降档，健康窗口缓慢恢复，短暂抖动保持清晰度',()=>{
 const q=new RenderQuality();q.mode='auto';q.resize(1920,1080,2);
 assert.equal(windowOf(q,33),false);assert.equal(q.ratio,2);
 windowOf(q);windowOf(q,33);assert.equal(q.ratio,2);
 assert.equal(windowOf(q,33),true);assert.equal(q.ratio,1.75);
 for(let i=0;i<4;i++)windowOf(q);assert.equal(q.ratio,1.75);windowOf(q);assert.equal(q.ratio,2);
 for(let i=0;i<20;i++)windowOf(q,33);assert.equal(q.ratio,1);
});
test('物理耗时与暂停不引发无效降档，重复resize保留当前档位',()=>{
 const q=new RenderQuality();q.mode='auto';q.resize(1280,720,2);for(let i=0;i<5;i++)windowOf(q,33,18);assert.equal(q.ratio,2);
 windowOf(q,33);q.observe(33,4,false);windowOf(q,33);assert.equal(q.ratio,2);
 windowOf(q,33);q.resize(1280,720,2);assert.equal(q.ratio,1.75);
});

test('绘制慢帧补算多步仍能识别绘制压力，单步CPU超时继续保留画质',()=>{
 const q=new RenderQuality();q.mode='auto';q.resize(402,714,3);
 for(let i=0;i<240;i++)q.observe(50,18,true,3);
 assert.equal(q.ratio,2.75,'每步6ms的补算允许连续慢窗口调整画质');
 const cpu=new RenderQuality();cpu.mode='auto';cpu.resize(402,714,3);
 for(let i=0;i<480;i++)cpu.observe(50,36,true,2);
 assert.equal(cpu.ratio,3,'每步18ms的CPU瓶颈保持原生像素');
});

test('120Hz回调仍按60Hz绘制，慢帧后的下次回调保持可用',()=>{
 let deadline=0,count=0;for(let i=0;i<120;i++){const now=i*1000/120;if(now<deadline-.75)continue;count++;deadline=nextFrameDeadline(deadline,now);}
 assert.equal(count,60);assert.equal(nextFrameDeadline(16.67,60),60);assert.ok(nextFrameDeadline(16.67,60)<68);
 const q=new RenderQuality();q.mode='auto';q.resize(3840,2160,1);for(let i=0;i<20;i++)windowOf(q,33);assert.equal(q.ratio,.5);
});


test('固定高清与固定流畅在持续慢帧及恢复期间保持所选清晰度',()=>{
 for(const [mode,expected]of[['high',3],['smooth',1.5]]){const q=new RenderQuality();q.mode=mode;q.resize(402,714,3);for(let i=0;i<20;i++)windowOf(q,40);assert.equal(q.ratio,expected);for(let i=0;i<20;i++)windowOf(q,16);assert.equal(q.ratio,expected);}
});

test('60Hz 的正负 3ms 回调抖动保持每帧绘制，90Hz 和 120Hz 仍限制为每秒 60 帧',async()=>{
 const {shouldRenderFrame}=await import('../src/render-quality.js');
 let deadline=0;
 for(let i=0;i<600;i++){const now=i*1000/60+[-3,0,3,1,-2][i%5];assert.equal(shouldRenderFrame(now,deadline),true,`第 ${i} 帧`);deadline=nextFrameDeadline(deadline,now);}
 for(const hz of [90,120]){let next=0,count=0;for(let i=0;i<hz*10;i++){const now=i*1000/hz;if(!shouldRenderFrame(now,next))continue;count++;next=nextFrameDeadline(next,now);}assert.equal(count,600);}
});
