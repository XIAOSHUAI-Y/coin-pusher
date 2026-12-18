import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_SETTINGS,SETTINGS_COOKIE,normalizeSettings,parseSettingsCookie,serializeSettingsCookie} from '../src/settings-schema.js';
import {SettingsStore,SETTINGS_KEY,bindSettingsLifecycle} from '../src/settings.js';
import {handleSettingsRequest,onRequest} from '../functions/api/settings.js';
const storage=()=>{const data=new Map();return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),clear:()=>data.clear()};};
const request=(method='GET',body,cookie='',url='https://game.test/api/settings',headers={})=>new Request(url,{method,headers:{cookie,...headers},...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('Cookie 规范化仅保留七个白名单字段，损坏及非法记录安全拒绝',()=>{
 const value=normalizeSettings({showFps:true,language:'en',extra:'ignored',soundEnabled:0});
 assert.deepEqual(Object.keys(value),Object.keys(DEFAULT_SETTINGS));assert.equal(value.soundEnabled,true);
 const cookie=serializeSettingsCookie(value,true);assert.deepEqual(parseSettingsCookie('other=1; '+cookie),value);
 assert.match(cookie,/Path=\/; Max-Age=31536000; HttpOnly; SameSite=Lax; Secure$/);
 for(const text of ['',SETTINGS_COOKIE+'=%','x=1',SETTINGS_COOKIE+'='+encodeURIComponent('null'),SETTINGS_COOKIE+'='+encodeURIComponent('[]'),SETTINGS_COOKIE+'='+encodeURIComponent('{"extra":true}')])assert.equal(parseSettingsCookie(text),null);
});

test('GET 区分空 Cookie 并对已有备份滚动续期，所有响应禁止缓存',async()=>{
 const empty=await onRequest({request:request()});assert.deepEqual(await empty.json(),{ok:true,hasCookie:false,settings:null});assert.equal(empty.headers.has('Set-Cookie'),false);
 const value=normalizeSettings({showFps:true}),response=await handleSettingsRequest(request('GET',undefined,serializeSettingsCookie(value)));
 assert.deepEqual(await response.json(),{ok:true,hasCookie:true,settings:value});assert.deepEqual(parseSettingsCookie(response.headers.get('Set-Cookie')),value);
 assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff');
});

test('POST 支持完整和增量设置，与备份合并，按协议设置 Secure',async()=>{
 const previous=serializeSettingsCookie({showFps:true,language:'en'});
 for(const body of [{changes:{soundEnabled:false,extra:123}},{soundEnabled:false}]){
  const response=await handleSettingsRequest(request('POST',body,previous));const value=(await response.json()).settings;
  assert.equal(value.showFps,true);assert.equal(value.language,'en');assert.equal(value.soundEnabled,false);assert.equal('extra' in value,false);
  assert.match(response.headers.get('Set-Cookie'),/; Secure$/);
 }
 const local=await handleSettingsRequest(request('POST',{},'','http://localhost/api/settings'));assert.doesNotMatch(local.headers.get('Set-Cookie'),/; Secure/);
 const forwarded=await handleSettingsRequest(request('POST',{},'','http://localhost/api/settings',{'x-forwarded-proto':'https'}));assert.match(forwarded.headers.get('Set-Cookie'),/; Secure$/);
});

test('接口拒绝超大字节体、无效 JSON、非法设置及未支持方法',async()=>{
 for(const [method,body,status]of[['POST','x'.repeat(2049),413],['POST',JSON.stringify({x:'币'.repeat(700)}),413],['POST','{',400],['POST','null',400],['POST','[]',400],['POST','{"changes":[]}',400],['DELETE',undefined,405]]){
  const response=await handleSettingsRequest(request(method,body));assert.equal(response.status,status);assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal(response.headers.get('Set-Cookie'),null);
 }
 const stream=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(1024));controller.enqueue(new Uint8Array(1025));controller.close();}});
 assert.equal((await handleSettingsRequest(new Request('http://localhost/api/settings',{method:'POST',body:stream,duplex:'half'}))).status,413);
});

test('ITP 清空客户端存储后启动与 pageshow 从 Cookie 自动恢复帧率',async()=>{
 const local=storage();let cookie='',calls=[];
 const fetcher=async(path,options={})=>{calls.push(options);const response=await handleSettingsRequest(request(options.method??'GET',options.body,cookie));cookie=response.headers.get('Set-Cookie')??cookie;return response;};
 const first=new SettingsStore(local,{fetch:fetcher});first.update({showFps:true,language:'en'});await first.cookieQueue;assert.ok(cookie);
 local.clear();const restored=new SettingsStore(local,{fetch:fetcher}),page=new EventTarget(),document=new EventTarget(),seen=[];document.hidden=false;
 bindSettingsLifecycle(restored,value=>seen.push({...value}),{page,document});await restored.cookieSync;
 assert.equal(restored.value.showFps,true);assert.equal(restored.value.language,'en');assert.equal(seen.at(-1).showFps,true);assert.equal(JSON.parse(local.getItem(SETTINGS_KEY)).showFps,true);
 local.clear();page.dispatchEvent(new Event('pageshow'));await restored.cookieSync;assert.equal(restored.value.showFps,true);
 local.clear();document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));await restored.cookieSync;assert.equal(restored.value.showFps,true);assert.equal(JSON.parse(local.getItem(SETTINGS_KEY)).showFps,true);
 assert.ok(calls.every(options=>options.credentials==='same-origin'&&options.cache==='no-store'));
});

test('升级前的本地设置首次进入即镜像，用户修改使用 keepalive 增量请求',async()=>{
 const local=storage();local.setItem(SETTINGS_KEY,JSON.stringify(normalizeSettings({showFps:true})));const calls=[];
 const store=new SettingsStore(local,{fetch:async(_,options)=>{calls.push(options);return {ok:true};}});
 await store.syncCookie();assert.equal(calls[0].method,'POST');assert.equal(JSON.parse(calls[0].body).changes.showFps,true);
 store.update({musicEnabled:false});await store.cookieQueue;assert.deepEqual(JSON.parse(calls[1].body),{changes:{musicEnabled:false}});assert.equal(calls[1].keepalive,true);
});

test('恢复请求期间的本页选择优先，GET 与 POST 按序避免 Cookie 响应竞态',async()=>{
 const local=storage(),calls=[];let finish;
 const store=new SettingsStore(local,{fetch:async(_,options={})=>{calls.push(options.method??'GET');if(!options.method)return new Promise(resolve=>finish=()=>resolve({ok:true,json:async()=>({ok:true,hasCookie:true,settings:normalizeSettings({showFps:true,language:'en'})})}));return {ok:true};}});
 const recovering=store.syncCookie();await settle();store.update({soundEnabled:false});await settle();assert.deepEqual(calls,['GET']);finish();await recovering;await store.cookieQueue;
 assert.equal(store.value.showFps,true);assert.equal(store.value.language,'en');assert.equal(store.value.soundEnabled,false);assert.ok(calls.slice(1).every(x=>x==='POST'));
});

test('默认调用与浏览器原生 fetch 兼容，不以 SettingsStore 作为 this 引发 Illegal invocation',async()=>{
 const local=storage();let calls=0;
 function strictBrowserFetch(path,options){
  if(this!==undefined&&this!==globalThis)throw new TypeError('Illegal invocation');
  calls++;return handleSettingsRequest(request(options?.method??'GET',options?.body));
 }
 const store=new SettingsStore(local,{fetch:strictBrowserFetch});
 store.update({showFps:true});await store.cookieQueue;
 assert.equal(calls,1);
});

test('离线、404、非法响应、无 fetch 均静默保留本地设置与保存结果',async()=>{
 for(const fetcher of [null,async()=>{throw Error('offline');},async()=>({ok:false}),async()=>({ok:true,json:async()=>({ok:true,hasCookie:true,settings:null})})]){
  const store=new SettingsStore(storage(),{fetch:fetcher});await store.syncCookie(()=>assert.fail('无备份不触发恢复'));assert.equal(store.update({showFps:true}),true);await store.cookieQueue;assert.equal(store.value.showFps,true);
 }
});
