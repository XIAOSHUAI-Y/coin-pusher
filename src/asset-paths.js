/** 运行素材清单同时供加载器与生产构建使用，设计母版留在源码目录。 */
export const MAGIC_ICONS=['magician','coin','chest','token','wheel','wing'].map(name=>`./assets/magic-icon-${name}.webp`);
export const SCENE_TEXTURES=['arcade-background-v1','prize-wheel-v2','wheel-jackpot-coins-v1','railway-token-v1','jackpot-chest-v1','machine-surfaces-v1','metal-surfaces-v2','wing-enamel-v2'].map(name=>`./assets/${name}.webp`).concat(MAGIC_ICONS);
export const MUSIC_ASSET='./assets/midnight-railway.flac';
export const COIN_AUDIO_ASSET='./assets/coin-contacts.flac';
export const PHYSICS_ASSET='./physx.wasm';

/** 开发保留原路径；生产注入内容指纹地址，修改素材时自然更新缓存。 */
export function assetURL(url){return typeof __ASSET_URLS__==='undefined'?url:(__ASSET_URLS__[url]??url);}
