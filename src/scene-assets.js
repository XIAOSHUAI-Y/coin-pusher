import {t} from './i18n.js';
import * as THREE from 'three';
import {assetURL,SCENE_TEXTURES} from './asset-paths.js';

export {SCENE_TEXTURES};
/** 素材请求与 WASM 初始化并行；同一资源复用一次请求，ready 包含裁切和材质应用。 */
export class SceneAssets {
  constructor(onProgress = () => {}, loader = new THREE.TextureLoader()) {
    // 贴图都是同源资源：不设置 crossOrigin，让预加载、CSS 与纹理请求共用同一份缓存，避免同图下载两次。
    this.loader=loader;this.loader.crossOrigin=undefined;this.onProgress=onProgress;this.images=new Map();this.pending=[];this.loaded=0;
  }
  get(url) {
    if(!this.images.has(url)){
      const task=new Promise((resolve,reject)=>{
        const load=(target,retry)=>this.loader.load(target,texture=>{
          this.loaded++;this.onProgress(this.loaded,this.images.size);resolve(texture);
        },undefined,()=>{if(retry)load(url,false);else reject(new Error(t('机台素材加载失败，请检查网络后重新加载。')));});
        const target=assetURL(url);load(target,target!==url);
      });
      // 提前请求可能先于 View 创建完成；保留失败状态，统一在 ready 中交给启动页处理。
      task.catch(()=>{});this.images.set(url,task);
    }
    return this.images.get(url);
  }
  preload(){for(const url of SCENE_TEXTURES)this.get(url);}
  load(url,apply){const task=this.get(url).then(apply);task.catch(()=>{});this.pending.push(task);return task;}
  ready(){return Promise.all([...this.images.values(),...this.pending]);}
}
