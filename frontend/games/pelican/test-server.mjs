// 仅供本地自动化测试；生产页面不引用此文件。
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,sep,extname} from 'node:path';
export async function preview(){
  const root=fileURLToPath(new URL('../../',import.meta.url));
  const server=createServer(async(req,res)=>{
    try{
      const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
      if(!path.startsWith(resolve(root)+sep)){res.writeHead(403);res.end();return;}
      const content=await readFile(path);
      res.writeHead(200,{'Content-Type':({'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'})[extname(path)]||'application/octet-stream'});res.end(content);
    }catch{res.writeHead(404);res.end();}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  return {url:`http://127.0.0.1:${server.address().port}/games/pelican/index.html`,close:()=>new Promise(resolve=>server.close(resolve))};
}
