import {validGameState} from '../game-state.js';

const writtenCheckpoints=new WeakMap();

export const SESSION_KEY='coin-pusher.session.v1';
/** 普通与作弊对局分别保存；演示和性能对照保持独立，普通模式继续兼容已有存档键。 */
export function sessionKey(url){
  const {searchParams:params,pathname}=new URL(url);
  if(['demo','benchmark','compare'].some(k=>params.has(k)))return null;
  const mode=params.get('cheat')==='1'?'cheat:':'';
  return `${SESSION_KEY}:${mode}${pathname}:${params.get('layout')??'random'}`;
}
export function loadCheckpoint(key,storage){
  if(!key)return null;
  try{
    const text=(storage??globalThis.localStorage).getItem(key);
    if(!text||text.length>4_000_000)return null;
    const state=JSON.parse(text);return validGameState(state)?state:null;
  }catch{return null;}
}
/** 单次 setItem 原子替换完整对局；写入失败保留上一次有效存档。 */
export function saveCheckpoint(key,game,storage){
  if(!key)return true;
  try{
    const state=game.checkpoint();if(!validGameState(state))return false;
    const text=JSON.stringify(state);if(text.length>4_000_000)return false;
    const target=storage??globalThis.localStorage;
    let cache=writtenCheckpoints.get(target);if(!cache){cache=new Map();writtenCheckpoints.set(target,cache);}
    // 内容变化时直接写入；不变时核对跨标签页覆盖或存储清理，保留原恢复契约。
    if(cache.get(key)!==text||target.getItem(key)!==text)target.setItem(key,text);
    cache.set(key,text);
    return true;
  }
  catch{return false;}
}

/** 平时在空闲时段写入；暂停、隐藏和离开时同步保存并取消待执行任务。 */
export class CheckpointWriter{
  constructor(key,game,{host=globalThis,storage}={}){this.key=key;this.game=game;this.host=host;this.storage=storage;this.next=0;this.pending=null;}
  save(){
    this.cancel();this.next=this.host.performance.now()+5000;
    return saveCheckpoint(this.key,this.game,this.storage);
  }
  schedule(now=this.host.performance.now()){
    if(!this.key||this.pending||now<this.next)return;
    const run=()=>{this.pending=null;this.save();};
    const idle=typeof this.host.requestIdleCallback==='function';
    this.pending={idle,id:idle?this.host.requestIdleCallback(run,{timeout:1000}):this.host.setTimeout(run,0)};
  }
  cancel(){
    if(!this.pending)return;
    const {idle,id}=this.pending;this.pending=null;
    if(idle)this.host.cancelIdleCallback(id);else this.host.clearTimeout(id);
  }
}
