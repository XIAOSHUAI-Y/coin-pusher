/** 混音基准：金币在前景，音乐作底；专列与大奖期间给提示声留出空间。 */
export const AUDIO_MIX=Object.freeze({
  effects:.72,
  coinContact:5.692, // 同一金币序列经动态压缩后，较0.5.22降低约5dB。
  music:.09,
  musicDucked:.03,
  musicTrain:.045,
  drop:.32,
  collect:.12,
  win:.22,
  spin:.62,
  jackpot:.50,
  hundred:.55,
  train:.32,
});
