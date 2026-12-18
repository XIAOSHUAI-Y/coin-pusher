import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSettings, saveSettings, SETTINGS_KEY, SettingsStore, bindSettingsLifecycle } from '../src/settings.js';

test('首次进入使用默认开关；重新加载分别恢复音乐和音效选择', () => {
  const data = new Map();
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  assert.deepEqual(loadSettings(storage), { musicEnabled: true, soundEnabled: true, qualityMode:'high', performanceNeverRemind:false, language:'zh', showFps:false, showCoinCount:false });
  for (const musicEnabled of [false, true]) for (const soundEnabled of [false, true]) {
    assert.equal(saveSettings({ musicEnabled, soundEnabled, paused: true }, storage), true);
    assert.deepEqual(loadSettings(storage), { musicEnabled, soundEnabled, qualityMode:'high', performanceNeverRemind:false, language:'zh', showFps:false, showCoinCount:false });
    assert.deepEqual(JSON.parse(data.get(SETTINGS_KEY)), { musicEnabled, soundEnabled, qualityMode:'high', performanceNeverRemind:false, language:'zh', showFps:false, showCoinCount:false });
  }
});

test('损坏或不完整的存储逐字段回退，存储不可用时游戏仍能启动', () => {
  const read = value => loadSettings({ getItem: () => value });
  for (const value of ['broken', 'null', '[]', '42']) {
    assert.deepEqual(read(value), { musicEnabled: true, soundEnabled: true, qualityMode:'high', performanceNeverRemind:false, language:'zh', showFps:false, showCoinCount:false });
  }
  assert.deepEqual(read('{"musicEnabled":false,"soundEnabled":"false"}'), { musicEnabled: false, soundEnabled: true, qualityMode:'high', performanceNeverRemind:false, language:'zh', showFps:false, showCoinCount:false });
  const denied = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('quota'); } };
  assert.deepEqual(loadSettings(denied), { musicEnabled: true, soundEnabled: true, qualityMode:'high', performanceNeverRemind:false, language:'zh', showFps:false, showCoinCount:false });
  assert.equal(saveSettings({ musicEnabled: false, soundEnabled: false }, denied), false);
});

test('流畅模式和明确勾选的不再提醒随偏好持久化，音乐切换保留性能选择',()=>{
 let saved;const storage={getItem:()=>saved,setItem:(_,v)=>saved=v};
 saveSettings({musicEnabled:false,soundEnabled:true,qualityMode:'smooth',performanceNeverRemind:true},storage);
 const next=loadSettings(storage);assert.equal(next.qualityMode,'smooth');assert.equal(next.performanceNeverRemind,true);
 saveSettings({...next,musicEnabled:true},storage);assert.equal(loadSettings(storage).qualityMode,'smooth');
});

test("旧版关闭提醒记录不视为用户勾选不再提醒",()=>{
 const old=JSON.stringify({musicEnabled:false,soundEnabled:true,qualityMode:'high',performancePromptDismissed:true});
 const settings=loadSettings({getItem:()=>old});
 assert.equal(settings.performanceNeverRemind,false);assert.equal(settings.musicEnabled,false);
});


test('帧率和金币显示独立保存；旧值和非法类型保持关闭',()=>{
 let saved;const storage={getItem:()=>saved,setItem:(_,v)=>saved=v};
 saveSettings({showFps:true,showCoinCount:false,musicEnabled:true,soundEnabled:true},storage);
 let s=loadSettings(storage);assert.equal(s.showFps,true);assert.equal(s.showCoinCount,false);
 saveSettings({...s,showCoinCount:true,musicEnabled:false},storage);s=loadSettings(storage);
 assert.equal(s.showFps,true);assert.equal(s.showCoinCount,true);assert.equal(s.musicEnabled,false);
 saved=JSON.stringify({showFps:'true',showCoinCount:1});s=loadSettings(storage);assert.equal(s.showFps,false);assert.equal(s.showCoinCount,false);
});


test('画质模式显式保存，旧流畅选择迁移，旧自动降档默认转为高清',()=>{
 const read=value=>loadSettings({getItem:()=>JSON.stringify(value)});
 assert.equal(read({performanceMode:false}).qualityMode,'high');assert.equal(read({performanceMode:true}).qualityMode,'smooth');
 for(const qualityMode of['high','auto','smooth']){let saved;const storage={getItem:()=>saved,setItem:(_,v)=>saved=v};saveSettings({qualityMode},storage);assert.equal(loadSettings(storage).qualityMode,qualityMode);assert.equal('performanceMode'in JSON.parse(saved),false);}
 for(const qualityMode of['unknown',true,1])assert.equal(read({qualityMode,performanceMode:true}).qualityMode,'high');
});

test('页面只保存本次修改的字段，保留其他页面已保存的帧率和画质选择',()=>{
 const data=new Map(),storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
 saveSettings({showFps:true,qualityMode:'smooth',language:'en'},storage);
 saveSettings({musicEnabled:false},storage);
 assert.deepEqual(loadSettings(storage),{musicEnabled:false,soundEnabled:true,qualityMode:'smooth',performanceNeverRemind:false,language:'en',showFps:true,showCoinCount:false});
});

test('读取存储暂时失败时保留页面当前选择，并阻止用默认配置覆盖已有记录',()=>{
 const previous={...loadSettings(),showFps:true,qualityMode:'smooth'};let writes=0;
 const storage={getItem(){throw new Error('unavailable');},setItem(){writes++;}};
 assert.deepEqual(loadSettings(storage,previous),previous);
 assert.equal(saveSettings({musicEnabled:false},storage),false);
 assert.equal(writes,0);
});

function settingsStorage(){
 const values=new Map();
 return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
}
function storageEvent(key){const event=new Event('storage');Object.defineProperty(event,'key',{value:key});return event;}

test('新页面恢复帧率显示，旧页面修改声音时继续保留最新帧率选择',()=>{
 const storage=settingsStorage(),first=new SettingsStore(storage),second=new SettingsStore(storage);
 assert.equal(first.update({showFps:true}),true);
 assert.equal(new SettingsStore(storage).value.showFps,true);
 assert.equal(second.value.showFps,false,'模拟已打开但仍持有初始值的旧页面');
 assert.equal(second.update({musicEnabled:false}),true);
 assert.equal(second.value.showFps,true);
 assert.equal(new SettingsStore(storage).value.showFps,true);
});

test('暂时无法写入时保留待保存选择，切后台重试后新页面恢复且保留其他页面修改',()=>{
 const storage=settingsStorage(),write=storage.setItem;let blocked=true;
 storage.setItem=(...args)=>{if(blocked)throw new Error('quota');write(...args);};
 const store=new SettingsStore(storage),page=new EventTarget(),document=new EventTarget();document.hidden=false;
 bindSettingsLifecycle(store,()=>{},{page,document});
 assert.equal(store.update({showFps:true}),false);
 assert.equal(store.value.showFps,true);assert.equal(loadSettings(storage).showFps,false);
 blocked=false;saveSettings({qualityMode:'smooth'},storage);
 document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));
 const fresh=new SettingsStore(storage);
 assert.equal(fresh.value.showFps,true);assert.equal(fresh.value.qualityMode,'smooth');
 assert.deepEqual(store.pending,{});
});

test('已有页面接收设置变更，前台与缓存页面恢复时刷新，读取暂时失败保留现值',()=>{
 const storage=settingsStorage(),store=new SettingsStore(storage),page=new EventTarget(),document=new EventTarget(),seen=[];
 bindSettingsLifecycle(store,(value,saved)=>seen.push({...value,saved}),{page,document});
 saveSettings({showFps:true},storage);
 page.dispatchEvent(storageEvent('coin-pusher.session.v1:/random'));
 assert.equal(seen.length,1,'对局存档事件不触发偏好刷新');
 page.dispatchEvent(storageEvent(SETTINGS_KEY));assert.equal(seen.at(-1).showFps,true);
 saveSettings({showCoinCount:true},storage);page.dispatchEvent(new Event('pageshow'));
 assert.equal(seen.at(-1).showCoinCount,true);
 saveSettings({language:'en'},storage);page.dispatchEvent(new Event('focus'));
 assert.equal(seen.at(-1).language,'en');
 const read=storage.getItem;storage.getItem=()=>{throw new Error('temporarily unavailable');};
 document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));
 assert.equal(seen.at(-1).showFps,true);assert.equal(seen.at(-1).language,'en');
 storage.getItem=read;
});

test('持续禁止写入时前台恢复报告保存失败，权限恢复后离开页面可完成重试',()=>{
 const storage=settingsStorage(),write=storage.setItem,page=new EventTarget(),document=new EventTarget(),seen=[];
 storage.setItem=()=>{throw new Error('blocked');};
 const store=new SettingsStore(storage);
 bindSettingsLifecycle(store,(value,saved)=>seen.push({value,saved}),{page,document});
 assert.equal(store.update({showFps:true}),false);
 page.dispatchEvent(new Event('focus'));
 assert.equal(seen.at(-1).saved,false);assert.equal(seen.at(-1).value.showFps,true);
 storage.setItem=write;page.dispatchEvent(new Event('pagehide'));
 assert.equal(new SettingsStore(storage).value.showFps,true);
});
