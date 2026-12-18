import * as THREE from 'three';

/** 保留 PCFSoft 的 4×4 权重，用四次硬件双线性深度比较完成原有滤波。 */
export function hardwareSoftShadow(view){
  const {renderer,keyLight:light}=view;
  if(!renderer.capabilities.isWebGL2)return false;
  const gl=renderer.getContext(),casters=[];
  view.scene.traverse(node=>{if(node.isLight&&node.castShadow)casters.push(node);});
  if(casters.length!==1||casters[0]!==light||!gl.getExtension('OES_texture_float_linear'))return false;
  const ensureTarget=()=>{
    const size=light.shadow.mapSize;
    if(light.shadow.map?.depthTexture&&light.shadow.map.width===size.x&&light.shadow.map.height===size.y)return;
    light.shadow.map?.dispose();
    const map=new THREE.WebGLRenderTarget(size.x,size.y,{minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
    const depth=new THREE.DepthTexture(size.x,size.y,THREE.FloatType);
    depth.minFilter=depth.magFilter=THREE.LinearFilter;
    // Three r128 仍输出原有颜色深度图；比较采样器另读同次投影生成的浮点深度附件。
    depth.onUpdate=()=>{
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
    };
    map.depthTexture=depth;light.shadow.map=map;light.shadow.camera.updateProjectionMatrix();
  };
  const previousTarget=renderer.getRenderTarget();let supported=false;
  try{
    ensureTarget();renderer.setRenderTarget(light.shadow.map);
    const status=gl.checkFramebufferStatus(gl.FRAMEBUFFER),error=gl.getError();
    supported=status===gl.FRAMEBUFFER_COMPLETE&&error===gl.NO_ERROR;
  }catch{
    gl.getError();
  }finally{
    renderer.setRenderTarget(previousTarget);
  }
  if(!supported){light.shadow.map?.dispose();light.shadow.map=null;return false;}
  const original=THREE.ShaderChunk.shadowmap_pars_fragment;
  const start=original.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'),end=original.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )',start);
  if(start<0||end<0)throw Error('PCFSoft shader chunk changed');
  // 原核每轴权重为 [1-f,1,1,f]。相邻两项合并后由双线性比较恢复同一 4×4 核。
  const kernel=`#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
    vec2 texelSize=1.0/shadowMapSize;
    vec2 f=fract(shadowCoord.xy*shadowMapSize+0.5);
    vec2 uv=shadowCoord.xy-f*texelSize;
    vec2 leftWeight=2.0-f, rightWeight=1.0+f;
    vec2 leftOffset=-1.0+1.0/leftWeight, rightOffset=1.0+f/rightWeight;
    shadow=(
      texture(optimizedDirectionalDepth,vec3(uv+vec2(leftOffset.x,leftOffset.y)*texelSize,shadowCoord.z))*leftWeight.x*leftWeight.y+
      texture(optimizedDirectionalDepth,vec3(uv+vec2(rightOffset.x,leftOffset.y)*texelSize,shadowCoord.z))*rightWeight.x*leftWeight.y+
      texture(optimizedDirectionalDepth,vec3(uv+vec2(leftOffset.x,rightOffset.y)*texelSize,shadowCoord.z))*leftWeight.x*rightWeight.y+
      texture(optimizedDirectionalDepth,vec3(uv+vec2(rightOffset.x,rightOffset.y)*texelSize,shadowCoord.z))*rightWeight.x*rightWeight.y
    )*(1.0/9.0);
  `;
  const chunk='uniform highp sampler2DShadow optimizedDirectionalDepth;\n'+original.slice(0,start)+kernel+original.slice(end);
  // 一个材质可编译成多个程序；共享 uniform 保证画质切换和上下文恢复后全部指向新深度图。
  const depthUniform={value:light.shadow.map.depthTexture},materials=new Set();
  view.scene.traverse(node=>{
    for(const material of Array.isArray(node.material)?node.material:[node.material]){
      if(material&&(material.isMeshStandardMaterial||material.isShadowMaterial))materials.add(material);
    }
  });
  for(const material of materials){
    const prior=material.onBeforeCompile.bind(material),priorKey=material.customProgramCacheKey();
    material.onBeforeCompile=(shader,context)=>{
      prior(shader,context);shader.uniforms.optimizedDirectionalDepth=depthUniform;
      shader.fragmentShader=shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',chunk);
    };
    material.customProgramCacheKey=()=>priorKey+'|pcfsoft-hardware-v1';
  }
  const install=()=>{
    const map=renderer.shadowMap,draw=map.render.bind(map);
    map.render=(...args)=>{
      ensureTarget();const color=renderer.state?.buffers.color;
      color?.setMask(false);color?.setLocked(true);gl.colorMask?.(false,false,false,false);
      try{return draw(...args);}finally{
        color?.setLocked(false);color?.setMask(true);gl.colorMask?.(true,true,true,true);
        depthUniform.value=light.shadow.map.depthTexture;
      }
    };
  };
  install();renderer.domElement.addEventListener('webglcontextrestored',install);
  view.hardwareShadow={taps:4,referenceTaps:16,size:light.shadow.mapSize.toArray()};
  return true;
}

/** 主画面隐藏代理；所有阴影路径只在深度绘制期间使用同一份实例矩阵。 */
export function installCoinShadowProxy(view){
  const install=()=>{
    const map=view.renderer.shadowMap,draw=map.render.bind(map);
    map.render=(...args)=>{
      const proxy=view.coinShadow;if(proxy){proxy.instanceMatrix=view.coins.instanceMatrix;proxy.count=view.coins.count;proxy.visible=true;}
      try{return draw(...args);}finally{if(proxy)proxy.visible=false;}
    };
  };
  install();view.renderer.domElement.addEventListener('webglcontextrestored',install);
}

export function createCoinShadowProxy(coins,radius,thickness){
  const proxy=new THREE.InstancedMesh(new THREE.CylinderGeometry(radius,radius,thickness,16),new THREE.MeshBasicMaterial(),coins.instanceMatrix.count);
  proxy.instanceMatrix=coins.instanceMatrix;proxy.count=0;proxy.castShadow=true;proxy.frustumCulled=false;proxy.visible=false;return proxy;
}
