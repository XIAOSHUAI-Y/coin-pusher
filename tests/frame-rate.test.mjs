import test from 'node:test';
import assert from 'node:assert/strict';
import {FrameRate} from '../src/frame-rate.js';

test('真实绘制计数覆盖60Hz、30Hz及长帧，不把固定物理步当作帧率',()=>{
 const f=new FrameRate();f.frame(0);for(let i=1;i<=60;i++)f.frame(i*1000/60);assert.ok(Math.abs(f.value-60)<1e-8);
 for(let i=1;i<=30;i++)f.frame(1000+i*1000/30);assert.ok(Math.abs(f.value-30)<1e-8);
 f.frame(3000);assert.equal(f.value,1);
});
test('暂停、切换开关和时钟回退后重新建立采样窗口',()=>{
 const f=new FrameRate();f.frame(0);f.frame(1000);assert.equal(f.value,1);f.reset();assert.equal(f.value,null);
 f.frame(50000);f.frame(50100);assert.equal(f.value,null);f.frame(49000);assert.equal(f.value,null);
 f.frame(NaN);assert.equal(f.value,null);
});
