import http from 'node:http';
import {Readable} from 'node:stream';
import {handleSettingsRequest} from '../functions/api/settings.js';
import { readFile, stat } from 'node:fs/promises';
import { watch } from 'node:fs';
import path from 'node:path';
import { buildGame, root } from './build.mjs';

const production=process.argv.includes('--production');
let manifest=await buildGame({production});
const dist = path.join(root, 'dist');
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp', '.wasm':'application/wasm', '.flac':'audio/flac', '.wav':'audio/wav' };
const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if(pathname==='/api/settings'){
      const request=new Request(new URL(req.url,`http://${req.headers.host??'localhost'}`),{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Readable.toWeb(req),duplex:'half'}:{})});
      const response=await handleSettingsRequest(request);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    if(manifest.aliases[pathname]){res.writeHead(302,{Location:manifest.aliases[pathname],'Cache-Control':'no-cache'});res.end();return;}
    const file = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(dist + path.sep) || !(await stat(file)).isFile()) throw new Error('not found');
    const bytes = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control':production?(pathname.startsWith('/static/')?'public, max-age=31536000, immutable':'no-cache'):'no-store' });
    res.end(bytes);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});
server.listen(port, host, () => console.log(`Coin Pusher: http://${host}:${port}`));
let rebuilding = false;
let dirty = false;
async function rebuild() {
  if (rebuilding) { dirty = true; return; }
  rebuilding = true;
  try { manifest=await buildGame({production}); console.log('构建完成，刷新浏览器即可试玩。'); }
  catch (error) { console.error(error.message); }
  finally { rebuilding = false; if (dirty) { dirty = false; rebuild(); } }
}
for (const dir of ['src', '.']) {
  watch(path.join(root, dir), (event, name) => {
    if (name && (dir === 'src' || ['index.html', 'style.css'].includes(String(name)))) rebuild();
  });
}
