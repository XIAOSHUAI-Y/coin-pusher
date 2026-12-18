import { build, transform } from 'esbuild';
import { existsSync } from 'node:fs';
import { mkdir, copyFile, writeFile, readFile, cp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {SCENE_TEXTURES,MUSIC_ASSET,COIN_AUDIO_ASSET,PHYSICS_ASSET} from '../src/asset-paths.js';

export const root = fileURLToPath(new URL('../', import.meta.url));

// 安卓 WebView 的 UA 包含 Version/4.0 和 Safari/，它不是 Safari。
export function fixPhysxBrowserCheck(source) {
  const original = 'navigator.userAgent?.includes("Safari/") && navigator.userAgent.match(/Version\\/(\\d+\\.?\\d*\\.?\\d*)/)';
  if (!source.includes(original)) throw new Error('PhysX 浏览器检查已变更，请重新核对兼容处理');
  return source.replace(original, 'navigator.userAgent?.includes("Safari/") && !navigator.userAgent.includes("Android") && navigator.userAgent.match(/Version\\/(\\d+\\.?\\d*\\.?\\d*)/)');
}
const physxBrowserCheck = {
  name: 'physx-browser-check',
  setup(build) {
    build.onLoad({ filter: /physx-js-webidl\.mjs$/ }, async ({ path: file }) => {
      const source = await readFile(file, 'utf8');
      return { contents: fixPhysxBrowserCheck(source), loader: 'js', resolveDir: path.dirname(file) };
    });
  },
};

export async function buildGame({ production = false } = {}) {
  // 每次重建清空产物，避免开发参考图和源码映射残留在公开发布包中。
  await rm(path.join(root, 'dist'), { recursive: true, force: true });
  await mkdir(path.join(root, 'dist'), { recursive: true });
  const assets={},aliases={};
  const emit=async(logical,bytes)=>{
    const extension=path.extname(logical),name=path.basename(logical,extension),hash=createHash('sha256').update(bytes).digest('hex').slice(0,12);
    const target=`./static/${name}.${hash}${extension}`;
    await writeFile(path.join(root,'dist',target),bytes);assets[logical]=target;aliases[logical.slice(1)]=target.slice(1);return target;
  };
  if(production){
    await mkdir(path.join(root,'dist/static'),{recursive:true});
    await emit(PHYSICS_ASSET,await readFile(path.join(root,'node_modules/physx-js-webidl/physx-js-webidl.wasm')));
    for(const file of [...SCENE_TEXTURES,MUSIC_ASSET,COIN_AUDIO_ASSET,'./icons/favicon-v3-64.png','./icons/apple-touch-icon-v2.png'])await emit(file,await readFile(path.join(root,file)));
    // 已打开的旧页面仍可能请求WAV；HTTP入口转向兼容的无损音乐字节。
    aliases['/assets/midnight-railway.wav']=assets[MUSIC_ASSET].slice(1);
  }else{
    await copyFile(path.join(root,'node_modules/physx-js-webidl/physx-js-webidl.wasm'),path.join(root,'dist/physx.wasm'));
    await cp(path.join(root,'assets'),path.join(root,'dist/assets'),{recursive:true});
    await cp(path.join(root,'icons'),path.join(root,'dist/icons'),{recursive:true});
  }
  // 公开仓库不含私有设计稿目录时跳过开发参考图复制，保持普通构建可用。
  if (!production && existsSync(path.join(root, 'design'))) {
    await cp(path.join(root,'design'),path.join(root,'dist/design'),{recursive:true});
    await copyFile(path.join(root,'design/references.html'),path.join(root,'dist/references.html'));
    await copyFile(path.join(root,'design/concept-central-jackpot-v6.png'),path.join(root,'dist/concept-central-jackpot-v6.png'));
  }
  const bundle=await build({
    absWorkingDir: root,
    entryPoints: ['src/main.js'],
    plugins: [physxBrowserCheck],
    ...(production?{outdir:'dist/static',entryNames:'game-[hash]'}:{outfile:'dist/game.js'}),
    metafile:true,
    define:production?{__ASSET_URLS__:JSON.stringify(Object.fromEntries(Object.entries(assets).filter(([key])=>!key.startsWith('./icons/'))))}:{},
    bundle: true,
    format: 'iife',
    target: ['chrome85','safari15'],
    minify: true,
    legalComments: 'eof',
    sourcemap: !production,
  });
  let html=await readFile(path.join(root,'index.html'),'utf8'),css=await readFile(path.join(root,'style.css'),'utf8');
  if(production){
    for(const [logical,target]of Object.entries(assets))css=css.replaceAll(logical,`./${path.basename(target)}`);
    css=(await transform(css,{loader:'css',minify:true,target:['chrome85','safari15']})).code;
    await emit('./style.css',css);
    const entry=Object.entries(bundle.metafile.outputs).find(([,value])=>value.entryPoint)?.[0];
    assets['./game.js']=`./static/${path.basename(entry)}`;aliases['/game.js']=assets['./game.js'].slice(1);
    // GitHub Pages 不支持 _redirects：在站点根放一份稳定入口，页面加载失败重试时可直接取到。
    await copyFile(path.join(root,'dist',assets['./game.js']),path.join(root,'dist/game.js'));
    for(const [logical,target]of Object.entries(assets))html=html.replaceAll(logical,target);
    await writeFile(path.join(root,'dist/_redirects'),Object.entries(aliases).map(([source,target])=>`${source} ${target} 302`).join('\n')+'\n');
  }else await writeFile(path.join(root,'dist/style.css'),css);
  await writeFile(path.join(root,'dist/index.html'),html);
  const licenses = await Promise.all(['three', 'cannon-es', 'esbuild', '@dimforge/rapier3d-compat'].map(async name => {
    const text = await readFile(path.join(root, 'node_modules', name, name === 'esbuild' ? 'LICENSE.md' : 'LICENSE'), 'utf8');
    return `=== ${name} ===\n${text}`;
  }));
  await writeFile(path.join(root, 'dist', 'THIRD_PARTY_LICENSES.txt'), [...licenses,await readFile(path.join(root,'licenses/physx-js-webidl.txt'),'utf8'),await readFile(path.join(root,'licenses/physx.txt'),'utf8'),await readFile(path.join(root,'licenses/coin-audio.txt'),'utf8')].join('\n\n'));
  if (production) {
    // Pages缺少顶层404时会把缺失脚本返回成首页；明确404才能触发旧页面的资源回退。
    await writeFile(path.join(root,'dist/404.html'),'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>返回游戏 / Back to game</title><main><h1>页面暂时无法打开</h1><p>Page unavailable.</p><a href="/">返回游戏 / Back to game</a></main></html>');
    // HTML持续校验；只有文件名包含内容指纹的资源长缓存，更新时通过新地址失效。
    await writeFile(path.join(root,'dist/_headers'),'/*\n  X-Content-Type-Options: nosniff\n/\n  Cache-Control: no-cache\n/index.html\n  Cache-Control: no-cache\n/static/*\n  Cache-Control: public, max-age=31536000, immutable\n');
  }
  return {assets,aliases};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildGame({ production: process.argv.includes('--production') });
  console.log('浏览器产物已生成：dist/');
}
