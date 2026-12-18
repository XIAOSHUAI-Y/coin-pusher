/** 在独立 V8 上下文加载原版 Web WASM，供 Node 测试运行真实 PhysX。
 * 该包只构建了 Web 加载器；提供 wasmBinary 后无需 DOM/网络，也不修改供应方源码或 Node 全局对象。
 */
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {initPhysics} from '../src/physics.js';
const url=new URL('../node_modules/physx-js-webidl/physx-js-webidl.mjs',import.meta.url);
const context=vm.createContext({window:{},console,URL,TextDecoder,TextEncoder,performance,setTimeout,clearTimeout,WebAssembly});
const module=new vm.SourceTextModule(await readFile(url,'utf8'),{context,initializeImportMeta:meta=>{meta.url=url.href;}});
await module.link(()=>{throw Error('Unexpected import in standalone PhysX loader');});await module.evaluate();
const wasmBinary=await readFile(new URL('../node_modules/physx-js-webidl/physx-js-webidl.wasm',import.meta.url));
/** 同一套Web WASM加载方式也用于独立基线源码，确保前后对照运行真实引擎。 */
export function initNodePhysics(initialize=initPhysics){return initialize({factory:module.namespace.default,wasmBinary});}
await initNodePhysics();
