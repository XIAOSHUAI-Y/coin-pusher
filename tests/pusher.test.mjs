import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,CONFIG,initPhysics} from '../src/game.js';
await initPhysics();
const simulate=(g,seconds)=>{for(let i=0;i<Math.round(seconds/CONFIG.step);i++)g.step();};

test('上台回程时固定挡边接触最底层薄币，下台前沿继续直接推到底币',()=>{
  const upper=new Game({seed:0,rewards:false});
  try{
    simulate(upper,CONFIG.period/2);upper.pusher.velocity.setZero();for(const b of upper.gateBodies)b.velocity.setZero();
    const strip=upper.upperStripper,half=strip.shapes[0].halfExtents,front=strip.position.z+half.z;
    const gap=strip.position.y-half.y-CONFIG.shelfTop;
    assert.ok(gap>0&&gap<CONFIG.thickness,'挡边保留台面运动净空，并覆盖最底层币厚');
    const coins=[-CONFIG.upperHalfWidth+.35,0,CONFIG.upperHalfWidth-.35].map(x=>upper.addCoin(x,CONFIG.shelfTop+CONFIG.thickness/2,-1.4,{seed:true}));
    for(let i=0;i<120;i++)upper.world.step(CONFIG.step);
    const touched=new Set();
    for(let i=0;i<Math.round(CONFIG.period/2/CONFIG.step);i++){
      upper.step();
      for(const {a,b}of upper.world.contacts){if(a===strip&&b.coin)touched.add(b.coin.id);if(b===strip&&a.coin)touched.add(a.coin.id);}
    }
    for(const c of coins){
      assert.ok(touched.has(c.id),'左中右三路底币均必须实际接触固定挡边');
      assert.ok(c.body.position.z>front+CONFIG.radius-.005,'回程底币应留在挡边前侧');
      assert.ok(c.body.position.y>CONFIG.shelfTop,'挡边接触后仍保留台面支撑');
    }
  }finally{upper.world.free();}
  const lower=new Game({seed:0,rewards:false});
  try{
    const start=CONFIG.pusherBack+CONFIG.shelfHalfDepth+CONFIG.radius+.01;
    const coins=[-CONFIG.upperHalfWidth+.35,0,CONFIG.upperHalfWidth-.35].map(x=>lower.addCoin(x,CONFIG.thickness/2,start,{seed:true}));
    for(let i=0;i<120;i++)lower.world.step(CONFIG.step);
    simulate(lower,CONFIG.period/2);
    for(const c of coins){assert.ok(c.body.position.z-start>CONFIG.stroke*.9);assert.ok(c.body.position.y>0);}
  }finally{lower.world.free();}
});

test('正常投币与奖励下，两层底币有效传力与净迁移，身份与账本守恒',()=>{
  for(const layoutSeed of[42,2026]){
    const g=new Game({layoutSeed});
    try{
      const upper=g.coins.filter(c=>c.body.position.z<0&&c.body.position.y>CONFIG.shelfTop&&c.body.position.y<CONFIG.shelfTop+.05);
      const lower=g.coins.filter(c=>c.body.position.y<.05);
      // 上台每层24枚独立散布；追踪自然沉降后的整层底币，保持逐币传力覆盖。
      assert.ok(upper.length>=24&&lower.length>40);
      const front=g.upperStripper.position.z+g.upperStripper.shapes[0].halfExtents.z;
      assert.ok(upper.every(c=>c.body.position.z-CONFIG.radius>front-.003),'开局底币应位于挡边前方，固定机构下方保持净空');
      const starts=new Map([...upper,...lower].map(c=>[c.id,c.body.position.z]));
      // 20 个完整行程排除半程位移；奖励保持开启，检查实际玩法中的逐币净推进。
      for(let i=0;i<Math.round(CONFIG.period*20/CONFIG.step);i++){
        if(g.time>2&&g.spent<50&&g.time-g.lastDrop>.5)g.drop();g.step();
      }
      const report={layoutSeed};
      for(const [layer,coins]of Object.entries({upper,lower})){
        const shifts=coins.map(c=>c.body.position.z-starts.get(c.id)).sort((a,b)=>a-b);
        const advanced=shifts.filter(d=>d>CONFIG.thickness).length;
        report[layer]={tracked:coins.length,advanced,min:shifts[0],median:shifts[shifts.length>>1]};
        // 随机投币允许未受挤压的个别金币留在原位；逐币报告覆盖率，并检查整床传力与迁移。
        assert.ok(advanced>=coins.length*.9,`${layoutSeed}/${layer} 迁移 ${advanced}/${coins.length}`);
        assert.ok(report[layer].median>CONFIG.radius*2,`${layoutSeed}/${layer} 中位净推进应超过一枚币径`);
      }
      assert.ok(g.metrics.transferred>8&&g.won>2,'实际传入下层并自然落槽获币');
      assert.equal(g.spent,50);assert.equal(g.balance,50-g.spent+g.won);
      assert.equal(g.seedCount+g.spent+g.rewardIssued,g.coins.length+g.won-g.credited+g.pendingWallet.length+g.lost);
      console.log('bed-advance',JSON.stringify(report));
    }finally{g.world.free();}
  }
});
