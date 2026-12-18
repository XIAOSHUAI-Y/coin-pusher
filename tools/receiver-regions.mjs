import {CONTROL_PANEL,wingEnd,lowerWidthAt} from '../src/deck.js';

/** 外张台面与回流斜面共用边缘；台内叠币属于承币区，前沿以外继续检查按钮台。 */
export function onControlPanel(config,p){
 const ax=Math.abs(p.x);
 if(p.z>=config.floorBack&&p.z<=config.front&&ax<=lowerWidthAt(config,p.z))return false;
 return ax>CONTROL_PANEL.x-CONTROL_PANEL.halfWidth+.03&&p.z>wingEnd(config)&&p.z<config.front+1.2&&p.y>CONTROL_PANEL.surfaceY-.015&&p.y<.65;
}
