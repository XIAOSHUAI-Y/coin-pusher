import http from 'node:http';
// 兼容此前用户打开的临时预览链接，所有内容统一由正式服务提供。
http.createServer((req,res)=>{
  const incoming=new URL(req.url,'http://127.0.0.1:4174');
  res.writeHead(302,{Location:'http://127.0.0.1:4173'+incoming.pathname+incoming.search,'Cache-Control':'no-store'});res.end();
}).listen(4174,'127.0.0.1',()=>console.log('旧试玩入口 4174 → 4173'));
