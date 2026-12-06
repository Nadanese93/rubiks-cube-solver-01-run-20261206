// Rubik's Cube solver — Kociemba two-phase, written from scratch.
// Node 22, plain JavaScript in a .ts file (no type syntax, runs as-is),
// no dependencies, no network. Deterministic: every search is bounded by
// fixed node counts, never by the wall clock, so two runs write identical bytes.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cube geometry (from first principles; the move definitions are the cube's
// own specification: a face letter is a clockwise quarter turn as seen
// looking at that face from outside, U up).
//
// Faces 0..5 = U R F D L B. Corners 0..7 = URF UFL ULB UBR DFR DLF DBL DRB.
// Edges 0..11 = UR UF UL UB DR DF DL DB FR FL BL BR.
// A move is face*3 + power (0 = quarter, 1 = half, 2 = counter-quarter).
// moveCp[m][i]: the cubie now at position i came from position moveCp[m][i].
// moveCo[m][i]: twist added to the cubie arriving at position i (mod 3).
// moveEp / moveEo: same for edges (mod 2).

const FACES = 'URFDLB';

// The six basic quarter turns, derived from the cube's geometry.
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B
];

// All 18 moves, flat: mCP[m*8+i], mCO[m*8+i], mEP[m*12+i], mEO[m*12+i].
const mCP = new Int32Array(18 * 8);
const mCO = new Int32Array(18 * 8);
const mEP = new Int32Array(18 * 12);
const mEO = new Int32Array(18 * 12);
{
  for (let f = 0; f < 6; f++) {
    let cp = [0, 1, 2, 3, 4, 5, 6, 7];
    let co = [0, 0, 0, 0, 0, 0, 0, 0];
    let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    let eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let p = 0; p < 3; p++) {
      const ncp = new Array(8);
      const nco = new Array(8);
      const nep = new Array(12);
      const neo = new Array(12);
      for (let i = 0; i < 8; i++) {
        ncp[i] = cp[BASIC_CP[f][i]];
        nco[i] = (co[BASIC_CP[f][i]] + BASIC_CO[f][i]) % 3;
      }
      for (let i = 0; i < 12; i++) {
        nep[i] = ep[BASIC_EP[f][i]];
        neo[i] = (eo[BASIC_EP[f][i]] + BASIC_EO[f][i]) % 2;
      }
      cp = ncp;
      co = nco;
      ep = nep;
      eo = neo;
      const m = f * 3 + p;
      for (let i = 0; i < 8; i++) {
        mCP[m * 8 + i] = cp[i];
        mCO[m * 8 + i] = co[i];
      }
      for (let i = 0; i < 12; i++) {
        mEP[m * 12 + i] = ep[i];
        mEO[m * 12 + i] = eo[i];
      }
    }
  }
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------------------
// Facelets: Kociemba order, faces U R F D L B, nine facelets each, row by row
// as the face is seen from outside, U up; F at the bottom of U's picture
// and at the top of D's. Facelet index = face*9 + row*3 + col.

const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function faceletsOf(cp, co, ep, eo) {
  const out = new Array(54);
  for (let f = 0; f < 6; f++) out[9 * f + 4] = FACES[f];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      out[CORNER_FACELET[i][(n + co[i]) % 3]] = CORNER_COLOR[cp[i]][n];
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      out[EDGE_FACELET[i][(n + eo[i]) % 2]] = EDGE_COLOR[ep[i]][n];
    }
  }
  return out.join('');
}

// The cube a facelet string names, or null when it names no reachable cube.
function parseCube(s) {
  if (typeof s !== 'string' || s.length !== 54) return null;
  for (let i = 0; i < 54; i++) if (FACES.indexOf(s[i]) < 0) return null;
  for (let f = 0; f < 6; f++) if (s[9 * f + 4] !== FACES[f]) return null;
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  const seenC = new Array(8).fill(false);
  const seenE = new Array(12).fill(false);
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELET[i];
    let ori = 0;
    while (ori < 3 && s[fl[ori]] !== 'U' && s[fl[ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const a = s[fl[ori]];
    const b = s[fl[(ori + 1) % 3]];
    const c = s[fl[(ori + 2) % 3]];
    let j = -1;
    for (let k = 0; k < 8; k++) {
      if (CORNER_COLOR[k] === a + b + c) {
        j = k;
        break;
      }
    }
    if (j < 0 || seenC[j]) return null;
    seenC[j] = true;
    cp[i] = j;
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELET[i];
    const a = s[fl[0]];
    const b = s[fl[1]];
    let j = -1;
    let o = 0;
    for (let k = 0; k < 12; k++) {
      if (EDGE_COLOR[k] === a + b) {
        j = k;
        break;
      }
    }
    if (j < 0) {
      for (let k = 0; k < 12; k++) {
        if (EDGE_COLOR[k] === b + a) {
          j = k;
          o = 1;
          break;
        }
      }
    }
    if (j < 0 || seenE[j]) return null;
    seenE[j] = true;
    ep[i] = j;
    eo[i] = o;
  }
  if (faceletsOf(cp, co, ep, eo) !== s) return null;
  return { cp, co, ep, eo };
}

// Apply move m to a cubie cube (in place).
function applyMove(cube, m) {
  const cp = cube.cp;
  const co = cube.co;
  const ep = cube.ep;
  const eo = cube.eo;
  const ncp = new Array(8);
  const nco = new Array(8);
  const nep = new Array(12);
  const neo = new Array(12);
  for (let i = 0; i < 8; i++) {
    ncp[i] = cp[mCP[m * 8 + i]];
    nco[i] = (co[mCP[m * 8 + i]] + mCO[m * 8 + i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    nep[i] = ep[mEP[m * 12 + i]];
    neo[i] = (eo[mEP[m * 12 + i]] + mEO[m * 12 + i]) % 2;
  }
  cube.cp = ncp;
  cube.co = nco;
  cube.ep = nep;
  cube.eo = neo;
}

function isSolved(cube) {
  for (let i = 0; i < 8; i++) if (cube.cp[i] !== i || cube.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (cube.ep[i] !== i || cube.eo[i] !== 0) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Small combinatorics: factorials, permutations, combinations.

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function permToIndex(p) {
  let idx = 0;
  for (let i = 0; i < p.length; i++) {
    let c = 0;
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[p.length - 1 - i];
  }
  return idx;
}

function indexToPerm(idx, n, out) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const c = (idx / f) | 0;
    idx -= c * f;
    out[i] = avail.splice(c, 1)[0];
  }
  return out;
}

// Binomial coefficients C(n,k) for n <= 12, k <= 4.
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK.push([1, 0, 0, 0, 0]);
  for (let k = 1; k <= 4 && k <= n; k++) {
    CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
  }
}

// Slice coordinate: sorted positions a<b<c<d of the four middle-slice edges
// (FR FL BL BR) among the twelve edge positions, C(12,4) = 495 values.
// Ranked in reverse, so the solved cube (slice edges on positions 8..11)
// has coordinate 0, like every other coordinate here.
function sliceToIndex(pos) {
  return 494 - (CNK[pos[3]][4] + CNK[pos[2]][3] + CNK[pos[1]][2] + CNK[pos[0]][1]);
}

function indexToSlice(idx, out) {
  idx = 494 - idx;
  let d = 11;
  while (CNK[d][4] > idx) d--;
  idx -= CNK[d][4];
  let c = 10;
  while (CNK[c][3] > idx) c--;
  idx -= CNK[c][3];
  let b = 9;
  while (CNK[b][2] > idx) b--;
  idx -= CNK[b][2];
  let a = 8;
  while (CNK[a][1] > idx) a--;
  out[0] = a;
  out[1] = b;
  out[2] = c;
  out[3] = d;
  return out;
}

// ---------------------------------------------------------------------------
// Two-phase coordinates and their move tables.
//
// Phase 1 (to the subgroup G1: corners and edges oriented, middle-slice
// edges in the middle slice): twist (3^7 = 2187), flip (2^11 = 2048),
// slice (C(12,4) = 495).
// Phase 2 (inside G1): corner permutation (8! = 40320), UD-edge permutation
// (8! = 40320), slice-edge permutation (4! = 24).

const NTW = 2187;
const NFL = 2048;
const NSL = 495;
const NCP = 40320;
const NEP = 40320;
const NSP = 24;

// G1 moves: U U2 U' D D2 D' R2 L2 F2 B2 (move numbers in the 18-move set).
const G1 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const G1FACE = [0, 0, 0, 3, 3, 3, 1, 4, 2, 5];

const twistMove = new Uint16Array(NTW * 18);
const flipMove = new Uint16Array(NFL * 18);
const sliceMove = new Uint16Array(NSL * 18);
const cpMove = new Uint16Array(NCP * 10);
const epMove = new Uint16Array(NEP * 10);
const spMove = new Uint16Array(NSP * 10);

function buildCoordTables() {
  const co = new Array(8);
  const eo = new Array(12);
  const ep = new Array(12);
  const cp = new Array(8);
  const tmp = new Array(12);
  const tmp8 = new Array(8);
  // Twist: corner orientation, 7 free corners (the 8th follows from the sum).
  for (let t = 0; t < NTW; t++) {
    let x = t;
    let sum = 0;
    for (let i = 0; i < 7; i++) {
      co[i] = x % 3;
      sum += co[i];
      x = (x / 3) | 0;
    }
    co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      let code = 0;
      let mult = 1;
      for (let i = 0; i < 7; i++) {
        code += ((co[mCP[m * 8 + i]] + mCO[m * 8 + i]) % 3) * mult;
        mult *= 3;
      }
      twistMove[t * 18 + m] = code;
    }
  }
  // Flip: edge orientation, 11 free edges (the 12th follows from parity).
  for (let f = 0; f < NFL; f++) {
    let x = f;
    let sum = 0;
    for (let i = 0; i < 11; i++) {
      eo[i] = x % 2;
      sum += eo[i];
      x = (x / 2) | 0;
    }
    eo[11] = sum % 2;
    for (let m = 0; m < 18; m++) {
      let code = 0;
      for (let i = 0; i < 11; i++) {
        if ((eo[mEP[m * 12 + i]] + mEO[m * 12 + i]) % 2) code |= 1 << i;
      }
      flipMove[f * 18 + m] = code;
    }
  }
  // Slice: which four of the twelve edge positions hold the middle edges.
  const pos = [0, 0, 0, 0];
  for (let s = 0; s < NSL; s++) {
    indexToSlice(s, pos);
    let oi = 0;
    for (let i = 0; i < 12; i++) ep[i] = -1;
    for (let k = 0; k < 4; k++) ep[pos[k]] = 8 + k;
    for (let i = 0; i < 12; i++) if (ep[i] < 0) ep[i] = oi++;
    for (let m = 0; m < 18; m++) {
      for (let i = 0; i < 12; i++) tmp[i] = ep[mEP[m * 12 + i]];
      let w = 0;
      for (let i = 0; i < 12; i++) if (tmp[i] >= 8) pos[w++] = i;
      sliceMove[s * 18 + m] = sliceToIndex(pos);
    }
  }
  // Corner permutation under G1 moves.
  for (let c = 0; c < NCP; c++) {
    indexToPerm(c, 8, cp);
    for (let g = 0; g < 10; g++) {
      const m = G1[g];
      for (let i = 0; i < 8; i++) tmp8[i] = cp[mCP[m * 8 + i]];
      cpMove[c * 10 + g] = permToIndex(tmp8);
    }
  }
  // UD-edge permutation under G1 moves (G1 keeps UD edges on UD positions).
  for (let e = 0; e < NEP; e++) {
    indexToPerm(e, 8, ep);
    for (let g = 0; g < 10; g++) {
      const m = G1[g];
      for (let i = 0; i < 8; i++) tmp8[i] = ep[mEP[m * 12 + i]];
      epMove[e * 10 + g] = permToIndex(tmp8);
    }
  }
  // Slice-edge permutation under G1 moves (G1 keeps slice edges on slice).
  for (let s = 0; s < NSP; s++) {
    indexToPerm(s, 4, tmp);
    for (let i = 0; i < 8; i++) ep[i] = i;
    for (let k = 0; k < 4; k++) ep[8 + k] = 8 + tmp[k];
    for (let g = 0; g < 10; g++) {
      const m = G1[g];
      const sp = new Array(4);
      for (let k = 0; k < 4; k++) sp[k] = ep[mEP[m * 12 + 8 + k]] - 8;
      spMove[s * 10 + g] = permToIndex(sp);
    }
  }
}

// ---------------------------------------------------------------------------
// Pruning tables: exact distances in a two-coordinate subspace, built by
// breadth-first search from the solved state. Unreachable states (there
// should be none) are clamped to 0 afterwards, which can only under-prune.

function buildCombined(nA, nB, moveA, moveB, nMoves) {
  const n = nA * nB;
  const prun = new Uint8Array(n).fill(255);
  const q = new Int32Array(n);
  prun[0] = 0;
  q[0] = 0;
  let head = 0;
  let tail = 1;
  let depth = 0;
  let maxD = 0;
  let unreached = 0;
  while (head < tail) {
    const end = tail;
    depth++;
    while (head < end) {
      const s = q[head++];
      const a = (s / nB) | 0;
      const b = s - a * nB;
      const baseA = a * nMoves;
      const baseB = b * nMoves;
      for (let m = 0; m < nMoves; m++) {
        const ns = moveA[baseA + m] * nB + moveB[baseB + m];
        if (prun[ns] === 255) {
          prun[ns] = depth;
          q[tail++] = ns;
        }
      }
    }
    if (tail > head) maxD = depth;
  }
  for (let i = 0; i < n; i++) {
    if (prun[i] === 255) {
      prun[i] = 0;
      unreached++;
    }
  }
  return { prun, maxD, unreached };
}

let TS; // twist x slice, phase 1
let FS; // flip x slice, phase 1
let TF; // twist x flip, phase 1 (strongest single phase-1 bound)
let CS; // corner perm x slice perm, phase 2
let ME; // UD-edge perm x slice perm, phase 2

function buildPruningTables() {
  buildCoordTables();
  const r1 = buildCombined(NTW, NSL, twistMove, sliceMove, 18);
  TS = r1.prun;
  const r2 = buildCombined(NFL, NSL, flipMove, sliceMove, 18);
  FS = r2.prun;
  const r0 = buildCombined(NTW, NFL, twistMove, flipMove, 18);
  TF = r0.prun;
  const r3 = buildCombined(NCP, NSP, cpMove, spMove, 10);
  CS = r3.prun;
  const r4 = buildCombined(NEP, NSP, epMove, spMove, 10);
  ME = r4.prun;
  console.error(
    'tables: twistSlice max=' + r1.maxD + ' unreached=' + r1.unreached +
    ' flipSlice max=' + r2.maxD + ' unreached=' + r2.unreached +
    ' twistFlip max=' + r0.maxD + ' unreached=' + r0.unreached +
    ' cornerSlice max=' + r3.maxD + ' unreached=' + r3.unreached +
    ' edgeSlice max=' + r4.maxD + ' unreached=' + r4.unreached,
  );
}

// ---------------------------------------------------------------------------
// Search. All bounds are fixed node counts, never the clock, so two runs
// explore exactly the same tree and write identical bytes.
//
// Move-order pruning (safe: it only drops sequences with an equivalent
// shorter or reordered twin reaching the same state): never the same face
// twice in a row, and of a commuting opposite-face pair only one order.
// At a G1 node, phase-1 continues with non-G1 moves only: a G1 move from
// there is phase 2's job, and phase 2 is attempted at that very node.

const OPP = [3, 4, 5, 0, 1, 2];
const G1SET = new Set(G1);
const ALLOWED1 = [];
const ALLOWED1NG = [];
const ALLOWED2 = [];
for (let f = -1; f < 6; f++) {
  const l1 = [];
  const l2 = [];
  for (let m = 0; m < 18; m++) {
    const g = (m / 3) | 0;
    if (f >= 0 && (g === f || (g === OPP[f] && g < f))) continue;
    l1.push(m);
  }
  for (let k = 0; k < 10; k++) {
    const g = G1FACE[k];
    if (f >= 0 && (g === f || (g === OPP[f] && g < f))) continue;
    l2.push(k);
  }
  ALLOWED1.push(l1);
  ALLOWED1NG.push(l1.filter((m) => !G1SET.has(m)));
  ALLOWED2.push(l2);
}

// Per-cube search state.
let NODE_BUDGET = 6000000;
// Nodes a single phase-2 attempt may spend. One hard G1 state must not eat
// the whole budget: abort the attempt and let phase 1 move on to the next
// G1 node, which usually has an easy phase 2.
let P2_NODE_LIMIT = 50000;
let P2_START = 0;
let p2Abort = false;
let nodes = 0;
let nodes1 = 0;
let nodes2 = 0;
let p2calls = 0;
let p2aborts = 0;
let budgetOut = false;
let bestMoves = null;
let bestLen = Infinity;
const cpSt = new Int32Array(26 * 8);
const epSt = new Int32Array(26 * 12);
const p1path = new Int32Array(26);
const p2path = new Int32Array(26);
const _cp = new Array(8);
const _ep8 = new Array(8);
const _sp = new Array(4);

function phase2CoordsAt(depth) {
  const baseC = depth * 8;
  const baseE = depth * 12;
  for (let i = 0; i < 8; i++) _cp[i] = cpSt[baseC + i];
  for (let i = 0; i < 8; i++) _ep8[i] = epSt[baseE + i];
  for (let k = 0; k < 4; k++) _sp[k] = epSt[baseE + 8 + k] - 8;
  return { cp: permToIndex(_cp), ep: permToIndex(_ep8), sp: permToIndex(_sp) };
}

// Phase-2 search: the first G1-move sequence from g1 to solved, at most
// `limit` moves. A plain depth-first search, not iterative deepening: the
// failed IDA* rounds below the true distance cost far more nodes than the
// search itself, and any solution within the limit is good enough here.
// On success records the full solution (given phase-1 prefix + phase 2).
let FOUND_D2 = 0;
function tryPhase2(g1, limit, p1moves) {
  if (limit < 0) return false;
  p2calls++;
  P2_START = nodes2;
  p2Abort = false;
  if (dfs2(g1.cp, g1.ep, g1.sp, 0, limit, -1)) {
    const sol = p1moves.slice();
    for (let i = 0; i < FOUND_D2; i++) sol.push(p2path[i]);
    bestMoves = sol;
    bestLen = sol.length;
    return true;
  }
  return false;
}

const o2g = new Int32Array(26 * 10);
const o2cp = new Int32Array(26 * 10);
const o2ep = new Int32Array(26 * 10);
const o2sp = new Int32Array(26 * 10);
const o2k = new Int32Array(26 * 10);

function dfs2(cp, ep, sp, depth, maxDepth, lastFace) {
  nodes++;
  nodes2++;
  if (nodes > NODE_BUDGET) {
    budgetOut = true;
    return false;
  }
  if (nodes2 - P2_START > P2_NODE_LIMIT) {
    p2Abort = true;
    p2aborts++;
    return false;
  }
  if (cp === 0 && ep === 0 && sp === 0) {
    FOUND_D2 = depth;
    return true;
  }
  const h = Math.max(CS[cp * NSP + sp], ME[ep * NSP + sp]);
  if (depth + h > maxDepth) return false;
  if (depth === maxDepth) return false;
  const moves = ALLOWED2[lastFace + 1];
  const base = depth * 10;
  const room = maxDepth - depth - 1;
  let cnt = 0;
  for (let i = 0; i < moves.length; i++) {
    const g = moves[i];
    const ncp = cpMove[cp * 10 + g];
    const nep = epMove[ep * 10 + g];
    const nsp = spMove[sp * 10 + g];
    const ch = Math.max(CS[ncp * NSP + nsp], ME[nep * NSP + nsp]);
    if (ch > room) continue;
    o2g[base + cnt] = g;
    o2cp[base + cnt] = ncp;
    o2ep[base + cnt] = nep;
    o2sp[base + cnt] = nsp;
    o2k[base + cnt] = ch * 32 + cnt;
    cnt++;
  }
  for (let i = 1; i < cnt; i++) {
    const key = o2k[base + i];
    let j = i - 1;
    while (j >= 0 && o2k[base + j] > key) {
      o2k[base + j + 1] = o2k[base + j];
      j--;
    }
    o2k[base + j + 1] = key;
  }
  for (let s = 0; s < cnt; s++) {
    const i = o2k[base + s] % 32;
    const g = o2g[base + i];
    p2path[depth] = G1[g];
    if (dfs2(o2cp[base + i], o2ep[base + i], o2sp[base + i], depth + 1, maxDepth, G1FACE[g])) return true;
    if (budgetOut || p2Abort) return false;
  }
  return false;
}

// Phase-1 collection: gather up to collectLimit G1 nodes at exact depth
// maxDepth (phase-1 length), in greedy DFS order, recording each one's
// phase-1 moves and phase-2 coordinates. Bounded work: it stops as soon as
// enough nodes are collected, instead of exploring the whole tree the way
// a total-target search does. At a G1 node short of maxDepth it continues
// with non-G1 moves only (a G1 move from there is phase 2's job, and phase
// 2 is attempted at that very node by the caller).
const o1m = new Int32Array(26 * 18);
const o1tw = new Int32Array(26 * 18);
const o1fl = new Int32Array(26 * 18);
const o1sl = new Int32Array(26 * 18);
const o1k = new Int32Array(26 * 18);
let COLLECTED = [];
let collectCount = 0;
let collectLimit = 0;

function collectG1(tw, fl, sl, depth, maxDepth, lastFace) {
  nodes++;
  nodes1++;
  if (nodes > NODE_BUDGET) {
    budgetOut = true;
    return;
  }
  if (collectCount >= collectLimit) return;
  const h = Math.max(TF[tw * NFL + fl], TS[tw * NSL + sl], FS[fl * NSL + sl]);
  let moves;
  if (h === 0) {
    if (depth === maxDepth) {
      const g1 = phase2CoordsAt(depth);
      COLLECTED.push({ p1: Array.from(p1path.slice(0, depth)), cp: g1.cp, ep: g1.ep, sp: g1.sp });
      collectCount++;
      return;
    }
    moves = ALLOWED1NG[lastFace + 1];
  } else {
    moves = ALLOWED1[lastFace + 1];
  }
  if (depth + h > maxDepth) return;
  if (depth === maxDepth) return;
  const base = depth * 18;
  const room = maxDepth - depth - 1;
  let cnt = 0;
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const ntw = twistMove[tw * 18 + m];
    const nfl = flipMove[fl * 18 + m];
    const nsl = sliceMove[sl * 18 + m];
    const ch = Math.max(TF[ntw * NFL + nfl], TS[ntw * NSL + nsl], FS[nfl * NSL + nsl]);
    if (ch > room) continue;
    o1m[base + cnt] = m;
    o1tw[base + cnt] = ntw;
    o1fl[base + cnt] = nfl;
    o1sl[base + cnt] = nsl;
    o1k[base + cnt] = ch * 32 + cnt;
    cnt++;
  }
  for (let i = 1; i < cnt; i++) {
    const key = o1k[base + i];
    let j = i - 1;
    while (j >= 0 && o1k[base + j] > key) {
      o1k[base + j + 1] = o1k[base + j];
      j--;
    }
    o1k[base + j + 1] = key;
  }
  const srcC = depth * 8;
  const dstC = (depth + 1) * 8;
  const srcE = depth * 12;
  const dstE = (depth + 1) * 12;
  for (let s = 0; s < cnt; s++) {
    const i = o1k[base + s] % 32;
    const m = o1m[base + i];
    const baseC = m * 8;
    const baseE = m * 12;
    for (let q = 0; q < 8; q++) cpSt[dstC + q] = cpSt[srcC + mCP[baseC + q]];
    for (let q = 0; q < 12; q++) epSt[dstE + q] = epSt[srcE + mEP[baseE + q]];
    p1path[depth] = m;
    collectG1(o1tw[base + i], o1fl[base + i], o1sl[base + i], depth + 1, maxDepth, (m / 3) | 0);
    if (budgetOut || collectCount >= collectLimit) return;
  }
}

let SOLVE_NODES = 0;

// Total-target search (stage 2): phase-1 DFS to depth min(CUR_T, 12);
// at every G1 node try phase 2 with limit CUR_T - depth. A success records
// the full solution and stops everything; a completed search that finds
// nothing proves no solution of total <= CUR_T exists.
let CUR_T = 0;

function dfs1Total(tw, fl, sl, depth, maxDepth, lastFace) {
  nodes++;
  nodes1++;
  if (nodes > NODE_BUDGET) {
    budgetOut = true;
    return false;
  }
  const h = Math.max(TF[tw * NFL + fl], TS[tw * NSL + sl], FS[fl * NSL + sl]);
  let moves;
  if (h === 0) {
    const g1 = phase2CoordsAt(depth);
    if (tryPhase2(g1, CUR_T - depth, Array.from(p1path.slice(0, depth)))) return true;
    if (budgetOut) return false;
    moves = ALLOWED1NG[lastFace + 1];
  } else {
    moves = ALLOWED1[lastFace + 1];
  }
  if (depth + h > maxDepth) return false;
  if (depth === maxDepth) return false;
  const base = depth * 18;
  const room = maxDepth - depth - 1;
  let cnt = 0;
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const ntw = twistMove[tw * 18 + m];
    const nfl = flipMove[fl * 18 + m];
    const nsl = sliceMove[sl * 18 + m];
    const ch = Math.max(TF[ntw * NFL + nfl], TS[ntw * NSL + nsl], FS[nfl * NSL + nsl]);
    if (ch > room) continue;
    o1m[base + cnt] = m;
    o1tw[base + cnt] = ntw;
    o1fl[base + cnt] = nfl;
    o1sl[base + cnt] = nsl;
    o1k[base + cnt] = ch * 32 + cnt;
    cnt++;
  }
  for (let i = 1; i < cnt; i++) {
    const key = o1k[base + i];
    let j = i - 1;
    while (j >= 0 && o1k[base + j] > key) {
      o1k[base + j + 1] = o1k[base + j];
      j--;
    }
    o1k[base + j + 1] = key;
  }
  const srcC = depth * 8;
  const dstC = (depth + 1) * 8;
  const srcE = depth * 12;
  const dstE = (depth + 1) * 12;
  for (let s = 0; s < cnt; s++) {
    const i = o1k[base + s] % 32;
    const m = o1m[base + i];
    const baseC = m * 8;
    const baseE = m * 12;
    for (let q = 0; q < 8; q++) cpSt[dstC + q] = cpSt[srcC + mCP[baseC + q]];
    for (let q = 0; q < 12; q++) epSt[dstE + q] = epSt[srcE + mEP[baseE + q]];
    p1path[depth] = m;
    if (dfs1Total(o1tw[base + i], o1fl[base + i], o1sl[base + i], depth + 1, maxDepth, (m / 3) | 0)) return true;
    if (budgetOut) return false;
  }
  return false;
}

// Solve one cube. Always returns a move list (possibly empty).
function solveCube(cube) {
  nodes = 0;
  nodes1 = 0;
  nodes2 = 0;
  p2calls = 0;
  p2aborts = 0;
  budgetOut = false;
  bestMoves = null;
  bestLen = Infinity;
  let tw = 0;
  let mult = 1;
  for (let i = 0; i < 7; i++) {
    tw += cube.co[i] * mult;
    mult *= 3;
  }
  let fl = 0;
  for (let i = 0; i < 11; i++) if (cube.eo[i]) fl |= 1 << i;
  const pos = [];
  for (let i = 0; i < 12; i++) if (cube.ep[i] >= 8) pos.push(i);
  const sl = sliceToIndex(pos);
  for (let i = 0; i < 8; i++) cpSt[i] = cube.cp[i];
  for (let i = 0; i < 12; i++) epSt[i] = cube.ep[i];
  // Stage 1: find any solution. Walk phase-1 depths upward from the lower
  // bound, collecting a few G1 nodes at each depth and trying phase 2 on
  // each (limit 18, each attempt capped by P2_NODE_LIMIT). Shallow depths
  // come first, so a cube that is only a few moves from solved is caught
  // early instead of wandering through deep G1 nodes.
  const h1 = Math.max(TF[tw * NFL + fl], TS[tw * NSL + sl], FS[fl * NSL + sl]);
  for (let d1 = h1; d1 <= 12 && bestMoves === null && !budgetOut; d1++) {
    COLLECTED = [];
    collectCount = 0;
    collectLimit = 10;
    collectG1(tw, fl, sl, 0, d1, -1);
    for (const c of COLLECTED) {
      if (tryPhase2(c, 18, c.p1)) break;
      if (budgetOut) break;
    }
  }
  // Stage 2: shorten the total with total-target searches, one target at
  // a time, while nodes remain. A completed search that finds nothing
  // proves its target unreachable, so lower targets are unreachable too
  // and the loop stops.
  if (bestMoves !== null) {
    let T = bestLen - 1;
    while (T >= 0) {
      if (budgetOut) break;
      CUR_T = T;
      const found = dfs1Total(tw, fl, sl, 0, Math.min(T, 12), -1);
      if (budgetOut) break;
      if (!found) break;
      T = bestLen - 1;
    }
  }
  // Stage 3: a deeper phase-1 (depth 13) can reach G1 nodes that a
  // depth-12 phase-1 cannot, sometimes with a shorter phase 2. Try
  // targets below the current best with a bounded extra node allowance.
  // Hitting the cap is expected, not a failure: the best solution stands.
  if (bestMoves !== null && !budgetOut) {
    const cap = nodes + 3000000;
    const savedBudget = NODE_BUDGET;
    NODE_BUDGET = Math.min(savedBudget, cap);
    let T3 = bestLen - 1;
    while (T3 >= 0) {
      CUR_T = T3;
      const found = dfs1Total(tw, fl, sl, 0, Math.min(T3, 13), -1);
      if (budgetOut) break;
      if (!found) break;
      T3 = bestLen - 1;
    }
    NODE_BUDGET = savedBudget;
    budgetOut = false;
  }
  SOLVE_NODES = nodes;
  return bestMoves === null ? [] : bestMoves;
}

// ---------------------------------------------------------------------------
// Entry point: read /input/<id>/cube.txt, write /output/<id>/solution.txt.

function main() {
  buildPruningTables();
  const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(INPUT).sort();
  for (const id of ids) {
    let text = null;
    try {
      text = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8').trim();
    } catch {
      text = null;
    }
    let moves = [];
    if (text) {
      const cube = parseCube(text);
      if (cube) {
        moves = solveCube(cube);
        const check = {
          cp: cube.cp.slice(),
          co: cube.co.slice(),
          ep: cube.ep.slice(),
          eo: cube.eo.slice(),
        };
        for (const m of moves) applyMove(check, m);
        if (!isSolved(check)) {
          console.error(id + ': SELF-CHECK FAILED moves=' + moves.length);
        }
      }
    }
    mkdirSync(join(OUTPUT, id), { recursive: true });
    writeFileSync(join(OUTPUT, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
    console.error(
      id + ': moves=' + moves.length + ' nodes=' + SOLVE_NODES + ' n1=' + nodes1 + ' n2=' + nodes2 + ' p2calls=' + p2calls + ' p2aborts=' + p2aborts +
        (budgetOut ? ' BUDGET-OUT' : ''),
    );
  }
}

main();

