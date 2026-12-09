// Cables are verlet ropes: pinned at the jacks, longer than the gap, sagging
// under gravity, and asleep when still. Nothing here knows about audio; the
// renderer reads the signal the levels loop leaves on each cable.

const STEP = 1 / 120;
const GRAVITY = 1200;
const DAMP = 0.985;
const ITERATIONS = 8;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Rope {
  constructor(x1, y1, x2, y2, { bounds = null } = {}) {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    this.rest = Math.max(18, dist * 1.12 + 24);
    this.N = clamp(Math.round(this.rest / 14), 8, 40);
    this.seg = this.rest / (this.N - 1);
    this.bounds = bounds;
    this.px = new Float32Array(this.N * 2);
    this.pts = new Float32Array(this.N * 2);
    this.ax = x1; this.ay = y1;
    this.bx = x2; this.by = y2;
    this.pinA = true;
    this.pinB = true;
    this.acc = 0;
    this.awake = true;
    this.still = 0;
    this.leadA = null;
    this.leadB = null;
    this.reset(x1, y1, x2, y2);
  }

  reset(x1, y1, x2, y2) {
    const N = this.N;
    const dist = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
    // A slack cable starts on the parabola it will hang in, so the first frame
    // is not a snap. The sag is solved from the extra length, roughly.
    const extra = Math.max(0, this.rest - dist);
    const sag = Math.min(dist * 0.35, Math.sqrt((extra * 4 * dist) / (Math.PI * Math.PI)));
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t + Math.sin(Math.PI * t) * sag;
      const k = i * 2;
      this.pts[k] = x;
      this.pts[k + 1] = y;
      this.px[k] = x;
      this.px[k + 1] = y;
    }
    this.ax = x1; this.ay = y1;
    this.bx = x2; this.by = y2;
    this.awake = true;
    this.still = 0;
  }

  setPin(which, x, y) {
    if (which === 'a') {
      if (Math.abs(x - this.ax) + Math.abs(y - this.ay) > 0.4) this.wake();
      this.ax = x; this.ay = y;
      this.pinA = true;
    } else {
      if (Math.abs(x - this.bx) + Math.abs(y - this.by) > 0.4) this.wake();
      this.bx = x; this.by = y;
      this.pinB = true;
    }
  }

  unpin(which) {
    if (which === 'a') this.pinA = false;
    else this.pinB = false;
    this.wake();
  }

  wake() {
    this.awake = true;
    this.still = 0;
  }

  step(dt) {
    if (!this.awake) return false;
    this.acc += Math.min(dt, 0.05);
    let guard = 0;
    while (this.acc >= STEP && guard++ < 6) {
      this.substep();
      this.acc -= STEP;
    }
    return true;
  }

  substep() {
    const pts = this.pts;
    const prev = this.px;
    const N = this.N;
    for (let i = 0; i < N; i++) {
      if ((i === 0 && this.pinA) || (i === N - 1 && this.pinB)) continue;
      const k = i * 2;
      const vx = (pts[k] - prev[k]) * DAMP;
      const vy = (pts[k + 1] - prev[k + 1]) * DAMP;
      prev[k] = pts[k];
      prev[k + 1] = pts[k + 1];
      pts[k] += vx;
      pts[k + 1] += vy + GRAVITY * STEP * STEP;
    }

    for (let it = 0; it < ITERATIONS; it++) {
      for (let i = 0; i < N - 1; i++) this.solve(i, i + 1, this.seg);
      // Every third point gets a light bend stiffness so the jacket curves.
      for (let i = 0; i < N - 2; i += 3) this.solve(i, i + 2, this.seg * 2, 0.16);
      this.ends();
    }

    // Cables leave the jacks in the jack's facing direction before falling.
    if (this.leadA && N > 2) this.pull(1, this.leadA.x, this.leadA.y, 0.5);
    if (this.leadB && N > 2) this.pull(N - 2, this.leadB.x, this.leadB.y, 0.5);

    if (this.bounds) {
      const { w, h } = this.bounds;
      for (let i = 1; i < N - 1; i++) {
        const k = i * 2;
        pts[k] = clamp(pts[k], 2, w - 2);
        pts[k + 1] = clamp(pts[k + 1], 2, h - 2);
      }
    }

    let move = 0;
    for (let i = 0; i < N; i++) {
      const k = i * 2;
      const d = Math.abs(pts[k] - prev[k]) + Math.abs(pts[k + 1] - prev[k + 1]);
      if (d > move) move = d;
    }
    if (move < 0.05) {
      this.still += STEP;
      if (this.still > 0.5) this.awake = false;
    } else {
      this.still = 0;
    }
  }

  ends() {
    const N = this.N;
    if (this.pinA) {
      this.pts[0] = this.ax;
      this.pts[1] = this.ay;
    }
    if (this.pinB) {
      const k = (N - 1) * 2;
      this.pts[k] = this.bx;
      this.pts[k + 1] = this.by;
    }
  }

  solve(i, j, target, stiffness = 1) {
    const a = i * 2;
    const b = j * 2;
    const dx = this.pts[b] - this.pts[a];
    const dy = this.pts[b + 1] - this.pts[a + 1];
    const d = Math.hypot(dx, dy) || 1e-6;
    const diff = ((d - target) / d) * stiffness;
    const wa = i === 0 && this.pinA ? 0 : 1;
    const wb = j === this.N - 1 && this.pinB ? 0 : 1;
    if (!wa && !wb) return;
    // If one end is pinned the free end takes the whole correction; if both
    // are free they share it.
    const fa = wa ? (wb ? 0.5 : 1) : 0;
    const fb = wb ? (wa ? 0.5 : 1) : 0;
    this.pts[a] += dx * diff * fa;
    this.pts[a + 1] += dy * diff * fa;
    this.pts[b] -= dx * diff * fb;
    this.pts[b + 1] -= dy * diff * fb;
  }

  pull(i, x, y, amount) {
    const k = i * 2;
    this.pts[k] += (x - this.pts[k]) * amount;
    this.pts[k + 1] += (y - this.pts[k + 1]) * amount;
  }

  x(i) { return this.pts[i * 2]; }

  y(i) { return this.pts[i * 2 + 1]; }

  pathD() {
    let d = '';
    for (let i = 0; i < this.N; i++) {
      d += `${i ? 'L' : 'M'}${Math.round(this.x(i))} ${Math.round(this.y(i))}`;
    }
    return d;
  }
}
