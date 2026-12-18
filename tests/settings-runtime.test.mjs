import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createContext,runInContext} from 'node:vm';
import {SettingsStore} from '../src/settings.js';

// 直接执行实际菜单处理函数，以轻量依赖替身核对写盘和保存失败提示，保持测试独立于浏览器。
const main=await readFile(new URL('../src/main.js',import.meta.url),'utf8');
const controls=main.slice(main.indexOf('function syncAudioSwitches()'),main.indexOf('/** 暂停和版本页'));
function pageRuntime(storage){
 const settingsStore=new SettingsStore(storage),value=settingsStore.value,toasts=[],elements=new Map();
 let language=value.language;
 const context=createContext({
  settingsStore,toasts,elements,musicEnabled:value.musicEnabled,sound:value.soundEnabled,qualityMode:value.qualityMode,
  performanceNeverRemind:value.performanceNeverRemind,showFps:value.showFps,showCoinCount:value.showCoinCount,
  getLanguage:()=>language,setLanguage:value=>{language=value;},t:value=>value,
  frameRate:{reset(){}},game:{paused:true},audio:null,backgroundMusic:null,machineAudio:null,pendingAudioCue:null,
  menuMode:null,inputMode:'touch',performanceSuggested:false,document:{activeElement:{id:''}},menuControls:()=>[],
  localizeDocument(){},updateInputHints(){},updateAudioIndicators(){},updateUI(){},updateRuntimeStats(){},
  requestFrame(){},unlockAudio(){},openMenu(){},focusMenu(){},syncFullscreen(){},
  view:{setQualityMode(){},refreshLanguage(){}},rewardNotice:{message:''},
  $:id=>{if(!elements.has(id))elements.set(id,{hidden:true,textContent:'',focus(){}});return elements.get(id);},toast:message=>toasts.push(message),
 });
 runInContext(controls,context);
 return context;
}

test('实际菜单只保存被修改项，新页面恢复帧率显示，旧页面切音乐不会关闭帧率',()=>{
 const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
 const first=pageRuntime(storage),old=pageRuntime(storage);
 runInContext('toggleFps()',first);
 assert.equal(first.showFps,true);assert.equal(pageRuntime(storage).showFps,true);
 runInContext('toggleMusic()',old);
 const fresh=pageRuntime(storage);
 assert.equal(fresh.showFps,true);assert.equal(fresh.musicEnabled,false);
 assert.equal(old.showFps,true,'修改时同时应用其他页面已保存的选择');
});

test('实际菜单在写入失败时仍显示本页选择，并明确提示保存失败',()=>{
 const storage={getItem:()=>null,setItem(){throw new Error('blocked');}},page=pageRuntime(storage);
 runInContext('toggleFps()',page);
 assert.equal(page.showFps,true);assert.deepEqual(page.toasts,['设置暂时无法保存，当前页面仍有效，请稍后重试。']);
 assert.equal(page.settingsStore.pending.showFps,true);
});

test('设置面板内可见保存失败提示，恢复写入后面板状态随之清除',()=>{
 let blocked=true,saved;
 const storage={getItem:()=>saved,setItem(_,value){if(blocked)throw new Error('blocked');saved=value;}},page=pageRuntime(storage);
 page.menuMode='advanced';runInContext('toggleFps()',page);
 const status=page.elements.get('settings-save-status');
 assert.equal(status.hidden,false);assert.match(status.textContent,/设置暂时无法保存/);assert.deepEqual(page.toasts,[]);
 blocked=false;runInContext('applySettings(settingsStore.refresh(),settingsStore.flush())',page);
 assert.equal(status.hidden,true);assert.equal(new SettingsStore(storage).value.showFps,true);
});

test('设置恢复时没有焦点元素也安全，显示开关每次只重建一次菜单',()=>{
 const data=new Map(),page=pageRuntime({getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)});let menus=0;
 page.openMenu=()=>menus++;page.menuMode='advanced';page.document.activeElement=null;
 runInContext('toggleFps()',page);assert.equal(menus,1);runInContext('toggleCoinCount()',page);assert.equal(menus,2);
});
