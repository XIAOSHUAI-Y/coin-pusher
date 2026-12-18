import {t} from './i18n.js';
import {prizeSummary} from './feedback.js';
import {SYMBOLS, MAGICIAN, ROWS, DIAGS} from './magic-screen.js';

/** 屏幕画布固定 512×512；布局以像素常数写死，机身平面按世界坐标等比放大。 */
export const SCREEN_SIZE = 512;
export const SCREEN_GRID = { x: 16, y: 74, gap: 8, w: 480, h: 356 };
export const SCREEN_CELL = { w: (SCREEN_GRID.w - SCREEN_GRID.gap * 2) / 3, h: (SCREEN_GRID.h - SCREEN_GRID.gap * 2) / 3 };
const FOOTER = { y: 441, h: 62 };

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
  ctx.strokeStyle = '#f6cd70'; ctx.lineWidth = Math.max(2, size * .035); ctx.stroke(); ctx.restore();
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
  const ctx = canvas.getContext('2d'), W = canvas.width || SCREEN_SIZE;
  const scale = W / SCREEN_SIZE;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, SCREEN_SIZE, SCREEN_SIZE);
  // 外框与底板
  const frame = ctx.createLinearGradient(0, 0, 0, SCREEN_SIZE);
  frame.addColorStop(0, '#6b3a10'); frame.addColorStop(.5, '#2a1408'); frame.addColorStop(1, '#150a04');
  roundRect(ctx, 0, 0, SCREEN_SIZE, SCREEN_SIZE, 26); ctx.fillStyle = frame; ctx.fill();
  roundRect(ctx, 6, 6, SCREEN_SIZE - 12, SCREEN_SIZE - 12, 22);
  const board = ctx.createLinearGradient(0, 0, 0, SCREEN_SIZE);
  board.addColorStop(0, '#1d1233'); board.addColorStop(.55, '#120a22'); board.addColorStop(1, '#0c0616');
  ctx.fillStyle = board; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = '#e2b55a'; ctx.stroke();

  // 顶栏：JP1 / JP2 / JP3 / 全盘 四个奖池
  const pools = screen.pools ?? {}, pillW = (480 - 12) / 4;
  [['jp1', 'JP1'], ['jp2', 'JP2'], ['jp3', 'JP3'], ['all', t('全盘奖')]].forEach(([key, label], i) => {
    const x = 16 + i * (pillW + 4), y = 16, h = 44;
    roundRect(ctx, x, y, pillW, h, 10); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fill();
    ctx.strokeStyle = 'rgba(246,205,112,.55)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = '700 13px Arial,sans-serif'; ctx.fillStyle = '#d9b26a';
    ctx.fillText(label, x + 8, y + 15);
    ctx.font = '700 20px Arial,sans-serif'; ctx.fillStyle = '#ffe9a6';
    ctx.fillText(String(pools[key] ?? ''), x + 8, y + 32);
  });

  // 九宫格底板
  roundRect(ctx, SCREEN_GRID.x - 4, SCREEN_GRID.y - 4, SCREEN_GRID.w + 8, SCREEN_GRID.h + 8, 14);
  ctx.fillStyle = 'rgba(5,2,12,.72)'; ctx.fill();
  ctx.strokeStyle = 'rgba(246,205,112,.35)'; ctx.lineWidth = 2; ctx.stroke();

  const spinning = job?.stage === 'screen';
  const progress = spinning ? Math.min(1, Math.max(0, (time - job.started) / job.duration)) : 1;
  const ease = 1 - Math.pow(1 - progress, 3);
  const grid = spinning ? job.grid : (screen.grid ?? []);
  const won = spinning ? new Set() : winningCells(screen.result, grid);

  for (let col = 0; col < 3; col++) {
    const x = SCREEN_GRID.x + col * (SCREEN_CELL.w + SCREEN_GRID.gap);
    ctx.save();
    roundRect(ctx, x, SCREEN_GRID.y, SCREEN_CELL.w, SCREEN_GRID.h, 10); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,.03)'; ctx.fillRect(x, SCREEN_GRID.y, SCREEN_CELL.w, SCREEN_GRID.h);
    const column = [grid[col], grid[col + 3], grid[col + 6]];
    const offset = spinning ? (1 - ease) * SCREEN_CELL.h * 3 + col * 23 : 0;
    // 滚动时上下各补一格，保证裁剪区不露空；落定后只画三格
    const from = spinning ? -1 : 0, to = spinning ? 3 : 2;
    for (let row = from; row <= to; row++) {
      const y = SCREEN_GRID.y + row * (SCREEN_CELL.h + SCREEN_GRID.gap) + offset;
      const symbol = column[((row % 3) + 3) % 3] ?? 'coin';
      drawSymbol(ctx, symbol, x + SCREEN_CELL.w / 2, y + SCREEN_CELL.h / 2, SCREEN_CELL.h * .95, images);
      if (row >= 0 && row <= 2 && won.has(row * 3 + col)) {
        roundRect(ctx, x + 2, y + 2, SCREEN_CELL.w - 4, SCREEN_CELL.h - 4, 10);
        ctx.strokeStyle = '#ffe07a'; ctx.lineWidth = 4; ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 小玛丽覆盖层：旋转轮盘 + 滚动分数
  if (job?.stage === 'xiaomali') {
    const p = Math.min(1, Math.max(0, (time - job.started) / job.duration));
    roundRect(ctx, SCREEN_GRID.x - 4, SCREEN_GRID.y - 4, SCREEN_GRID.w + 8, SCREEN_GRID.h + 8, 14);
    ctx.fillStyle = 'rgba(4,1,10,.74)'; ctx.fill();
    const cx = (SCREEN_GRID.x + SCREEN_GRID.w) / 2, cy = (SCREEN_GRID.y + SCREEN_GRID.h) / 2, r = 118;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(time * 7);
    for (let i = 0; i < 12; i++) {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r, i * Math.PI / 6, (i + 1) * Math.PI / 6); ctx.closePath();
      ctx.fillStyle = i % 2 ? '#5b1a1a' : '#7a2a1f'; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.strokeStyle = '#f6cd70'; ctx.lineWidth = 8; ctx.stroke();
    ctx.restore();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 26px Arial,sans-serif'; ctx.fillStyle = '#ffe9a6'; ctx.fillText(t('小玛丽'), cx, cy - 46);
    ctx.font = '700 54px Arial,sans-serif'; ctx.fillStyle = '#fff4cf'; ctx.fillText(String(Math.round(job.points * p)), cx, cy + 18);
  }

  // 底栏：提示行 + 五项基础分
  roundRect(ctx, 16, FOOTER.y, 480, FOOTER.h, 12); ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fill();
  ctx.strokeStyle = 'rgba(246,205,112,.35)'; ctx.lineWidth = 1.5; ctx.stroke();
  let notice;
  if (screen.bonus) notice = t('开心三十秒 · 剩余 {count} 秒', { count: Math.max(0, Math.ceil(screen.bonus.endsAt - time)) });
  else if (spinning) notice = t('大魔术师开奖中');
  else if (job?.stage === 'xiaomali') notice = t('小玛丽');
  else notice = prizeSummary(screen.result) || t('等待 SPIN 命中');
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '700 18px Arial,sans-serif'; ctx.fillStyle = screen.bonus ? '#ffd76a' : '#fff1c8';
  ctx.fillText(notice, SCREEN_SIZE / 2, FOOTER.y + 16);
  const chipW = 480 / 5;
  for (const s of SYMBOLS) {
    if (s.id === MAGICIAN) continue;
    const i = ['coin', 'chest', 'token', 'wheel', 'wing'].indexOf(s.id), x = 16 + i * chipW, cy = FOOTER.y + 44;
    drawSymbol(ctx, s.id, x + 16, cy, 26, images);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = '700 15px Arial,sans-serif'; ctx.fillStyle = '#ffe9a6';
    ctx.fillText(String(screen.bases?.[s.id] ?? ''), x + 31, cy);
  }
}
