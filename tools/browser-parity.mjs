// 真实 Chrome 的固定输入/画面对照；基线项目路径由调用方明确提供。
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {mkdir,cp,readFile,writeFile} from 'node:fs/promises';
import {build} from 'esbuild';

const root=fileURLToPath(new URL('../',import.meta.url));
if(!process.argv[2])throw Error('用法：node tools/browser-parity.mjs /基线项目目录');
const reference=path.resolve(process.argv[2]),output=path.join(root,'.agent/local/performance/browser');
const require=createRequire(import.meta.url);
// 验收环境提供 Playwright；正式运行包和依赖保持原样。
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
for(const [name,source] of [['baseline',reference],['candidate',root]]){
  const destination=path.join(output,name);await mkdir(destination,{recursive:true});
  await cp(path.join(source,'assets'),path.join(destination,'assets'),{recursive:true});
  await cp(path.join(source,'style.css'),path.join(destination,'style.css'));
  const html=await readFile(path.join(source,'index.html'),'utf8');
  await writeFile(path.join(destination,'index.html'),html.replace(/<script[^>]*src="[^\"]*game.js"[^>]*><\/script>/,'<script type="module" src="harness.js"></script>'));
  const entry=`import * as THREE from 'three';
    import {Game,initPhysics} from ${JSON.stringify(path.join(source,'src/game.js'))};
    import {View} from ${JSON.stringify(path.join(source,'src/view.js'))};
    await initPhysics();const game=new Game({layoutSeed:42});
    const loaded=new Promise(resolve=>{THREE.DefaultLoadingManager.onLoad=resolve});
    const view=new View(document.getElementById('scene'),game);
    await loaded;await document.fonts.ready;
    document.getElementById('loading').hidden=true;
    document.getElementById('game').setAttribute('aria-busy','false');
    window.harness={game,view};view.render();`;
  await build({stdin:{contents:entry,resolveDir:root},alias:{three:path.join(root,'node_modules/three')},outfile:path.join(destination,'harness.js'),bundle:true,format:'esm',target:'chrome120'});
}
const server=http.createServer(async(req,res)=>{
  try{
    const file=path.resolve(output,'.'+new URL(req.url,'http://localhost').pathname);
    if(!file.startsWith(output+path.sep))throw Error('无效路径');
    const bytes=await readFile(file);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp'})[path.extname(file)]||'application/octet-stream');res.end(bytes);
  }catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  const page=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const result={browser:await browser.version(),baseline:reference,candidate:root,errors,runs:{},pixels:[]},images={};
  for(const name of ['baseline','candidate']){
    await page.setViewportSize({width:1920,height:1080});
    await page.goto(`http://127.0.0.1:${server.address().port}/${name}/index.html`);
    await page.waitForFunction(()=>window.harness);
    result.runs[name]=[];
    for(const scene of ['initial','spin','jackpot','4k','portrait','landscape','small-phone']){
      if(scene==='4k'){await page.setViewportSize({width:3840,height:2160});await page.evaluate(async()=>{await new Promise(requestAnimationFrame);harness.view.resize();});}
      const sizes={portrait:{width:390,height:844},landscape:{width:844,height:390},'small-phone':{width:320,height:568}};
      if(sizes[scene]){await page.setViewportSize(sizes[scene]);await page.evaluate(async()=>{await new Promise(requestAnimationFrame);harness.view.resize();});}
      const frame=await page.evaluate(scene=>{
        const {game:g,view:v}=harness;
        if(scene==='spin'){g.drop();for(let i=0;i<120;i++)g.step();g.lastSpin=g.time;}
        if(scene==='jackpot'){g.startJackpot();for(let i=0;i<600;i++)g.step();}
        v.render();return {snapshot:g.snapshot(),draw:{...v.renderer.info.render},memory:{...v.renderer.info.memory},coinVertices:v.coinGeometry.attributes.position.count,coinIndices:v.coinGeometry.index?.count??null,image:v.renderer.domElement.toDataURL()};
      },scene);
      images[`${name}/${scene}`]=frame.image;
      await writeFile(path.join(output,`${name}-${scene}.png`),Buffer.from(frame.image.split(',')[1],'base64'));delete frame.image;
      // 每次推进真实物理再绘制，gl.finish 包含 GPU 完成时间；此指标独立于整局帧率。
      const timings=await page.evaluate(async()=>{
        const {game:g,view:v}=harness,gl=v.renderer.getContext(),render=[],physics=[];
        for(let i=0;i<180;i++){
          await new Promise(requestAnimationFrame);const start=performance.now();g.step();const draw=performance.now();v.render();gl.finish();
          if(i>=30){physics.push(draw-start);render.push(performance.now()-draw);}
        }
        const summarize=data=>{data.sort((a,b)=>a-b);return {mean:data.reduce((a,b)=>a+b,0)/data.length,p50:data[Math.floor(data.length*.5)],p95:data[Math.floor(data.length*.95)]};};
        return {render:summarize(render),physics:summarize(physics)};
      });
      result.runs[name].push({scene,...frame,...timings});
    }
  }
  for(let index=0;index<result.runs.baseline.length;index++){
    const a=result.runs.baseline[index],b=result.runs.candidate[index];
    assert.deepEqual(a.snapshot,b.snapshot,`${a.scene} 游戏状态发生变化`);assert.equal(a.draw.triangles,b.draw.triangles,`${a.scene} 三角形数量发生变化`);
    const difference=await page.evaluate(async({before,after})=>{
      const pixels=async url=>{const image=await createImageBitmap(await(await fetch(url)).blob()),canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;image.close();return data;};
      const a=await pixels(before),b=await pixels(after);let sum=0,changed=0,over16=0,max=0;
      for(let i=0;i<a.length;i++){const d=Math.abs(a[i]-b[i]);sum+=d;max=Math.max(max,d);if(d)changed++;if(d>16)over16++;}
      return {mean:sum/a.length,changed:changed/a.length,over16:over16/a.length,max};
    },{before:images[`baseline/${a.scene}`],after:images[`candidate/${a.scene}`]});
    result.pixels.push({scene:a.scene,...difference});
    assert.ok(difference.mean<.01&&difference.over16<.00001,`${a.scene} 画面差异超过容差：${JSON.stringify(difference)}`);
  }
  assert.deepEqual(errors,[]);result.passed=true;
  await writeFile(path.join(output,'report.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
