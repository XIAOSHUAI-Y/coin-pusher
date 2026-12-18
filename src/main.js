import {t,getLanguage,setLanguage,LANGUAGES} from './i18n.js';
import {FrameRate} from './frame-rate.js';
import {PerformanceProbe} from './performance-probe.js';
import {GpuTimer} from './gpu-timer.js';
import {SceneAssets} from './scene-assets.js';
import {EXPERIENCE} from './experience.js';
import { Game, CONFIG, initPhysics, spinPosition, trainPose } from './game.js';
import { nextFrameDeadline,shouldRenderFrame } from './render-quality.js';
import { View } from './view.js';
import { MachineAudio } from './audio.js';
import { RewardNotice } from './feedback.js';
import { BackgroundMusic } from './music.js';
import { version as appVersion } from '../package.json';
import releases from './release-notes.json';
import { SettingsStore, bindSettingsLifecycle } from './settings.js';
import {sessionKey,loadCheckpoint,CheckpointWriter} from './session/checkpoint.js';
import {bindPageLifecycle} from './session/lifecycle.js';

const $ = id => document.getElementById(id);
const rewardStat=document.querySelector('.reward-stat'),toastElement=$('toast');
let rewardFlashVisible=false,toastVisible=false;
const keys = new Set();
let game;
let view;
let gpu;
let audio;
let machineAudio;
let backgroundMusic;
let pendingAudioCue=null;
const settingsStore = new SettingsStore();
const settings = settingsStore.value;
setLanguage(settings.language);
localizeDocument();
let musicEnabled = settings.musicEnabled;
let sound = settings.soundEnabled;
let qualityMode=settings.qualityMode;
let showFps=settings.showFps;
let showCoinCount=settings.showCoinCount;
const frameRate=new FrameRate();
let performanceNeverRemind=settings.performanceNeverRemind;
let performancePromptShown=false;
const performanceProbe=new PerformanceProbe();
let performanceSuggested=false;
let menuMode = null;
let frameTime = performance.now();
let nextRenderTime = frameTime;
let animationFrame=null;
let bootReady=false;
const startup={scriptMs:performance.now()};
/** 多个事件合并为一帧；暂停时只在画面失效后刷新，恢复时重新建立时间基准。 */
function requestFrame(){if(!view||!bootReady)return;if(animationFrame===null)animationFrame=requestAnimationFrame(animate);}
let accumulator = 0;
let previousUI = '';
let previousSpinUI='';
const rewardNotice = new RewardNotice();
let flashUntil = 0;
let uiElapsed = 0;
let samples = [];
let physicsSamples = [];
let renderSamples = [];
let elapsed = 0;
let telemetryTimer = 0;
let holdStart = 0;
let activeDropPointer = null;
let inputMode = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
const params = new URLSearchParams(location.search);
const cheatEnabled = params.get('cheat') === '1';
const diagnostics = params.has('diagnostics');
const benchmark = params.has('benchmark');
const demo = params.get('demo') === 'jackpot';
const backgroundTest = benchmark || demo;
const collectDiagnostics=diagnostics||backgroundTest||!!window.CoinPusherHost;
const checkpointKey=sessionKey(location.href);
let checkpointWriter;
function persistGame(){return checkpointWriter?.save()??true;}

/** 进入时预加载并尝试启动；受自动播放限制时，在首次任意操作中恢复，暂停/后台仍静音。 */
function unlockAudio() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  if(game.paused||document.hidden){audio?.suspend().catch(()=>{});return;}
  if(!sound&&!musicEnabled)return;
  if (!audio) { audio = new AudioContext(); machineAudio = new MachineAudio(audio,{recordings:params.get('audio')!=='synthetic'}); backgroundMusic=new BackgroundMusic(audio,machineAudio.limiter,{enabled:musicEnabled}); audio.addEventListener('statechange',updateAudioIndicators); }
  if(sound)machineAudio.load();
  // Safari 还会在系统音频中断后进入 interrupted；下一次有效手势同样需要恢复。
  if ((sound||musicEnabled) && ['suspended','interrupted'].includes(audio.state)) audio.resume().catch(() => {});
}



function toast(message,priority=1){
  if(rewardNotice.push({type:'info',message,priority},game?.time??0)){$('toast').textContent=rewardNotice.message;toastElement.classList.add('visible');toastVisible=true;}
}

function onEvent(event) {
  if(event.type==='win'){
    rewardStat.classList.add('flash');rewardFlashVisible=true;flashUntil=game.time+.45;
  }
  if(rewardNotice.push(event,event.time)){
    $('toast').textContent=rewardNotice.message;toastElement.classList.add('visible');toastVisible=true;
  }
  if(event.type==='reset'){pendingAudioCue=null;flashUntil=0;rewardStat.classList.remove('flash');rewardFlashVisible=false;rewardNotice.clear();toastElement.classList.remove('visible');toastVisible=false;machineAudio?.stop();backgroundMusic?.resetMix();if(game&&bootReady)persistGame();}
  if(sound&&(event.type==='spin'||event.type==='prize'))backgroundMusic?.duck(.9);
  if(sound&&event.type==='jackpot')backgroundMusic?.duck(3.2);
  if(sound&&audio?.state==='running'&&!game.paused&&!(EXPERIENCE.contacts&&['peg','upper'].includes(event.type)))machineAudio.play(event);
  // 首次投币可能早于resume完成，仅暂存这一声，避免静音启动或补播陈旧碰撞。
  else if(sound&&['suspended','interrupted'].includes(audio?.state)&&!game.paused&&event.type==='drop')pendingAudioCue={event,at:performance.now()};
}

function onImpact(event){if(sound&&audio?.state==='running'&&!game.paused)machineAudio.play(event);}

function clearInput() {
  keys.clear();
  activeDropPointer = null;
  $('drop').classList.remove('pressed');
}

function setPaused(value) {
  game.paused = value;frameRate.reset();updateRuntimeStats();
  performanceProbe.interrupt();
  game.world.setImpactEnabled(EXPERIENCE.contacts&&sound&&!value&&audio?.state==='running');
  frameTime=performance.now();nextRenderTime=frameTime;requestFrame();
  if(value)pendingAudioCue=null;
  accumulator = 0;
  clearInput();
  if (audio) {
    if (value) { machineAudio.stop(); audio.suspend().catch(() => {}); }
    else if ((sound||musicEnabled) && !document.hidden) audio.resume().catch(() => {});
  }
  if(!value&&!audio)unlockAudio();
  if(value&&!persistGame())toast('进度暂时无法保存，请稍后再试。',4);
}

function closeMenu() {
  if(view.contextLost){toast('画面正在恢复，请稍候。',4);return;}
  const fromVersion=menuMode==='version';
  menuMode = null;
  $('menu').hidden = true;
  setBackgroundInert(false);
  setPaused(false);
  if(inputMode==='keyboard')$(fromVersion?'version-button':'drop').focus({ preventScroll: true });
}

/** 音乐与音效各控制自己的总线；只有两者都关闭才暂停 AudioContext。 */

function updateAudioIndicators(){
  game?.world.setImpactEnabled(EXPERIENCE.contacts&&sound&&!game.paused&&audio?.state==='running');
  if(audio?.state==='running'&&pendingAudioCue){
    const cue=pendingAudioCue;pendingAudioCue=null;
    if(sound&&!game.paused&&performance.now()-cue.at<500)machineAudio.play(cue.event);
  }
  const enableHint=t(inputMode==='touch'?'轻触开启':'点击开启');
  for(const[id,enabled,label]of [['sound',sound,'音效'],['music',musicEnabled,'音乐']]){
    const waiting=enabled&&audio?.state!=='running'&&!game?.paused;
    $(id).querySelector('.toggle-state').textContent=enabled?(waiting?enableHint:t('开')):t('关');
    $(id).classList.toggle('is-waiting',waiting);
    $(id).setAttribute('aria-label',t(label)+t('：')+(enabled?(waiting?enableHint:t('开启')):t('关闭')));
    $(id).setAttribute('aria-pressed',String(enabled));
    $(id).classList.toggle('is-off',!enabled);
  }
}

function syncAudioSwitches(){
  updateAudioIndicators();
  backgroundMusic?.setEnabled(musicEnabled);
  if(!sound){pendingAudioCue=null;machineAudio?.stop();backgroundMusic?.resetMix();}
  if(!sound&&!musicEnabled)audio?.suspend().catch(()=>{});
  else unlockAudio();
}
/** 保存结果和跨页更新共用应用入口；待重试的本页选择由设置存储保留。 */
function applySettings(next,saved=true){
  const current={musicEnabled,soundEnabled:sound,qualityMode,performanceNeverRemind,showFps,showCoinCount,language:getLanguage()};
  if(Object.keys(next).some(key=>next[key]!==current[key])){
    const languageChanged=next.language!==getLanguage(),qualityChanged=next.qualityMode!==qualityMode;
    musicEnabled=next.musicEnabled;sound=next.soundEnabled;qualityMode=next.qualityMode;
    performanceNeverRemind=next.performanceNeverRemind;showFps=next.showFps;showCoinCount=next.showCoinCount;
    frameRate.reset();
    if(languageChanged){
      setLanguage(next.language);localizeDocument();previousUI='';previousSpinUI='';
      updateInputHints();$('toast').textContent=rewardNotice.message;view.refreshLanguage();syncFullscreen();
    }
    if(qualityChanged){performanceSuggested=false;view.setQualityMode(qualityMode);}
    syncAudioSwitches();updateUI();requestFrame();
    if(menuMode){
      const focusedId=document.activeElement?.id,focusedIndex=menuControls().indexOf(document.activeElement);
      openMenu(menuMode);
      if(inputMode==='keyboard'){
        if(focusedId==='language')$('language')?.focus({preventScroll:true});
        else if(focusedIndex>=0)focusMenu(focusedIndex);
      }
    }
  }
  const message='设置暂时无法保存，当前页面仍有效，请稍后重试。';
  $('settings-save-status').hidden=saved;$('settings-save-status').textContent=saved?'':t(message);
  if(!saved&&!menuMode)toast(message,4);
  if(saved&&rewardNotice.event?.type==='info'&&rewardNotice.event.message===message){rewardNotice.clear();$('toast').classList.remove('visible');}
}
function persistSettings(changes){const saved=settingsStore.update(changes);applySettings(settingsStore.value,saved);}
function toggleFps(){persistSettings({showFps:!showFps});focusMenu(1);}
function toggleCoinCount(){persistSettings({showCoinCount:!showCoinCount});focusMenu(2);}
const QUALITY_OPTIONS=[
  ['high','高清','固定原生清晰度与完整阴影'],
  ['auto','自动平衡','允许自动调整与恢复 3D 分辨率'],
  ['smooth','流畅','固定较低分辨率与简化阴影'],
];
function setQualityMode(mode){
  performanceSuggested=false;persistSettings({qualityMode:mode});
}
function updateQualityStatus(){
  const status=$('quality-status');if(!status)return;
  const text=t('当前渲染比例：{percent}% · 阴影：{shadow}',{percent:Math.round(view.quality.ratio/(window.devicePixelRatio||1)*100),shadow:t(qualityMode==='smooth'?'简化':'完整')});if(status.textContent!==text)status.textContent=text;
}
function toggleSound(){if(sound&&audio?.state!=='running'&&!game.paused){unlockAudio();return;}persistSettings({soundEnabled:!sound});}
function toggleMusic(){if(musicEnabled&&audio?.state!=='running'&&!game.paused){unlockAudio();return;}persistSettings({musicEnabled:!musicEnabled});}

/** 暂停和版本页共用同一个对话框；浏览升级内容时保持物理与声音暂停。 */
function setBackgroundInert(value) {
  for (const element of document.querySelectorAll('.topbar, .utility-controls, .controls, .version-button, .feedback-review, .comparison')) element.inert = value;
}

function renderVersions() {
  const content = $('version-content');
  content.replaceChildren();
  for (const release of releases) {
    const article = document.createElement('article');
    const title = document.createElement('h3');
    title.textContent = 'v'+release.version+' · '+(getLanguage()==='en'?release.titleEn:release.title);
    const updated = document.createElement('time');
    updated.dateTime=release.updatedAt;
    // 记录统一存北京时间；只确认到日期的历史记录保留原精度。
    updated.textContent=release.updatedAt.slice(0,16).replace('T',' ');
    const list = document.createElement('ul');
    for (const change of (getLanguage()==='en'?release.changesEn:release.changes)) {
      const item = document.createElement('li');
      item.textContent = change;
      list.appendChild(item);
    }
    article.append(title, updated, list);
    content.appendChild(article);
  }
  content.scrollTop = 0;
}


/** 语言切换保留对局、奖励与偏好；重绘文字和铭牌后继续停留在高级设置。 */
function localizeDocument(){
  document.documentElement.lang=getLanguage()==='en'?'en':'zh-CN';
  document.title=t('推币机 · Coin Pusher');
  document.querySelectorAll('[data-i18n]').forEach(element=>{element.textContent=t(element.dataset.i18n);});
  document.querySelectorAll('[data-i18n-aria]').forEach(element=>{element.setAttribute('aria-label',t(element.dataset.i18nAria));});
}
function changeLanguage(value){
  persistSettings({language:value});
  openMenu('advanced');if(inputMode==='keyboard')$('language').focus({preventScroll:true});
}
function menuControls(){return [...$('menu-actions').querySelectorAll('button')].filter(button=>!button.closest('.language-options'));}
function closeLanguageOptions(restoreFocus=false){
  const list=$('language-options');if(!list)return;
  list.hidden=true;$('language').setAttribute('aria-expanded','false');
  if(restoreFocus)$('language').focus({preventScroll:true});
}
function languageSetting(){
  const row=document.createElement('div');row.className='language-setting';
  const name=document.createElement('span');name.id='language-label';name.textContent=t('语言');
  const picker=document.createElement('div');picker.className='language-picker';
  const button=document.createElement('button');button.id='language';button.className='language-button';
  button.textContent=LANGUAGES.find(([value])=>value===getLanguage())[1];button.setAttribute('aria-label',t('语言')+t('：')+button.textContent);
  button.setAttribute('aria-haspopup','listbox');button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','language-options');
  const list=document.createElement('div');list.id='language-options';list.className='language-options';list.hidden=true;
  list.setAttribute('role','listbox');list.setAttribute('aria-labelledby','language-label');
  // 浮层保留设置面板高度；按面板可见空间选择上下方向，新增语言在列表内滚动。
  for(const[value,text]of LANGUAGES){
    const option=document.createElement('button');option.className='language-option';option.textContent=text;option.lang=value;option.tabIndex=-1;
    option.setAttribute('aria-label',text);option.setAttribute('role','option');option.setAttribute('aria-selected',String(value===getLanguage()));
    option.addEventListener('click',()=>changeLanguage(value));list.appendChild(option);
  }
  const open=focus=>{
    list.hidden=false;button.setAttribute('aria-expanded','true');
    const card=picker.closest('.menu-card').getBoundingClientRect(),anchor=button.getBoundingClientRect();
    const below=card.bottom-anchor.bottom-12,above=anchor.top-card.top-12;
    const upward=below<Math.min(200,list.scrollHeight)&&above>below;
    list.classList.toggle('opens-up',upward);list.style.maxHeight=Math.max(44,Math.min(200,upward?above:below))+'px';
    if(focus)list.querySelector('[aria-selected="true"]').focus();
  };
  button.addEventListener('click',()=>{if(list.hidden)open(inputMode==='keyboard');else closeLanguageOptions();});
  picker.addEventListener('keydown',event=>{
    updateInputHints('keyboard');const key=event.key;
    if(['ArrowDown','ArrowUp','Home','End'].includes(key)){
      event.preventDefault();event.stopPropagation();
      if(list.hidden){open(true);return;}
      const options=[...list.children],active=options.indexOf(document.activeElement),index=active<0?options.findIndex(option=>option.getAttribute('aria-selected')==='true'):active;
      options[key==='Home'?0:key==='End'?options.length-1:(index+(key==='ArrowUp'?-1:1)+options.length)%options.length].focus();
    }else if(key==='Escape'&&!list.hidden){event.preventDefault();event.stopPropagation();closeLanguageOptions(true);}
    else if(key==='Tab'&&!list.hidden)closeLanguageOptions(true);
  });
  picker.append(button,list);row.append(name,picker);return row;
}
function openMenu(mode = 'pause') {
  setPaused(true);setBackgroundInert(true);
  menuMode=mode;$('menu').hidden=false;
  const titles={cheat:'作弊菜单',advanced:'高级设置',quality:'画质模式',version:'版本信息',restart:'重新开局？',pause:'休息一下'};
  $('menu-title').textContent=t(titles[mode]??titles.pause);
  const descriptions={
    cheat:t('奖励在继续游玩后依次执行 · 待执行 {count} 项',{count:game.cheatQueue.length}),
    advanced:t('在画质模式中选择是否允许自动调节。选择会保存在此设备。'),
    quality:t('高清与流畅保持固定画质；自动平衡允许根据运行情况调整分辨率。'),
    version:t('推币机 · 当前版本 v{version}',{version:appVersion}),
    restart:t('本局进度将重置，从 50 枚硬币开始。'),pause:t('硬币会在这里等你。')
  };
  $('menu-description').textContent=descriptions[mode]??descriptions.pause;
  $('version-content').hidden=mode!=='version';if(mode==='version')renderVersions();
  const actions=mode==='cheat'?[
    ['增加 100 枚可用币',()=>{game.addCheatCoins();updateUI();refreshCheat(0);}],
    ['无限投币',()=>{game.infiniteCoins=!game.infiniteCoins;updateUI();refreshCheat(1);}],
    ['随机 SPIN',()=>{game.queueCheatReward('spin');refreshCheat(2);}],
    ['全盘奖（100 枚投放）',()=>{game.queueCheatReward('allJackpot');refreshCheat(3);}],
    ['火车大奖',()=>{game.queueCheatReward('train');refreshCheat(4);}],
    ['返回',()=>openMenu()]
  ]:mode==='advanced'?[
    ['画质模式',()=>openMenu('quality')],
    ['显示帧率',toggleFps],
    ['显示金币数',toggleCoinCount],
    ['返回',()=>openMenu()]
  ]:mode==='quality'?[
    ...QUALITY_OPTIONS.map(([value,label],index)=>[label,()=>{setQualityMode(value);openMenu('quality');focusMenu(index);}]),
    ['返回',()=>openMenu('advanced')]
  ]:mode==='version'?[
    ['返回',closeMenu]
  ]:mode==='restart'?[
    ['确认重新开局',()=>{game.reset();$('toast').classList.remove('visible');closeMenu();updateUI();}],
    ['返回',()=>openMenu()]
  ]:[
    [sound?'音效：开启':'音效：关闭',()=>{toggleSound();openMenu();focusMenu(0);}],
    [musicEnabled?'背景音乐：开启':'背景音乐：关闭',()=>{toggleMusic();openMenu();focusMenu(1);}],
    ['重新开局',()=>openMenu('restart')],
    ['高级设置',()=>openMenu('advanced')],
    ...(cheatEnabled?[['作弊菜单',()=>openMenu('cheat')]]:[]),
    ['返回',closeMenu]
  ];
  const root=$('menu-actions');root.replaceChildren();root.classList.remove('hover-ready');
  let qualityGroup;
  if(mode==='quality'){
    qualityGroup=document.createElement('div');qualityGroup.className='quality-options';qualityGroup.setAttribute('role','radiogroup');qualityGroup.setAttribute('aria-label',t('画质模式'));root.appendChild(qualityGroup);
  }
  for(const[index,[label,action]]of actions.entries()){
    if(mode==='advanced'&&index===actions.length-1)root.appendChild(languageSetting());
    const button=document.createElement('button');button.textContent=t(label);
    if(mode==='advanced'&&index===0){const value=document.createElement('span');value.className='setting-value';value.textContent=t(QUALITY_OPTIONS.find(([value])=>value===qualityMode)[1]);button.appendChild(value);}
    if(mode==='advanced'&&index>0&&index<3){button.setAttribute('role','switch');button.setAttribute('aria-checked',String([null,showFps,showCoinCount][index]));}
    if(mode==='cheat'&&index===1){button.setAttribute('role','switch');button.setAttribute('aria-checked',String(game.infiniteCoins));}
    if(mode==='quality'&&index<3){
      button.className='quality-option';button.setAttribute('role','radio');button.setAttribute('aria-checked',String(QUALITY_OPTIONS[index][0]===qualityMode));
      const description=document.createElement('small');description.textContent=t(QUALITY_OPTIONS[index][2]);button.appendChild(description);
    }
    button.addEventListener('click',action);(mode==='quality'&&index<3?qualityGroup:root).appendChild(button);
    if((mode==='advanced'&&index===0)||(mode==='quality'&&index===2)){const status=document.createElement('p');status.id='quality-status';status.className='quality-status';root.appendChild(status);updateQualityStatus();}
  }
  focusMenu(0);document.querySelector('.menu-card').scrollTop=0;
}

function focusMenu(index){(inputMode==='keyboard'?menuControls()[index]:document.querySelector('.menu-card')).focus({preventScroll:true});}
function refreshCheat(index){openMenu('cheat');focusMenu(index);}

/** 以最近使用的输入方式更新提示，触屏电脑也可随时切回键盘。 */

function updateInputHints(mode = inputMode) {
  inputMode=mode;$('game').dataset.input=mode;
  $('input-hint').textContent=t(mode==='touch'?'轻触投一枚 · 长按连投 · 松手停止':'点击或 Enter / 空格投币 · 按住连投 · Esc 暂停');
  $('menu-hint').textContent=t(mode==='touch'?'轻触选择 · 内容可上下滑动':'↑ ↓ / Tab 选择 · Enter 确认 · Esc 返回');
  previousUI='';if(game){updateUI();updateAudioIndicators();}
}

function syncFullscreen() {
  const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  $('fullscreen').querySelector('span').textContent = t(active ? '退出全屏' : '全屏游玩');
  $('fullscreen').setAttribute('aria-label', t(active ? '退出全屏' : '全屏游玩'));
  $('fullscreen').setAttribute('aria-pressed', String(active));
  clearInput();
  requestAnimationFrame(() => view.resize());
}

function drop() {
  if (game.paused) return;
  if(game.snapshot().canRestart){openMenu('restart');return;}
  unlockAudio();
  if (!game.drop()) {
    if (game.rewardLocked) toast('奖励发放中，暂停投币，发放完成后继续');
    else if (game.balance === 0 && !game.infiniteCoins) toast('硬币用完了，等待落币或在暂停菜单重新开局');
  }
}

function bindControls() {
  bindSettingsLifecycle(settingsStore,applySettings);
  updateInputHints();
  document.addEventListener('pointerdown', event => {
    const mode = event.pointerType === 'touch' || event.pointerType === 'pen' ? 'touch' : 'mouse';
    if (mode !== inputMode) updateInputHints(mode);
    if(!event.target.closest?.('.language-picker'))closeLanguageOptions();
  }, { capture: true, passive: true });
  const activateSound=event=>{
    // 待启动的声音按钮由自身click处理，避免首次点击被当成关闭开关。
    if(event.target.closest?.('#music,#sound'))return;
    unlockAudio();
  };
  // 触屏的用户激活发生在抬手阶段；投币按下会 preventDefault，必须直接覆盖结束事件。
  for(const name of ['pointerdown','touchstart','pointerup','touchend']){
    document.addEventListener(name,activateSound,{capture:true,passive:true});
  }
  document.addEventListener('click',activateSound,true);
  document.addEventListener('keydown',activateSound,true);

  window.addEventListener('keydown', event => {
    if (inputMode !== 'keyboard') updateInputHints('keyboard');
    const key = event.key;
    const code = event.keyCode;
    const back = key === 'Escape' || key === 'BrowserBack' || code === 4 || code === 461;
    const confirm = key === 'Enter' || key === ' ' || code === 23;
    if (window.__coinPusherLegacyNotice?.isOpen?.()) {
      if (back) { event.preventDefault(); window.__coinPusherLegacyNotice.cancel(); }
      return;
    }
    if (menuMode) {
      if (back) { event.preventDefault(); if (menuMode === 'version' || menuMode === 'pause') closeMenu(); else if(menuMode==='quality')openMenu('advanced');else openMenu(); }
      else if (['ArrowUp', 'ArrowDown', 'Tab'].includes(key)) {
        event.preventDefault();
        // 版本内容可聚焦并用上下键滚动；Tab 在内容和返回按钮之间循环。
        if (key !== 'Tab' && document.activeElement === $('version-content')) {
          $('version-content').scrollBy(0, key === 'ArrowUp' ? -80 : 80);
          return;
        }
        const buttons = [...(menuMode === 'version' ? [$('version-content')] : []), ...menuControls()];
        const i = buttons.indexOf(document.activeElement);
        const direction = key === 'ArrowUp' || event.shiftKey ? -1 : 1;
        buttons[i<0?(direction<0?buttons.length-1:0):(i + direction + buttons.length) % buttons.length].focus();
      } else if (confirm) {
        event.preventDefault();
        if (!event.repeat && $('menu-actions').contains(document.activeElement)) document.activeElement.click();
      }
      return;
    }
    if (back) { event.preventDefault(); openMenu(); return; }
    if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key)) {
      event.preventDefault();
      const current=document.activeElement?.id;
      const navigation={drop:{ArrowUp:'pause',ArrowDown:'fullscreen',ArrowLeft:'outlet-toggle',ArrowRight:'music'},'outlet-toggle':{ArrowUp:'music',ArrowDown:'fullscreen',ArrowLeft:'sound',ArrowRight:'drop'},pause:{ArrowUp:'version-button',ArrowDown:'drop',ArrowLeft:'sound',ArrowRight:'music'},music:{ArrowRight:'sound',ArrowDown:'outlet-toggle',ArrowUp:'version-button',ArrowLeft:'sound'},sound:{ArrowLeft:'music',ArrowDown:'pause',ArrowRight:'music',ArrowUp:'version-button'},fullscreen:{ArrowUp:'drop',ArrowDown:'version-button',ArrowLeft:'sound',ArrowRight:'music'},'version-button':{ArrowDown:'pause',ArrowUp:'fullscreen',ArrowLeft:'music',ArrowRight:'sound'}};
      const next = $(navigation[current]?.[key]??'drop');
      (next.hidden ? $('drop') : next).focus({preventScroll:true});
    } else if (confirm) {
      // 确定键激活当前按钮；遥控器 keyCode 23 与 Enter 共用，长按只重复投币。
      if (document.activeElement?.tagName === 'BUTTON' && document.activeElement !== $('drop')) { event.preventDefault();if(!event.repeat)document.activeElement.click();return; }
      event.preventDefault();
      if (!keys.has('drop')) { drop(); holdStart = game.time; }
      if (menuMode) return;
      keys.add('drop'); $('drop').classList.add('pressed');
    }
  });
  window.addEventListener('keyup', event => {
    keys.delete(event.key);
    if (event.key === 'Enter' || event.key === ' ' || event.keyCode === 23) { keys.delete('drop'); if(activeDropPointer===null)$('drop').classList.remove('pressed'); }
  });
  const button = $('drop');
  // 每次手势只接受一根手指；取消、丢失捕获、切后台均结束连投。
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || activeDropPointer !== null || game.paused) return;
    event.preventDefault();
    button.focus({ preventScroll: true });
    drop();
    if (menuMode) return;
    activeDropPointer = event.pointerId;
    button.setPointerCapture(event.pointerId);
    holdStart = game.time;
    button.classList.add('pressed');
  });
  const endHold = event => {
    if (event.pointerId !== activeDropPointer) return;
    activeDropPointer = null;
    if (!keys.has('drop')) button.classList.remove('pressed');
  };
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(name, endHold);
  button.addEventListener('contextmenu', event => event.preventDefault());
  button.addEventListener('click', event => { if (event.detail === 0) drop(); });
  $('pause').addEventListener('click', () => openMenu());
  $('outlet-toggle').addEventListener('click', () => {
    if(!game.toggleOutlet())return;
    updateUI();requestFrame();
    if(!persistGame())toast('进度暂时无法保存，请稍后再试。',4);
  });
  $('version-button').textContent=`v${appVersion}`;
  $('version-button').addEventListener('click',()=>openMenu('version'));
  $('menu-actions').addEventListener('pointermove',event=>{if(event.pointerType==='mouse'&&(event.movementX||event.movementY))$('menu-actions').classList.add('hover-ready');});
  $('sound').addEventListener('click', toggleSound);
  $('music').addEventListener('click', toggleMusic);
  $('fullscreen').hidden = !(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  for (const name of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(name, syncFullscreen);
  syncFullscreen();
  $('fullscreen').addEventListener('click', async () => {
    const fullscreen = document.fullscreenElement || document.webkitFullscreenElement;
    const action = fullscreen ? (document.exitFullscreen || document.webkitExitFullscreen) : ($('game').requestFullscreen || $('game').webkitRequestFullscreen);
    if (!action) { toast('当前环境请使用浏览器全屏模式'); return; }
    try { await action.call(fullscreen ? document : $('game')); }
    catch { toast('暂时无法切换全屏，请使用浏览器全屏模式'); }
  });
  bindPageLifecycle({backgroundTest,
    suspend:()=>{if(!menuMode)openMenu();else setPaused(true);},
    resume:requestFrame,
    contextLost:()=>toast('画面暂时中断，正在恢复。',3),
    contextRestored:()=>{if(collectDiagnostics)gpu=new GpuTimer(view.renderer);toast('画面已恢复，可继续游玩。',3);requestFrame();},
    contextFailed:()=>{$('error-message').textContent=t('画面暂时无法恢复，请重新加载游戏。');$('error').hidden=false;}
  });
}


/** 倍率读取实际画布采样密度；金币统计覆盖机内、列车载币和入袋飞币。 */
function updateRuntimeStats(){
  if(!game||!$('fps-stat')||!$('coin-count-stat'))return;
  $('fps-unit').hidden=game.paused;
  $('fps-stat').hidden=!showFps;$('coin-count-stat').hidden=!showCoinCount;
  const write=(id,text)=>{const el=$(id);if(el.textContent!==text)el.textContent=text;};
  if(showFps){
    write('fps-value',game.paused?t('暂停'):frameRate.value===null?'—':String(Math.round(frameRate.value)));
    write('fps-ratio',`×${Number(view.quality.ratio.toFixed(2))}`);
  }
  if(showCoinCount)write('coin-count-value',String(game.coins.length+game.trainCargo.reduce((sum,car)=>sum+car.length,0)+game.flights.length));
}

function updateUI() {
  updateQualityStatus();updateRuntimeStats();
  const state=game.snapshot(),pending=state.spinOutstanding,stage=state.rewardStage;
  const resultVisible=game.time<rewardNotice.until&&rewardNotice.priority>=2;
  const spinHidden=(!stage&&!pending)||(resultVisible&&!pending);
  const descriptions={screen:'屏幕开奖中',xiaomali:'小玛丽转盘',train:'大奖专列停靠',release:game.rewardJob?.lineRelease?'连线奖 · 投放中':game.rewardJob?.direct?'全盘奖 · 100 枚投放中':game.rewardJob?.total===60?'大奖卸币中':'奖励投币中'};
  const spinText=pending?t('已开奖 {drawn}/{accepted} · 待开 {pending} 次',{drawn:state.spinBatch.drawn,accepted:state.spinBatch.accepted,pending}):t(descriptions[stage]??'');
  const spinUI=spinHidden+'|'+spinText;
  if(spinUI!==previousSpinUI){$('spin-status').hidden=spinHidden;$('spin-status').textContent=spinText;previousSpinUI=spinUI;}
  const hash=[state.balance,state.won,state.canRestart,state.rewardLocked,state.infiniteCoins,state.outletPaused,Math.round(state.aim*10),game.paused,getLanguage()].join('|');
  if(hash!==previousUI){
    $('balance').textContent=state.balance;$('balance-label').textContent=t(state.infiniteCoins?'无限投币':'可用币');$('won').textContent=state.won;
    const empty=state.balance===0&&!state.infiniteCoins;
    $('drop-title').textContent=t(state.canRestart?'再来一局':state.rewardLocked?'奖励发放中':empty?'等待落币':'投入一枚');
    document.querySelector('.drop-sub').textContent=state.canRestart?t('本局入袋 {count} 枚',{count:state.won}):state.rewardLocked?t('发放完成后继续投币'):empty?t('在途硬币与奖励继续结算'):t(inputMode==='touch'?'长按连投 · 松手停止':'按住连投 · 松开停止');
    $('drop').setAttribute('aria-label',state.canRestart?t('重新开局'):state.rewardLocked?t('奖励发放中，暂停投币'):empty?t('等待在途硬币与奖励结算'):state.infiniteCoins?t('投入一枚硬币，无限投币'):t('投入一枚硬币，可用 {count} 枚',{count:state.balance}));
    $('outlet-toggle').disabled=game.paused;
    $('outlet-toggle').setAttribute('aria-pressed',String(state.outletPaused));
    $('outlet-toggle').setAttribute('aria-label',t(state.outletPaused?'继续出币口左右摆动':'暂停出币口左右摆动'));
    $('outlet-icon').textContent=state.outletPaused?'↔':'Ⅱ';
    $('outlet-title').textContent=t(state.outletPaused?'继续摆动':'暂停摆动');
    $('outlet-state').textContent=t(state.outletPaused?'已固定位置':'左右摆动中');
    previousUI=hash;
  }
}

function percentile(data, p) {
  if (!data.length) return 0;
  const sorted = data.slice().sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * p)];
}

/** 仅诊断地址暴露有界运行读数；记录数据独立于玩家界面。 */
function telemetry() {
  if(!collectDiagnostics)return;
  const report = {
    ...game.snapshot(),
    elapsed,
    frames: samples.length,
    frameP50: percentile(samples, 0.5),
    frameP95: percentile(samples, 0.95),
    physicsP95: percentile(physicsSamples, 0.95),
    renderP95: percentile(renderSamples,.95),batchedMeshes:view.batchedMeshes,
    drawCalls: view.renderer.info.render.calls,
    triangles: view.renderer.info.render.triangles,
    resources:{...view.renderer.info.memory,programs:view.renderer.info.programs.length,glowBatches:view.glowBatch.pool.length,bodies:game.world.bodies.length},
    viewport:{width:innerWidth,height:innerHeight,stageWidth:$('game').clientWidth,stageHeight:$('game').clientHeight,sceneWidth:$('scene').clientWidth,sceneHeight:$('scene').clientHeight,inputMode},
    renderQuality:{ratio:view.quality.ratio,ceiling:view.quality.ceiling,screenRatio:window.devicePixelRatio,bufferWidth:view.renderer.domElement.width,bufferHeight:view.renderer.domElement.height},
    webgl: view.renderer.capabilities.isWebGL2 ? 2 : 1,
    experience:EXPERIENCE, layoutSeed:game.activeLayoutSeed, version: appVersion, spinEntries:game.spinEntries,
    startup,
    gpu:{available:!!gpu?.ext,p95:percentile(gpu?.samples??[],.95),samples:gpu?.samples.length??0,disjoint:gpu?.disjointCount??0},
    qualityMode,performanceNeverRemind,performancePromptShown,language:getLanguage(),
    audio:{effectsEnabled:sound,trainPlaying:!!machineAudio?.train,trainRate:machineAudio?.train?.source.playbackRate.value??0,trainGain:machineAudio?.train?.gain.gain.value??0,trainStarts:machineAudio?.trainStarts??0,recordingsReady:!!machineAudio?.recordings,recordingsFailed:machineAudio?.recordingFailed??false,recordedPlays:machineAudio?.recordedPlays??0,musicReady:backgroundMusic?.ready??false,musicGain:backgroundMusic?.gain.gain.value??0,musicEnabled,musicFailed:backgroundMusic?.failed??false,musicVoices:backgroundMusic?.source?1:0,state:audio?.state??'locked',played:machineAudio?.counts??{},contactSurfaces:machineAudio?.contactCounts??{},received:machineAudio?.received??{},limited:machineAudio?.limited??{},stolenVoices:machineAudio?.stolenVoices??0,voices:machineAudio?.voices.size??0},
    visual:{machineTitleLanguage:view.titleLanguage,lampMode:view.lamps[0]?.mode,lampLevels:view.lamps.filter(l=>l.bulb.position.x===-4).map(l=>Number(l.power.toFixed(3))),walletTarget:view.walletTarget.toArray(),spinGlow:view.spinHalo.material.opacity,railX:view.spinCarriage.position.x,gateX:view.spin.position.x,rewardLights:view.lamps.filter(l=>l.sprite.material.opacity>.7).length,screen:{grid:view.game.screen.grid,bases:view.game.screen.bases,pools:view.game.screen.pools,bonus:view.game.screen.bonus?.kind??null,result:view.game.screen.result},screenSignature:view.screenSignature,outletX:view.outlet.position.x,nozzleAngle:view.nozzle.rotation.z},
    events: game.events.slice(-8),
  };
  if (diagnostics) {
    $('diagnostics').hidden = false;
    $('diagnostics').textContent = JSON.stringify(report, null, 2);
  }
  report.visual.deckStyle=view.deckStyle;
  window.coinPusherReport = report;
  if (window.CoinPusherHost && typeof window.CoinPusherHost.report === 'function') window.CoinPusherHost.report(JSON.stringify(report));
  return report;
}

function animate(now) {
  animationFrame=null;
  if(document.hidden&&!backgroundTest)return;
  if(game.paused){view.render();updateUI();telemetry();return;}
  // 120Hz 显示器也按 60 帧绘制，物理仍使用固定 1/60 秒步长。
  if(!shouldRenderFrame(now,nextRenderTime)){requestFrame();return;}
  nextRenderTime=nextFrameDeadline(nextRenderTime,now);
  const delta = Math.min(0.1, Math.max(0, (now - frameTime) / 1000));
  const frameMs = now - frameTime;
  frameTime = now;
  let physicsMs=0,physicsSteps=0;const trainAngle=game.trainAngle;
  if (!game.paused && (!document.hidden || backgroundTest)) {
    elapsed += delta;
    // 最多补六步，后台返回时由生命周期入口清空累计时间。
    accumulator = Math.min(accumulator + delta, CONFIG.step * 6);
    const start = performance.now();
    while (accumulator >= CONFIG.step) {


      if ((keys.has('drop') || activeDropPointer !== null) && game.time - holdStart >= CONFIG.holdDelay && game.time - game.lastDrop >= CONFIG.cooldown) game.drop();
      if (benchmark && game.spent < Number(params.get('limit') || 50) && game.time > 1 && (game.balance > 0 || game.infiniteCoins) && game.time - game.lastDrop > 0.48) { game.drop(); }
      game.step();physicsSteps++;
      accumulator -= CONFIG.step;
    }
    physicsMs=performance.now()-start;
    if (collectDiagnostics && elapsed > 3) {
      samples.push(frameMs); physicsSamples.push(performance.now() - start);
      if (samples.length > 600) samples.shift();
      if (physicsSamples.length > 600) physicsSamples.shift();
    }
  }
  // 专列接车阶段的实际位移驱动声音；三节车厢依次到站，卸币时轮轨声淡出。
  const trainMoving=sound&&audio?.state==='running'&&game.rewardJob?.stage==='train';
  if(!trainMoving)machineAudio?.setTrain(0);
  else if(physicsSteps)machineAudio?.setTrain((game.trainAngle-trainAngle)/(physicsSteps*CONFIG.step),trainPose(game.trainAngle).x/7);
  backgroundMusic?.setTrainMoving(trainMoving);
  if(qualityMode==='high'&&!performanceNeverRemind&&!performancePromptShown&&!benchmark&&!demo&&performanceProbe.observe(frameMs))performanceSuggested=true;
  // 等用户松开投币且开奖结束再展示，避免打断按住连投和大奖反馈。
  if(performanceSuggested&&!game.rewardJob&&!keys.has('drop')&&activeDropPointer===null){performanceSuggested=false;performancePromptShown=true;toast(t('当前帧率偏低，可在高级设置中调整画质模式。'));}
  if(view.quality.observe(frameMs,physicsMs,elapsed>3&&!game.paused&&!document.hidden,physicsSteps)){view.resize();updateQualityStatus();toast(t('渲染比例已调整至 {percent}%',{percent:Math.round(view.quality.ratio/(window.devicePixelRatio||1)*100)}));}
  gpu?.begin(elapsed>3);const renderStart=performance.now();view.render();gpu?.end();
  if(showFps)frameRate.frame(performance.now());
  if(collectDiagnostics){renderSamples.push(performance.now()-renderStart);if(renderSamples.length>600)renderSamples.shift();}
  uiElapsed += delta;
  if (uiElapsed > 0.1) { updateUI(); uiElapsed = 0; }
  if(toastVisible&&game.time>rewardNotice.until){toastElement.classList.remove('visible');toastVisible=false;}
  if(rewardFlashVisible&&game.time>flashUntil){rewardStat.classList.remove('flash');rewardFlashVisible=false;}
  telemetryTimer += delta;
  if (telemetryTimer > 1) { telemetry(); telemetryTimer = 0; }
  checkpointWriter.schedule(now);
  if(benchmark&&params.has('sample')&&elapsed>=Number(params.get('sample'))){setPaused(true);telemetry();return;}
  requestFrame();
}

/** 独立复核入口，普通试玩不显示这些控件；复用正式声音、命中与开奖路径。 */
function bindFeedbackReview(){
  if(params.get('demo')!=='feedback')return;
  const panel=document.createElement('aside');panel.className='feedback-review';panel.setAttribute('aria-label',t('奖励反馈复核'));panel.dataset.i18nAria='奖励反馈复核';
  const actions=[
    ['金属碰桩',()=>{if(sound)machineAudio?.play({type:'peg',impactSpeed:6});}],
    ['贴柱落币复核',()=>{game.reset();game.gatePhase=0;const coin=game.addCoin(.25,CONFIG.gateY+.7,CONFIG.boardZ,{vertical:true});coin.body.velocity.set(0,-3.6,0);}],
    ['队列压测 12 次',()=>{game.reset();for(let i=0;i<12;i++){const coin=game.addCoin(spinPosition(game.time,game.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});game.crossSpin(coin);}}],
    ['全盘奖演示',()=>{game.reset();game.queueCheatReward('allJackpot');}],
    ['侧槽下落定格',()=>{game.reset();for(const side of[-1,1])game.addCoin(side*(CONFIG.lowerHalfWidth+CONFIG.halfWidth)/2,.3,2,{seed:true});game.addCoin(0,.3,CONFIG.front+.4,{seed:true});for(let i=0;i<12;i++)game.step();setPaused(true);}],
    ['大奖专列',()=>{game.reset();game.startJackpot();}],
    ['小玛丽演示',()=>{game.reset();const coin=game.addCoin(spinPosition(game.time,game.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});game.crossSpin(coin);game.spinQueue[0].forcedGrid=['magician','coin','chest','token','magician','wing','wheel','coin','magician'];game.advanceRewards(0);}],
    ['密集音效与大奖',()=>{game.reset();if(sound)for(let i=0;i<16;i++)machineAudio?.hit('peg',.22);for(let i=0;i<12;i++){const coin=game.addCoin(spinPosition(game.time,game.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});game.crossSpin(coin);}game.startJackpot();}],
    ['入袋飞币定格',()=>{game.reset();game.addCoin(0,-1.215,CONFIG.front+.4,{seed:true});game.rewardJob={stage:'screen',grid:['coin','wing','token','chest','coin','wing','wheel','token','chest'],started:game.time,duration:99};for(let i=0;i<31;i++)game.step();setPaused(true);} ],
    ['入袋到账定格',()=>{game.reset();game.addCoin(0,-1.215,CONFIG.front+.4,{seed:true});game.rewardJob={stage:'screen',grid:['coin','wing','token','chest','coin','wing','wheel','token','chest'],started:game.time,duration:99};for(let i=0;i<49;i++)game.step();setPaused(true);} ],
    ...[['摆嘴左',-.72],['摆嘴居中',0],['摆嘴右',.72]].map(([label,angle])=>[label,()=>{game.phase=Math.asin(angle/.72)-game.outletTime*Math.PI*2/4.6;setPaused(true);}]),
    ['定格 / 继续',()=>setPaused(!game.paused)],
  ];
  for(const[label,action]of actions){const button=document.createElement('button');button.dataset.i18n=label;button.textContent=t(label);button.addEventListener('click',async()=>{if(label!=='定格 / 继续'){setPaused(false);unlockAudio();if((sound||musicEnabled)&&audio?.state==='suspended')await audio.resume();}action();});panel.appendChild(button);}
  $('hud').appendChild(panel);
}

/** 对照模式保留固定种子并重开，实验参数只来自当前链接。 */
function bindComparison(){
  if(!EXPERIENCE.compare)return;
  const panel=document.createElement('aside');panel.className='comparison';
  const label=document.createElement('label'),caption=document.createElement('span');caption.dataset.i18n='体验对照 ';caption.textContent=t('体验对照 ');label.appendChild(caption);
  const select=document.createElement('select');select.setAttribute('aria-label',t('体验对照方案'));select.dataset.i18nAria='体验对照方案';
  for(const[value,text]of [['classic','原版声音与画面'],['improved','接触音效与清晰视角'],['physics','实验：碰撞手感'],['deep','实验：台面加深20%']]){
    const option=document.createElement('option');option.value=value;option.textContent=t(text);option.dataset.i18n=text;select.appendChild(option);
  }
  select.value=EXPERIENCE.mode;
  select.addEventListener('change',()=>{const url=new URL(location.href);url.searchParams.set('compare',select.value);if(!url.searchParams.has('layout'))url.searchParams.set('layout','42');location.href=url.href;});
  label.appendChild(select);panel.appendChild(label);
  const note=document.createElement('small');note.dataset.i18n='切换方案会按相同布局重新开局';note.textContent=t('切换方案会按相同布局重新开局');panel.appendChild(note);$('hud').appendChild(panel);
}

async function boot(){
try {
  if(params.get('demo')==='loading')return;
  const assets=new SceneAssets((loaded,total)=>{
    $('loading-message').textContent=t('正在布置机台 · {loaded} / {total}',{loaded,total});
    $('loading-progress').value=loaded; $('loading-progress').max=total;
  });
  assets.preload();
  await initPhysics();
  startup.physicsMs=performance.now();
  const seed = benchmark && params.get('coins') === '300' ? 287 : CONFIG.seedCoins;
  const checkpoint=loadCheckpoint(checkpointKey);
  game = new Game({ seed, onEvent, onImpact:EXPERIENCE.contacts?onImpact:null, layoutSeed: params.has('layout') ? Number(params.get('layout')) : EXPERIENCE.compare?42:undefined,checkpoint });
  checkpointWriter=new CheckpointWriter(checkpointKey,game);
  if(params.get('demo')==='jackpot'){game.startJackpot();}
  if(['wheel','screen'].includes(params.get('demo'))){const coin=game.addCoin(spinPosition(game.time,game.gatePhase),CONFIG.gateY-.01,CONFIG.boardZ,{vertical:true});game.crossSpin(coin);}
  startup.layoutMs=performance.now();
  view = new View($('scene'), game, requestFrame, assets);
  view.setQualityMode(qualityMode);
  if(collectDiagnostics)gpu=new GpuTimer(view.renderer);
  startup.sceneMs=performance.now();
  await view.assets.ready();
  startup.assetsMs=performance.now();
  $('loading-message').textContent=t('正在点亮机台…');
  // 先让加载状态绘制一帧，再完成纹理上传、着色器编译及金币首帧实例更新。
  await new Promise(requestAnimationFrame);
  view.render();
  await new Promise(requestAnimationFrame);
  bindControls();
  bindFeedbackReview();
  bindComparison();
  if(checkpoint||document.hidden)openMenu();else persistGame();
  // 音频在首次手势后才初始化：避免开局就下载 1.4MB 音频素材，占用首屏带宽。
  updateAudioIndicators();
  updateUI();
  startup.readyMs=performance.now();
  bootReady=true;
  $('loading').hidden = true;
  $('game').setAttribute('aria-busy','false');
  telemetry();
  // 初始化耗时属于加载阶段，首帧从当前时刻开始计时。
  frameTime=performance.now();nextRenderTime=frameTime;
  requestFrame();
} catch (error) {
  $('loading').hidden = true;
  $('game').setAttribute('aria-busy','false');
  $('error').hidden = false;
  $('error-message').textContent = t(error.message);
  console.error(error);
}

}
boot();
