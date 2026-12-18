import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

test('启动前提示不兼容浏览器，兼容浏览器加载游戏', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const script = html.match(/<script id="startup-check">([\s\S]*?)<\/script>/)[1];
  function start(userAgent, wasm = {}) {
    const elements = Object.fromEntries(['loading', 'game', 'error', 'error-message'].map(id => [id, { hidden: id === 'error', setAttribute() {} }]));
    let loaded = false;
    runInNewContext(script, { navigator: { userAgent }, WebAssembly: wasm, window: { addEventListener() {} }, document: {
      getElementById: id => elements[id], createElement: () => ({}), body: { appendChild() { loaded = true; } },
    } });
    return { elements, loaded };
  }
  const android = version => `Mozilla/5.0 (Linux; Android 13) Version/4.0 Chrome/${version}.0 Mobile Safari/537.36`;
  for (const ua of [android(73), 'Mozilla/5.0 (iPhone) Version/14.0 Mobile Safari/604.1', 'Mozilla/5.0 Firefox/78.0']) {
    const result = start(ua);
    assert.equal(result.loaded, false);
    assert.equal(result.elements.error.hidden, false);
    assert.match(result.elements['error-message'].textContent, /更新浏览器/);
  }
  for (const ua of [android(119), 'Mozilla/5.0 (iPhone) Version/17.0 Mobile Safari/604.1', 'Mozilla/5.0 Firefox/120.0']) assert.equal(start(ua).loaded, true);
  assert.equal(start(android(119), null).elements.error.hidden, false);
  assert.equal(start(android(119), false).elements.error.hidden, false);
});

test('过期生产脚本通过新节点加载当前入口，连续失败显示错误',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const script=html.match(/<script id="startup-check">([\s\S]*?)<\/script>/)[1].replaceAll('./game.js','./static/game-OLD123.js');
 const elements=Object.fromEntries(['loading','game','error','error-message'].map(id=>[id,{hidden:id==='error',setAttribute(){}}]));
 const nodes=[];
 runInNewContext(script,{navigator:{userAgent:'Chrome/119.0'},WebAssembly:{},window:{addEventListener(){}},document:{getElementById:id=>elements[id],createElement:()=>({}),body:{appendChild:node=>nodes.push(node)}}});
 nodes[0].onerror();assert.equal(nodes.length,2);assert.notEqual(nodes[0],nodes[1]);assert.equal(nodes[1].src,'game.js');assert.equal(elements.error.hidden,true);
 nodes[1].onerror();assert.equal(nodes.length,2);assert.equal(elements.error.hidden,false);
});

test('已保存 English 时，旧浏览器提示和脚本下载失败均使用英文',async()=>{
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  const script=html.match(/<script id="startup-check">([\s\S]*?)<\/script>/)[1];
  function start(userAgent){
    const elements=Object.fromEntries(['loading','game','error','error-message'].map(id=>[id,{hidden:id==='error',setAttribute(){}}]));
    let loader;
    const document={documentElement:{lang:'zh-CN'},querySelectorAll:()=>[],getElementById:id=>elements[id],
      createElement:()=>loader={},body:{appendChild(){}}};
    runInNewContext(script,{navigator:{userAgent},WebAssembly:{},localStorage:{getItem:()=>JSON.stringify({language:'en'})},window:{addEventListener(){}},document});
    return {elements,document,loader};
  }
  const old=start('Mozilla/5.0 Chrome/73.0');assert.equal(old.document.documentElement.lang,'en');
  assert.match(old.elements['error-message'].textContent,/Update/);assert.equal(old.loader,undefined);
  const current=start('Mozilla/5.0 Chrome/119.0');current.loader.onerror();
  assert.match(current.elements['error-message'].textContent,/Check your connection/);
});
