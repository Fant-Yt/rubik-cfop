// Bộ giải Rubik 3x3 CFOP Offline (Cross + F2LSeqNet + OLL + PLL + Xử lý vặn góc/lật cạnh tới bước cuối)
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
const CORNER_CW = [
  [6, 18, 38], [8, 45, 20], [0, 36, 29], [2, 27, 47],
  [9, 44, 24], [11, 26, 51], [15, 35, 42], [17, 53, 33],
];
const CORNER_CW_NAMES = ["UFL", "UFR", "UBL", "UBR", "DFL", "DFR", "DBL", "DBR"];
const CORNER_CW_COLS  = [[0,2,4],[0,5,2],[0,4,3],[0,3,5],[1,4,2],[1,2,5],[1,3,4],[1,5,3]];
const EDGE_NAMES      = ["UF","UR","UB","UL","DF","DR","DB","DL","FR","FL","BR","BL"];
const EDGE_VALID_COLS = [[0,2],[0,5],[0,3],[0,4],[1,2],[1,5],[1,3],[1,4],[2,5],[2,4],[3,5],[3,4]];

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
function permParity(arr) {
  let inv = 0;
  for (let i = 0; i < arr.length; i++)
    for (let j = i + 1; j < arr.length; j++)
      if (arr[i] > arr[j]) inv++;
  return inv & 1;
}
function twistCornerCW(s, pos, steps) {
  const [p0, p1, p2] = CORNER_CW[pos];
  for (let k = 0; k < steps; k++) {
    const tmp = s[p2]; s[p2] = s[p1]; s[p1] = s[p0]; s[p0] = tmp;
  }
}
function flipEdge(s, pos) {
  const [a, b] = EDGE_PAIRS[pos];
  const tmp = s[a]; s[a] = s[b]; s[b] = tmp;
}

function inspectCubeState(s) {
  const cnt = [0,0,0,0,0,0];
  for (let i = 0; i < 54; i++) cnt[s[i]]++;
  if (!cnt.every(x => x === 9)) return { ok: false, fixable: false, reason: "Số lượng màu chưa đủ 9/9." };

  const ePerm = [], eSeen = new Set();
  let eoSum = 0, ufPos = 0;
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_PAIRS[i][0]], b = s[EDGE_PAIRS[i][1]];
    let id = -1, ori = 0;
    for (let j = 0; j < 12; j++) {
      const [v0, v1] = EDGE_VALID_COLS[j];
      if (a === v0 && b === v1) { id = j; ori = 0; break; }
      if (a === v1 && b === v0) { id = j; ori = 1; break; }
    }
    if (id === -1 || eSeen.has(id)) {
      return { ok: false, fixable: false, reason: `Lỗi quét ở viên cạnh ${EDGE_NAMES[i]}: bộ màu không tồn tại hoặc bị trùng.` };
    }
    if (id === 0) ufPos = i;
    eSeen.add(id); ePerm.push(id); eoSum += ori;
  }

  const cPerm = [], cSeen = new Set();
  let coSum = 0, ufrPos = 1;
  for (let i = 0; i < 8; i++) {
    const a = s[CORNER_CW[i][0]], b = s[CORNER_CW[i][1]], c = s[CORNER_CW[i][2]];
    let id = -1, ori = 0;
    for (let j = 0; j < 8; j++) {
      const [t0, t1, t2] = CORNER_CW_COLS[j];
      if (a===t0 && b===t1 && c===t2) { id = j; ori = 0; break; }
      if (b===t0 && c===t1 && a===t2) { id = j; ori = 1; break; }
      if (c===t0 && a===t1 && b===t2) { id = j; ori = 2; break; }
    }
    if (id === -1 || cSeen.has(id)) {
      return { ok: false, fixable: false, reason: `Lỗi quét ở viên góc ${CORNER_CW_NAMES[i]}: sai bộ màu hoặc sai chiều mặt U/D.` };
    }
    if (id === 1) ufrPos = i; // Góc UFR đích
    cSeen.add(id); cPerm.push(id); coSum += ori;
  }

  if (permParity(cPerm) !== permParity(ePerm)) {
    return { ok: false, fixable: false, reason: "Lỗi chẵn lẻ (Parity): có 2 ô bị quét đổi chỗ cho nhau (hoặc mặt U/D bị xoay lệch 90°)." };
  }

  const coRem = coSum % 3, eoRem = eoSum % 2;
  if (coRem === 0 && eoRem === 0) return { ok: true };

  const msgs = [];
  if (coRem !== 0) msgs.push("góc bị vặn lệch 120°");
  if (eoRem !== 0) msgs.push("cạnh bị lắp ngược chiều");
  return {
    ok: false, fixable: true, coRem, eoRem, ufrPos, ufPos,
    reason: `Khối Rubik có đủ bộ màu hợp lệ nhưng đang có ${msgs.join(' và ')} (hoặc bạn vừa quét nhầm 1 ô màu). Bạn muốn sửa màu hay để AI giải tới cuối rồi chỉ chỗ vặn lại?`
  };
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

function encodeF2LSeq(s, stageK) {
  const out = new Float32Array(76);
  out[stageK] = 1.0;
  const slot = F2L_SLOTS[stageK];
  const [c0, c1, c2] = slot.cCol;
  const [e0, e1] = slot.eCol;
  for (let c = 0; c < 8; c++) {
    const tri = CORNER_TRIPLETS[c];
    const k0 = s[tri[0]], k1 = s[tri[1]], k2 = s[tri[2]];
    if ((k0===c0||k1===c0||k2===c0) && (k0===c1||k1===c1||k2===c1) && (k0===c2||k1===c2||k2===c2)) {
      for (let m = 0; m < 3; m++) {
        if (s[tri[m]] === c0) out[4 + c * 3 + m] = 1.0;
        if (s[tri[m]] === c1) out[28 + c * 3 + m] = 1.0;
      }
      break;
    }
  }
  for (let e = 0; e < 12; e++) {
    const pr = EDGE_PAIRS[e];
    const k0 = s[pr[0]], k1 = s[pr[1]];
    if ((k0===e0 && k1===e1) || (k0===e1 && k1===e0)) {
      for (let m = 0; m < 2; m++) {
        if (s[pr[m]] === e0) out[52 + e * 2 + m] = 1.0;
      }
      break;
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

class RubikCFOPSolver {
  constructor() {
    this.sessions = {};
    this.ready = false;
    this.aborted = false;
  }

  abort() { this.aborted = true; }

  async init(onProgress) {
    const names = ["cross", "f2l_seq", "oll", "pll"];
    for (let i = 0; i < names.length; i++) {
      if (onProgress) onProgress(`Đang nạp não AI ${names[i]} (${i+1}/4)...`);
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

  async predictSeq(sess, vec, inDim, maxLen) {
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

  async solveFullCFOP(startState, onProgress, options = {}) {
    this.aborted = false;
    const inspect = inspectCubeState(startState);
    if (!inspect.ok) {
      if (!inspect.fixable) throw new Error(inspect.reason);
      if (!options.allowPhysicalFix) {
        const err = new Error(inspect.reason);
        err.code = 'FIXABLE_PHYSICAL';
        err.inspect = inspect;
        throw err;
      }
    }

    // Nếu cho phép vặn góc ở cuối: tạm sửa ảo viên UFR / UF trong RAM để giải bình thường
    let s = startState.slice();
    if (!inspect.ok && inspect.fixable) {
      if (inspect.coRem !== 0) twistCornerCW(s, inspect.ufrPos, (3 - inspect.coRem) % 3);
      if (inspect.eoRem !== 0) flipEdge(s, inspect.ufPos);
    }

    const out = { Cross: [], F2L: [], OLL: [], PLL: [], physicalFixes: [] };
    const emit = (ev) => { if (onProgress) onProgress(ev); };
    const yieldUI = () => new Promise(r => setTimeout(r, 10));

    // 0. Cross
    emit({ stage: 0, status: 'run', pct: 10, detail: 'Đang giải Cross...' });
    await yieldUI();
    let ts = performance.now();
    let crossIdx = await this.solveCross(s, 48, 10);
    if (!crossIdx) crossIdx = await this.solveCross(s, 100, 10);
    if (!crossIdx) throw new Error("Không giải được Cross!");
    s = applySequence(s, crossIdx);
    out.Cross = crossIdx.map(i => MOVE_NAMES[i]);
    emit({ stage: 0, status: 'done', pct: 30, moves: out.Cross.length, ms: performance.now() - ts });

    // 1..4. F2L (F2LSeqNet)
    for (let k = 0; k < 4; k++) {
      const stageId = k + 1;
      emit({ stage: stageId, status: 'run', pct: 30 + k * 14, detail: `Đang giải F2L-${F2L_SLOTS[k].name}...` });
      await yieldUI();
      ts = performance.now();
      const pm = await this.predictSeq(this.sessions.f2l_seq, encodeF2LSeq(s, k), 76, 13);
      s = applySequence(s, pm);
      if (!isF2LStageSolved(s, k)) throw new Error(`F2L-${F2L_SLOTS[k].name} chưa khớp.`);
      const mNames = pm.map(i => MOVE_NAMES[i]);
      out.F2L.push({ slot: F2L_SLOTS[k].name, moves: mNames });
      emit({ stage: stageId, status: 'done', pct: 30 + (k + 1) * 14, moves: mNames.length, ms: performance.now() - ts });
    }

    // 5. OLL
    emit({ stage: 5, status: 'run', pct: 88, detail: 'Đang giải OLL...' });
    await yieldUI();
    ts = performance.now();
    const ollIdx = await this.predictSeq(this.sessions.oll, encodeOLL(s), 20, 16);
    s = applySequence(s, ollIdx);
    out.OLL = ollIdx.map(i => MOVE_NAMES[i]);
    emit({ stage: 5, status: 'done', pct: 94, moves: out.OLL.length, ms: performance.now() - ts });

    // 6. PLL
    emit({ stage: 6, status: 'run', pct: 96, detail: 'Đang giải PLL...' });
    await yieldUI();
    ts = performance.now();
    const pllIdx = await this.predictSeq(this.sessions.pll, encodePLL(s), 48, 26);
    s = applySequence(s, pllIdx);
    out.PLL = pllIdx.map(i => MOVE_NAMES[i]);
    emit({ stage: 6, status: 'done', pct: 100, moves: out.PLL.length, ms: performance.now() - ts });

    if (!isSolved(s)) throw new Error("Tầng cuối chưa khớp hoàn chỉnh!");

    // Áp dụng toàn bộ chuỗi xoay lên khối THẬT để xác định chính xác chiều cần vặn lại ở bước cuối
    if (!inspect.ok && inspect.fixable) {
      const allMoves = out.Cross.concat(...out.F2L.map(x => x.moves), out.OLL, out.PLL).map(nm => MOVE_NAMES.indexOf(nm));
      let realEnd = applySequence(startState, allMoves);

      // Kiểm tra góc UFR (index CW = [8, 45, 20])
      if (realEnd[45] === 0) {
        twistCornerCW(realEnd, 1, 2); // UFR đang lệch CW -> vặn CCW để trả về
        out.physicalFixes.push({
          label: 'UFR ↺', sym: '↺',
          desc: 'Dùng tay vặn góc UFR (trên-trước-phải) ngược chiều kim đồng hồ 120°',
          afterState: realEnd.slice()
        });
      } else if (realEnd[20] === 0) {
        twistCornerCW(realEnd, 1, 1); // UFR đang lệch CCW -> vặn CW để trả về
        out.physicalFixes.push({
          label: 'UFR ↻', sym: '↻',
          desc: 'Dùng tay vặn góc UFR (trên-trước-phải) theo chiều kim đồng hồ 120°',
          afterState: realEnd.slice()
        });
      }
      // Kiểm tra cạnh UF ([7, 19])
      if (realEnd[7] !== 0) {
        flipEdge(realEnd, 0);
        out.physicalFixes.push({
          label: 'Lật UF', sym: '⇄',
          desc: 'Tháo và lắp đảo ngược viên cạnh UF (trên-trước)',
          afterState: realEnd.slice()
        });
      }
    }
    return out;
  }
}
