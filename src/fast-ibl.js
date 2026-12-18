import * as THREE from 'three';

const reference=THREE.ShaderChunk.cube_uv_reflection_fragment;
const start=reference.indexOf('vec3 bilinearCubeUV('),body=reference.indexOf('{',start);
/** 保留 CubeUV 的面内半像素边界和瓦片偏移，硬件插值在线性 HDR 值上执行。 */
export const linearCubeUVChunk=reference.slice(0,body+1)+`
  if ( fastIblEnabled ) {
    float face = getFace( direction );
    float filterInt = max( cubeUV_minMipLevel - mipInt, 0.0 );
    mipInt = max( mipInt, cubeUV_minMipLevel );
    float faceSize = exp2( mipInt );
    vec2 uv = getUV( direction, face ) * ( faceSize - 1.0 ) + 0.5;
    if ( face > 2.0 ) { uv.y += faceSize; face -= 3.0; }
    uv.x += face * faceSize;
    if ( mipInt < cubeUV_maxMipLevel ) uv.y += 2.0 * cubeUV_maxTileSize;
    uv.y += filterInt * 2.0 * cubeUV_minTileSize;
    uv.x += 3.0 * max( 0.0, cubeUV_maxTileSize - 2.0 * faceSize );
    return texture2D( envMap, uv / (3.0 * cubeUV_maxTileSize) ).rgb;
  }
`+reference.slice(body+1);

/** 仅一次 RGBE 解码。失败时保留原 PMREM；目标和 uniform 随上下文一起重建。 */
export class FastIBL {
  constructor(renderer){this.renderer=renderer;this.enabled={value:false};this.materials=new WeakSet();this.target=null;}
  patchScene(scene){
    scene.traverse(node=>{
      for(const material of Array.isArray(node.material)?node.material:[node.material]){
        if(!material?.isMeshStandardMaterial||this.materials.has(material))continue;
        this.materials.add(material);
        const prior=material.onBeforeCompile.bind(material),key=material.customProgramCacheKey();
        material.onBeforeCompile=(shader,renderer)=>{
          prior(shader,renderer);shader.uniforms.fastIblEnabled=this.enabled;
          shader.fragmentShader=shader.fragmentShader.replace('#include <cube_uv_reflection_fragment>','uniform bool fastIblEnabled;\n'+linearCubeUVChunk);
        };
        material.customProgramCacheKey=()=>key+'|linear-cubeuv-v1';material.needsUpdate=true;
      }
    });
  }
  convert(source){
    const renderer=this.renderer;
    this.enabled.value=false;
    if(!renderer.capabilities.isWebGL2)return source;
    const gl=renderer.getContext();
    // RGBA16F 的线性过滤属于 WebGL2 核心；iOS Safari 与桌面驱动可能分别依赖半浮点或浮点颜色附件扩展。
    gl.getExtension('EXT_color_buffer_float');gl.getExtension('EXT_color_buffer_half_float');
    const target=new THREE.WebGLRenderTarget(source.width,source.height,{type:THREE.HalfFloatType,format:THREE.RGBAFormat,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,generateMipmaps:false,depthBuffer:false,stencilBuffer:false});
    target.texture.encoding=THREE.LinearEncoding;target.texture.mapping=THREE.CubeUVReflectionMapping;
    const previous=renderer.getRenderTarget(),viewport=renderer.getViewport(new THREE.Vector4()),scissor=renderer.getScissor(new THREE.Vector4()),scissorTest=renderer.getScissorTest(),autoClear=renderer.autoClear;
    const material=new THREE.RawShaderMaterial({uniforms:{sourceMap:{value:source.texture}},depthTest:false,depthWrite:false,blending:THREE.NoBlending,
      vertexShader:'precision highp float; attribute vec3 position; attribute vec2 uv; varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position,1.0);}',
      fragmentShader:'precision highp float; uniform sampler2D sourceMap; varying vec2 vUv; void main(){vec4 rgbe=texture2D(sourceMap,vUv);gl_FragColor=vec4(rgbe.rgb*exp2(rgbe.a*255.0-128.0),1.0);}' });
    const geometry=new THREE.PlaneGeometry(2,2),scene=new THREE.Scene();scene.add(new THREE.Mesh(geometry,material));
    let supported=false;
    try{
      renderer.setRenderTarget(target);renderer.setScissorTest(false);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)return source;
      renderer.autoClear=false;renderer.render(scene,new THREE.Camera());
      supported=gl.getError()===gl.NO_ERROR;
    }catch{/* 不完整的附件或驱动限制使用原 RGBE 目标。 */}
    finally{
      renderer.setRenderTarget(previous);renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(scissorTest);renderer.autoClear=autoClear;
      geometry.dispose();material.dispose();if(!supported)target.dispose();
    }
    if(!supported)return source;
    if(this.target&&this.target!==source)this.target.dispose();
    source.dispose();this.target=target;this.enabled.value=true;return target;
  }
  dispose(){this.target?.dispose();this.target=null;this.enabled.value=false;}
}
