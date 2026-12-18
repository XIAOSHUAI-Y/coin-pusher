import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,basename} from 'node:path';
import {buildGame,root} from '../tools/build.mjs';
import {SCENE_TEXTURES,MUSIC_ASSET,COIN_AUDIO_ASSET,PHYSICS_ASSET} from '../src/asset-paths.js';

test('生产资源按内容指纹缓存，HTML更新、旧地址及所有素材引用保持完整',async()=>{
 const {assets,aliases}=await buildGame({production:true}),dist=resolve(root,'dist');
 const html=await readFile(resolve(dist,'index.html'),'utf8');
 assert.match(await readFile(resolve(dist,'404.html'),'utf8'),/<a href="\/">/,'Pages对缺失资源返回404，旧页面可触发稳定入口回退');
 const css=await readFile(resolve(dist,assets['./style.css']),'utf8');
 const script=await readFile(resolve(dist,assets['./game.js']),'utf8');
 for(const logical of [...SCENE_TEXTURES,MUSIC_ASSET,COIN_AUDIO_ASSET,PHYSICS_ASSET,'./style.css','./game.js']){
  const target=assets[logical];assert.ok(target,logical);assert.ok((await stat(resolve(dist,target))).size>0);assert.equal(aliases[logical.slice(1)],target.slice(1));
  if(logical!=='./game.js')assert.ok(target.includes(createHash('sha256').update(await readFile(resolve(dist,target))).digest('hex').slice(0,12)),`${logical} 使用真实内容指纹`);
 }
 for(const [,reference]of html.matchAll(/(?:href|src)="(\.\/[^"#]+)"/g))assert.ok((await stat(resolve(dist,reference))).isFile(),reference);
 for(const [,reference]of css.matchAll(/url\(["']?(\.\/[^)'"\s]+)["']?\)/g))assert.ok((await stat(resolve(dist,'static',reference))).isFile(),reference);
 for(const logical of [...SCENE_TEXTURES,MUSIC_ASSET,COIN_AUDIO_ASSET,PHYSICS_ASSET])assert.ok(script.includes(assets[logical]),logical);
 const files=await readdir(resolve(dist,'static'));
 const sizes=await Promise.all(files.map(async file=>({file,bytes:(await stat(resolve(dist,'static',file))).size})));
 // 以本轮全质量产物留出少量余量；新增素材须带测量证据更新预算。
 assert.ok(sizes.reduce((sum,item)=>sum+item.bytes,0)<=13_500_000,'运行资源总量预算13.5MB');
 assert.ok(sizes.filter(item=>item.file.endsWith('.webp')).reduce((sum,item)=>sum+item.bytes,0)<=2_800_000,'贴图预算2.8MB');
 assert.ok(sizes.filter(item=>item.file.endsWith('.flac')).every(item=>item.bytes<=1_300_000),'无损音乐预算1.3MB');
 // 8 张场景贴图 + 6 枚大魔术师符号图标
 assert.equal(files.length,Object.keys(assets).length);assert.equal(files.filter(f=>f.endsWith('.webp')).length,14);
 assert.ok(!files.some(f=>/\.(wav|map|md)$/.test(f)));assert.equal(files.filter(f=>f.endsWith('.png')).length,2,'仅保留两张系统图标PNG');
 assert.equal(files.filter(f=>f.endsWith('.flac')).length,2);
 const attribution=await readFile(resolve(dist,'THIRD_PARTY_LICENSES.txt'),'utf8');
 assert.ok(attribution.includes('Little Robot Sound Factory')&&attribution.includes('syncopika')&&attribution.includes('https://creativecommons.org/licenses/by/3.0/'));
 assert.equal(aliases['/assets/midnight-railway.wav'],assets[MUSIC_ASSET].slice(1));
 const redirects=await readFile(resolve(dist,'_redirects'),'utf8');for(const [source,target]of Object.entries(aliases))assert.ok(redirects.includes(`${source} ${target} 302\n`));
 const headers=await readFile(resolve(dist,'_headers'),'utf8');assert.match(headers,/\/index\.html\n  Cache-Control: no-cache/);assert.match(headers,/\/static\/\*\n  Cache-Control: public, max-age=31536000, immutable/);
 assert.ok(!headers.split('/\n')[0].includes('max-age'),'全局头不会覆盖HTML的更新策略');
 assert.match(basename(assets['./game.js']),/^game-[\w-]+\.js$/);
 assert.equal(await readFile(resolve(dist,'game.js'),'utf8'),script,'根级稳定入口与指纹脚本内容一致，供不支持重定向的静态托管重试');
});
