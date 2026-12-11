// Bộ giải Rubik 3x3 CFOP chạy 100% Offline trên trình duyệt bằng ONNX Runtime Web
const ORT_BASE = new URL('./ort/', window.location.href).href;
ort.env.wasm.wasmPaths = {
  mjs: ORT_BASE + 'ort-wasm-simd-threaded.mjs',
  wasm: ORT_BASE + 'ort-wasm-simd-threaded.wasm'
};
ort.env.wasm.numThreads = 1;
ort.env.wasm.simd = true;

const FACE_ROT_CW = [6, 3, 0, 7, 4, 1, 8, 5, 2];
function makePerm(faceIdx, ringCycles) {
  const perm = Array.from({ length: 54 }, (_, i) => i);
  const base = faceIdx * 9;
  for (let i = 0; i < 9; i++) perm[base + i] = base + FACE_ROT_CW[i];
  for (const [dst, src] of ringCycles) {
    for (let k = 0; k < dst.length; k++) perm[dst[k]] = src[k];
  }
  return perm;
}
function idx(f, cells) { return cells.map(c => f * 9 + c); }
function compose(p1, p2) { return p2.map(i => p1[i]); }

const BASE_MOVES = {
  U: makePerm(0, [[idx(4,[0,1,2]), idx(2,[0,1,2])], [idx(3,[0,1,2]), idx(4,[0,1,2])], [idx(5,[0,1,2]), idx(3,[0,1,2])], [idx(2,[0,1,2]), idx(5,[0,1,2])]]),
  D: makePerm(1, [[idx(5,[6,7,8]), idx(2,[6,7,8])], [idx(3,[6,7,8]), idx(5,[6,7,8])], [idx(4,[6,7,8]), idx(3,[6,7,8])], [idx(2,[6,7,8]), idx(4,[6,7,8])]]),
  F: makePerm(2, [[idx(5,[0,3,6]), idx(0,[6,7,8])], [idx(1,[2,1,0]), idx(5,[0,3,6])], [idx(4,[8,5,2]), idx(1,[2,1,0])], [idx(0,[6,7,8]), idx(4,[8,5,2])]]),
  B: makePerm(3, [[idx(4,[0,3,6]), idx(0,[2,1,0])], [idx(1,[6,7,8]), idx(4,[0,3,6])], [idx(5,[8,5,2]), idx(1,[6,7,8])], [idx(0,[2,1,0]), idx(5,[8,5,2])]]),
  L: makePerm(4, [[idx(2,[0,3,6]), idx(0,[0,3,6])], [idx(1,[0,3,6]), idx(2,[0,3,6])], [idx(3,[8,5,2]), idx(1,[0,3,6])], [idx(0,[0,3,6]), idx(3,[8,5,2])]]),
  R: makePerm(5, [[idx(3,[0,3,6]), idx(0,[8,5,2])], [idx(1,[8,5,2]), idx(3,[0,3,6])], [idx(2,[8,5,2]), idx(1,[8,5,2])], [idx(0,[8,5,2]), idx(2,[8,5,2])]]),
};

const MOVE_NAMES = [];
const MOVE_PERMS = [];
for (const name of ["U", "D", "F", "B", "L", "R"]) {
  const p = BASE_MOVES[name];
  const p2 = compose(p, p);
  const p3 = compose(p2, p);
  MOVE_NAMES.push(name, name + "2", name + "'");
  MOVE_PERMS.push(p, p2, p3);
}

const EDGE_PAIRS = [
  [7, 19], [5, 46], [1, 28], [3, 37],
  [10, 25], [14, 52], [16, 34], [12, 43],
  [23, 48], [21, 41], [30, 50], [32, 39],
];
const CORNER_TRIPLETS = [
  [6, 18, 38], [8, 20, 45], [0, 29, 36], [2, 27, 47],
  [9, 24, 44], [11, 26, 51], [15, 35, 42], [17, 33, 53],
];
const F2L_SLOTS = [
  { name: "FL", cIdx: [9, 24, 44],  cCol: [1, 2, 4], eIdx: [21, 41], eCol: [2, 4] },
  { name: "FR", cIdx: [11, 26, 51], cCol: [1, 2, 5], eIdx: [23, 48], eCol: [2, 5] },
  { name: "BL", cIdx: [15, 35, 42], cCol: [1, 3, 4], eIdx: [32, 39], eCol: [3, 4] },
  { name: "BR", cIdx: [17, 33, 53], cCol: [1, 3, 5], eIdx: [30, 50], eCol: [3, 5] },
];
const OLL_MASK_IDX = [0,1,2,3,5,6,7,8, 18,19,20, 45,46,47, 27,28,29, 36,37,38];
const PLL_SIDE_IDX = [18,19,20, 45,46,47, 27,28,29, 36,37,38];

function solvedCube() {
  const s = new Uint8Array(54);
  for (let f = 0; f < 6; f++) for (let i = 0; i < 9; i++) s[f * 9 + i] = f;
  return s;
}
function applyMove(state, moveIdx) {
  const perm = MOVE_PERMS[moveIdx];
  const next = new Uint8Array(54);
  for (let i = 0; i < 54; i++) next[i] = state[perm[i]];
  return next;
}
function applySequence(state, moveIndices) {
  let s = state.slice();
  for (const m of moveIndices) s = applyMove(s, m);
  return s;
}
function isSolved(s) {
  for (let i = 0; i < 54; i++) if (s[i] !== ((i / 9) | 0)) return false;
  return true;
}
function isCrossSolved(s) {
  return s[10]===1 && s[25]===2 && s[14]===1 && s[52]===5 &&
         s[16]===1 && s[34]===3 && s[12]===1 && s[43]===4;
}
function isF2LStageSolved(s, stageK) {
  if (!isCrossSolved(s)) return false;
  for (let j = 0; j <= stageK; j++) {
    const slot = F2L_SLOTS[j];
    for (let k = 0; k < 3; k++) if (s[slot.cIdx[k]] !== slot.cCol[k]) return false;
    for (let k = 0; k < 2; k++) if (s[slot.eIdx[k]] !== slot.eCol[k]) return false;
  }
  return true;
}
function stateKey(s) {
  return String.fromCharCode(
    s[0],s[1],s[2],s[3],s[4],s[5],s[6],s[7],s[8],
    s[9],s[10],s[11],s[12],s[13],s[14],s[15],s[16],s[17],
    s[18],s[19],s[20],s[21],s[22],s[23],s[24],s[25],s[26],
    s[27],s[28],s[29],s[30],s[31],s[32],s[33],s[34],s[35],
    s[36],s[37],s[38],s[39],s[40],s[41],s[42],s[43],s[44],
    s[45],s[46],s[47],s[48],s[49],s[50],s[51],s[52],s[53]
  );
}

function encodeCrossBatch(states) {
  const bsz = states.length;
  const out = new Float32Array(bsz * 168);
  for (let b = 0; b < bsz; b++) {
    const s = states[b], off = b * 168;
    for (let e = 0; e < 12; e++) {
      const cA = s[EDGE_PAIRS[e][0]], cB = s[EDGE_PAIRS[e][1]];
      const active = (cA === 1 || cB === 1);
      out[off + (e * 2) * 7 + (active ? cA : 6)] = 1.0;
      out[off + (e * 2 + 1) * 7 + (active ? cB : 6)] = 1.0;
    }
  }
  return out;
}

function encodeF2LBatch(states, stageK) {
  const bsz = states.length;
  const out = new Float32Array(bsz * 336);
  for (let b = 0; b < bsz; b++) {
    const s = states[b], off = b * 336;
    for (let e = 0; e < 12; e++) {
      const cA = s[EDGE_PAIRS[e][0]], cB = s[EDGE_PAIRS[e][1]];
      let active = (cA === 1 || cB === 1);
      if (!active) {
        for (let j = 0; j <= stageK; j++) {
          const [e0, e1] = F2L_SLOTS[j].eCol;
          if ((cA === e0 && cB === e1) || (cA === e1 && cB === e0)) { active = true; break; }
        }
      }
      out[off + (e * 2) * 7 + (active ? cA : 6)] = 1.0;
      out[off + (e * 2 + 1) * 7 + (active ? cB : 6)] = 1.0;
    }
    for (let c = 0; c < 8; c++) {
      const c0 = s[CORNER_TRIPLETS[c][0]], c1 = s[CORNER_TRIPLETS[c][1]], c2 = s[CORNER_TRIPLETS[c][2]];
      let active = false;
      for (let j = 0; j <= stageK; j++) {
        const [t0, t1, t2] = F2L_SLOTS[j].cCol;
        if ((c0===t0||c1===t0||c2===t0) && (c0===t1||c1===t1||c2===t1) && (c0===t2||c1===t2||c2===t2)) {
          active = true; break;
        }
      }
      out[off + (24 + c * 3) * 7 + (active ? c0 : 6)] = 1.0;
      out[off + (24 + c * 3 + 1) * 7 + (active ? c1 : 6)] = 1.0;
      out[off + (24 + c * 3 + 2) * 7 + (active ? c2 : 6)] = 1.0;
    }
  }
  return out;
}

function encodeOLL(s) {
  const out = new Float32Array(20);
  for (let i = 0; i < 20; i++) out[i] = (s[OLL_MASK_IDX[i]] === 0) ? 1.0 : 0.0;
  return out;
}
function encodePLL(s) {
  const out = new Float32Array(48);
  for (let i = 0; i < 12; i++) out[i * 4 + (s[PLL_SIDE_IDX[i]] - 2)] = 1.0;
  return out;
}

class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(item) {
    this.a.push(item);
    let i = this.a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.a[p].f <= this.a[i].f) break;
      [this.a[p], this.a[i]] = [this.a[i], this.a[p]];
      i = p;
    }
  }
  pop() {
    const top = this.a[0];
    const last = this.a.pop();
    if (this.a.length > 0) {
      this.a[0] = last;
      let i = 0, n = this.a.length;
      while (true) {
        let l = 2 * i + 1, r = 2 * i + 2, best = i;
        if (l < n && this.a[l].f < this.a[best].f) best = l;
        if (r < n && this.a[r].f < this.a[best].f) best = r;
        if (best === i) break;
        [this.a[i], this.a[best]] = [this.a[best], this.a[i]];
        i = best;
      }
    }
    return top;
  }
}

class RubikCFOPSolver {
  constructor() {
    this.sessions = {};
    this.ready = false;
    this.aborted = false;
  }

  abort() { this.aborted = true; }

  async init(onProgress) {
    const names = ["cross", "f2l_0", "f2l_1", "f2l_2", "f2l_3", "oll", "pll"];
    for (let i = 0; i < names.length; i++) {
      if (onProgress) onProgress(`Đang nạp não AI ${names[i]} (${i+1}/7)...`);
      this.sessions[names[i]] = await ort.InferenceSession.create(`./models/${names[i]}.onnx`, {
        executionProviders: ['wasm']
      });
    }
    this.ready = true;
  }

  async solveCross(startState, beamWidth = 48, maxSteps = 10) {
    if (isCrossSolved(startState)) return [];
    let beam = [{ s: startState, path: [] }];
    for (let step = 0; step < maxSteps; step++) {
      if (this.aborted) throw new Error('CANCELLED');
      const cands = [], candStates = [];
      for (const node of beam) {
        const lastFace = node.path.length ? ((node.path[node.path.length - 1] / 3) | 0) : -1;
        for (let m = 0; m < 18; m++) {
          const f = (m / 3) | 0;
          if (f === lastFace) continue;
          if (lastFace >= 0 && (lastFace & 1) === 1 && f === lastFace - 1) continue;
          const ns = applyMove(node.s, m);
          const newPath = node.path.concat(m);
          if (isCrossSolved(ns)) return newPath;
          cands.push({ s: ns, path: newPath });
          candStates.push(ns);
        }
      }
      const encoded = encodeCrossBatch(candStates);
      const res = await this.sessions.cross.run({ input: new ort.Tensor('float32', encoded, [candStates.length, 168]) });
      const scores = res.output.data;
      const order = Array.from({ length: cands.length }, (_, i) => i).sort((a, b) => scores[a] - scores[b]);
      beam = order.slice(0, beamWidth).map(i => cands[i]);
    }
    return null;
  }

  async solveF2LPair(startState, stageK, maxIters = 150, popBatch = 8, weight = 0.15, maxMs = 12000, onIter = null) {
    if (isF2LStageSolved(startState, stageK)) return [];
    const sess = this.sessions[`f2l_${stageK}`];
    const visited = new Set([stateKey(startState)]);
    const h0Res = await sess.run({ input: new ort.Tensor('float32', encodeF2LBatch([startState], stageK), [1, 336]) });
    const pq = new MinHeap();
    pq.push({ f: h0Res.output.data[0], g: 0, s: startState, path: [] });
    const deadline = performance.now() + maxMs;

    for (let it = 0; it < maxIters; it++) {
      if (this.aborted) throw new Error('CANCELLED');
      if (pq.size === 0) break;
      if ((it & 7) === 7 && performance.now() > deadline) break;

      if (onIter && (it % 5 === 0)) {
        onIter({ iter: it + 1, maxIters, visited: visited.size });
        await new Promise(r => setTimeout(r, 0)); // Nhường nhịp vẽ giao diện mượt
      }

      const batchNodes = [];
      const nPop = Math.min(popBatch, pq.size);
      for (let p = 0; p < nPop; p++) batchNodes.push(pq.pop());

      const candStates = [], candMeta = [];
      for (const node of batchNodes) {
        const lastFace = node.path.length ? ((node.path[node.path.length - 1] / 3) | 0) : -1;
        for (let m = 0; m < 18; m++) {
          const f = (m / 3) | 0;
          if (f === lastFace) continue;
          if (lastFace >= 0 && (lastFace & 1) === 1 && f === lastFace - 1) continue;
          const ns = applyMove(node.s, m);
          const newPath = node.path.concat(m);
          if (isF2LStageSolved(ns, stageK)) return newPath;
          const key = stateKey(ns);
          if (!visited.has(key)) {
            visited.add(key);
            candStates.push(ns);
            candMeta.push({ g: node.g + 1, s: ns, path: newPath });
          }
        }
      }
      if (candStates.length === 0) continue;
      const encoded = encodeF2LBatch(candStates, stageK);
      const res = await sess.run({ input: new ort.Tensor('float32', encoded, [candStates.length, 336]) });
      const hVals = res.output.data;
      for (let i = 0; i < candMeta.length; i++) {
        const meta = candMeta[i];
        pq.push({ f: weight * meta.g + hVals[i], g: meta.g, s: meta.s, path: meta.path });
      }
    }
    return null;
  }

  async predictLL(sess, vec, inDim, maxLen) {
    const res = await sess.run({ input: new ort.Tensor('float32', vec, [1, inDim]) });
    const logits = res.output.data;
    const moves = [];
    for (let t = 0; t < maxLen; t++) {
      let best = 0, bestVal = logits[t * 19];
      for (let c = 1; c < 19; c++) {
        const v = logits[t * 19 + c];
        if (v > bestVal) { bestVal = v; best = c; }
      }
      if (best === 18) break;
      moves.push(best);
    }
    return moves;
  }

  async solveFullCFOP(startState, onProgress) {
    this.aborted = false;
    let s = startState.slice();
    const out = { Cross: [], F2L: [], OLL: [], PLL: [] };
    const emit = (ev) => { if (onProgress) onProgress(ev); };
    const yieldUI = () => new Promise(r => setTimeout(r, 15));

    // 0. Cross
    emit({ stage: 0, status: 'run', pct: 5, detail: 'Đang tìm đường giải Cross...' });
    await yieldUI();
    let ts = performance.now();
    let crossIdx = await this.solveCross(s, 48, 10);
    if (!crossIdx) crossIdx = await this.solveCross(s, 100, 10);
    if (!crossIdx) throw new Error("Không giải được Cross (kiểm tra lại màu đã quét!).");
    s = applySequence(s, crossIdx);
    out.Cross = crossIdx.map(i => MOVE_NAMES[i]);
    emit({ stage: 0, status: 'done', pct: 15, moves: out.Cross.length, ms: performance.now() - ts });

    // 1..4. F2L
    const tiers = [
      { label: 'Lượt 1/3 (nhanh)', maxIters: 150, popBatch: 8,  weight: 0.15, maxMs: 12000 },
      { label: 'Lượt 2/3 (rộng)',  maxIters: 250, popBatch: 16, weight: 0.28, maxMs: 18000 },
      { label: 'Lượt 3/3 (sâu)',   maxIters: 500, popBatch: 32, weight: 0.35, maxMs: 25000 },
    ];
    for (let k = 0; k < 4; k++) {
      const stageId = k + 1;
      const basePct = 15 + k * 18;
      emit({ stage: stageId, status: 'run', pct: basePct + 2, detail: `Đang giải F2L-${F2L_SLOTS[k].name}...` });
      await yieldUI();
      ts = performance.now();
      let pm = null;
      for (let tIdx = 0; tIdx < tiers.length; tIdx++) {
        const cfg = tiers[tIdx];
        pm = await this.solveF2LPair(s, k, cfg.maxIters, cfg.popBatch, cfg.weight, cfg.maxMs, info => {
          const frac = Math.min(1, info.iter / cfg.maxIters);
          emit({
            stage: stageId, status: 'prog',
            pct: Math.round(basePct + 2 + frac * 14),
            detail: `${cfg.label} · vòng ${info.iter}/${cfg.maxIters} · đã duyệt ${info.visited.toLocaleString()} thế`
          });
        });
        if (pm) break;
      }
      if (!pm) throw new Error(`Không giải được F2L-${F2L_SLOTS[k].name}. Hãy kiểm tra xem có quét nhầm góc/cạnh nào không!`);
      s = applySequence(s, pm);
      const mNames = pm.map(i => MOVE_NAMES[i]);
      out.F2L.push({ slot: F2L_SLOTS[k].name, moves: mNames });
      emit({ stage: stageId, status: 'done', pct: basePct + 18, moves: mNames.length, ms: performance.now() - ts });
    }

    // 5. OLL
    emit({ stage: 5, status: 'run', pct: 90, detail: 'Đang nhận diện thế OLL...' });
    await yieldUI();
    ts = performance.now();
    const ollIdx = await this.predictLL(this.sessions.oll, encodeOLL(s), 20, 16);
    s = applySequence(s, ollIdx);
    out.OLL = ollIdx.map(i => MOVE_NAMES[i]);
    emit({ stage: 5, status: 'done', pct: 95, moves: out.OLL.length, ms: performance.now() - ts });

    // 6. PLL
    emit({ stage: 6, status: 'run', pct: 96, detail: 'Đang nhận diện thế PLL...' });
    await yieldUI();
    ts = performance.now();
    const pllIdx = await this.predictLL(this.sessions.pll, encodePLL(s), 48, 26);
    s = applySequence(s, pllIdx);
    out.PLL = pllIdx.map(i => MOVE_NAMES[i]);
    emit({ stage: 6, status: 'done', pct: 100, moves: out.PLL.length, ms: performance.now() - ts });

    if (!isSolved(s)) {
      throw new Error("Tầng cuối chưa khớp hoàn chỉnh — khả năng cao có 1 ô quét sai màu hoặc cục Rubik bị lật góc vật lý!");
    }
    return out;
  }
}
