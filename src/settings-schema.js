/** 浏览器与同源接口共享的设置契约；Cookie 只保存这七个偏好字段。 */
export const SETTINGS_COOKIE='coin_pusher_settings_v1';
export const DEFAULT_SETTINGS=Object.freeze({musicEnabled:true,soundEnabled:true,qualityMode:'high',performanceNeverRemind:false,language:'zh',showFps:false,showCoinCount:false});
export function normalizeSettings(value){
  const quality=value?.qualityMode??(value?.performanceMode===true?'smooth':'high');
  return {
    musicEnabled:typeof value?.musicEnabled==='boolean'?value.musicEnabled:true,
    soundEnabled:typeof value?.soundEnabled==='boolean'?value.soundEnabled:true,
    qualityMode:['high','auto','smooth'].includes(quality)?quality:'high',
    performanceNeverRemind:value?.performanceNeverRemind===true,
    language:value?.language==='en'?'en':'zh',showFps:value?.showFps===true,showCoinCount:value?.showCoinCount===true,
  };
}
export function isSettingsRecord(value){
  return value!==null&&typeof value==='object'&&!Array.isArray(value)&&(typeof value.performanceMode==='boolean'||Object.keys(DEFAULT_SETTINGS).some(key=>
    key==='qualityMode'?['high','auto','smooth'].includes(value[key]):key==='language'?['zh','en'].includes(value[key]):typeof value[key]==='boolean'));
}
export function parseSettingsCookie(header=''){
  const entry=header.split(';').map(part=>part.trim()).find(part=>part.startsWith(SETTINGS_COOKIE+'='));
  if(!entry)return null;
  try{const value=JSON.parse(decodeURIComponent(entry.slice(SETTINGS_COOKIE.length+1)));return isSettingsRecord(value)?normalizeSettings(value):null;}catch{return null;}
}
export function serializeSettingsCookie(settings,secure=false){
  return `${SETTINGS_COOKIE}=${encodeURIComponent(JSON.stringify(normalizeSettings(settings)))}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure?'; Secure':''}`;
}
