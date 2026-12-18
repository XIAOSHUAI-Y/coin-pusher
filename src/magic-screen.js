/** 大魔术师奖表：3×3 九宫格符号、连线与奖池、投币累积。纯逻辑，Game 结算与测试直接调用。 */
export const SYMBOLS = Object.freeze([
  { id: 'magician', name: '魔术师', base: 0, weight: 5 },
  { id: 'coin', name: '金币', base: 3, weight: 30 },
  { id: 'chest', name: '宝箱', base: 8, weight: 10 },
  { id: 'token', name: '火车币', base: 5, weight: 20 },
  { id: 'wheel', name: '转盘', base: 10, weight: 8 },
  { id: 'wing', name: '羽翼', base: 4, weight: 27 },
]);
export const SYMBOL_IDS = Object.freeze(SYMBOLS.map(s => s.id));
export const MAGICIAN = 'magician';
/** 基础分轮转顺序；魔术师没有基础分。 */
export const BASE_ORDER = Object.freeze(['coin', 'chest', 'token', 'wheel', 'wing']);
export const SCORE_BASE = Object.freeze(Object.fromEntries(SYMBOLS.filter(s => s.id !== MAGICIAN).map(s => [s.id, s.base])));
/** 奖池底分：JP1 / JP2 / JP3 / 全盘；中出后回到对应底分。 */
export const JP_BASE = Object.freeze({ jp1: 500, jp2: 1000, jp3: 2000, all: 3000 });
export const POOL_IDS = Object.freeze(['jp1', 'jp2', 'jp3', 'all']);
/** 横排三个魔术师按所在排给 JP：顶排 JP2、中排 JP1、底排 JP3。 */
export const JP_ROWS = Object.freeze(['jp2', 'jp1', 'jp3']);
export const ROWS = Object.freeze([[0, 1, 2], [3, 4, 5], [6, 7, 8]]);
export const DIAGS = Object.freeze([[0, 4, 8], [2, 4, 6]]);
export const RULE = Object.freeze({
  basePerCoins: 10,
  poolPerCoins: 100,
  spinDuration: 1.5,
  xiaomaliDuration: 1.2,
  xiaomaliMin: 20,
  xiaomaliMax: 300,
  happyChance: .05,
  happyDuration: 30,
  happyReturn: 2,
});

/** 按权重抽一个符号；累计比较避免小数权重边界舍入到上一个符号。 */
export function drawSymbol(random) {
  const total = SYMBOLS.reduce((sum, s) => sum + s.weight, 0), target = random() * total;
  let sum = 0;
  for (const s of SYMBOLS) { sum += s.weight; if (target < sum) return s.id; }
  return SYMBOLS[SYMBOLS.length - 1].id;
}
export function drawGrid(random) { return Array.from({ length: 9 }, () => drawSymbol(random)); }
export function gridAll(symbol) { return Array(9).fill(symbol); }

export function createScreen(random) {
  return {
    grid: drawGrid(random),
    bases: { ...SCORE_BASE },
    pools: { ...JP_BASE },
    inserted: 0,
    baseCursor: 0,
    result: null,
    bonus: null,
  };
}

/** 每投 10 枚让轮到的符号基础分 +1；每投 100 枚四个奖池各 +1。 */
export function noteInsert(screen, count = 1) {
  const before = screen.inserted, after = before + count, raised = [];
  for (let mark = Math.floor(before / RULE.basePerCoins) + 1; mark <= Math.floor(after / RULE.basePerCoins); mark++) {
    const symbol = BASE_ORDER[screen.baseCursor++ % BASE_ORDER.length];
    screen.bases[symbol]++; raised.push(symbol);
  }
  const crossings = Math.floor(after / RULE.poolPerCoins) - Math.floor(before / RULE.poolPerCoins);
  if (crossings > 0) for (const id of POOL_IDS) screen.pools[id] += crossings;
  const poolsGrew = crossings > 0;
  screen.inserted = after;
  return { raised, poolsGrew };
}

/** 九格落定判定：全盘 > 横排魔术师 JP > 斜排魔术师小游戏 > 横/斜连线奖；可同时命中并叠加。 */
export function evaluateScreen(grid, bases = SCORE_BASE, pools = JP_BASE) {
  const result = { all: false, jp: [], mini: null, lines: [], points: 0, jpPoints: 0, allPoints: 0, payout: 0, poolsWon: [] };
  if (grid.every(s => s === grid[0])) {
    result.all = true; result.allPoints = pools.all; result.payout = pools.all; result.poolsWon.push('all');
    return result;
  }
  ROWS.forEach((cells, row) => {
    if (!cells.every(i => grid[i] === MAGICIAN)) return;
    const pool = JP_ROWS[row];
    result.jp.push(pool); result.jpPoints += pools[pool]; result.poolsWon.push(pool);
  });
  // TODO 叠叠乐：副对角 (2,4,6) 三个魔术师以后接独立小游戏，当前与主对角一样进小玛丽。
  if (DIAGS.some(cells => cells.every(i => grid[i] === MAGICIAN))) result.mini = 'xiaomali';
  ROWS.forEach((cells, row) => {
    const symbol = grid[cells[0]];
    if (symbol === MAGICIAN || !cells.every(i => grid[i] === symbol)) return;
    const points = bases[symbol];
    result.lines.push({ type: 'row', index: row, symbol, multiplier: 1, points }); result.points += points;
  });
  DIAGS.forEach((cells, index) => {
    const symbol = grid[cells[0]];
    if (symbol === MAGICIAN || !cells.every(i => grid[i] === symbol)) return;
    const points = bases[symbol] * 2;
    result.lines.push({ type: 'diag', index, symbol, multiplier: 2, points }); result.points += points;
  });
  result.payout = result.allPoints + result.jpPoints + result.points;
  return result;
}

/** 结算一次落定：判定、重置中出的奖池、写回屏幕结果。 */
export function resolveScreen(screen, grid) {
  const result = evaluateScreen(grid, screen.bases, screen.pools);
  for (const pool of result.poolsWon) screen.pools[pool] = JP_BASE[pool];
  screen.grid = grid;
  screen.result = result;
  return result;
}

/** 小玛丽随机分 20~300。 */
export function rollXiaomali(random) {
  return RULE.xiaomaliMin + Math.floor(random() * (RULE.xiaomaliMax - RULE.xiaomaliMin + 1));
}

export function symbolName(id) { return SYMBOLS.find(s => s.id === id)?.name ?? id; }
