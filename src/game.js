import * as CANNON from 'cannon-es';
import { PhysicsWorld } from './physics.js';
import { drainSurface } from './drain.js';
import {lowerWidthAt,lowerSurface,sideCoverSurface,sideChannelOuter,upperWingSurface,DECK_WIDTHS,wingReturnSurface,CONTROL_PANEL,rearShoulders,feedReceiverSurface,controlEdgeSurface,FEED_COLUMN,FEED_RECEIVER,SIDE_CHANNEL,lowerSections,sideChannelEndSurface,sideGlassSurface} from './deck.js';
import {INITIAL_COIN_COUNT, initialLayout} from './initial-layout.js';
import {EXPERIENCE, bedZ, frontZ} from './experience.js';
import {ContactMixer} from './contact.js';
import {createGameState,restoreGameState,validGameState} from './game-state.js';
import {createScreen,drawGrid,gridAll,noteInsert,resolveScreen,rollXiaomali,RULE as SCREEN_RULE} from './magic-screen.js';
export { initPhysics } from './physics.js';

/** Y 向上、Z 向玩家。几何常量同时用于渲染和碰撞，前缘是唯一获奖出口。 */
export const CONFIG = Object.freeze({
  radius: 0.29, thickness: 0.055, halfWidth: 4.25,
  front: bedZ(3.5), floorBack: -2.0, shelfTop: 0.65,
  drainStart: bedZ(SIDE_CHANNEL.startZ), ...DECK_WIDTHS, drainMouthY:-.015, drainBottom: -0.78,
  shelfHalfDepth: 2.05*EXPERIENCE.depth, pusherBack: bedZ(-2.85), stroke: 1.45*EXPERIENCE.depth, period: 4.8,
  // 固定净口持续开放，门柱显示、真实碰撞与穿越计数共用同一半宽。
  boardZ: -2.65, boardBottom: 1.42, gateY: 1.50, gateHalfWidth: 0.355,
  initialCoins: 50, seedCoins: INITIAL_COIN_COUNT,
  trainSpacing: .54, cooldown: 0.23, holdDelay: 0.4, step: 1 / 60, gravity:24,
});
/** 门柱渲染与碰撞共用尺寸；开口中的穿越检测模拟光电计数，门柱负责阻挡硬币。 */
export const SPIN_FRAME = Object.freeze({postWidth:.14,postHeight:.43,postDepth:.30,postOffsetY:-.03});
export const PEGS = [];
for (let row = 0; row < 5; row++) {
  const count = row % 2 ? 8 : 7;
  // 灯柱与最外侧桩之间保留完整币径，避免立面球形截面被两者夹住。
  const pitch=count===8?.85:.96;
  for (let col = 0; col < count; col++) PEGS.push({ x: (col - (count - 1) / 2) * pitch, y: 5.95 - row * 0.72, z: CONFIG.boardZ });
}
export function pusherPosition(time) {
  return CONFIG.pusherBack + CONFIG.stroke * (1 - Math.cos(time * Math.PI * 2 / CONFIG.period)) / 2;
}
/** 运动机构与发币共用姿态；释放点位于嘴部下端，初速度沿嘴部朝向。 */
export function outletPose(time, phase = 0) {
  const a=time*Math.PI*2/4.6+phase;
  const x=0, angle=Math.sin(a)*.72;
  return { x, y:7.05, z:CONFIG.boardZ, angle,
    releaseX:x+Math.sin(angle)*.45, releaseY:7.05-Math.cos(angle)*.45,
    vx:Math.sin(angle)*4.2, vy:-Math.cos(angle)*4.2 };
}
export function outletPosition(time, phase = 0) { return outletPose(time,phase).x; }
// 大魔术师奖表：九宫格符号、基础分与 JP 奖池由 magic-screen.js 维护，SPIN 命中后逐次开奖。
export const TRAIN_TRACK_LENGTH=4*3.53+2*Math.PI*1.17;
/** 以弧长相位走水平环轨：直线巡航和圆弯等速，车厢间距在弯道保持一致。 */
export function trainPose(phase) {
  const r=1.17,a=3.53,length=TRAIN_TRACK_LENGTH;
  let d=((phase%(Math.PI*2)+Math.PI*2)%(Math.PI*2))/(Math.PI*2)*length,x,z,yaw;
  if(d<a){x=d;z=r;yaw=0;}
  else if((d-=a)<Math.PI*r){yaw=d/r;x=a+r*Math.sin(yaw);z=r*Math.cos(yaw);}
  else if((d-=Math.PI*r)<2*a){x=a-d;z=-r;yaw=Math.PI;}
  else if((d-=2*a)<Math.PI*r){yaw=Math.PI+d/r;x=-a+r*Math.sin(yaw);z=r*Math.cos(yaw);}
  else{x=-a+(d-Math.PI*r);z=r;yaw=0;}
  return {x:-x,y:7.765,z:-2.85+z,yaw:Math.PI-yaw};
}
// 货厢与载币共用翻斗角度，保持卸货时的接触位置一致。
export function trainTipAngle(progress){return Math.sin(progress*Math.PI)*.85;}
// 运动门柱到灯柱的端点间隙容纳一枚硬币，防止运动学门柱把金币挤进固定灯柱。
export function spinPosition(time, phase = 0) { return Math.sin(time * Math.PI * 2 / 6.2 + phase) * (FEED_COLUMN.x-FEED_COLUMN.halfWidth-CONFIG.gateHalfWidth-SPIN_FRAME.postWidth-CONFIG.radius*2-.04); }
const coinShape = new CANNON.Cylinder(CONFIG.radius, CONFIG.radius, CONFIG.thickness, 12);
// 薄导槽将运动约束在 XY 平面；球形截面精确表示圆边，避免多边形平边把币架在桩顶。离槽恢复三维薄圆柱。
const guideCoinShape = new CANNON.Sphere(CONFIG.radius);
// 保存当前序列状态，恢复对局后从下一次抽样继续，已开奖的结果由奖励任务保留。
function randomSource(seed) { const random=()=>{random.state=(Math.imul(random.state,1664525)+1013904223)>>>0;return random.state/4294967296;};random.state=seed>>>0;return random; }

/** 在单个物理步内插值穿过门口的时刻，比较同一时刻的币心与横移开口。 */
export function gateCrossing(previous,current,endTime,dt=CONFIG.step){
  if(previous.y<CONFIG.gateY||current.y>=CONFIG.gateY)return null;
  const ratio=(previous.y-CONFIG.gateY)/(previous.y-current.y),time=endTime-dt+ratio*dt;
  return {x:previous.x+(current.x-previous.x)*ratio,z:previous.z+(current.z-previous.z)*ratio,time};
}

export class Game {
  constructor({ seed = CONFIG.seedCoins, layoutSeed, onEvent = () => {}, rewards = true, stepSize = CONFIG.step, onImpact = null, contactProfile = EXPERIENCE.physics, checkpoint = null } = {}) {
    if(checkpoint&&!validGameState(checkpoint))throw new Error('对局存档无效');
    // 浏览器默认 60Hz；电视可选择 30Hz，计分、入口插值和奖励时钟统一使用实际固定步长。
    if(stepSize!==CONFIG.step&&stepSize!==1/30)throw new Error('仅支持 60Hz 或 30Hz 固定物理步长');
    this.stepSize=stepSize;
    this.onEvent = onEvent;this.onImpact=onImpact;this.contactProfile=contactProfile;this.contacts=new ContactMixer(); this.requestedSeed=seed; this.seedCount = seed; this.layoutSeed = layoutSeed; this.rewards = rewards;
    // 新局参数由当前入口决定；旧存档恢复当前币堆，重新开局采用本次配置。
    this.resetSeed=seed;this.sequence = 0; this.reset(checkpoint);
  }
  reset(checkpoint=null) {
    this.seedCount=this.requestedSeed=this.resetSeed;this.cargoPose=null;this.cargoRotation=new CANNON.Quaternion();
    this.activeLayoutSeed = this.layoutSeed ?? Math.floor(Math.random() * 0xffffffff);
    this.random = randomSource(this.activeLayoutSeed);
    this.world?.free();
    this.contacts.clear();
    this.world = new PhysicsWorld(new CANNON.Vec3(0,-CONFIG.gravity,0),{contactProfile:this.contactProfile,onImpact:this.onImpact?e=>this.contacts.offer(e):null});
    this.coinMaterial = new CANNON.Material('coin');
    this.boardMaterial = new CANNON.Material('board');
    this.coins = []; this.time = 0; this.outletTime=0;this.outletPaused=false;this.balance = CONFIG.initialCoins; this.won = 0; this.spent = 0; this.lost = 0; this.credited = 0;
    this.infiniteCoins=false;this.cheatAdded=0;this.cheatFreeDrops=0;this.cheatQueue=[];
    this.paused = false;this.lastProgress=0; this.lastDrop = -Infinity; this.events = []; this.phase = this.random() * Math.PI * 2; this.gatePhase = this.random() * Math.PI * 2;
    this.metrics = { pegs: 0, upper: 0, lower: 0, collected: 0, paid: 0, transferred:0 };
    this.pendingWallet = []; this.flights = [];
    this.spinBatch={accepted:0,drawn:0};this.spinQueue=[];this.spinEntries=[];this.spinSequence=0;this.rewardJob=null;this.refillAt=null;this.station=0;this.lastSpin=-10;this.lastJackpot=-100;this.screen=null;this.rewardMessage='穿过 SPIN 开启大魔术师屏幕';this.rewardIssued=0;this.trainAngle=.78;this.trainLoads=[20,20,20];this.trainUnloadCar=0;this.unloadProgress=0;
    this.stats={spinsAccepted:0,spinsStarted:0,spinsDrawn:0,normalPassed:0,normalHits:0,rewardPassed:0,rewardHits:0,queuePeak:0,coinPeak:0,jackpots:0,sideLost:0};
    this.aim = outletPosition(0, this.phase);
    this.addSurface(lowerSurface(CONFIG),'floor');
    for(const side of[-1,1]){
      const {vertices,indices}=drainSurface(CONFIG,side);
      this.addSurface({vertices,indices},'drain');
      // 侧槽沿机壳内壁落下，外侧立壁一直封到回收深度，避免薄币从坡沿抛出机身。
      this.addBox([.04,.60,(CONFIG.front-CONFIG.drainStart)/2],[side*(sideChannelOuter(CONFIG)+.04),-.45,(CONFIG.front+CONFIG.drainStart)/2],'drainWall');
      // 侧槽后端同样封在机壳内，实体端板与可见深灰衬板共用尺寸。
      this.addSurface(sideChannelEndSurface(CONFIG,side),'drainEnd');
      this.addSurface(sideCoverSurface(CONFIG,side),'sideCover');
      this.addSurface(upperWingSurface(CONFIG,side),'sideCover');
      this.addSurface(wingReturnSurface(CONFIG,side),'wingReturn');
      for(const shoulder of rearShoulders(CONFIG,side))this.addSurface(shoulder,'rearHousing');
      this.addSurface(controlEdgeSurface(CONFIG,side),'sideCover');
    }
    this.addSurface(feedReceiverSurface(CONFIG),'ramp').feedGuide=true;
    // 推板碰撞裙边伸入底板，闭合零高度接缝。否则倾斜薄币可能被推板底面和底板夹住，
    // 两个相反法向反复纠正穿透，产生持续求解速度；外露台面高度保持 .65。
    const skirt=.35;
    this.pusher = this.addBox([CONFIG.upperHalfWidth, (CONFIG.shelfTop+skirt)/2, CONFIG.shelfHalfDepth], [0, (CONFIG.shelfTop-skirt)/2, pusherPosition(0)], 'upper', CANNON.Body.KINEMATIC);
    // 固定后挡板刮住回程中的上层币；否则币床随推台整体往返，无法积累前向传力。
    // 背板碰撞前面与可见背板同在 z=-2.96，覆盖接币槽后方，避免金币进入导轨背面的空腔。
    this.addBox([4.25,3.25,.10],[0,3.905,-3.06],'back').feedBack=true;
    for (const side of [-1, 1]) {
      // 完整玻璃共用轮廓，覆盖被侧翼反弹到高位的金币。
      this.addSurface(sideGlassSurface(CONFIG,side),'wall');
      this.addBox([FEED_COLUMN.halfWidth,FEED_COLUMN.halfHeight,FEED_COLUMN.halfDepth],[side*FEED_COLUMN.x,FEED_COLUMN.y,FEED_COLUMN.z],'wall');
    }
    // 薄前后限位板让立币实际碰桩，下端敞开后经金属斜导板落上活动台。
    for (const z of [CONFIG.boardZ - 0.12, CONFIG.boardZ + 0.12]) this.addBox([4.25, 2.6, 0.025], [0, 4.4, z], 'glass');
    // 斜板下沿原有 .0644 高的净空大于 .055 币厚；固定裙边挡住回程底币，保留台面 .005 的滑动净空。
    this.upperStripper=this.addBox([CONFIG.upperHalfWidth,.0675,.025],[0,.7225,-2.385],'back');
    // 侧翼横坡与钢质内沿共同回收越边币，接币面上方保持连续的返回路径。
    const pegShape = new CANNON.Sphere(.055);
    for (const p of PEGS) {
      const b = new CANNON.Body({ mass: 0, shape: pegShape }); b.position.set(p.x, p.y, p.z); b.quaternion.setFromEuler(Math.PI / 2, 0, 0); b.kind = 'peg'; b.material = this.boardMaterial; b.aabbNeedsUpdate = true; this.world.addBody(b);
    }
    this.gateBodies=[-1,1].map(side=>this.addBox([SPIN_FRAME.postWidth/2,SPIN_FRAME.postHeight/2,SPIN_FRAME.postDepth/2],[spinPosition(0,this.gatePhase)+side*(CONFIG.gateHalfWidth+SPIN_FRAME.postWidth/2),CONFIG.gateY+SPIN_FRAME.postOffsetY,CONFIG.boardZ],'gate',CANNON.Body.KINEMATIC));
    // 收集槽与可见槽底/前玻璃共用位置；真正接触槽底才锁定入袋。
    this.addBox([4.15,.045,.575],[0,-1.28,frontZ(4.08)],'collection');
    this.addBox([4.15,.40,.04],[0,-.90,frontZ(4.68)],'collectionWall');
    for(const side of[-1,1])this.addBox([.06,.385,.62],[side*4.18,-.88,frontZ(4.1)],'collectionWall');
    for(const side of[-1,1])this.addBox([CONTROL_PANEL.halfWidth-CONTROL_PANEL.innerBevel/2,.0375,.925],[side*(CONTROL_PANEL.x+CONTROL_PANEL.innerBevel/2),CONTROL_PANEL.surfaceY-.0375,CONFIG.front+.33],'control');
    if(checkpoint)restoreGameState(this,checkpoint);
    // 屏幕抽样放在铺币之后，避免改变布局随机序列影响既有布局种子的物理复现。
    else {this.seedLayout();this.loadCargo();this.screen=createScreen(this.random);this.emit('reset');}
  }
  seedLayout() {
    if(this.seedCount===CONFIG.seedCoins){
      for(const pose of initialLayout(this.random,EXPERIENCE.depth)){
        const c=this.addCoin(...pose.position,{seed:true});
        c.body.quaternion.set(...pose.rotation);
      }
      // 新生成的随机布局没有物理接触缓存。保持动态体清醒，先在静止推板上建立支撑，
      // 之后允许引擎自然休眠；提前强制休眠会在首轮唤醒时让整座高堆先自由下落再弹起。
      this.seedCount=this.coins.length;
      const observe=this.world.impactEnabled;this.world.setImpactEnabled(false);
      for(let i=0;i<120;i++)this.world.step(CONFIG.step);
      this.world.setImpactEnabled(observe);
      return;
    }
    // 先铺紧密底层，再在其上生成有支撑的错层币堆。每枚仍是独立动态刚体。
    const lower=[], upper=[];
    for(let row=0;row<6;row++)for(let col=0;col<14;col++){
      const x=-3.91+col*.585+(row%2)*.29;
      if(Math.abs(x)+CONFIG.radius<lowerWidthAt(CONFIG,.45+row*.53))lower.push([x,CONFIG.thickness/2+.001,.45+row*.53]);
    }
    for(let row=0;row<3;row++)for(let col=0;col<8;col++)upper.push([(col-3.5)*.60+(row%2?.15:-.15),CONFIG.shelfTop+CONFIG.thickness/2+.001,-1.99+row*.53]);
    const slots=[...lower,...upper];
    for(let layer=1;layer<5;layer++){
      for(const [index,base]of lower.entries())if((index*7+layer*11)%11< (layer===1?8:layer===2?4:1))slots.push([base[0]+.035*Math.sin(index),base[1]+layer*(CONFIG.thickness+.001),base[2]-.025]);
      for(const [index,base]of upper.entries())if(layer<=3 && (index+layer)%4!==0)slots.push([base[0]+.035*Math.sin(index),base[1]+layer*(CONFIG.thickness+.001),base[2]]);
    }
    for(let i=0;i<this.seedCount;i++){
      const p=slots[i%slots.length],coin=this.addCoin(p[0],p[1]+Math.floor(i/slots.length)*.28,p[2],{seed:true});
      coin.body.quaternion.setFromEuler(0,this.random()*Math.PI*2,0);
    }
    // 新局先在静止台面上消除接触间隙，再启动推板；预热不产生收益和奖励。
    for(let i=0;i<100;i++)this.world.step(CONFIG.step);
    // 保留已建立的接触与求解速度，避免首次推台重新经历休眠唤醒。
  }
  addSurface(surface,kind){
    const body=new CANNON.Body({mass:0,shape:new CANNON.Trimesh(surface.vertices,surface.indices)});
    body.kind=kind;body.material=this.boardMaterial;this.world.addBody(body);return body;
  }
  addBox(halfExtents, position, kind, type = CANNON.Body.STATIC) {
    const body = new CANNON.Body({ mass: 0, type, shape: new CANNON.Box(new CANNON.Vec3(...halfExtents)) });
    body.position.set(...position); body.kind = kind;if(type===CANNON.Body.KINEMATIC)body.allowSleep=false;if(kind==='glass'){body.collisionFilterGroup=4;body.collisionFilterMask=1;} if (['glass', 'ramp', 'gate'].includes(kind)) body.material = this.boardMaterial; body.aabbNeedsUpdate = true; this.world.addBody(body); return body;
  }
  addCoin(x, y, z, { seed = false, source = 'normal', vertical = false, cargo = null } = {}) {
    const body = cargo?.body ?? new CANNON.Body({ mass: 0.045, material: this.coinMaterial, shape: coinShape, linearDamping: 0.015, angularDamping: 1.2, allowSleep: true, sleepSpeedLimit: 0.10, sleepTimeLimit: 0.7 });
    if(!cargo)body.position.set(x, y, z); body.kind = 'coin';
    if (vertical) this.guideCoin(body);
    if (vertical) { body.quaternion.setFromEuler(Math.PI / 2, 0, 0); body.velocity.set(0, -3.6, 0); }
    const coin = cargo ?? { id: ++this.sequence, body, stages: new Set(seed ? [y>CONFIG.shelfTop?'upper':'lower'] : []) };
    body.coin=coin;
    Object.assign(coin,{outcome:null,seed,source,vertical,receiverEntering:false,spinChecked:false,lastContact:-10});
    if(cargo){coin.mode='feeding';coin.feeding={start:this.time,from:body.position.clone(),rotation:body.quaternion.clone(),duration:Math.sqrt(2*Math.max(.5,body.position.y-this.outletPose().releaseY)/CONFIG.gravity)};body.collisionFilterMask=0;body.type=CANNON.Body.KINEMATIC;}
    body.addEventListener('collide', e => {
      if (coin.outcome) return;
      const kind=e.body.kind;
      // 真实接触侧槽且已下穿台面即锁定侧损，随后滑到前方接币盘也沿用该身份。
      if(kind==='drain'&&body.position.y<-.015)coin.sideDrain=true;
      if(kind==='collection'&&body.position.z>CONFIG.front&&Math.abs(body.position.x)<=CONFIG.halfWidth){this.settle(coin,coin.sideDrain?'loss':'win');return;}
      if(seed)return;
      if (kind === 'peg') { this.mark(coin, 'pegs'); if (this.time - coin.lastContact > 0.13) { coin.lastContact = this.time; this.emit('peg', coin,{impactSpeed:e.impactSpeed}); } }
      if (kind === 'upper' && body.position.y>CONFIG.shelfTop-.06) this.mark(coin, 'upper',{impactSpeed:e.impactSpeed});
      const support=e.body.coin;
      // 接触上层币堆也算到台；统计基于支撑接触，避免只认直接撞到裸台面的币。
      if(kind==='coin'&&support?.stages.has('upper')&&body.position.y>CONFIG.shelfTop-.03&&body.position.y<1.65&&Math.abs(body.position.z-this.pusher.position.z)<CONFIG.shelfHalfDepth+.3)this.mark(coin,'upper');
      if (coin.stages.has('upper') && ((kind === 'floor'&&body.position.y<.45)||(kind==='coin'&&support?.stages.has('lower')&&body.position.y<.45&&body.position.z>-.35))) this.mark(coin, 'lower');
    });
    body.aabbNeedsUpdate = true; this.world.addBody(body); this.coins.push(coin);if(source!=='normal')this.emit('reward-drop',coin,{source,car:coin.car??0,trainAngle:this.trainAngle});return coin;
  }
  mark(coin, stage, detail={}) { if (!coin.stages.has(stage)) { coin.stages.add(stage); this.metrics[stage]++; this.emit(stage, coin,detail); } }
  /** 出币、导槽和画面共用摆动时钟；预估下一步时，定点状态保持当前方向。 */
  outletPose(ahead=0){return outletPose(this.outletTime+(this.outletPaused?0:ahead),this.phase);}
  /** 整局运行时切换出币口，推板、列车和奖励继续使用各自的正常时钟。 */
  toggleOutlet(){if(this.paused)return false;this.outletPaused=!this.outletPaused;return true;}
  /** 奖励发放期：待开奖或待出币期间锁定投币与中奖判定，避免奖励币与补投币互相滚出新奖。 */
  get rewardLocked(){return !!(this.rewardJob||this.spinQueue.length||this.cheatQueue.length);}
  drop() {
    if (this.paused || this.rewardLocked || (!this.infiniteCoins && this.balance < 1) || this.time - this.lastDrop < CONFIG.cooldown - 1e-8) return false;
    if(this.infiniteCoins)this.cheatFreeDrops++;else this.balance--;
    this.spent++; this.lastDrop = this.time;
    // 每投 10 枚让一个符号基础分 +1、每 100 枚让四个奖池各 +1；开心三十秒期间投币立即返币。
    noteInsert(this.screen);
    if(this.screen.bonus?.kind==='happy30')this.credit(SCREEN_RULE.happyReturn,'happy30');
    const pose=this.outletPose();
    const c = this.addCoin(pose.releaseX, pose.releaseY, pose.z, { vertical: true });c.body.velocity.set(pose.vx,pose.vy,0);this.emit('drop', c); return true;
  }
  /** 屏幕分值按 1 分 = 1 枚币直接计入余额；与物理币到账共用 wallet 账本，保持总数守恒。 */
  credit(amount, reason = 'screen') {
    if(!(amount > 0))return 0;
    this.balance += amount; this.won += amount; this.credited += amount; this.metrics.paid += amount;
    this.emit('payout', null, { amount, reason });
    return amount;
  }
  emit(type, coin, detail = {}) {
    if(this.restoring)return;
    if(['drop','collect','spin','reward-drop','prize','released'].includes(type))this.lastProgress=this.time;
    const event = { type, id: coin?.id ?? null, time: this.time, balance: this.balance, won: this.won, ...detail };
    this.events.push(event); if (this.events.length > 100) this.events.shift(); this.onEvent(event);
  }
  /** 落槽锁定获奖身份，飞钱包结束才增加余额；两个时点共享硬币 ID，暂停冻结队列。 */
  settle(coin, outcome) {
    if (coin.outcome) return;
    coin.outcome = outcome;
    if (outcome === 'win') {
      this.metrics.collected++; this.pendingWallet.push({ id: coin.id, at: this.time + 0.7 });
      this.flights.push({ id: coin.id, start: this.time, position: { ...coin.body.position } }); this.emit('collect', coin);
    } else { this.lost++; if(coin.sideDrain)this.stats.sideLost++; this.emit('loss', coin,{sideDrain:!!coin.sideDrain}); }
  }
  step(dt = this.stepSize) {
    if (this.paused) return;
    if (Math.abs(dt - this.stepSize) > 1e-8) throw new Error('物理模拟使用配置的固定步长');
    const next = pusherPosition(this.time + dt);
    this.pusher.position.z = pusherPosition(this.time); this.pusher.aabbNeedsUpdate = true; this.pusher.velocity.z = (next - this.pusher.position.z) / dt;
    this.gateBodies.forEach((b,i)=>{const side=i===0?-1:1;b.position.x=spinPosition(this.time,this.gatePhase)+side*(CONFIG.gateHalfWidth+SPIN_FRAME.postWidth/2);b.aabbNeedsUpdate=true;b.velocity.x=(spinPosition(this.time+dt,this.gatePhase)-spinPosition(this.time,this.gatePhase))/dt;});
    this.updateCargo();
    this.updateFeeders(dt);
    for(const c of this.coins){if(c.seed||c.feeding||c.spinChecked)continue;c.previousY=c.body.position.y;const p=c.previousPosition||(c.previousPosition={});p.x=c.body.position.x;p.y=c.body.position.y;p.z=c.body.position.z;}
    this.world.step(dt); this.pusher.position.z = next; this.time += dt;
    if(!this.outletPaused)this.outletTime+=dt;
    if(this.onImpact&&(this.seedCount===0||this.time>.35))this.contacts.flush(this.time,this.onImpact);else this.contacts.pending.clear();
    this.aim = this.outletPose().x;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const coin = this.coins[i]; const { x, y, z } = coin.body.position;
      if (!Number.isFinite(x + y + z)) throw new Error('硬币物理坐标异常');
      if (!coin.seed && !coin.feeding && !coin.spinChecked && coin.previousY>=CONFIG.gateY && y<CONFIG.gateY) this.crossSpin(coin,gateCrossing(coin.previousPosition,coin.body.position,this.time,dt));
      // 金属接币槽承接立面：先允许沿 Z 滑出，保持币面竖直；越过真实槽口后恢复自由翻转。
      // 在槽内提前恢复姿态会让薄币侧靠背板，形成导轨下方的稳定滞留。
      if(coin.vertical&&!coin.receiverEntering&&y<CONFIG.boardBottom&&Math.abs(x)<CONFIG.upperHalfWidth-CONFIG.radius-.02){coin.receiverEntering=true;coin.body.linearFactor.set(1,1,1);coin.body.wakeUp();}
      if (coin.vertical && coin.receiverEntering && z>FEED_RECEIVER.frontZ+.04) { coin.vertical = false;coin.body.removeShape(guideCoinShape);coin.body.addShape(coinShape);coin.body.collisionFilterGroup=1; coin.body.linearFactor.set(1, 1, 1); coin.body.angularFactor.set(1, 1, 1);coin.body.wakeUp(); }
      if(coin.stages.has('upper')&&!coin.transferred&&y<.40&&z>-.8){coin.transferred=true;this.metrics.transferred++;}
      // 穿过侧槽平面即锁定流失身份，继续下落到槽内再回收；跨到前槽也不能改记收益。
      if(!coin.sideDrain&&y<-.14&&Math.abs(x)>lowerWidthAt(CONFIG,z)&&z>=CONFIG.drainStart&&z<=CONFIG.front)coin.sideDrain=true;
      if(coin.sideDrain){
        // 整枚币体穿过侧口才吞币；立币和倾斜币的中心高度不同，以实体上缘确认完整进入。
        coin.body.updateAABB();
        if(coin.body.aabb.upperBound.y<CONFIG.drainMouthY||Math.abs(x)>sideChannelOuter(CONFIG))this.settle(coin,'loss');
      }
      if (!coin.outcome && !coin.sideDrain && y < -0.14) {
        if (Math.abs(x) > CONFIG.halfWidth) this.settle(coin, 'loss');
        else if (y < -1.6) this.settle(coin, 'loss');
      }
      if (coin.outcome || y < -3.8) {
        if (!coin.outcome) this.settle(coin, 'loss'); this.world.removeBody(coin.body); this.coins.splice(i, 1);
      }
    }
    const due = this.pendingWallet.length ? this.pendingWallet.filter(p => p.at <= this.time) : null;
    if (due?.length) { this.balance += due.length; this.won += due.length; this.metrics.paid += due.length; this.pendingWallet = this.pendingWallet.filter(p => p.at > this.time); this.emit('win', null, { amount: due.length, ids: due.map(p => p.id) }); }
    this.advanceRewards(dt);
    this.updateCargo();
    this.stats.coinPeak=Math.max(this.stats.coinPeak,this.coins.length);
    let flightCount=0;
    for(const flight of this.flights)if(this.time-flight.start<.7)this.flights[flightCount++]=flight;
    this.flights.length=flightCount;
  }
  guideCoin(body){
    for(const shape of [...body.shapes])body.removeShape(shape);body.addShape(guideCoinShape);body.collisionFilterGroup=2;body.linearFactor.set(1,1,0);body.angularFactor.set(0,0,1);body.aabbNeedsUpdate=true;
  }
  /** 60 枚载荷持有独立刚体身份，运输时随车约束；卸货后同一刚体进入接斗再释放为动态币。 */
  loadCargo() {
    this.trainCargo=Array.from({length:3},(_,car)=>Array.from({length:20},(_,n)=>{
      const body=new CANNON.Body({mass:.045,type:CANNON.Body.KINEMATIC,shape:coinShape,material:this.coinMaterial,linearDamping:.015,angularDamping:1.2});
      const layer=Math.floor(n/2);
      return {id:++this.sequence,body,mode:'cargo',car:car+1,slot:n,localX:(n%2===0?-.295:.295)+Math.sin(layer*1.7)*.05,localHeight:.10+layer*.056,localZ:Math.sin(layer*2.1)*.06,stages:new Set()};
    }));this.trainLoads=[20,20,20];this.updateCargo();
  }
  updateCargo() {
    if(!this.trainCargo)return;
    const old=this.cargoPose;
    if(old&&old.records===this.trainCargo&&old.angle===this.trainAngle&&old.car===this.trainUnloadCar&&old.progress===this.unloadProgress)return;
    const pose=old||(this.cargoPose={});pose.records=this.trainCargo;pose.angle=this.trainAngle;pose.car=this.trainUnloadCar;pose.progress=this.unloadProgress;
    this.trainCargo.forEach((records,i)=>{
      const p=trainPose(this.trainAngle-(i+1)*CONFIG.trainSpacing),tilt=this.trainUnloadCar===i+1?trainTipAngle(this.unloadProgress):0;
      const sinYaw=Math.sin(p.yaw),cosYaw=Math.cos(p.yaw),sinTilt=Math.sin(tilt),cosTilt=Math.cos(tilt);this.cargoRotation.setFromEuler(tilt,p.yaw,0,'YXZ');
      for(const c of records){
        const x=c.localX,h=c.localHeight,z=sinTilt*h+c.localZ;
        c.body.position.set(p.x+cosYaw*x+sinYaw*z,p.y+.30+cosTilt*h,p.z-sinYaw*x+cosYaw*z);
        c.body.quaternion.copy(this.cargoRotation);
      }
    });
  }
  updateFeeders(dt) {
    for(const coin of this.coins){
      if(!coin.feeding)continue;
      const f=coin.feeding,t=Math.min(1,(this.time+dt-f.start)/f.duration),e=t*t*(3-2*t);
      // 导槽只引导横向：Y 按重力加速，出口保留速度，避免后币撞上被突然减速的前币。
      const mouth=this.outletPose(dt),targetX=mouth.releaseX;
      const p={x:f.from.x*(1-e)+targetX*e,y:f.from.y-(f.from.y-mouth.releaseY)*t*t,z:f.from.z*(1-e)+CONFIG.boardZ*e};
      coin.body.velocity.set((p.x-coin.body.position.x)/dt,(p.y-coin.body.position.y)/dt,(p.z-coin.body.position.z)/dt);
      const target=new CANNON.Quaternion();target.setFromEuler(Math.PI/2,0,0);f.rotation.slerp(target,t,coin.body.quaternion);coin.body.aabbNeedsUpdate=true;
      if(t===1){
        coin.feeding=null;coin.mode='dynamic';coin.vertical=true;coin.body.type=CANNON.Body.DYNAMIC;coin.body.collisionFilterMask=-1;coin.body.updateMassProperties();this.guideCoin(coin.body);const speed=coin.body.velocity.length();coin.body.position.set(p.x,p.y,p.z);coin.body.velocity.set(Math.sin(mouth.angle)*speed,-Math.cos(mouth.angle)*speed,0);coin.body.wakeUp();this.emit('feed-exit',coin,{source:coin.source});
      }
    }
  }
  /** 只认可从上向下穿过净开口的币；擦到金属侧柱会先被真实碰撞偏转。 */
  crossSpin(coin,crossing={...coin.body.position,time:this.time}) {
    if(coin.spinChecked||!crossing)return;
    // 奖励发放期间经过中奖孔的币不计入命中，也不排队开奖。
    if(this.rewardLocked){coin.spinChecked=true;return;}
    const source=coin.source==='normal'?'normal':'reward';
    // 经过高度线与命中分别记录；未命中的反弹币仍可再次真实穿入口。
    if(!coin.spinPassed){coin.spinPassed=true;this.stats[source+'Passed']++;}
    // 币心穿过可见净开口即触发。门柱已完成实体碰撞，再减币半径会漏掉贴柱滑入的币。
    const offsetX=crossing.x-spinPosition(crossing.time,this.gatePhase),offsetZ=crossing.z-CONFIG.boardZ;
    const reason=Math.abs(offsetX)>CONFIG.gateHalfWidth?'outside-opening':Math.abs(offsetZ)>SPIN_FRAME.postDepth/2?'outside-depth':'hit';
    this.spinEntries.push({coinId:coin.id,source:coin.source,time:crossing.time,offsetX,offsetZ,reason});
    if(this.spinEntries.length>24)this.spinEntries.shift();
    if(reason!=='hit')return;
    coin.spinChecked=true;this.stats[source+'Hits']++;this.lastSpin=this.time;
    const spinId=++this.spinSequence;
    if(this.rewards){
      // 展示计数按待开奖批次划分；累计账本保持单调，继续用于奖励守恒审计。
      // 上一批已全部开奖后，下一次命中从 0/1 开始；队列未清空时新命中并入本批。
      if(this.stats.spinsAccepted===this.stats.spinsDrawn)this.spinBatch={accepted:0,drawn:0};
      this.spinBatch.accepted++;
      this.spinQueue.push({coinId:coin.id,spinId});this.stats.spinsAccepted++;this.stats.queuePeak=Math.max(this.stats.queuePeak,this.spinQueue.length);
    }
    this.emit('spin',coin,{spinId,batchIndex:this.spinBatch.accepted,waiting:this.spinQueue.length});
  }
  /** 请求记下当时的命中序号，后续自然命中不会无限插队。 */
  queueCheatReward(kind){
    if(!['spin','allJackpot','train'].includes(kind))throw new Error('未知作弊奖励');
    this.cheatQueue.push({kind,afterSpinId:this.spinSequence});
  }
  addCheatCoins(){this.balance+=100;this.cheatAdded+=100;}
  startCheatSpin(kind){
    if(this.stats.spinsAccepted===this.stats.spinsDrawn)this.spinBatch={accepted:0,drawn:0};
    const spinId=++this.spinSequence;this.spinBatch.accepted++;this.stats.spinsAccepted++;
    // 全盘奖强制九格同一符号；随机作弊 SPIN 仍按权重抽格。
    this.spinQueue.unshift({coinId:null,spinId,cheat:true,...(kind==='allJackpot'?{forced:'all'}:{})});
    this.stats.queuePeak=Math.max(this.stats.queuePeak,this.spinQueue.length);this.lastSpin=this.time;
    this.emit('spin',null,{spinId,cheat:true,batchIndex:this.spinBatch.accepted,waiting:this.spinQueue.length});
  }
  startJackpot(trigger={}){
    this.rewardJob={coinId:trigger.coinId,spinId:trigger.spinId,stage:'train',waitCargo:this.trainCargo.reduce((n,car)=>n+car.length,0)===0,total:60,remaining:60,car:1,targetAngle:this.trainAngle+((CONFIG.trainSpacing-this.trainAngle)%(Math.PI*2)+Math.PI*2)%(Math.PI*2)};this.lastJackpot=this.time;this.stats.jackpots++;this.rewardMessage='大奖站 · 专列正在停靠';this.emit('jackpot');
  }
  /** 全盘奖沿用百币大奖的摆嘴直接投放，同时屏幕分已经入账。 */
  startDirectJackpot(trigger={}){
    this.rewardJob={coinId:trigger.coinId,spinId:trigger.spinId,stage:'release',direct:true,total:100,remaining:100,next:this.time+.5};
    this.lastJackpot=this.time;this.stats.jackpots++;this.rewardMessage='全盘奖 · 投放 100 枚';
    this.emit('jackpot',null,{direct:true,amount:100,coinId:trigger.coinId,spinId:trigger.spinId});
  }
  /** 连线奖不再直接记分，按分数投放等量实体币（1 分 = 1 枚）。 */
  startLineRelease(trigger={},coins=0){
    const total=Math.max(1,Math.floor(coins));
    this.rewardJob={coinId:trigger.coinId,spinId:trigger.spinId,stage:'release',direct:true,lineRelease:true,total,remaining:total,next:this.time+.5};
    this.rewardMessage=`连线奖 · 投放 ${total} 枚`;
    return this.rewardJob;
  }
  /** 升级项（专列/小玛丽）结束后再补投连线奖的实体币。 */
  queueLineCoins(lineCoins){
    if(lineCoins>0&&this.rewardJob&&!this.rewardJob.lineRelease)this.rewardJob.lineCoins=lineCoins;
  }
  startHappy30(){
    this.screen.bonus={kind:'happy30',started:this.time,endsAt:this.time+SCREEN_RULE.happyDuration};
    this.rewardMessage='开心三十秒 · 投币立刻返币';this.emit('happy30',null,{duration:SCREEN_RULE.happyDuration,rewards:SCREEN_RULE.happyReturn});
  }
  /** 开奖与奖励出币串行，普通推币持续运行；JP/小玛丽直接记分，连线奖按分投放实体币。 */
  advanceRewards(dt) {
    let job=this.rewardJob;
    const nextCheat=this.cheatQueue[0];
    if(!job&&nextCheat&&(!this.spinQueue.length||this.spinQueue[0].spinId>nextCheat.afterSpinId)&&this.time-(this.screen.result?.at??-10)>=1.3){
      const {kind}=this.cheatQueue.shift();
      if(kind==='train'){this.startJackpot({cheat:true});job=this.rewardJob;}
      else this.startCheatSpin(kind);
    }
    if(!job&&this.spinQueue.length&&this.time-(this.screen.result?.at??-10)>=1.3){
      const trigger=this.spinQueue.shift();
      const grid=trigger.forcedGrid??(trigger.forced==='all'?gridAll(trigger.forcedSymbol??'coin'):drawGrid(this.random));
      job=this.rewardJob={...trigger,stage:'screen',grid,started:this.time,duration:this.spinQueue.length>3?.9:SCREEN_RULE.spinDuration};
      this.stats.spinsStarted++;this.emit('spin-start',null,{coinId:trigger.coinId,spinId:trigger.spinId,waiting:this.spinQueue.length});
      this.rewardMessage='大魔术师开奖中';
    }
    if(job?.stage==='screen'&&this.time-job.started>=job.duration){
      const result=resolveScreen(this.screen,job.grid);
      this.screen.result={...result,at:this.time};
      this.stats.spinsDrawn++;this.spinBatch.drawn++;
      this.emit('prize',null,{prize:this.screen.result,grid:job.grid,coinId:job.coinId,spinId:job.spinId});
      const lineCoins=result.points,banked=result.payout-lineCoins;
      if(banked>0)this.credit(banked,'screen');
      // 演出层级：全盘奖→百币投放，JP3→六站专列，小玛丽→自动转盘，连线奖→等量实体币投放。
      if(result.all)this.startDirectJackpot(job);
      else if(result.jp.includes('jp3'))this.startJackpot(job);
      else if(result.mini==='xiaomali')this.rewardJob={coinId:job.coinId,spinId:job.spinId,stage:'xiaomali',started:this.time,duration:SCREEN_RULE.xiaomaliDuration,points:rollXiaomali(this.random)};
      else if(lineCoins>0)this.startLineRelease(job,lineCoins);
      else{this.rewardJob=null;this.rewardMessage='屏幕开奖完成';}
      this.queueLineCoins(lineCoins);
      if(!this.screen.bonus&&this.random()<SCREEN_RULE.happyChance)this.startHappy30();
    }
    job=this.rewardJob;
    if(job?.stage==='xiaomali'&&this.time-job.started>=job.duration){
      this.credit(job.points,'xiaomali');
      if(this.screen.result)this.screen.result.miniPoints=job.points;
      this.emit('minigame',null,{kind:'xiaomali',points:job.points,coinId:job.coinId,spinId:job.spinId});
      this.rewardMessage=`小玛丽 · ${job.points} 分`;
      this.rewardJob=null;
      if(job.lineCoins>0)this.startLineRelease(job,job.lineCoins);
    }
    if(this.screen.bonus?.kind==='happy30'&&this.time>=this.screen.bonus.endsAt){this.screen.bonus=null;this.emit('happy30-end');}
    if(job?.stage==='train'&&this.trainCargo.reduce((n,car)=>n+car.length,0)===0){this.trainAngle+=dt*.65;}
    else if(job?.stage==='train'){
      if(job.waitCargo){job.waitCargo=false;job.targetAngle=this.trainAngle+((CONFIG.trainSpacing-this.trainAngle)%(Math.PI*2)+Math.PI*2)%(Math.PI*2);}
      const distance=job.targetAngle-this.trainAngle;
      this.trainAngle+=Math.min(distance,Math.max(.08,Math.min(.85,distance*2.2))*dt);
      if(distance<.012){this.trainAngle=job.targetAngle;this.updateCargo();job.stage='release';job.next=this.time+.35;this.trainUnloadCar=job.car;this.rewardMessage='大奖投放 60 枚';}
    }else if(!this.trainUnloadCar)this.trainAngle+=dt*.22;
    if(this.refillAt&&this.trainAngle>=this.refillAt){this.loadCargo();this.refillAt=null;this.emit('refill');}
    if(job?.stage==='release'&&this.time>=job.next){
      const fromTrain=job.direct!==true&&job.car!==undefined;
      if(fromTrain){const cargo=this.trainCargo[job.car-1].pop();this.addCoin(0,0,0,{source:'train',cargo});}
      else {const mouth=this.outletPose(),coin=this.addCoin(mouth.releaseX,mouth.releaseY,CONFIG.boardZ,{source:'bonus',vertical:true});coin.body.velocity.set(mouth.vx,mouth.vy,0);}
      this.rewardIssued++;job.remaining--;job.next=this.time+(fromTrain?.10:.19);
      if(fromTrain){this.trainLoads[job.car-1]--;this.unloadProgress=1-this.trainLoads[job.car-1]/20;}
      if(job.remaining===0){this.emit('released',null,{amount:job.total,coinId:job.coinId,spinId:job.spinId});this.rewardJob=null;this.trainUnloadCar=0;if(fromTrain)this.refillAt=this.trainAngle+Math.PI;this.rewardMessage=job.direct?'投放完成':'投放完成 · 专列已清空';if(job.lineCoins>0)this.startLineRelease(job,job.lineCoins);}
      else if(fromTrain&&this.trainLoads[job.car-1]===0){job.car++;job.stage='train';job.targetAngle+=CONFIG.trainSpacing;this.trainUnloadCar=0;this.unloadProgress=0;}
    }
  }
  /** 静态币拱仍是机内库存；只有正在运动的高位金币或运输中的载币属于在途。 */
  hasIncomingCoins(){return this.coins.some(c=>c.feeding||(!c.seed&&c.body.position.y>1.2&&c.body.sleepState!==CANNON.Body.SLEEPING));}
  /** 完整存档独立于轻量 HUD snapshot，供页面回收后的对局恢复使用。 */
  checkpoint(){return createGameState(this);}
  snapshot() {
    // 钱包归零后观察三个推板周期；结果入口保留模拟，晚到硬币仍能使钱包恢复。
    const canRestart=!this.infiniteCoins&&this.balance===0&&this.time-this.lastProgress>=CONFIG.period*3&&!this.pendingWallet.length&&!this.rewardJob&&!this.spinQueue.length&&!this.cheatQueue.length&&!this.hasIncomingCoins();
    let active=0,feeding=0;for(const coin of this.coins){if(coin.body.sleepState!==CANNON.Body.SLEEPING)active++;if(coin.feeding)feeding++;}
    return { time: this.time, outletTime:this.outletTime,outletPaused:this.outletPaused,balance: this.balance, won: this.won, spent: this.spent, lost: this.lost, infiniteCoins:this.infiniteCoins,cheatAdded:this.cheatAdded,cheatFreeDrops:this.cheatFreeDrops,cheatPending:this.cheatQueue.length,coins: this.coins.length, active, aim: this.aim, canRestart, paused: this.paused, walletPending: this.pendingWallet.length, metrics: { ...this.metrics }, stats:{...this.stats}, spinBatch:{...this.spinBatch}, spinPending:this.spinQueue.length,spinOutstanding:this.stats.spinsAccepted-this.stats.spinsDrawn,spinDrawing:this.rewardJob?.stage==='screen'?1:0, rewardStage:this.rewardJob?.stage??null, rewardLocked:this.rewardLocked, rewardRemaining:this.rewardJob?.remaining??0, rewardIssued:this.rewardIssued, station:this.station, cargo:this.trainCargo.reduce((n,car)=>n+car.length,0), feeding };
  }
}
