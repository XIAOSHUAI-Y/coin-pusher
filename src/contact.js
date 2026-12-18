/** 碰撞声音与计分、阶段标记独立。每个物理步保留各材质最强接触，避免密集币床产生声音风暴。 */
export class ContactMixer {
  constructor() { this.pending = new Map(); this.last = new Map(); }
  offer(event) {
    if (!Number.isFinite(event.impactSpeed) || event.impactSpeed < .45) return;
    const old = this.pending.get(event.surface);
    if (!old || old.impactSpeed < event.impactSpeed) this.pending.set(event.surface, event);
  }
  flush(time, emit) {
    for (const [surface, event] of this.pending) {
      if (time - (this.last.get(surface) ?? -10) < (surface === 'coin' ? .065 : .045)) continue;
      this.last.set(surface, time); emit({...event, type:'contact', time});
    }
    this.pending.clear();
  }
  clear() { this.pending.clear(); this.last.clear(); }
}

export function contactSurface(a, b) {
  if (a !== 'coin' && b !== 'coin') return null;
  const other = a === 'coin' ? b : a;
  return {coin:'coin', peg:'peg', upper:'upper', floor:'lower', sideCover:'lower', ramp:'ramp', gate:'peg', collection:'collector', collectionWall:'collector', drain:'ramp'}[other] ?? null;
}

/** 接触点的相对法向速度含旋转贡献；沿板面平滑移动不会被误当成正面撞击。 */
export function normalImpact(a, b, point, normal) {
  const ax=point.x-a[6],ay=point.y-a[7],az=point.z-a[8];
  const bx=point.x-b[6],by=point.y-b[7],bz=point.z-b[8];
  return Math.abs((a[0]+a[4]*az-a[5]*ay-b[0]-b[4]*bz+b[5]*by)*normal.x+
    (a[1]+a[5]*ax-a[3]*az-b[1]-b[5]*bx+b[3]*bz)*normal.y+
    (a[2]+a[3]*ay-a[4]*ax-b[2]-b[3]*by+b[4]*bx)*normal.z);
}
