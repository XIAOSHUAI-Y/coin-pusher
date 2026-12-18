import {t} from './i18n.js';
/** 反馈统一使用游戏时间：暂停停在当前亮度，重开清除奖励状态。 */
export function rewardFeedback(time,lastSpin=-100,lastJackpot=-100){
  const spinAge=time-lastSpin,jackpotAge=time-lastJackpot;
  const spin=spinAge>=0&&spinAge<1.35?Math.pow(Math.cos(spinAge*Math.PI*2.2),2)*(1-spinAge/1.7):0;
  const jackpot=jackpotAge>=0&&jackpotAge<5.5?(Math.sin(jackpotAge*Math.PI*.8)**2*.65+.35)*Math.min(1,(5.5-jackpotAge)*2):0;
  return {spin,spinAge,jackpot,jackpotAge};
}

/** 屏幕九格落定的双语提示：全盘 > JP > 小玛丽 > 连线，可叠加。 */
export function prizeSummary(result){
  if(!result)return '';
  if(result.all)return t('全盘奖 · {count} 分',{count:result.payout});
  const parts=[];
  if(result.jp.length)parts.push(t('JP 中奖 · {count} 分',{count:result.jpPoints}));
  if(result.mini==='xiaomali')parts.push(result.miniPoints===undefined?t('小玛丽'):t('小玛丽 · {count} 分',{count:result.miniPoints}));
  if(result.points>0)parts.push(t('连线奖 · {count} 分',{count:result.points}));
  return parts.join(' + ')||t('本屏未连线');
}

/** 奖励文案按游戏时间保持；普通到账由钱包表达，后续命中由待开奖计数表达。 */
export class RewardNotice {
  constructor(){this.clear();}
  clear(){this.event=null;this.priority=0;this.until=0;}
  // 原始事件保留奖励时长与优先级，读取时按当前语言生成提示。
  get message(){
    const e=this.event;if(!e)return '';
    if(e.type==='info')return t(e.message);
    if(e.type==='spin')return e.batchIndex?t('SPIN 命中 · 本轮第 {count} 次',{count:e.batchIndex}):t('SPIN 命中');
    if(e.type==='prize')return prizeSummary(e.prize);
    if(e.type==='minigame')return t('小玛丽 · {count} 分',{count:e.points});
    if(e.type==='happy30')return t('开心三十秒 · 投币立刻返 {count} 枚',{count:e.rewards});
    return t(e.direct?'全盘奖 · 投放 100 枚':'到达大奖站 · 专列即将卸货');
  }
  push(event,time){
    const rules={info:[event.priority??1,1.8],spin:[1,.95],prize:[2,1.6],minigame:[2,1.8],happy30:[3,2.4],jackpot:[3,2.2]};
    const rule=rules[event.type];if(!rule||time<this.until&&rule[0]<this.priority)return false;
    this.event={...event};this.priority=rule[0];this.until=time+rule[1];return true;
  }
}

/** 机台灯珠使用同一游戏时钟：常态缓慢追逐，SPIN 上行脉冲，开奖双闪，大奖分组交替。
 * phase 沿实际灯带空间归一，奖励覆盖常态；暂停后时间固定，亮度也固定。
 */
export function cabinetLampState(time,phase,{lastSpin=-100,lastPrize=-100,lastJackpot=-100,jackpotActive=false}={}){
  const wave=(center,width)=>Math.exp(-Math.pow((phase-center)/width,2));
  const chase=(time*.24)%1.2-.1;
  let level=.22+.50*wave(chase,.15),mode='idle';
  const spinAge=time-lastSpin,prizeAge=time-lastPrize,jackpotAge=time-lastJackpot;
  if(spinAge>=0&&spinAge<1.7){level=Math.max(level,.18+.80*wave(spinAge/1.35,.19));mode='spin';}
  if(prizeAge>=0&&prizeAge<1.15){
    const flash=prizeAge<.18||(prizeAge>.40&&prizeAge<.60);
    level=flash?.96:.25;mode='prize';
  }
  if(jackpotActive||(jackpotAge>=0&&jackpotAge<5.5)){
    const alternate=Math.sin(time*Math.PI*3-phase*Math.PI*3)*.5+.5;
    level=.34+.66*Math.pow(alternate,2);mode='jackpot';
  }
  return {level,mode};
}
