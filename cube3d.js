// Trình vẽ Rubik 3D thuần Canvas 2D (hỗ trợ cả lát giữa M và 2 lớp r, mặc định Cross Trắng ở đáy D).
(function () {
  const NRM = [[0,1,0],[0,-1,0],[0,0,1],[0,0,-1],[-1,0,0],[1,0,0]];
  const UV = [
    [[1,0,0],[0,0,1]], [[1,0,0],[0,0,-1]], [[1,0,0],[0,-1,0]],
    [[-1,0,0],[0,-1,0]], [[0,0,1],[0,-1,0]], [[0,0,-1],[0,-1,0]],
  ];
  const Q = [1, 2, -1];
  const ST = [];
  for (let i = 0; i < 54; i++) {
    const f = (i / 9) | 0, c = i % 3, r = ((i % 9) / 3) | 0, n = NRM[f], u = UV[f][0], v = UV[f][1];
    const cu = [0,1,2].map(a => n[a] + (c - 1) * u[a] + (r - 1) * v[a]);
    ST.push({ f, n, u, v, cu, ctr: [0,1,2].map(a => cu[a] + 0.5 * n[a]) });
  }
  const LAYER = NRM.map(n => {
    const s = new Set();
    ST.forEach((t, i) => { if (t.cu[0]*n[0] + t.cu[1]*n[1] + t.cu[2]*n[2] === 1) s.add(i); });
    return s;
  });
  const LAYER_M = new Set(), LAYER_r = new Set();
  ST.forEach((t, i) => {
    if (t.cu[0] === 0) LAYER_M.add(i);
    if (t.cu[0] >= 0) LAYER_r.add(i);
  });

  // Hoán vị cho M (18), M2 (19), M' (20), r (21), r2 (22), r' (23)
  function makeSlicePerm(cycles) {
    const p = Array.from({ length: 54 }, (_, i) => i);
    for (const [dst, src] of cycles) for (let k = 0; k < dst.length; k++) p[dst[k]] = src[k];
    return p;
  }
  const PERM_M  = makeSlicePerm([[[19,22,25],[1,4,7]], [[10,13,16],[19,22,25]], [[34,31,28],[10,13,16]], [[1,4,7],[34,31,28]]]);
  const PERM_M2 = PERM_M.map(i => PERM_M[i]);
  const PERM_M3 = PERM_M2.map(i => PERM_M[i]);
  const PERM_r  = MOVE_PERMS[15].map(i => PERM_M3[i]); // R (15) + M' (PERM_M3)
  const PERM_r2 = PERM_r.map(i => PERM_r[i]);
  const PERM_r3 = PERM_r2.map(i => PERM_r[i]);
  const EXT_PERMS = [PERM_M, PERM_M2, PERM_M3, PERM_r, PERM_r2, PERM_r3];

  function applyAnyMove(state, m) {
    if (m < 18) return applyMove(state, m);
    const perm = EXT_PERMS[m - 18];
    const next = new Uint8Array(54);
    for (let i = 0; i < 54; i++) next[i] = state[perm[i]];
    return next;
  }

  function rot(p, ax, a) {
    const c = Math.cos(a), s = Math.sin(a), d = ax[0]*p[0] + ax[1]*p[1] + ax[2]*p[2];
    const x = [ax[1]*p[2] - ax[2]*p[1], ax[2]*p[0] - ax[0]*p[2], ax[0]*p[1] - ax[1]*p[0]];
    return [0,1,2].map(k => p[k]*c + x[k]*s + ax[k]*d*(1 - c));
  }
  const near = (a, b) => Math.abs(a[0]-b[0]) + Math.abs(a[1]-b[1]) + Math.abs(a[2]-b[2]) < 1e-6;
  const SIGN = [];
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
      // 0:U Vàng, 1:D Trắng (Cross), 2:F Xanh lá, 3:B Xanh dương, 4:L Đỏ, 5:R Cam
      this.colors = ['#facc15','#f5f5f5','#22c55e','#3b82f6','#ef4444','#f97316'];
      this.yaw = -0.62; this.pitch = 0.5;
      this.anim = null; this.hint = null; this._tok = 0; this._fin = null;
      this.ok = detect();
      let lx = 0, ly = 0, drag = false, pk = null, sx = 0, sy = 0;
      cv.addEventListener('pointerdown', e => { drag = true; lx = sx = e.clientX; ly = sy = e.clientY; pk = this.turnMode && !this.anim ? this.pick(e) : null; cv.setPointerCapture(e.pointerId); });
      cv.addEventListener('pointermove', e => {
        if (!drag) return;
        if (pk !== null) {
          if (pk >= 0 && Math.hypot(e.clientX - sx, e.clientY - sy) > 14) {
            const m = this.swipeMove(pk, e.clientX - sx, e.clientY - sy); pk = -1;
            if (m >= 0 && this.onTurn) this.onTurn(m);
          }
          return;
        }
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
    pick(e) {
      const r = this.cv.getBoundingClientRect(), x = (e.clientX - r.left) * this.cv.width / r.width, y = (e.clientY - r.top) * this.cv.height / r.height;
      const items = this._items || [];
      for (let k = items.length - 1; k >= 0; k--) {
        const q = items[k].q; let pos = 0, neg = 0;
        for (let j = 0; j < 4; j++) {
          const a = q[j], b = q[(j + 1) % 4], c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
          c > 0 ? pos++ : neg++;
        }
        if (!pos || !neg) return items[k].i;
      }
      return null;
    }
    swipeMove(i, dx, dy) {
      const it = this._items.find(t => t.i === i); if (!it) return -1;
      const q = it.q, s = ST[i], cr = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
      const du = [q[1][0]-q[0][0] + q[2][0]-q[3][0], q[1][1]-q[0][1] + q[2][1]-q[3][1]];
      const dv = [q[3][0]-q[0][0] + q[2][0]-q[1][0], q[3][1]-q[0][1] + q[2][1]-q[1][1]];
      const pu = (dx*du[0] + dy*du[1]) / Math.hypot(du[0], du[1]), pv = (dx*dv[0] + dy*dv[1]) / Math.hypot(dv[0], dv[1]);
      const t = Math.abs(pu) >= Math.abs(pv) ? s.u.map(v => v * Math.sign(pu)) : s.v.map(v => v * Math.sign(pv));
      const a = cr(s.n, t), k = s.cu[0]*a[0] + s.cu[1]*a[1] + s.cu[2]*a[2];
      if (Math.abs(k) !== 1) return -1;
      const nf = a.map(v => v * k), f = NRM.findIndex(n => n[0] === nf[0] && n[1] === nf[1] && n[2] === nf[2]);
      const vel = cr(nf, s.ctr), d = SIGN[f] * (vel[0]*t[0] + vel[1]*t[1] + vel[2]*t[2]);
      return f * 3 + (d > 0 ? 0 : 2);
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
          else { this.state = applyAnyMove(this.state, m); this.anim = null; this._fin = null; this.draw(); res(true); }
        };
        requestAnimationFrame(tick);
      });
    }
    draw() {
      const cv = this.cv, ctx = this.ctx, w = cv.width, h = cv.height;
      if (!w) return;
      ctx.clearRect(0, 0, w, h);
      const k = w / 6, D = 9, cx = w / 2, cy = h / 2, A = this.anim;
      let activeSet = null, ax = null, ang = 0;
      if (A) {
        const m = A.m;
        if (m < 18) { const f0 = (m/3)|0; activeSet = LAYER[f0]; ax = NRM[f0]; ang = SIGN[f0] * Q[m%3] * Math.PI/2 * A.e; }
        else if (m < 21) { activeSet = LAYER_M; ax = NRM[4]; ang = SIGN[4] * Q[m%3] * Math.PI/2 * A.e; }
        else { activeSet = LAYER_r; ax = NRM[5]; ang = SIGN[5] * Q[m%3] * Math.PI/2 * A.e; }
      }
      const cw = Math.cos(this.yaw), sw = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      const V = p => { const x = p[0]*cw + p[2]*sw, z = -p[0]*sw + p[2]*cw; return [x, p[1]*cp - z*sp, p[1]*sp + z*cp]; };
      const P = p => { const s = k * D / (D - p[2]); return [cx + p[0]*s, cy - p[1]*s]; };
      const items = [], SG = [[-1,-1],[1,-1],[1,1],[-1,1]];
      for (let i = 0; i < 54; i++) {
        const s = ST[i], mv = activeSet && activeSet.has(i);
        const T = p => V(mv ? rot(p, ax, ang) : p);
        const c = T(s.ctr), n = T(s.n);
        if (n[0]*(-c[0]) + n[1]*(-c[1]) + n[2]*(D - c[2]) <= 0) continue;
        const q = SG.map(([a, b]) => P(T([0,1,2].map(m => s.ctr[m] + 0.5*a*s.u[m] + 0.5*b*s.v[m]))));
        const sh = 0.28 * (1 - Math.max(0, (n[0]*0.3 + n[1]*0.8 + n[2]*0.5) / 0.99));
        items.push({ i, z: c[2], q, c: P(c), sh });
      }
      items.sort((a, b) => a.z - b.z); this._items = items;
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
        ctx.fillStyle = `rgba(0,0,0,${it.sh})`; ctx.fill();
        if (!A && this.hint !== null) {
          const hl = this.hint === 'M' ? LAYER_M.has(it.i) : this.hint === 'r' ? LAYER_r.has(it.i) : this.hint === ST[it.i].f;
          if (hl) { ctx.strokeStyle = '#fff'; ctx.lineWidth = w / 130; ctx.stroke(); }
        }
      }
    }
  }
  Cube3D.check = detect;
  Cube3D.applyAnyMove = applyAnyMove;
  window.Cube3D = Cube3D;
})();
