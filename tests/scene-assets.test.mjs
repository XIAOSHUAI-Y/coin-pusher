import test from 'node:test';
import assert from 'node:assert/strict';
import {SceneAssets,SCENE_TEXTURES} from '../src/scene-assets.js';
function fixture(){const requests=new Map();const loader={load(url,success,progress,error){assert.ok(!requests.has(url),'资源只请求一次');requests.set(url,{success,error});}};return{requests,assets:new SceneAssets(()=>{},loader)};}
test('并行预取复用请求，首帧门槛包含全部纹理及最终材质应用',async()=>{
 const {assets,requests}=fixture();assets.preload();assert.equal(requests.size,SCENE_TEXTURES.length);
 const applied=[];for(const url of SCENE_TEXTURES)assets.load(url,map=>applied.push(map));
 let ready=false;const done=assets.ready().then(()=>ready=true);
 for(const url of SCENE_TEXTURES.slice(1))requests.get(url).success(url);
 await Promise.resolve();assert.equal(ready,false);
 requests.get(SCENE_TEXTURES[0]).success(SCENE_TEXTURES[0]);await done;
 assert.equal(applied.length,SCENE_TEXTURES.length);assert.equal(assets.loaded,SCENE_TEXTURES.length);
});

test('指纹资源过期时只回退一次稳定入口，共用请求与完成进度',async()=>{
 globalThis.__ASSET_URLS__={'./assets/test.webp':'./static/test.123.webp'};
 try{
  const {assets,requests}=fixture();const first=assets.get('./assets/test.webp');assert.equal(assets.get('./assets/test.webp'),first);
  requests.get('./static/test.123.webp').error();assert.equal(requests.size,2);requests.get('./assets/test.webp').success('texture');
  assert.equal(await first,'texture');assert.equal(assets.loaded,1);
 }finally{delete globalThis.__ASSET_URLS__;}
});
test('下载失败与素材处理失败进入启动错误状态',async()=>{
 const a=fixture();a.assets.load('bad',()=>{});const failed=assert.rejects(a.assets.ready(),/素材加载失败/);a.requests.get('bad').error();await failed;
 const b=fixture();b.assets.load('decode',()=>{throw new Error('材质处理失败');});const invalid=assert.rejects(b.assets.ready(),/材质处理失败/);b.requests.get('decode').success({});await invalid;
});
