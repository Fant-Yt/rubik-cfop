(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const FN = ['U','D','F','B','L','R'], FVN = ['Trên','Đáy','Trước','Sau','Trái','Phải'];
  // Hệ màu chuẩn khi úp Trắng xuống đáy (D = Cross Trắng, U = Vàng, F = Xanh lá, B = Xanh dương, L = Đỏ, R = Cam)
  const DEF = [[250,204,21],[245,245,245],[34,197,94],[59,130,246],[239,68,68],[249,115,22]];
  const SCAN = [2,5,3,4,0,1];
  const NB = { 2:[0,1,4,5], 5:[0,1,2,3], 3:[0,1,5,4], 4:[0,1,3,2], 0:[3,2,4,5], 1:[2,3,4,5] };
  const PH_COL = { Cross:'#4f9fd0', F2L:'#9a8cd6', OLL:'#e8a33d', PLL:'#5fb98a', FIX:'#e0685d' };
  const STAGE_NAMES = [
    '1. Cross (Chữ thập đáy)', '2. F2L - Cặp FL', '3. F2L - Cặp FR',
    '4. F2L - Cặp BL', '5. F2L - Cặp BR', '6. OLL (Mặt trên)', '7. PLL (Hoàn thiện)'
  ];
  const EXT_MOVE_NAMES = MOVE_NAMES.concat(['M', 'M2', "M'", 'r', 'r2', "r'"]);
  const STAT_KEY = 'rubik_cfop_stats_v1';
  const css = c => `rgb(${c[0]},${c[1]},${c[2]})`;
  const buzz = () => { try { navigator.vibrate && navigator.vibrate(15); } catch (e) {} };
  const fmtMs = ms => ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)}s`;

  let cols = DEF.map(c => c.slice());
  let state = solvedCube(), warn = new Uint8Array(54), raw = Array(54).fill(null);
  const got = new Set();
  let step = 0, sel = 0, tab = 0, stream = null, track = null, torchOn = false, lastSample = 0;
  let isCameraRun = false;
  const solver = new RubikCFOPSolver();
  let cube = null;
  let sol = null, p = 0, playing = false, token = 0, speed = 1;
  let lastRunStat = null;

  /* ---------- Lớp phiên dịch rút gọn R2 L2 -> M2 (kèm kiểm chứng 54 ô) ---------- */
  function rotX(fm, cnt) {
    for (let k = 0; k < cnt; k++) {
      const u = fm[0]; fm[0] = fm[2]; fm[2] = fm[1]; fm[1] = fm[3]; fm[3] = u;
    }
  }
  function isIdFm(fm) { return fm.every((v, i) => v === i); }
  function compressSliceMoves(origIdx, phaseStartState) {
    if (origIdx.length < 2) return origIdx;
    const fm = [0, 1, 2, 3, 4, 5]; // logical -> physical
    const out = [];
    for (let i = 0; i < origIdx.length; i++) {
      const m1 = origIdx[i], f1 = (m1 / 3) | 0, q1 = m1 % 3, lf1 = fm.indexOf(f1);
      if (i + 1 < origIdx.length) {
        const m2 = origIdx[i + 1], f2 = (m2 / 3) | 0, q2 = m2 % 3, lf2 = fm.indexOf(f2);
        if (((lf1 === 4 && lf2 === 5) || (lf1 === 5 && lf2 === 4)) && q1 === 1 && q2 === 1) {
          out.push(19); rotX(fm, 2); i++; continue; // M2
        }
        if ((lf1 === 5 && q1 === 0 && lf2 === 4 && q2 === 2) || (lf1 === 4 && q1 === 2 && lf2 === 5 && q2 === 0)) {
          out.push(18); rotX(fm, 3); i++; continue; // M
        }
        if ((lf1 === 5 && q1 === 2 && lf2 === 4 && q2 === 0) || (lf1 === 4 && q1 === 0 && lf2 === 5 && q2 === 2)) {
          out.push(20); rotX(fm, 1); i++; continue; // M'
        }
      }
      if (!isIdFm(fm) && lf1 === 4) {
        // Đóng lại góc xoay x bằng r / r2 / r' (như trong OLL 57, OLL 20)
        out.push(21 + q1);
        rotX(fm, q1 === 0 ? 1 : q1 === 1 ? 2 : 3);
        continue;
      }
      out.push(lf1 * 3 + q1);
    }
    if (!isIdFm(fm) || out.length >= origIdx.length) return origIdx;
    // Kiểm chứng toán học 100% trước khi chấp nhận chuỗi rút gọn
    let sOrig = phaseStartState.slice(), sComp = phaseStartState.slice();
    for (const m of origIdx) sOrig = applyMove(sOrig, m);
    for (const m of out) sComp = Cube3D.applyAnyMove(sComp, m);
    for (let i = 0; i < 54; i++) if (sOrig[i] !== sComp[i]) return origIdx;
    return out;
  }

  function loadAllStats() {
    try {
      const s = JSON.parse(localStorage.getItem(STAT_KEY) || 'null');
      if (s && typeof s.solves === 'number') return s;
    } catch (e) {}
    return {
      solves: 0, camSolves: 0, scrSolves: 0, physFixes: 0,
      bestMoves: null, bestMs: null, sumMoves: 0, sumMs: 0,
      sumCross: 0, sumF2L: 0, sumOLL: 0, sumPLL: 0,
      stageMs: [0, 0, 0, 0, 0, 0, 0]
    };
  }
  function saveAllStats(s) {
    try { localStorage.setItem(STAT_KEY, JSON.stringify(s)); } catch (e) {}
  }

  function lab(c) {
    let [r, g, b] = c.map(v => v / 255);
    const f = v => v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92;
    r = f(r); g = f(g); b = f(b);
    const x = (r*0.4124 + g*0.3576 + b*0.1805) / 0.95047;
    const y = r*0.2126 + g*0.7152 + b*0.0722;
    const z = (r*0.0193 + g*0.1192 + b*0.9505) / 1.08883;
    const t = v => v > 0.008856 ? Math.cbrt(v) : 7.787*v + 16/116;
    const fx = t(x), fy = t(y), fz = t(z);
    return [116*fy - 16, 500*(fx - fy), 200*(fy - fz)];
  }
  function vivid(c) {
    const r = c[0]/255, g = c[1]/255, b = c[2]/255, mx = Math.max(r,g,b), mn = Math.min(r,g,b), d = mx - mn;
    const l = (mx + mn) / 2, s = d === 0 ? 0 : d / (1 - Math.abs(2*l - 1));
    if (s < 0.28 && l > 0.5) return '#f5f5f5';
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return `hsl(${Math.round(h*60)},88%,52%)`;
  }

  function go(n) {
    if (n === 2 && !sol) return;
    if (n !== 0) stopCam();
    if (n !== 2) { token++; playing = false; updPlay(); }
    tab = n;
    document.querySelectorAll('.view').forEach((v, i) => v.classList.toggle('on', i === n));
    document.querySelectorAll('nav button').forEach((b, i) => {
      b.classList.toggle('on', i === n);
      b.classList.toggle('dn', i < 3 && (i < n || (i === 2 && !!sol && n !== 2)));
    });
    if (n === 1) renderNet();
    if (n === 2) {
      if (!cube) cube = new Cube3D($('cv'));
      cube.resize(); cube.setColors(cols.map(vivid)); updSol();
    }
    if (n === 3) renderStats();
    if (n === 4) initSandbox();
    buzz();
  }

  function setupGrid() {
    const g = $('gridPrev');
    for (let i = 0; i < 9; i++) g.insertAdjacentHTML('beforeend', `<i><b id="d${i}"></b></i>`);
  }
  function edgeHTML(f) { return `<span style="background:${css(got.has(f) ? cols[f] : DEF[f])}"></span>${FN[f]} · ${FVN[f]}`; }
  function scanUI() {
    const f = SCAN[step];
    $('faceTabs').innerHTML = SCAN.map((x, i) => `<div data-i="${i}" class="${i === step ? 'act' : ''} ${got.has(x) ? 'done' : ''}">${FN[x]}<small>${FVN[x]}</small></div>`).join('');
    const nb = NB[f];
    ['eT','eB','eL','eR'].forEach((id, i) => { $(id).innerHTML = edgeHTML(nb[i]); });
    $('bSnap').textContent = `Chụp mặt ${FN[f]} (${FVN[f]}) — tâm ${got.has(f) ? '✓ đã quét' : ''}`.trim();
    $('status').textContent = got.size === 6 ? 'Đủ 6 mặt! Bấm tab 2 để kiểm tra, hoặc chụp lại mặt bất kỳ.' : `Đã quét ${got.size}/6 mặt. Giữ mặt Vàng (U) trên cùng, Trắng (D) dưới đáy.`;
  }
  async function startCam() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      $('video').srcObject = stream;
      track = stream.getVideoTracks()[0];
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      $('bTorch').disabled = !caps.torch; $('bSnap').disabled = false;
      $('bCam').textContent = 'Tắt Camera'; $('camMsg').style.display = 'none';
      requestAnimationFrame(sampleLive);
    } catch (e) { toast('Không mở được camera: ' + e.message); }
  }
  function stopCam() {
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = track = null; torchOn = false; $('video').srcObject = null;
    $('bCam').textContent = 'Bật Camera'; $('bSnap').disabled = true; $('bTorch').disabled = true; $('bTorch').classList.remove('on');
    $('camMsg').style.display = '';
  }
  async function toggleTorch() {
    if (!track) return;
    try { torchOn = !torchOn; await track.applyConstraints({ advanced: [{ torch: torchOn }] }); $('bTorch').classList.toggle('on', torchOn); }
    catch (e) { torchOn = false; toast('Máy không hỗ trợ bật đèn flash'); }
  }
  const cvs = document.createElement('canvas'); cvs.width = cvs.height = 300;
  const cx2 = cvs.getContext('2d', { willReadFrequently: true });
  function readGrid() {
    const v = $('video');
    if (!v.videoWidth) return null;
    const sz = Math.min(v.videoWidth, v.videoHeight);
    cx2.drawImage(v, (v.videoWidth - sz) / 2, (v.videoHeight - sz) / 2, sz, sz, 0, 0, 300, 300);
    const out = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const x = Math.round(51 + (c + 0.5) * 66), y = Math.round(51 + (r + 0.5) * 66);
      const d = cx2.getImageData(x - 7, y - 7, 15, 15).data;
      let R = 0, G = 0, B = 0; const n = d.length / 4;
      for (let k = 0; k < d.length; k += 4) { R += d[k]; G += d[k+1]; B += d[k+2]; }
      out.push([Math.round(R/n), Math.round(G/n), Math.round(B/n)]);
    }
    return out;
  }
  function sampleLive(now) {
    if (!stream || tab !== 0) return;
    if (now - lastSample > 100) {
      lastSample = now;
      const c = readGrid();
      if (c) for (let i = 0; i < 9; i++) $('d' + i).style.background = css(c[i]);
    }
    requestAnimationFrame(sampleLive);
  }
  function snap() {
    const c = readGrid();
    if (!c) return;
    buzz();
    const w = $('camWrap'); w.classList.remove('flash'); void w.offsetWidth; w.classList.add('flash');
    const f = SCAN[step];
    for (let i = 0; i < 9; i++) raw[f * 9 + i] = c[i];
    got.add(f);
    if (got.size === 6) {
      isCameraRun = true;
      calibrate(); scanUI();
      setTimeout(() => go(1), 450);
      return;
    }
    for (let k = 1; k <= 6; k++) { const s = (step + k) % 6; if (!got.has(SCAN[s])) { step = s; break; } }
    scanUI();
  }

  function calibrate() {
    if (got.size < 6) return;
    for (let f = 0; f < 6; f++) cols[f] = raw[f * 9 + 4].slice();
    const cl = cols.map(lab), pairs = [], near = [];
    for (let i = 0; i < 54; i++) {
      if (i % 9 === 4) { state[i] = (i / 9) | 0; warn[i] = 0; continue; }
      const L = lab(raw[i]), d = cl.map(c => Math.hypot(L[0]-c[0], L[1]-c[1], L[2]-c[2]));
      near[i] = { d, o: [0,1,2,3,4,5].sort((a, b) => d[a] - d[b]) };
      for (let f = 0; f < 6; f++) pairs.push([d[f], i, f]);
    }
    pairs.sort((a, b) => a[0] - b[0]);
    const cnt = [1,1,1,1,1,1], done = new Uint8Array(54);
    for (const [, i, f] of pairs) {
      if (done[i] || cnt[f] >= 9) continue;
      state[i] = f; cnt[f]++; done[i] = 1;
    }
    for (let i = 0; i < 54; i++) {
      if (i % 9 === 4) continue;
      const n = near[i];
      warn[i] = (n.d[n.o[1]] < n.d[n.o[0]] * 1.45 + 4 || state[i] !== n.o[0]) ? 1 : 0;
    }
  }

  const POS = { 0:[4,1], 4:[1,4], 2:[4,4], 5:[7,4], 3:[10,4], 1:[4,7] };
  function renderNet() {
    let h = '';
    for (const f of [0,4,2,5,3,1]) {
      const [c, r] = POS[f];
      h += `<div class="face" style="grid-column:${c}/span 3;grid-row:${r}/span 3">`;
      for (let i = 0; i < 9; i++) {
        const k = f * 9 + i;
        h += `<div class="sk${warn[k] ? ' w' : ''}" data-i="${k}" style="background:${css(cols[state[k]])}"></div>`;
      }
      h += `<u>${FN[f]}</u></div>`;
    }
    $('net').innerHTML = h;
    const cnt = [0,0,0,0,0,0];
    for (let i = 0; i < 54; i++) cnt[state[i]]++;
    $('pal').innerHTML = cols.map((c, i) => `<div data-c="${i}" class="${i === sel ? 'sel' : ''} ${cnt[i] !== 9 ? 'bad' : ''}" style="background:${css(c)}">${cnt[i]}/9</div>`).join('');
    const ok = cnt.every(x => x === 9), nw = warn.reduce((a, b) => a + b, 0);
    const vt = $('vt');
    vt.style.color = ok ? 'var(--ok)' : 'var(--er)';
    vt.textContent = (ok ? 'Hợp lệ: mỗi màu đúng 9 ô ✓' : 'Sai số lượng màu — chạm bảng màu rồi chạm ô sai để tô lại.') + (nw ? `  ⚠ ${nw} ô dễ nhầm (viền vàng nhấp nháy)` : '');
    $('bSolve').disabled = !(solver.ready && ok);
  }
  function scramble() {
    let s = solvedCube(), last = -1; const seq = [];
    for (let i = 0; i < 25; i++) {
      let m; do { m = Math.floor(Math.random() * 18); } while (((m / 3) | 0) === last);
      last = (m / 3) | 0; seq.push(MOVE_NAMES[m]); s = applyMove(s, m);
    }
    isCameraRun = false;
    state = s; warn.fill(0); cols = DEF.map(c => c.slice()); sol = null;
    renderNet(); $('scr').textContent = 'Scramble: ' + seq.join(' ');
    buzz();
  }

  function askPhysicalFix(msg) {
    return new Promise(resolve => {
      $('fixMsg').textContent = msg;
      $('fixModal').classList.add('on');
      $('bFixCancel').onclick = () => { $('fixModal').classList.remove('on'); resolve(false); };
      $('bFixProceed').onclick = () => { $('fixModal').classList.remove('on'); resolve(true); };
    });
  }

  async function doSolve(allowPhysicalFix = false) {
    buzz(); sol = null;
    $('busyTitle').textContent = 'Đang giải Rubik (CFOP)...';
    $('busySub').textContent = 'Đang kiểm tra cấu trúc khối...';
    $('busyTime').textContent = '0.0s';
    $('busyFill').style.width = '5%';
    $('busyDetail').textContent = 'Đang chuẩn bị...';
    $('busySteps').innerHTML = STAGE_NAMES.map((n, i) => `<div class="bstep" id="bs_${i}"><span>${n}</span><span>○ chờ</span></div>`).join('');
    $('busy').classList.add('on');

    const cancelBtn = $('bCancelSolve');
    cancelBtn.disabled = false;
    cancelBtn.onclick = () => { cancelBtn.disabled = true; $('busyDetail').textContent = 'Đang dừng...'; solver.abort(); };

    const runStages = Array(7).fill(null);
    const t0 = performance.now();
    const timer = setInterval(() => {
      $('busyTime').textContent = ((performance.now() - t0) / 1000).toFixed(1) + 's';
    }, 100);

    try {
      const res = await solver.solveFullCFOP(state, ev => {
        if (ev.pct !== undefined) $('busyFill').style.width = ev.pct + '%';
        const row = $('bs_' + ev.stage);
        if (ev.status === 'run') {
          $('busySub').textContent = STAGE_NAMES[ev.stage];
          $('busyDetail').textContent = ev.detail || '';
          if (row) { row.className = 'bstep run'; row.lastChild.textContent = '⟳ đang giải'; }
        } else if (ev.status === 'done') {
          runStages[ev.stage] = { moves: ev.moves, ms: ev.ms };
          if (row) { row.className = 'bstep done'; row.lastChild.textContent = `✓ ${ev.moves} bước · ${fmtMs(ev.ms)}`; }
        }
      }, { allowPhysicalFix });

      const totalMs = performance.now() - t0;
      const groups = [{ n: 'Cross', c: PH_COL.Cross, m: res.Cross, st: 0 }]
        .concat(res.F2L.map((x, idx) => ({ n: 'F2L-' + x.slot, c: PH_COL.F2L, m: x.moves, st: 1 + idx })))
        .concat([{ n: 'OLL', c: PH_COL.OLL, m: res.OLL, st: 5 }, { n: 'PLL', c: PH_COL.PLL, m: res.PLL, st: 6 }]);

      const steps = [], phases = [], states = [state.slice()];
      const phaseCounts = [0, 0, 0, 0, 0, 0, 0];
      for (const g of groups) {
        const sIdx = steps.length;
        const origIdx = g.m.map(nm => MOVE_NAMES.indexOf(nm));
        const compIdx = compressSliceMoves(origIdx, states[states.length - 1]);
        for (const m of compIdx) {
          steps.push({ type: 'move', m, label: EXT_MOVE_NAMES[m], col: g.c });
          states.push(Cube3D.applyAnyMove(states[states.length - 1], m));
        }
        phaseCounts[g.st] = compIdx.length;
        if (runStages[g.st]) runStages[g.st].moves = compIdx.length;
        phases.push({ name: g.n, col: g.c, s: sIdx, e: steps.length });
      }
      if (res.physicalFixes && res.physicalFixes.length > 0) {
        const sIdx = steps.length;
        for (const fx of res.physicalFixes) {
          steps.push({ type: 'fix', label: fx.label, sym: fx.sym, desc: fx.desc, col: PH_COL.FIX, afterState: fx.afterState });
          states.push(fx.afterState.slice());
        }
        phases.push({ name: 'Sửa tay', col: PH_COL.FIX, s: sIdx, e: steps.length });
      }

      const cLen = phaseCounts[0];
      const fLen = phaseCounts[1] + phaseCounts[2] + phaseCounts[3] + phaseCounts[4];
      const oLen = phaseCounts[5];
      const pLen = phaseCounts[6];
      const physCnt = res.physicalFixes ? res.physicalFixes.length : 0;
      const legalMoves = steps.length - physCnt;

      lastRunStat = {
        stages: runStages,
        crossMoves: cLen, f2lMoves: fLen, ollMoves: oLen, pllMoves: pLen,
        totalMoves: legalMoves, physFixes: res.physicalFixes || [],
        totalMs, source: isCameraRun ? 'Camera thật' : 'Scramble mẫu'
      };

      const all = loadAllStats();
      all.solves++;
      if (isCameraRun) all.camSolves++; else all.scrSolves++;
      if (physCnt > 0) all.physFixes++;
      if (all.bestMoves === null || legalMoves < all.bestMoves) all.bestMoves = legalMoves;
      if (all.bestMs === null || totalMs < all.bestMs) all.bestMs = totalMs;
      all.sumMoves += legalMoves; all.sumMs += totalMs;
      all.sumCross += cLen; all.sumF2L += fLen; all.sumOLL += oLen; all.sumPLL += pLen;
      for (let i = 0; i < 7; i++) if (runStages[i]) all.stageMs[i] += runStages[i].ms;
      saveAllStats(all);

      sol = { start: state.slice(), steps, states, phases, counts: { cLen, fLen, oLen, pLen, physCnt }, dt: (totalMs / 1000).toFixed(2) };
      p = 0; playing = false; token++;
      renderSol();
      renderStats();
      go(2);
      if (cube) cube.setState(states[0]);
      updSol();
    } catch (e) {
      clearInterval(timer);
      $('busy').classList.remove('on');
      if (e.code === 'FIXABLE_PHYSICAL') {
        const proceed = await askPhysicalFix(e.message);
        if (proceed) doSolve(true);
        return;
      }
      toast(e.message === 'CANCELLED' ? 'Đã hủy quá trình giải.' : e.message);
      return;
    }
    clearInterval(timer);
    $('busy').classList.remove('on');
  }

  function renderStats() {
    if (!lastRunStat) {
      $('statRunTag').textContent = 'Chưa giải';
      $('statRunBody').innerHTML = `<div class="empty" style="padding:18px 8px">Hãy giải một khối Rubik để xem chi tiết từng pha.</div>`;
    } else {
      const r = lastRunStat, tot = Math.max(1, r.totalMoves);
      $('statRunTag').textContent = r.source;
      const bar = `
        <div class="sbar" title="Tỷ lệ số bước: Cross / F2L / OLL / PLL">
          <i style="width:${r.crossMoves/tot*100}%;background:${PH_COL.Cross}"></i>
          <i style="width:${r.f2lMoves/tot*100}%;background:${PH_COL.F2L}"></i>
          <i style="width:${r.ollMoves/tot*100}%;background:${PH_COL.OLL}"></i>
          <i style="width:${r.pllMoves/tot*100}%;background:${PH_COL.PLL}"></i>
        </div>`;
      const kpis = `
        <div class="stat-kpis">
          <div class="kpi"><small>Tổng số bước</small><b class="ac">${r.totalMoves} bước${r.physFixes.length ? ` (+${r.physFixes.length} sửa tay)` : ''}</b></div>
          <div class="kpi"><small>Thời gian tính</small><b class="ok">${fmtMs(r.totalMs)}</b></div>
        </div>`;
      let rows = '<div class="busy-steps">';
      for (let i = 0; i < 7; i++) {
        const st = r.stages[i];
        const info = st ? `✓ ${st.moves} bước · ${fmtMs(st.ms)}` : '—';
        rows += `<div class="bstep done"><span>${STAGE_NAMES[i]}</span><span>${info}</span></div>`;
      }
      if (r.physFixes.length > 0) {
        rows += `<div class="bstep" style="border-color:${PH_COL.FIX};color:${PH_COL.FIX}"><span>8. Sửa vật lý cuối bài</span><span>${r.physFixes.map(x => x.label).join(', ')}</span></div>`;
      }
      rows += '</div>';
      $('statRunBody').innerHTML = kpis + bar + rows + `<div class="stat-note">Cross: ${r.crossMoves} · F2L: ${r.f2lMoves} · OLL: ${r.ollMoves} · PLL: ${r.pllMoves}</div>`;
    }

    const all = loadAllStats();
    if (all.solves === 0) {
      $('statAllBody').innerHTML = `<div class="empty" style="padding:16px 8px">Chưa có dữ liệu tích lũy.</div>`;
    } else {
      const n = all.solves;
      const avgM = (all.sumMoves / n).toFixed(1), avgMs = all.sumMs / n;
      const avgC = (all.sumCross / n).toFixed(1), avgF = (all.sumF2L / n).toFixed(1);
      const avgO = (all.sumOLL / n).toFixed(1), avgP = (all.sumPLL / n).toFixed(1);
      const totAvg = Math.max(1, all.sumMoves);
      $('statAllBody').innerHTML = `
        <div class="stat-kpis">
          <div class="kpi"><small>Tổng số ván đã giải</small><b>${n} ván</b></div>
          <div class="kpi"><small>Kỷ lục ít bước nhất (PB)</small><b class="wn">${all.bestMoves} bước</b></div>
          <div class="kpi"><small>Số bước trung bình</small><b class="ac">${avgM} bước</b></div>
          <div class="kpi"><small>Thời gian TB / Nhanh nhất</small><b class="ok">${fmtMs(avgMs)} / ${fmtMs(all.bestMs)}</b></div>
        </div>
        <div class="sbar">
          <i style="width:${all.sumCross/totAvg*100}%;background:${PH_COL.Cross}"></i>
          <i style="width:${all.sumF2L/totAvg*100}%;background:${PH_COL.F2L}"></i>
          <i style="width:${all.sumOLL/totAvg*100}%;background:${PH_COL.OLL}"></i>
          <i style="width:${all.sumPLL/totAvg*100}%;background:${PH_COL.PLL}"></i>
        </div>
        <div class="busy-steps">
          <div class="bstep"><span>Trung bình Cross</span><span>${avgC} bước · ${fmtMs(all.stageMs[0]/n)}</span></div>
          <div class="bstep"><span>Trung bình F2L (4 cặp)</span><span>${avgF} bước · ${fmtMs((all.stageMs[1]+all.stageMs[2]+all.stageMs[3]+all.stageMs[4])/n)}</span></div>
          <div class="bstep"><span>Trung bình OLL</span><span>${avgO} bước · ${fmtMs(all.stageMs[5]/n)}</span></div>
          <div class="bstep"><span>Trung bình PLL</span><span>${avgP} bước · ${fmtMs(all.stageMs[6]/n)}</span></div>
          <div class="bstep"><span>Nguồn quét</span><span>${all.camSolves} Camera · ${all.scrSolves} Scramble</span></div>
          <div class="bstep"><span>Số lần xử lý vặn góc/cạnh</span><span>${all.physFixes} lần</span></div>
        </div>
      `;
    }
  }

  const SYM = ['↻', '↻²', '↺'], DES = ['chiều kim đồng hồ', 'xoay 180°', 'ngược chiều kim đồng hồ'];
  function renderSol() {
    $('solEmpty').style.display = 'none'; $('solBody').style.display = '';
    $('phases').innerHTML = sol.phases.map((ph, i) => `<div data-i="${i}" style="--c:${ph.col}" class="${ph.e === ph.s ? 'skip' : ''}">${ph.name}<small>${ph.e - ph.s ? ph.e - ph.s + ' bước' : 'Bỏ qua'}</small></div>`).join('');
    $('chips').innerHTML = sol.steps.map((st, i) => `<span data-i="${i}" style="--c:${st.col}">${st.label}</span>`).join('');
    const c = sol.counts;
    const fixNote = c.physCnt ? ` + ${c.physCnt} sửa tay` : '';
    $('info').innerHTML = `<span>C:${c.cLen} · F:${c.fLen} · O:${c.oLen} · P:${c.pLen}${fixNote} → <b>${sol.steps.length} bước</b></span><span>${sol.dt}s (offline)</span>`;
  }

  function updSol() {
    if (!sol) return;
    const N = sol.steps.length;
    document.querySelectorAll('#chips span').forEach((c, i) => { c.classList.toggle('past', i < p); c.classList.toggle('cur', i === p); });
    const cur = document.querySelector('#chips span.cur');
    if (cur) { const ch = $('chips'); ch.scrollTo({ left: cur.offsetLeft - ch.clientWidth / 2 + cur.offsetWidth / 2, behavior: 'smooth' }); }
    document.querySelectorAll('#phases div').forEach((d, i) => { const ph = sol.phases[i]; d.classList.toggle('act', p >= ph.s && p < ph.e || (p === N && i === sol.phases.length - 1)); });
    if (p < N) {
      const st = sol.steps[p];
      if (st.type === 'move') {
        const t = st.m % 3;
        $('ar').textContent = SYM[t];
        $('mv').textContent = st.label;
        if (st.m < 18) {
          const f = (st.m / 3) | 0;
          $('tx').textContent = `Mặt ${FVN[f]} (${FN[f]}) ${DES[t]}`;
        } else if (st.m < 21) {
          $('tx').textContent = `Lát giữa (theo chiều L) ${DES[t]}`;
        } else {
          $('tx').textContent = `2 lớp Phải (r) ${DES[t]}`;
        }
      } else {
        $('mv').textContent = st.label; $('ar').textContent = st.sym;
        $('tx').textContent = st.desc;
      }
    } else { $('mv').textContent = '✓'; $('ar').textContent = ''; $('tx').textContent = 'Đã giải xong khối Rubik!'; }
    $('pos').textContent = `Bước ${p}/${N}`;
    if (cube && !playing && cube.anim === null) {
      const st = p < N ? sol.steps[p] : null;
      if (!st) cube.setHint(null);
      else if (st.type === 'fix') cube.setHint(0);
      else if (st.m < 18) cube.setHint((st.m / 3) | 0);
      else if (st.m < 21) cube.setHint('M');
      else cube.setHint('r');
    }
  }
  function updPlay() { const b = $('bPlay'); if (b) b.innerHTML = playing ? '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>'; }
  const dur = () => Math.max(110, 520 / speed);
  function jump(k) {
    token++; playing = false; updPlay();
    if (cube) cube.setState(sol.states[k]);
    p = k; updSol();
  }
  async function fwd() {
    if (p >= sol.steps.length) return false;
    const k = p, st = sol.steps[k];
    cube.setHint(null);
    if (st.type === 'move') {
      const ok = await cube.animate(st.m, dur());
      if (!ok) return false;
    } else {
      const my = token;
      await new Promise(r => setTimeout(r, Math.max(350, dur())));
      if (my !== token) return false;
      cube.setState(sol.states[k + 1]);
    }
    p = k + 1; updSol(); return true;
  }
  async function back() {
    if (p <= 0) return;
    const k = p - 1, st = sol.steps[k];
    if (st.type === 'move') {
      const m = st.m, invM = ((m / 3) | 0) * 3 + (m % 3 === 0 ? 2 : m % 3 === 1 ? 1 : 0);
      cube.setState(sol.states[p]); cube.setHint(null);
      const ok = await cube.animate(invM, dur());
      if (ok) { p = k; updSol(); }
    } else {
      cube.setState(sol.states[k]); p = k; updSol();
    }
  }
  async function play() {
    if (playing) { token++; playing = false; updPlay(); return; }
    if (p >= sol.steps.length) jump(0);
    playing = true; updPlay(); const my = ++token;
    while (playing && my === token && p < sol.steps.length) { if (!(await fwd())) break; }
    if (my === token) { playing = false; updPlay(); updSol(); }
  }
  async function manual(fn) {
    token++; playing = false; updPlay();
    cube.setState(sol.states[p]); await fn();
  }

  // ---- Chơi tự do: vuốt lên ô để xoay lớp ----
  let sb = null, sbHist = [];
  const inv = m => ((m / 3) | 0) * 3 + (m % 3 === 0 ? 2 : m % 3 === 1 ? 1 : 0);
  function sbInfo() { $('sbInfo').textContent = sbHist.length ? `${sbHist.length} lượt xoay` : 'Vuốt lên một ô để xoay lớp · kéo vào vùng trống để xoay góc nhìn'; }
  function initSandbox() {
    if (!sb) {
      sb = new Cube3D($('cv2')); sb.turnMode = true;
      sb.onTurn = m => { sbHist.push(m); sb.animate(m, 170); buzz(); sbInfo(); };
    }
    sb.resize(); sbInfo();
  }
  function sbSet(s) { sbHist = []; sb.setState(s); sbInfo(); }
  function sbScramble() {
    let s = solvedCube(), last = -1;
    for (let i = 0; i < 20; i++) { let m; do { m = Math.floor(Math.random() * 18); } while (((m / 3) | 0) === last); last = (m / 3) | 0; s = applyMove(s, m); }
    sbSet(s);
  }
  function sbUndo() { if (!sb.anim && sbHist.length) { sb.animate(inv(sbHist.pop()), 170); sbInfo(); } }
  function sbToSolver() { state = sb.state.slice(); warn.fill(0); cols = DEF.map(c => c.slice()); sol = null; isCameraRun = false; go(1); }

  let tt = 0;
  function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 5000); }

  function bind() {
    setupGrid();
    document.querySelectorAll('nav button').forEach((b, i) => b.addEventListener('click', () => go(i)));
    $('faceTabs').addEventListener('click', e => { const d = e.target.closest('[data-i]'); if (d) { step = +d.dataset.i; scanUI(); buzz(); } });
    $('bCam').addEventListener('click', () => { buzz(); stream ? stopCam() : startCam(); });
    $('bTorch').addEventListener('click', () => { buzz(); toggleTorch(); });
    $('bSnap').addEventListener('click', snap);
    $('net').addEventListener('click', e => {
      const d = e.target.closest('[data-i]'); if (!d) return;
      const i = +d.dataset.i; if (i % 9 === 4) return;
      state[i] = sel; warn[i] = 0; sol = null; buzz(); renderNet();
    });
    $('pal').addEventListener('click', e => { const d = e.target.closest('[data-c]'); if (d) { sel = +d.dataset.c; buzz(); renderNet(); } });
    $('bScr').addEventListener('click', scramble);
    $('bSolve').addEventListener('click', () => doSolve(false));
    $('bResetStats').addEventListener('click', () => {
      if (confirm('Xóa toàn bộ lịch sử thống kê All-Time trên thiết bị này?')) {
        localStorage.removeItem(STAT_KEY);
        renderStats();
        buzz();
      }
    });
    $('phases').addEventListener('click', e => { const d = e.target.closest('[data-i]'); if (d) { buzz(); jump(sol.phases[+d.dataset.i].s); } });
    $('chips').addEventListener('click', e => { const d = e.target.closest('[data-i]'); if (d) { buzz(); jump(+d.dataset.i); } });
    $('bHome').addEventListener('click', () => { buzz(); jump(0); });
    $('bPrev').addEventListener('click', () => { buzz(); manual(back); });
    $('bPlay').addEventListener('click', () => { buzz(); play(); });
    $('bNext').addEventListener('click', () => { buzz(); manual(fwd); });
    $('spd').addEventListener('input', e => { speed = +e.target.value; $('spdv').textContent = speed.toFixed(1) + 'x'; });
    $('bSbUndo').addEventListener('click', () => { buzz(); sbUndo(); });
    $('bSbScr').addEventListener('click', () => { buzz(); sbScramble(); });
    $('bSbReset').addEventListener('click', () => { buzz(); sbSet(solvedCube()); });
    $('bSbSolve').addEventListener('click', () => { buzz(); sbToSolver(); });
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  (async () => {
    bind(); updPlay(); scanUI(); renderNet(); renderStats();
    try {
      await solver.init(m => { $('badge').textContent = m.replace('não AI', 'mô hình'); });
      $('badge').textContent = 'Sẵn sàng · offline'; $('badge').className = 'badge ok';
    } catch (e) {
      $('badge').textContent = 'Lỗi nạp mô hình'; $('badge').className = 'badge err';
      toast('Không nạp được model ONNX: ' + e.message);
    }
    renderNet();
  })();
})();
