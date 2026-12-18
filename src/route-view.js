/** 六站终点宝箱：五站中途已随开奖层移除，剩余状态仅供终点灯与存档兼容判断。 */
export function routeState(game){
  const job=game.rewardJob;
  if(job?.stage==='route'){
    const t=Math.min(1,Math.max(0,(game.time-job.started)/job.duration)),ease=t*t*(3-2*t);
    return {value:Math.min(6,job.from+(job.to-job.from)*ease),moving:t<1,jackpot:false};
  }
  // 终点宝箱属于六站 60 币专列；大奖期间路线继续表达实际进度。
  return {value:job?.total===60?6:game.station,moving:false,jackpot:job?.total===60};
}
