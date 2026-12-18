import * as THREE from 'three';
import {View} from '../src/view.js';
import {Game,initPhysics} from '../src/game.js';
import {GlowBatch} from '../src/glow-batch.js';
import {batchLampBulbs} from '../src/lamp-batch.js';
import {InstanceWriter} from '../src/instance-writer.js';
import {installCoinShadowProxy} from '../src/hardware-shadow.js';

/** 真实场景构建与变换，Canvas 只替代绘字；专项测试不依赖 GPU 驱动。 */
export async function viewFixture(){
 await initPhysics();const previous=globalThis.document;
 const makeCanvas=()=>{const canvas={width:1,height:1};const noop=()=>{};const ctx=new Proxy({canvas,measureText:text=>({width:text.length*60,actualBoundingBoxAscent:100,actualBoundingBoxDescent:0}),createLinearGradient:()=>({addColorStop:noop}),createRadialGradient:()=>({addColorStop:noop}),getImageData:()=>({width:canvas.width,height:canvas.height,data:new Uint8ClampedArray(canvas.width*canvas.height*4)}),createImageData:(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)})},{get:(target,key)=>target[key]??noop});canvas.getContext=()=>ctx;return canvas;};
 globalThis.document={createElement:makeCanvas};
 const view=Object.create(View.prototype),game=new Game({layoutSeed:42});
 const calls=[],loads=[];let scissorTest=false;view.scene=new THREE.Scene();view.game=game;view.lamps=[];view.flightRotation=new THREE.Euler();view.walletTarget=new THREE.Vector3(8,7,1);view.invalidate=()=>{};
 view.renderer={capabilities:{getMaxAnisotropy:()=>8},setTransparentSort(){},domElement:{addEventListener(){}},getRenderTarget:()=>null,getScissorTest:()=>scissorTest,shadowMap:{enabled:true,render(){calls.push(['shadow',view.coinShadow.visible,view.coinShadow.instanceMatrix]);}},setScissorTest:enabled=>{scissorTest=enabled;calls.push(['scissor',enabled]);},setScissor(){},clear:()=>calls.push(['clear',scissorTest]),render(){view.renderer.shadowMap.render();view.renderer.clear(true,true,true);calls.push(['main',view.coinShadow.visible,scissorTest]);}};
 view.installFullClear();
 view.assets={load:(url,apply)=>loads.push({url,apply})};
 view.materials=Object.fromEntries(['yellow','red','trainDeck','trainEnamel','track','dark','chute','floor','gold','green','drainInside','backpanel'].map(name=>[name,new THREE.MeshStandardMaterial()]));view.materials.glow=new THREE.MeshBasicMaterial();
 try{
  view.buildCabinet();view.buildCoins();view.buildTrain();view.buildDetails();view.batchCabinet();view.lampBatches=batchLampBulbs(view.lamps,view.scene);view.coinWriter=new InstanceWriter(view.coins);view.glowBatch=new GlowBatch(view.lamps,view.scene,view.camera=new THREE.PerspectiveCamera(),view.renderer);installCoinShadowProxy(view);
  view.fullRenderRegion={left:0,top:0,width:1280,height:720};view.sceneRenderRegion={left:0,top:20,width:1280,height:680};
  return {view,game,calls,loads,close(){game.world.free();if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}};
 }catch(error){game.world.free();globalThis.document=previous;throw error;}
}
