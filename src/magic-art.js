import {t} from './i18n.js';
import {prizeSummary} from './feedback.js';
import {SYMBOLS, MAGICIAN, ROWS, DIAGS} from './magic-screen.js';

/** 屏幕画布 1024×768（4:3）；布局以像素常数写死，机身平面按世界坐标等比放大（6.4×4.8）。 */
export const SCREEN_WIDTH = 1024;
export const SCREEN_HEIGHT = 768;
export const SCREEN_GRID = { x: 20, y: 112, gap: 12, w: 984, h: 536 };
export const SCREEN_CELL = { w: (SCREEN_GRID.w - SCREEN_GRID.gap * 2) / 3, h: (SCREEN_GRID.h - SCREEN_GRID.gap * 2) / 3 };
const FOOTER = { x: 20, y: 660, w: 984, h: 92 };

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}

/** 魔术师头像：金礼帽、脸、星星棒，全部用 canvas 矢量画。 */
function drawMagician(ctx, cx, cy, size) {
  const r = size * .32;
  const glow = ctx.createRadialGradient(cx, cy - size * .05, r * .2, cx, cy, r * 1.25);
  glow.addColorStop(0, '#7a4fd6'); glow.addColorStop(.65, '#2c1560'); glow.addColorStop(1, '#140a2e');
  ctx.beginPath(); ctx.arc(cx, cy, r * 1.25, 0, Math.PI * 2); ctx.fillStyle = glow; ctx.fill();
  ctx.fillStyle = '#f6cd70';
  ctx.beginPath(); ctx.ellipse(cx, cy - r * .34, r * .92, r * .20, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(cx - r * .52, cy - r * .36); ctx.lineTo(cx - r * .38, cy - r * 1.02);
  ctx.lineTo(cx + r * .38, cy - r * 1.02); ctx.lineTo(cx + r * .52, cy - r * .36); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d99a33'; ctx.fillRect(cx - r * .46, cy - r * .62, r * .92, r * .13);
  ctx.fillStyle = '#f7d8b6'; ctx.beginPath(); ctx.arc(cx, cy + r * .12, r * .52, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2a1a33';
  ctx.beginPath(); ctx.arc(cx - r * .18, cy + r * .02, r * .07, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + r * .18, cy + r * .02, r * .07, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#2a1a33'; ctx.lineWidth = r * .07; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(cx, cy + r * .14, r * .22, .25, Math.PI - .25); ctx.stroke();
  ctx.fillStyle = '#ffe9a6';
  const sx = cx + r * .72, sy = cy + r * .58, sr = r * .22;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? sr * .45 : sr;
    ctx.lineTo(sx + Math.cos(a) * rad, sy + Math.sin(a) * rad);
  }
  ctx.closePath(); ctx.fill();
}

/** 图案：魔术师矢量画，其余素材用现有 webp / 币面图，缺图时用金币渐变色占位。 */
export function drawSymbol(ctx, id, cx, cy, size, images = {}) {
  if (id === MAGICIAN) { drawMagician(ctx, cx, cy, size); return; }
  const image = images?.[id], r = size * .34;
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  if (image && image.width && image.height) {
    const side = Math.min(image.width, image.height);
    ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, cx - r, cy - r, r * 2, r * 2);
  } else {
    const fallback = ctx.createRadialGradient(cx, cy, r * .15, cx, cy, r);
    fallback.addColorStop(0, '#f6cd70'); fallback.addColorStop(1, '#8c5a1e');
    ctx.fillStyle = fallback; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = '#f6cd70'; ctx.lineWidth = Math.max(3, size * .035); ctx.stroke(); ctx.restore();
}

/** 中奖格：全盘全亮；JP 亮对应横排；小玛丽亮斜排魔术师；连线亮该排/斜排。 */
export function winningCells(result, grid = []) {
  const cells = new Set();
  if (!result) return cells;
  if (result.all) { for (let i = 0; i < 9; i++) cells.add(i); return cells; }
  result.jp.forEach(pool => { const row = ['jp2', 'jp1', 'jp3'].indexOf(pool); if (row >= 0) ROWS[row].forEach(i => cells.add(i)); });
  if (result.mini) DIAGS.forEach(d => { if (d.every(i => grid[i] === MAGICIAN)) d.forEach(i => cells.add(i)); });
  result.lines.forEach(line => (line.type === 'row' ? ROWS[line.index] : DIAGS[line.index]).forEach(i => cells.add(i)));
  return cells;
}

/**
 * 画一帧屏幕：顶栏四个奖池、中间九宫格（滚动/落定/小玛丽覆盖/开心三十秒倒计时）、底栏提示与五项基础分。
 * 滚动进度与倒计时由时间驱动；调用方按状态签名决定是否重绘，暂停后画面保持不动。
 */
export function drawMagicScreen(canvas, { screen, job = null, time = 0, images = {} } = {}) {
  const ctx = canvas.getContext('2d'), W = canvas.width || SCREEN_WIDTH, H = canvas.height || SCREEN_HEIGHT;
  ctx.setTransform(W / SCREEN_WIDTH, 0, 0, H / SCREEN_HEIGHT, 0, 0);
  ctx.clearRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
  // 外框与底板
  const frame = ctx.createLinearGradient(0, 0, 0, SCREEN_HEIGHT);
  frame.addColorStop(0, '#6b3a10'); frame.addColorStop(.5, '#2a1408'); frame.addColorStop(1, '#150a04');
  roundRect(ctx, 0, 0, SCREEN_WIDTH, SCREEN_HEIGHT, 34); ctx.fillStyle = frame; ctx.fill();
  roundRect(ctx, 8, 8, SCREEN_WIDTH - 16, SCREEN_HEIGHT - 16, 28);
  const board = ctx.createLinearGradient(0, 0, 0, SCREEN_HEIGHT);
  board.addColorStop(0, '#1d1233'); board.addColorStop(.55, '#120a22'); board.addColorStop(1, '#0c0616');
  ctx.fillStyle = board; ctx.fill();
  ctx.lineWidth = 4; ctx.strokeStyle = '#e2b55a'; ctx.stroke();

  // 顶栏：JP1 / JP2 / JP3 / 全盘 四个奖池
  const pools = screen.pools ?? {}, pillW = (980 - 12) / 4;
  [['jp1', 'JP1'], ['jp2', 'JP2'], ['jp3', 'JP3'], ['all', t('全盘奖')]].forEach(([key, label], i) => {
    const x = 22 + i * (pillW + 4), y = 20, h = 78;
    roundRect(ctx, x, y, pillW, h, 14); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fill();
    ctx.strokeStyle = 'rgba(246,205,112,.55)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = '700 24px Arial,sans-serif'; ctx.fillStyle = '#d9b26a';
    ctx.fillText(label, x + 14, y + 26);
    ctx.font = '700 40px Arial,sans-serif'; ctx.fillStyle = '#ffe9a6';
    ctx.fillText(String(pools[key] ?? ''), x + 14, y + 56);
  });

  // 九宫格底板
  roundRect(ctx, SCREEN_GRID.x - 6, SCREEN_GRID.y - 6, SCREEN_GRID.w + 12, SCREEN_GRID.h + 12, 20);
  ctx.fillStyle = 'rgba(5,2,12,.72)'; ctx.fill();
  ctx.strokeStyle = 'rgba(246,205,112,.35)'; ctx.lineWidth = 3; ctx.stroke();

  const spinning = job?.stage === 'screen';
  const progress = spinning ? Math.min(1, Math.max(0, (time - job.started) / job.duration)) : 1;
  const ease = 1 - Math.pow(1 - progress, 3);
  const grid = spinning ? job.grid : (screen.grid ?? []);
  const won = spinning ? new Set() : winningCells(screen.result, grid);
  const symbolSize = SCREEN_CELL.h * 1.26;

  for (let col = 0; col < 3; col++) {
    const x = SCREEN_GRID.x + col * (SCREEN_CELL.w + SCREEN_GRID.gap);
    ctx.save();
    roundRect(ctx, x, SCREEN_GRID.y, SCREEN_CELL.w, SCREEN_GRID.h, 16); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,.03)'; ctx.fillRect(x, SCREEN_GRID.y, SCREEN_CELL.w, SCREEN_GRID.h);
    const column = [grid[col], grid[col + 3], grid[col + 6]];
    const offset = spinning ? (1 - ease) * SCREEN_CELL.h * 3 + col * 36 : 0;
    // 滚动时上下各补一格，保证裁剪区不露空；落定后只画三格
    const from = spinning ? -1 : 0, to = spinning ? 3 : 2;
    for (let row = from; row <= to; row++) {
      const y = SCREEN_GRID.y + row * (SCREEN_CELL.h + SCREEN_GRID.gap) + offset;
      const symbol = column[((row % 3) + 3) % 3] ?? 'coin';
      drawSymbol(ctx, symbol, x + SCREEN_CELL.w / 2, y + SCREEN_CELL.h / 2, symbolSize, images);
      if (row >= 0 && row <= 2 && won.has(row * 3 + col)) {
        roundRect(ctx, x + 4, y + 4, SCREEN_CELL.w - 8, SCREEN_CELL.h - 8, 14);
        ctx.strokeStyle = '#ffe07a'; ctx.lineWidth = 7; ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 小玛丽覆盖层：旋转轮盘 + 滚动分数
  if (job?.stage === 'xiaomali') {
    const p = Math.min(1, Math.max(0, (time - job.started) / job.duration));
    roundRect(ctx, SCREEN_GRID.x - 6, SCREEN_GRID.y - 6, SCREEN_GRID.w + 12, SCREEN_GRID.h + 12, 20);
    ctx.fillStyle = 'rgba(4,1,10,.74)'; ctx.fill();
    const cx = (SCREEN_GRID.x + SCREEN_GRID.w) / 2, cy = (SCREEN_GRID.y + SCREEN_GRID.h) / 2, r = 196;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(time * 7);
    for (let i = 0; i < 12; i++) {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r, i * Math.PI / 6, (i + 1) * Math.PI / 6); ctx.closePath();
      ctx.fillStyle = i % 2 ? '#5b1a1a' : '#7a2a1f'; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.strokeStyle = '#f6cd70'; ctx.lineWidth = 12; ctx.stroke();
    ctx.restore();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 46px Arial,sans-serif'; ctx.fillStyle = '#ffe9a6'; ctx.fillText(t('小玛丽'), cx, cy - 68);
    ctx.font = '700 100px Arial,sans-serif'; ctx.fillStyle = '#fff4cf'; ctx.fillText(String(Math.round(job.points * p)), cx, cy + 34);
  }

  // 底栏：提示行 + 五项基础分
  roundRect(ctx, FOOTER.x, FOOTER.y, FOOTER.w, FOOTER.h, 16); ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fill();
  ctx.strokeStyle = 'rgba(246,205,112,.35)'; ctx.lineWidth = 2.5; ctx.stroke();
  let notice;
  if (screen.bonus) notice = t('开心三十秒 · 剩余 {count} 秒', { count: Math.max(0, Math.ceil(screen.bonus.endsAt - time)) });
  else if (spinning) notice = t('大魔术师开奖中');
  else if (job?.stage === 'xiaomali') notice = t('小玛丽');
  else notice = prizeSummary(screen.result) || t('等待 SPIN 命中');
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '700 32px Arial,sans-serif'; ctx.fillStyle = screen.bonus ? '#ffd76a' : '#fff1c8';
  ctx.fillText(notice, SCREEN_WIDTH / 2, FOOTER.y + 28);
  const chipW = FOOTER.w / 5;
  for (const s of SYMBOLS) {
    if (s.id === MAGICIAN) continue;
    const i = ['coin', 'chest', 'token', 'wheel', 'wing'].indexOf(s.id), x = FOOTER.x + i * chipW, cy = FOOTER.y + 66;
    drawSymbol(ctx, s.id, x + 30, cy, 52, images);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = '700 28px Arial,sans-serif'; ctx.fillStyle = '#ffe9a6';
    ctx.fillText(String(screen.bases?.[s.id] ?? ''), x + 58, cy);
  }
}
