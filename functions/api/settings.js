import {normalizeSettings,parseSettingsCookie,serializeSettingsCookie} from '../../src/settings-schema.js';

/** 服务器写入的第一方 HttpOnly Cookie 为客户端存储清理提供独立的偏好备份。 */
export async function handleSettingsRequest(request){
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
  if(!['GET','POST'].includes(request.method)){headers.Allow='GET, POST';return reply({ok:false},405);}
  const previous=parseSettingsCookie(request.headers.get('cookie')??'');
  const secure=new URL(request.url).protocol==='https:'||request.headers.get('x-forwarded-proto')==='https';
  if(request.method==='GET'){
    if(previous)headers['Set-Cookie']=serializeSettingsCookie(previous,secure);
    return reply({ok:true,hasCookie:!!previous,settings:previous});
  }
  if(Number(request.headers.get('content-length'))>2048)return reply({ok:false},413);
  let input;
  try{
    // 逐块限制字节数，Content-Length 缺失或伪造时也保持相同上限。
    const reader=request.body?.getReader();let size=0,text='';const decoder=new TextDecoder();
    if(reader)try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048){await reader.cancel();return reply({ok:false},413);}text+=decoder.decode(value,{stream:true});}}finally{reader.releaseLock();}
    input=JSON.parse(text+decoder.decode());
  }catch{return reply({ok:false},400);}
  const changes=input?.changes??input;
  if(!changes||typeof changes!=='object'||Array.isArray(changes))return reply({ok:false},400);
  const settings=normalizeSettings({...previous,...changes});
  headers['Set-Cookie']=serializeSettingsCookie(settings,secure);
  return reply({ok:true,settings});
}
export const onRequest=({request})=>handleSettingsRequest(request);
