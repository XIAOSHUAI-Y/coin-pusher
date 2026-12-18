/** 对照入口只选择有限的已知方案。每次切换重开相同布局，实验不写入玩家偏好。 */
export function experienceOptions(search = '') {
  const params = new URLSearchParams(search);
  const requested = params.get('compare');
  const mode = ['classic', 'improved', 'physics', 'deep'].includes(requested) ? requested : 'improved';
  return Object.freeze({mode, compare: params.has('compare'), contacts: mode !== 'classic', look: mode !== 'classic', physics: mode === 'physics', depth: mode === 'deep' ? 1.2 : 1});
}
export const EXPERIENCE = experienceOptions(globalThis.location?.search);
/** 加深以固定刮板前面为锚点，只调整台面纵深；金币直径、厚度和背板入口保持原值。 */
export function bedZ(z, depth = EXPERIENCE.depth) { return depth === 1 ? z : -3.12 + (z + 3.12) * depth; }
export function frontZ(z) { return EXPERIENCE.depth === 1 ? z : z + bedZ(3.5) - 3.5; }
