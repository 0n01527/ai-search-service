/**
 * 1인칭 비행 (FR-25, Day 56): 키보드·마우스 입력을 카메라 위치·방향으로 바꾸는 순수 계산.
 * Three.js를 모르므로 단위 테스트로 확인한다. 장면(three.ts)은 매 프레임 step()의 결과를 카메라에 쓴다.
 *
 *  W·S 앞뒤 · A·D 옆 · Space·E 위 · C·Q 아래 · Shift 빠르게 · 휠·[ ] 속도 단계 · 마우스(포인터 잠금) 둘러보기
 * 방향: yaw(좌우, 0이면 -Z를 봄) · pitch(위아래, ±85°에서 멈춤). Three.js 카메라 rotation.order = 'YXZ'와 같다.
 */
export type Vec3 = [number, number, number];

export const FLIGHT = {
  /** 초당 이동 거리 단계 (우주 반지름 ~100~400) */
  speeds: [6, 14, 30, 60, 120] as const,
  boost: 3,
  sensitivity: 0.0022,
  maxPitch: (85 * Math.PI) / 180,
  /** 우주 밖으로 너무 멀리 나가지 않게 */
  bound: 700,
} as const;

const KEYMAP: Record<string, 'f' | 'b' | 'l' | 'r' | 'u' | 'd'> = {
  KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r',
  Space: 'u', KeyE: 'u', KeyC: 'd', KeyQ: 'd',
};

export class Flight {
  yaw = 0;
  pitch = 0;
  level = 2;
  boost = false;
  private held = new Set<'f' | 'b' | 'l' | 'r' | 'u' | 'd'>();

  /** 비행 시작: 지금 카메라가 보는 방향을 그대로 이어받는다 */
  static from(pos: Vec3, target: Vec3): Flight {
    const f = new Flight();
    const d: Vec3 = [target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]];
    const len = Math.hypot(...d) || 1;
    f.pitch = Math.asin(Math.max(-1, Math.min(1, d[1] / len)));
    f.yaw = Math.atan2(-d[0], -d[2]);
    f.pitch = Math.max(-FLIGHT.maxPitch, Math.min(FLIGHT.maxPitch, f.pitch));
    return f;
  }

  get speed(): number { return FLIGHT.speeds[this.level]! * (this.boost ? FLIGHT.boost : 1); }

  /** 키 눌림·떼기. 비행에 쓰는 키면 true (기본 동작을 막도록) */
  key(code: string, down: boolean): boolean {
    if (code === 'ShiftLeft' || code === 'ShiftRight') { this.boost = down; return true; }
    if (down && (code === 'BracketRight' || code === 'Equal' || code === 'NumpadAdd')) { this.faster(1); return true; }
    if (down && (code === 'BracketLeft' || code === 'Minus' || code === 'NumpadSubtract')) { this.faster(-1); return true; }
    const k = KEYMAP[code];
    if (!k) return false;
    if (down) this.held.add(k); else this.held.delete(k);
    return true;
  }
  /** 창이 포커스를 잃으면 눌린 키를 모두 놓는다 (계속 날아가지 않게) */
  release() { this.held.clear(); this.boost = false; }
  faster(step: number) { this.level = Math.max(0, Math.min(FLIGHT.speeds.length - 1, this.level + step)); }

  look(dx: number, dy: number) {
    this.yaw -= dx * FLIGHT.sensitivity;
    this.pitch = Math.max(-FLIGHT.maxPitch, Math.min(FLIGHT.maxPitch, this.pitch - dy * FLIGHT.sensitivity));
  }

  forward(): Vec3 {
    const c = Math.cos(this.pitch);
    return [-Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c];
  }
  right(): Vec3 { return [Math.cos(this.yaw), 0, -Math.sin(this.yaw)]; }

  get moving(): boolean { return this.held.size > 0; }

  /** dt초 뒤의 위치 */
  step(pos: Vec3, dt: number): Vec3 {
    const h = this.held;
    const fw = (h.has('f') ? 1 : 0) - (h.has('b') ? 1 : 0);
    const st = (h.has('r') ? 1 : 0) - (h.has('l') ? 1 : 0);
    const up = (h.has('u') ? 1 : 0) - (h.has('d') ? 1 : 0);
    if (!fw && !st && !up) return pos;
    const f = this.forward(), r = this.right();
    const v: Vec3 = [f[0] * fw + r[0] * st, f[1] * fw + up, f[2] * fw + r[2] * st];
    const len = Math.hypot(...v) || 1;
    const s = (this.speed * Math.min(dt, 0.1)) / len; // 멈칫한 프레임에도 순간이동하지 않게
    const next: Vec3 = [pos[0] + v[0] * s, pos[1] + v[1] * s, pos[2] + v[2] * s];
    const far = Math.hypot(...next);
    return far > FLIGHT.bound ? [next[0] * (FLIGHT.bound / far), next[1] * (FLIGHT.bound / far), next[2] * (FLIGHT.bound / far)] : next;
  }

  /** 비행을 마칠 때 궤도 카메라가 볼 점: 앞으로 dist만큼 */
  aim(pos: Vec3, dist = 30): Vec3 {
    const f = this.forward();
    return [pos[0] + f[0] * dist, pos[1] + f[1] * dist, pos[2] + f[2] * dist];
  }
}
