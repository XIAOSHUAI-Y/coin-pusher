import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SYMBOLS, SYMBOL_IDS, BASE_ORDER, SCORE_BASE, JP_BASE, POOL_IDS, RULE,
  drawSymbol, drawGrid, gridAll, createScreen, noteInsert, evaluateScreen, resolveScreen, rollXiaomali,
} from '../src/magic-screen.js';

const grid = rows => rows.flat();
const quiet = grid(['coin', 'chest', 'token', 'wing', 'wheel', 'coin', 'chest', 'token', 'wing']);

test('符号表权重和为 100，六个符号，魔术师没有基础分', () => {
  assert.equal(SYMBOLS.length, 6);
  assert.deepEqual(SYMBOL_IDS, ['magician', 'coin', 'chest', 'token', 'wheel', 'wing']);
  assert.equal(SYMBOLS.reduce((s, x) => s + x.weight, 0), 100);
  assert.equal(SCORE_BASE.magician, undefined);
  assert.deepEqual(BASE_ORDER, ['coin', 'chest', 'token', 'wheel', 'wing']);
  assert.deepEqual(JP_BASE, { jp1: 500, jp2: 1000, jp3: 2000, all: 3000 });
  // 抽样边界：权重累计处落到该符号，临界值不落到下一个
  const total = 100;
  let boundary = 0;
  for (const s of SYMBOLS) {
    assert.equal(drawSymbol(() => boundary / total), s.id);
    boundary += s.weight;
    assert.equal(drawSymbol(() => (boundary - 1e-7) / total), s.id);
  }
  const counts = Object.create(null), samples = 20000;
  for (let i = 0; i < samples; i++) {
    const id = drawSymbol(() => (i + .5) / samples);
    counts[id] = (counts[id] ?? 0) + 1;
  }
  for (const s of SYMBOLS) assert.ok(Math.abs(counts[s.id] / samples - s.weight / total) < .01, s.id);
});

test('横排三连按基础分 ×1，斜排三连 ×2，两条连线可叠加', () => {
  // 顶排三个金币（+3），主对角 (0,4,8) 三个金币（+3×2），共用左上角可以同时成立
  const g = grid(['coin', 'coin', 'coin', 'coin', 'coin', 'chest', 'chest', 'token', 'coin']);
  const r = evaluateScreen(g, { ...SCORE_BASE }, { ...JP_BASE });
  assert.equal(r.all, false);
  assert.deepEqual(r.jp, []);
  assert.equal(r.mini, null);
  assert.deepEqual(r.lines.map(l => [l.type, l.index, l.symbol, l.multiplier, l.points]), [['row', 0, 'coin', 1, 3], ['diag', 0, 'coin', 2, 6]]);
  assert.equal(r.points, 9);
  assert.equal(r.payout, 9);
  assert.deepEqual(r.poolsWon, []);
  // 基础分增加后连线分数同步变化
  const raised = evaluateScreen(g, { ...SCORE_BASE, coin: 10 }, { ...JP_BASE });
  assert.equal(raised.points, 10 + 20);
  // 两条互不相交的横排三连（顶排金币、底排宝箱）各 ×1 叠加
  const rows = grid(['coin', 'coin', 'coin', 'wing', 'token', 'wing', 'chest', 'chest', 'chest']);
  const rr = evaluateScreen(rows, { ...SCORE_BASE }, { ...JP_BASE });
  assert.deepEqual(rr.lines.map(l => [l.index, l.symbol, l.points]), [[0, 'coin', 3], [2, 'chest', 8]]);
  assert.equal(rr.points, 11);
});

test('横排三个魔术师按排位给 JP：顶排 JP2、中排 JP1、底排 JP3，中出后奖池回到底分', () => {
  const cases = [
    [grid(['magician', 'magician', 'magician', 'coin', 'chest', 'token', 'wing', 'wheel', 'coin']), 'jp2', 1000],
    [grid(['coin', 'chest', 'token', 'magician', 'magician', 'magician', 'wing', 'wheel', 'coin']), 'jp1', 500],
    [grid(['coin', 'chest', 'token', 'wing', 'wheel', 'coin', 'magician', 'magician', 'magician']), 'jp3', 2000],
  ];
  for (const [g, pool, base] of cases) {
    const screen = createScreen(() => .5);
    screen.pools[pool] = base + 7;
    const r = resolveScreen(screen, g);
    assert.deepEqual(r.jp, [pool]);
    assert.equal(r.jpPoints, base + 7);
    assert.equal(r.payout, base + 7);
    assert.equal(screen.pools[pool], base, '中出后回到底分');
    for (const other of POOL_IDS.filter(p => p !== pool)) assert.equal(screen.pools[other], JP_BASE[other], '其他奖池不变');
  }
});

test('全盘奖优先于其他判定，拿全盘奖池并重置', () => {
  for (const symbol of ['coin', 'magician', 'wheel']) {
    const screen = createScreen(() => .5);
    screen.pools.all = 3012;
    const r = resolveScreen(screen, gridAll(symbol));
    assert.equal(r.all, true);
    assert.equal(r.allPoints, 3012);
    assert.equal(r.payout, 3012);
    assert.deepEqual(r.poolsWon, ['all']);
    assert.deepEqual(r.jp, []);
    assert.equal(r.mini, null);
    assert.deepEqual(r.lines, []);
    assert.equal(screen.pools.all, JP_BASE.all);
  }
});

test('斜排三个魔术师触发小玛丽，且与横排 JP 可同时命中', () => {
  const diag = grid(['magician', 'coin', 'chest', 'token', 'magician', 'wing', 'wheel', 'coin', 'magician']);
  const r = evaluateScreen(diag, { ...SCORE_BASE }, { ...JP_BASE });
  assert.equal(r.mini, 'xiaomali');
  assert.deepEqual(r.jp, []);
  // 顶排魔术师 JP2 + 副对角魔术师 小玛丽
  const both = grid(['magician', 'magician', 'magician', 'coin', 'magician', 'token', 'wing', 'wheel', 'magician']);
  // 该盘面同时顶排 JP2；副对角 (2,4,6) 不是三个魔术师，主对角 (0,4,8) 是
  const rb = evaluateScreen(both, { ...SCORE_BASE }, { ...JP_BASE });
  assert.deepEqual(rb.jp, ['jp2']);
  assert.equal(rb.mini, 'xiaomali');
  assert.equal(rb.payout, 1000);
});

test('每投 10 枚轮转移交下一个符号基础分 +1，每投 100 枚四个奖池各 +1', () => {
  const screen = createScreen(() => .5);
  assert.equal(screen.inserted, 0);
  assert.deepEqual(screen.bases, { ...SCORE_BASE });
  assert.deepEqual(screen.pools, { ...JP_BASE });
  let raised = [];
  for (let i = 0; i < 9; i++) raised = raised.concat(noteInsert(screen).raised);
  assert.deepEqual(raised, []);
  assert.deepEqual(screen.bases, { ...SCORE_BASE });
  assert.deepEqual(noteInsert(screen), { raised: ['coin'], poolsGrew: false });
  assert.equal(screen.bases.coin, SCORE_BASE.coin + 1);
  assert.equal(screen.inserted, 10);
  // 再投 90 枚到 100：第 20~100 枚共 9 次进位，轮转覆盖其余符号后回到金币
  raised = [];
  for (let i = 0; i < 90; i++) raised = raised.concat(noteInsert(screen).raised);
  assert.deepEqual(raised, ['chest', 'token', 'wheel', 'wing', 'coin', 'chest', 'token', 'wheel', 'wing']);
  assert.equal(screen.inserted, 100);
  assert.equal(screen.pools.jp1, JP_BASE.jp1 + 1, '跨 100 奖池 +1');
  const beforePools = { ...screen.pools };
  for (let i = 0; i < 100; i++) noteInsert(screen);
  assert.deepEqual(screen.pools, Object.fromEntries(POOL_IDS.map(p => [p, beforePools[p] + 1])));
  // 一次跨多个门槛（批量调用）也按门槛计数
  const jump = createScreen(() => .5);
  const batch = noteInsert(jump, 1000);
  assert.equal(batch.raised.length, 100);
  assert.equal(batch.poolsGrew, true);
  assert.equal(jump.inserted, 1000);
  assert.equal(jump.pools.jp1, JP_BASE.jp1 + 10);
  assert.equal(jump.pools.all, JP_BASE.all + 10);
});

test('小玛丽分数范围 20~300 且为整数', () => {
  assert.equal(rollXiaomali(() => 0), RULE.xiaomaliMin);
  assert.equal(rollXiaomali(() => 1 - 1e-12), RULE.xiaomaliMax);
  for (const v of [.01, .5, .99]) {
    const p = rollXiaomali(() => v);
    assert.ok(Number.isInteger(p) && p >= 20 && p <= 300);
  }
});

test('无连线时得 0 分且不重置奖池', () => {
  const screen = createScreen(() => .5);
  const before = { ...screen.pools };
  const r = resolveScreen(screen, quiet);
  assert.equal(r.payout, 0);
  assert.deepEqual(r.lines, []);
  assert.deepEqual(r.jp, []);
  assert.equal(r.mini, null);
  assert.deepEqual(screen.pools, before);
  assert.equal(r.all, false);
});
