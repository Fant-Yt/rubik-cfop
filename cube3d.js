// Trình vẽ Rubik 3D thuần Canvas 2D (không thư viện). Dùng chung quy ước 54 ô với rubik_solver.js.
(function () {
  // Thứ tự mặt: 0 U, 1 D, 2 F, 3 B, 4 L, 5 R. Hệ trục: +x = R, +y = U, +z = F.
  const NRM = [[0,1,0],[0,-1,0],[0,0,1],[0,0,-1],[-1,0,0],[1,0,0]];
  // [hướng cột (trái->phải), hướng hàng (trên->dưới)] khi nhìn trực diện vào mặt
  const UV = [
    [[1,0,0],[0,0,1]], [[1,0,0],[0,0,-1]], [[1,0,0],[0,-1,0]],
    [[-1,0,0],[0,-1,0]], [[0,0,1],[0,-1,0]], [[0,0,-1],[0,-1,0]],
  ];
  const Q = [1, 2, -1]; // X, X2, X' => số góc 90°
  const ST = [];
  for (let i = 0; i < 54; i++) {
    const f = (i / 9) | 0, c = i % 3, r = ((i % 9) / 3) | 0, n = NRM[f], u = UV[f][0], v = UV[f][1];
    const cu = [0,1,2].map(a => n[a] + (c - 1) * u[a] + (r - 1) * v[a]);
    ST.push({ f, n, u, v, cu, ctr: [0,1,2].map(a => cu[a] + 0.5 * n[a]) });
  }
  const LAYER = NRM.map((n, f) => {
    const s = new Set();
    ST.forEach((t, i) => { if (t.cu[0]*n[0] + t.cu[1]*n[1] + t.cu[2]*n[2] === 1) s.add(i); });
    return s;
  });
  function rot(p, ax, a) {
    const c = Math.cos(a), s = Math.sin(a), d = ax[0]*p[0] + ax[1]*p[1] + ax[2]*p[2];
    const x = [ax[1]*p[2] - ax[2]*p[1], ax[2]*p[0] - ax[0]*p[2], ax[0]*p[1] - ax[1]*p[0]];
    return [0,1,2].map(k => p[k]*c + x[k]*s + ax[k]*d*(1 - c));
  }
  const near = (a, b) => Math.abs(a[0]-b[0]) + Math.abs(a[1]-b[1]) + Math.abs(a[2]-b[2]) < 1e-6;
  const SIGN = [];
  // Tự dò chiều quay hình học khớp với MOVE_PERMS của solver
  function detect() {
    let ok = true;
    for (let f = 0; f < 6; f++) {
      const P = MOVE_PERMS[f * 3];
      let found = 0;
      for (const s of [1, -1]) {
        let good = true;
        for (let i = 0; i < 54 && good; i++) {
          if (P[i] === i) continue;
          const j = P[i], a = s * Math.PI / 2;
          if (!near(rot(ST[j].ctr, NRM[f], a), ST[i].ctr) || !near(rot(ST[j].n, NRM[f], a), ST[i].n)) good = false;
        }
        if (good) { found = s; break; }
      }
      SIGN[f] = found || 1;
      if (!found) ok = false;
    }
    return ok;
  }

  class Cube3D {
    constructor(cv) {
      this.cv = cv; this.ctx = cv.getContext('2d');
      this.state = solvedCube();
      this.colors = ['#f5f5f5','#facc15','#22c55e','#3b82f6','#f97316','#ef4444'];
      this.yaw = -0.62; this.pitch = 0.5;
      this.anim = null; this.hint = null; this._tok = 0; this._fin = null;
      this.ok = detect();
      let lx = 0, ly = 0, drag = false;
      cv.addEventListener('pointerdown', e => { drag = true; lx = e.clientX; ly = e.clientY; cv.setPointerCapture(e.pointerId); });
      cv.addEventListener('pointermove', e => {
        if (!drag) return;
        this.yaw += (e.clientX - lx) * 0.01;
        this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + (e.clientY - ly) * 0.01));
        lx = e.clientX; ly = e.clientY; this.draw();
      });
      const up = () => { drag = false; };
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
      new ResizeObserver(() => this.resize()).observe(cv);
      this.resize();
    }
    resize() {
      const d = Math.min(window.devicePixelRatio || 1, 2.5);
      const w = Math.round(this.cv.clientWidth * d);
      if (!w) return;
      this.cv.width = w; this.cv.height = Math.round(this.cv.clientHeight * d);
      this.draw();
    }
    setColors(c) { this.colors = c; this.draw(); }
    setState(s) { this.cancel(); this.state = s.slice(); this.draw(); }
    setHint(f) { this.hint = f; this.draw(); }
    cancel() {
      this._tok++; this.anim = null;
      if (this._fin) { const r = this._fin; this._fin = null; r(false); }
    }
    animate(m, dur) {
      this.cancel(); this.hint = null;
      return new Promise(res => {
        const tok = this._tok, t0 = performance.now();
        this.anim = { m, e: 0 }; this._fin = res;
        const tick = now => {
          if (tok !== this._tok) return;
          const t = Math.min(1, (now - t0) / dur);
          this.anim.e = t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3) / 2;
          if (t < 1) { this.draw(); requestAnimationFrame(tick); }
          else { this.state = applyMove(this.state, m); this.anim = null; this._fin = null; this.draw(); res(true); }
        };
        requestAnimationFrame(tick);
      });
    }
    draw() {
      const cv = this.cv, ctx = this.ctx, w = cv.width, h = cv.height;
      if (!w) return;
      ctx.clearRect(0, 0, w, h);
      const k = w / 6, D = 9, cx = w / 2, cy = h / 2, A = this.anim;
      const f0 = A ? (A.m / 3) | 0 : -1;
      const ang = A ? SIGN[f0] * Q[A.m % 3] * Math.PI / 2 * A.e : 0;
      const cw = Math.cos(this.yaw), sw = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      const V = p => { const x = p[0]*cw + p[2]*sw, z = -p[0]*sw + p[2]*cw; return [x, p[1]*cp - z*sp, p[1]*sp + z*cp]; };
      const P = p => { const s = k * D / (D - p[2]); return [cx + p[0]*s, cy - p[1]*s]; };
      const items = [], SG = [[-1,-1],[1,-1],[1,1],[-1,1]];
      for (let i = 0; i < 54; i++) {
        const s = ST[i], mv = A && LAYER[f0].has(i);
        const T = p => V(mv ? rot(p, NRM[f0], ang) : p);
        const c = T(s.ctr), n = T(s.n);
        if (n[0]*(-c[0]) + n[1]*(-c[1]) + n[2]*(D - c[2]) <= 0) continue;
        const q = SG.map(([a, b]) => P(T([0,1,2].map(m => s.ctr[m] + 0.5*a*s.u[m] + 0.5*b*s.v[m]))));
        items.push({ i, z: c[2], q, c: P(c) });
      }
      items.sort((a, b) => a.z - b.z);
      ctx.lineJoin = 'round';
      for (const it of items) {
        const q = it.q;
        ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]);
        for (let j = 1; j < 4; j++) ctx.lineTo(q[j][0], q[j][1]);
        ctx.closePath(); ctx.fillStyle = '#07090f'; ctx.strokeStyle = '#07090f'; ctx.lineWidth = 2; ctx.fill(); ctx.stroke();
        ctx.beginPath();
        for (let j = 0; j < 4; j++) {
          const x = it.c[0] + (q[j][0] - it.c[0]) * 0.86, y = it.c[1] + (q[j][1] - it.c[1]) * 0.86;
          j ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.closePath(); ctx.fillStyle = this.colors[this.state[it.i]]; ctx.fill();
        if (!A && this.hint === ST[it.i].f) { ctx.strokeStyle = '#fff'; ctx.lineWidth = w / 130; ctx.stroke(); }
      }
    }
  }
  Cube3D.check = detect;
  window.Cube3D = Cube3D;
})();
