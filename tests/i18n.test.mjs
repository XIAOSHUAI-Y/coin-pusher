import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {t,setLanguage,getLanguage,normalizeLanguage} from '../src/i18n.js';
import {loadSettings,saveSettings} from '../src/settings.js';
import {RewardNotice} from '../src/feedback.js';
import {drawMagicScreen, winningCells} from '../src/magic-art.js';

test('默认中文，语言可持久化，声音和画面设置保留选择',()=>{
  let saved;const storage={getItem:()=>saved,setItem:(_,value)=>saved=value};
  assert.equal(loadSettings(storage).language,'zh');
  saveSettings({musicEnabled:false,soundEnabled:true,qualityMode:'smooth',language:'en'},storage);
  const settings=loadSettings(storage);assert.equal(settings.language,'en');assert.equal(settings.qualityMode,'smooth');
  saveSettings({...settings,soundEnabled:false},storage);assert.equal(loadSettings(storage).language,'en');
  for(const value of[undefined,null,'fr','en-US',{},true])assert.equal(normalizeLanguage(value),'zh');
});

test('切换语言即时更新在途奖励提示，保持开奖事件、优先级和剩余时间',()=>{
  const notice=new RewardNotice(),result={all:false,jp:[],mini:null,lines:[{type:'row',index:0,symbol:'coin',multiplier:1,points:8}],points:8,jpPoints:0,allPoints:0,payout:8,poolsWon:[],at:10};
  notice.push({type:'prize',prize:result},10);
  try{
    assert.equal(getLanguage(),'zh');assert.equal(notice.message,'连线奖 · 8 分');
    setLanguage('en');assert.equal(notice.message,'Line win · 8 points');assert.equal(notice.until,11.6);assert.equal(notice.priority,2);
    assert.equal(t('已开奖 {drawn}/{accepted} · 待开 {pending} 次',{drawn:1,accepted:4,pending:3}),'Drawn 1/4 · Pending 3');
    notice.push({type:'jackpot'},12);assert.equal(notice.message,'Jackpot station · Train unloading soon');
    setLanguage('zh');assert.equal(notice.message,'到达大奖站 · 专列即将卸货');
  }finally{setLanguage('zh');}
});

test('九宫格屏幕画布复用现有素材，奖池、基础分与结果提示入画',()=>{
  const calls=[],gradient={addColorStop(){}};
  const ctx=new Proxy({},{get:(target,key)=>{
    if(key==='createLinearGradient'||key==='createRadialGradient')return()=>gradient;
    if(key==='measureText')return v=>({width:String(v).length*10});
    return(...args)=>calls.push([key,args]);
  }});
  const image={width:64,height:64},images={coin:image,chest:image,token:image,wheel:image,wing:image};
  const grid=['coin','coin','coin','chest','token','wheel','wing','coin','token'];
  const screen={grid,bases:{coin:3,chest:8,token:5,wheel:10,wing:4},pools:{jp1:500,jp2:1000,jp3:2000,all:3000},
    result:{all:false,jp:[],mini:null,lines:[{type:'row',index:0,symbol:'coin',multiplier:1,points:3}],points:3,jpPoints:0,allPoints:0,payout:3,poolsWon:[],at:1},bonus:null,inserted:0};
  drawMagicScreen({width:1024,height:768,getContext:()=>ctx},{screen,job:null,time:0,images});
  // 九格全部为带图符号 + 底栏五个基础分图标
  assert.equal(calls.filter(([key])=>key==='drawImage').length,14);
  const texts=calls.filter(([key])=>key==='fillText').map(([,args])=>args[0]);
  for(const text of['JP1','500','JP2','1000','JP3','2000','全盘奖','3000','连线奖 · 3 分'])assert.ok(texts.includes(text),text);
  // 中奖格高亮与基础分只走画布状态，不需要额外素材。
  assert.deepEqual([...winningCells(screen.result,grid)].sort(),[0,1,2]);
});

test('全部版本包含双语说明和更新时间，新增版本必须精确到时间',async()=>{
  const releases=JSON.parse(await readFile(new URL('../src/release-notes.json',import.meta.url),'utf8'));
  const dateOnlyHistory=new Set(['0.5.9','0.5.10','0.5.11','0.5.12']);
  for(const release of releases){
    assert.ok(release.titleEn);assert.equal(release.changesEn.length,release.changes.length);
    assert.ok(!/\p{Script=Han}/u.test(release.titleEn+' '+release.changesEn.join(' ')));
    assert.match(release.updatedAt,dateOnlyHistory.has(release.version)?/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}\+08:00)?$/:/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/,release.version);
    assert.ok(Number.isFinite(Date.parse(release.updatedAt)),release.version);
    const date=release.updatedAt.slice(0,10);
    assert.equal(new Date(date+'T00:00:00Z').toISOString().slice(0,10),date,release.version);
  }
});

test('启动前 HTML 文案与游戏内字典保持一致',async()=>{
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  try{
    setLanguage('en');
    for(const match of html.matchAll(/<[^>]*\bdata-i18n="([^"]+)"[^>]*\bdata-en="([^"]*)"[^>]*>/g))assert.equal(t(match[1]),match[2]);
    for(const match of html.matchAll(/<[^>]*\bdata-i18n-aria="([^"]+)"[^>]*\bdata-en-aria="([^"]*)"[^>]*>/g))assert.equal(t(match[1]),match[2]);
  }finally{setLanguage('zh');}
});
