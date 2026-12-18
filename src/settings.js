import {DEFAULT_SETTINGS as defaults,normalizeSettings,isSettingsRecord} from './settings-schema.js';
export const SETTINGS_KEY = 'coin-pusher.settings.v1';

function readSettings(storage) {
  const text=storage.getItem(SETTINGS_KEY);
  let value;
  try { value=JSON.parse(text); } catch { /* 损坏记录按首次进入处理。 */ }
  return {value:normalizeSettings(value),hasLocalRecord:isSettingsRecord(value)};
}

/** 首次进入使用默认值；前台恢复时读取失败则保留当前已知选择。 */
export function loadSettings(storage, fallback=defaults) {
  try {
    return readSettings(storage ?? globalThis.localStorage).value;
  } catch {
    return { ...fallback };
  }
}

/** 只合并本次修改，避免旧标签页把其他页面的新选择覆盖为旧值。 */
export function saveSettings(changes, storage) {
  try {
    const target=storage ?? globalThis.localStorage;
    const settings=normalizeSettings({...readSettings(target).value,...changes});
    target.setItem(SETTINGS_KEY,JSON.stringify(settings));
    return true;
  } catch {
    // 隐私模式或空间不足时，本次选择继续生效。
    return false;
  }
}

const defaultFetch=typeof globalThis.fetch==='function'?(...args)=>globalThis.fetch(...args):null;

/** 保存失败的字段留在当前页面，恢复前台或离开页面时重试；成功后读取最新合并结果。 */
export class SettingsStore {
  constructor(storage,{fetch:fetcher=defaultFetch}={}){
    this.storage=storage;this.value=loadSettings(storage);this.pending={};this.touched={};this.fetcher=fetcher;this.cookieQueue=Promise.resolve();this.hasLocalRecord=false;
    try{this.hasLocalRecord=readSettings(storage??globalThis.localStorage).hasLocalRecord;}catch{/* 本地存储不可读时仍可恢复服务器备份。 */}
  }
  refresh(){
    try{const record=readSettings(this.storage??globalThis.localStorage);this.hasLocalRecord=record.hasLocalRecord;this.value=normalizeSettings({...record.value,...this.pending});}
    catch{this.value=normalizeSettings({...this.value,...this.pending});}
    return this.value;
  }
  update(changes){
    this.touched={...this.touched,...changes};this.pending={...this.pending,...changes};this.refresh();
    const saved=this.flush();this.mirrorCookie(changes);return saved;
  }
  /** 请求顺序与用户修改顺序相同，避免较旧的 Cookie 响应覆盖新选择。 */
  mirrorCookie(changes){
    const fetcher=this.fetcher;
    if(!fetcher)return Promise.resolve();
    this.cookieQueue=this.cookieQueue.then(()=>fetcher('/api/settings',{method:'POST',credentials:'same-origin',cache:'no-store',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({changes})})).catch(()=>{});
    return this.cookieQueue;
  }
  syncCookie(onChange=()=>{}){
    const fetcher=this.fetcher;
    if(!fetcher)return Promise.resolve();
    if(this.cookieSync)return this.cookieSync;
    if(this.hasLocalRecord)return this.mirrorCookie(this.value);
    const recover=this.cookieQueue.then(async()=>{
      try{
        const response=await fetcher('/api/settings',{credentials:'same-origin',cache:'no-store'});
        if(!response.ok)return;
        const record=await response.json();
        if(record.ok!==true||record.hasCookie!==true||!isSettingsRecord(record.settings))return;
        // GET 等待期间的本页操作优先；失败字段仍沿原同步路径重试。
        const restored=normalizeSettings({...record.settings,...this.touched,...this.pending});
        this.pending={...restored,...this.pending};this.value=restored;
        const saved=this.flush();onChange(this.value,saved);
        if(Object.keys(this.touched).length)this.mirrorCookie(this.touched);
      }catch{/* 离线或未部署接口时继续使用本地设置。 */}
    });
    this.cookieQueue=recover.catch(()=>{});this.cookieSync=this.cookieQueue.finally(()=>{this.cookieSync=null;});
    return this.cookieSync;
  }
  flush(){
    if(!Object.keys(this.pending).length)return true;
    if(!saveSettings(this.pending,this.storage))return false;
    this.pending={};this.refresh();return true;
  }
}

/** 新页面共享站点设置；已有页面通过 storage 和前台生命周期接收最新选择。 */
export function bindSettingsLifecycle(store,onChange,{page=window,document=globalThis.document}={}){
  const refresh=()=>{const saved=store.flush();onChange(store.refresh(),saved);};
  const resume=()=>{refresh();if(!store.hasLocalRecord)store.syncCookie(onChange);};
  page.addEventListener('storage',event=>{if(event.key===SETTINGS_KEY||event.key===null)refresh();});
  page.addEventListener('pageshow',()=>{refresh();store.syncCookie(onChange);});
  page.addEventListener('focus',resume);
  page.addEventListener('pagehide',()=>store.flush());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)store.flush();else resume();});
  refresh();store.syncCookie(onChange);
}
