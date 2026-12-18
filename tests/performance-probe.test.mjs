import test from 'node:test';
import assert from 'node:assert/strict';
import {PerformanceProbe} from '../src/performance-probe.js';
import {RenderQuality} from '../src/render-quality.js';
const feed=(p,n,ms)=>Array.from({length:n},()=>p.observe(ms)).some(Boolean);
test('运行帧采样无加载跑分，持续卡顿提示一次，健康和短暂卡顿不提示',()=>{
 const p=new PerformanceProbe();assert.equal(feed(p,60,34),false);assert.equal(feed(p,120,34),true);assert.equal(feed(p,120,34),false);
 const healthy=new PerformanceProbe();assert.equal(feed(healthy,900,16.7),false);assert.equal(healthy.done,false);assert.equal(feed(healthy,180,34),true);
 const transient=new PerformanceProbe();feed(transient,150,16.7);assert.equal(feed(transient,60,34),false);assert.equal(feed(transient,600,16.7),false);
});
test('切后台和暂停断开采样窗口，单个长任务不代表低性能设备',()=>{
 const p=new PerformanceProbe();feed(p,120,34);p.interrupt();assert.equal(feed(p,60,34),false);p.observe(1000);assert.equal(feed(p,60,34),false);
});
test('流畅模式保留高密度小屏细节，限制像素预算，可恢复原画质',()=>{
 const q=new RenderQuality();q.mode='smooth';q.resize(1280,720,2);assert.equal(q.ratio,1.5);
 q.resize(1920,1080,2);assert.equal(q.ratio,1);q.mode='high';q.key=null;q.resize(1920,1080,2);assert.equal(q.ratio,2);
});
