/** 保留光晕和地面投影；对齐CSS布局与2×2像素导数网格，保证裁切前后的纹理采样一致。 */
export function renderViewport(scene,game,pixelRatio=1,expanded=false){
  const full={left:game.left,top:game.top,width:game.width,height:game.height};
  // ponytail: 覆盖常见的1/8密度及现有1/4降档；特殊像素预算沿用完整画布。
  if(expanded||!Number.isInteger(pixelRatio*8))return full;
  const padding=32,grid=16;
  const left=Math.max(0,Math.floor((scene.left-game.left-padding)/grid)*grid);
  const top=Math.max(0,Math.floor((scene.top-game.top-padding)/grid)*grid);
  const right=Math.max(0,Math.floor((game.left+game.width-scene.left-scene.width-padding)/grid)*grid);
  const bottom=Math.max(0,Math.floor((game.top+game.height-scene.top-scene.height-padding)/grid)*grid);
  return {left:game.left+left,top:game.top+top,width:Math.max(1,game.width-left-right),height:Math.max(1,game.height-top-bottom)};
}
