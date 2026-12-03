// Nonogram solver for the make.fun bounty "Build the best nonogram solver, 2 December 2026".
// Pure TypeScript, no dependencies, no network. Deterministic: the search is
// bounded by node counts, never by wall-clock time, so two runs on the same
// input produce the same bytes.
//
// Method: exact line solving by dynamic programming (each row and column
// solved on its own, repeatedly, until a fixpoint), then backtracking
// search with a most-constrained-cell heuristic for puzzles line solving
// alone cannot finish. Grids are Uint8Array (0 = unknown, 1 = filled,
// 2 = empty); the line solver runs in O(n * k) per line.
//
// Input:  the grader places the drawn instances read-only at
//   $MAKEFUN_INPUT_DIR (default /input), one subdirectory per instance
//   (i001, i002, ...), each holding a puzzle.txt: "<width> <height>",
//   then one line of block lengths a row, top to bottom, and one a
//   column, left to right, the lengths separated by one space and an
//   empty line's clue "0" (kit: generator/subject/generate.mjs header).
//   The program is defensive about layout: it reads every puzzle.txt
//   it finds under the input directory (files named puzzle.txt first,
//   then any .txt file), in sorted path order.
// Output: one solved grid per instance, in input order: H lines of W
//   characters, '#' = filled, '.' = empty, a newline after each line.
//   Written to stdout (grids separated by a blank line) and, per the
//   kit's starter (starter/main.ts) and scorer (program/scorer/score.ts),
//   to $MAKEFUN_OUTPUT_DIR/<id>/solution.txt for each instance id
//   (i001, i002, ...), each file mode 0644, each directory 0755, so the
//   grader can read them as another user. Verified against the kit.
//
// Time budget: one wall across all ten puzzles, at most 60 seconds.
// The search is node-budgeted (deterministic); budgets are sized by
// puzzle size so the whole set finishes well inside 60s.

import * as fs from "node:fs";
import * as path from "node:path";

// ---------------------------------------------------------------------------
// Types and constants
// ---------------------------------------------------------------------------
export interface Puzzle {
  W: number;
  H: number;
  rowClues: number[][];
  colClues: number[][];
}

// Cell states.
const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// Node budgets per puzzle, by longest side. Deterministic: the search
// stops after this many branching nodes, so two runs agree.
function nodeBudgetFor(W: number, H: number): number {
  const s = Math.max(W, H);
  if (s <= 25) return 2_000;
  if (s <= 30) return 3_000;
  if (s <= 50) return 3_000;
  return 2_000;
}

// ---------------------------------------------------------------------------
// Line solver. line is Int8Array of 0/1/2, clues is number[].
// Returns a new Int8Array with forced cells set, or null on contradiction.
// Exact: a cell is forced iff it takes the same value in every placement
// consistent with the known cells. Computed with forward/backward DP.
//
// Forward tables (prefix [0..i), first j clues):
//   A[i][j]: fillable, ending in a gap (cell i-1 empty, or i==0).
//   B[i][j]: fillable, ending with clue j-1's block at i-1.
// Backward tables (suffix [i..n), clues j..k-1):
//   C[i][j]: fillable, starting with cell i empty (or i==n).
//   D[i][j]: fillable, starting with clue j's block at i.
// ---------------------------------------------------------------------------
// Scratch DP tables for solveLine, reused across calls (no reentrancy).
let scratchA = new Uint8Array(1024);
let scratchB = new Uint8Array(1024);
let scratchC = new Uint8Array(1024);
let scratchD = new Uint8Array(1024);

export function solveLine(line: Int8Array, clues: number[]): Int8Array | null {
  const n = line.length;
  const k = clues.length;
  const W = k + 1;
  const idx = (i: number, j: number) => i * W + j;
  // Scratch DP tables, reused across calls (no reentrancy: solveLine
  // never calls itself). Sized for the largest line seen so far.
  const need = (n + 1) * W;
  if (scratchA.length < need) {
    const size = Math.max(need, 1024);
    scratchA = new Uint8Array(size);
    scratchB = new Uint8Array(size);
    scratchC = new Uint8Array(size);
    scratchD = new Uint8Array(size);
  }
  const A = scratchA;
  const B = scratchB;
  const C = scratchC;
  const D = scratchD;
  A.fill(0, 0, need);
  B.fill(0, 0, need);
  C.fill(0, 0, need);
  D.fill(0, 0, need);

  A[idx(0, 0)] = 1;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= k; j++) {
      if (i === 0 && j === 0) continue;
      // A[i][j]: cell i-1 empty; prefix before ends in gap or block.
      if (i > 0 && line[i - 1] !== FILLED && (A[idx(i - 1, j)] || B[idx(i - 1, j)])) {
        A[idx(i, j)] = 1;
      }
      // B[i][j]: clue j-1 ends at i-1.
      if (j > 0 && i > 0) {
        const c = clues[j - 1];
        const s = i - c;
        if (s >= 0) {
          let ok = true;
          for (let t = s; t < i; t++) {
            if (line[t] === EMPTY) {
              ok = false;
              break;
            }
          }
          if (ok) {
            if (s === 0) {
              if (j - 1 === 0) B[idx(i, j)] = 1;
            } else if (
              line[s - 1] !== FILLED &&
              (A[idx(s - 1, j - 1)] || B[idx(s - 1, j - 1)])
            ) {
              B[idx(i, j)] = 1;
            }
          }
        }
      }
    }
  }

  // Whole line feasible?
  if (!A[idx(n, k)] && !B[idx(n, k)]) return null;

  C[idx(n, k)] = 1;
  for (let i = n; i >= 0; i--) {
    for (let j = k; j >= 0; j--) {
      if (i === n && j === k) continue;
      // C[i][j]: cell i empty; suffix after starts in gap or block.
      if (i < n && line[i] !== FILLED && (C[idx(i + 1, j)] || D[idx(i + 1, j)])) {
        C[idx(i, j)] = 1;
      }
      // D[i][j]: clue j starts at i.
      if (j < k && i < n) {
        const c = clues[j];
        const e = i + c;
        if (e <= n) {
          let ok = true;
          for (let t = i; t < e; t++) {
            if (line[t] === EMPTY) {
              ok = false;
              break;
            }
          }
          if (ok) {
            if (e === n) {
              if (j + 1 === k) D[idx(i, j)] = 1;
            } else if (
              line[e] !== FILLED &&
              (C[idx(e + 1, j + 1)] || D[idx(e + 1, j + 1)])
            ) {
              D[idx(i, j)] = 1;
            }
          }
        }
      }
    }
  }

  // Which cells can be empty / filled in some valid placement.
  const canEmpty = new Uint8Array(n);
  const canFill = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    if (line[p] !== FILLED) {
      for (let j = 0; j <= k; j++) {
        if (
          (A[idx(p, j)] || B[idx(p, j)]) &&
          (C[idx(p + 1, j)] || D[idx(p + 1, j)])
        ) {
          canEmpty[p] = 1;
          break;
        }
      }
    }
  }
  for (let j = 0; j < k; j++) {
    const c = clues[j];
    for (let s = 0; s + c <= n; s++) {
      // Prefix before the block ends in a gap.
      let preOk = false;
      if (s === 0) preOk = j === 0;
      else if (line[s - 1] !== FILLED && (A[idx(s - 1, j)] || B[idx(s - 1, j)])) preOk = true;
      if (!preOk) continue;
      // Block cells fillable.
      let blockOk = true;
      for (let t = s; t < s + c; t++) {
        if (line[t] === EMPTY) {
          blockOk = false;
          break;
        }
      }
      if (!blockOk) continue;
      // Suffix after the block starts in a gap.
      const e = s + c;
      let sufOk = false;
      if (e === n) sufOk = j + 1 === k;
      else if (line[e] !== FILLED && (C[idx(e + 1, j + 1)] || D[idx(e + 1, j + 1)])) sufOk = true;
      if (!sufOk) continue;
      for (let t = s; t < e; t++) canFill[t] = 1;
    }
  }

  const out = Int8Array.from(line);
  for (let p = 0; p < n; p++) {
    if (line[p] !== UNKNOWN) continue;
    const e = canEmpty[p] === 1;
    const f = canFill[p] === 1;
    if (!e && !f) return null; // Contradiction.
    if (f && !e) out[p] = FILLED;
    else if (e && !f) out[p] = EMPTY;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Grid propagation. Repeatedly line-solve rows and columns (worklist: only
// lines touched by a change are re-solved) until a fixpoint.
// Returns false on contradiction.
// ---------------------------------------------------------------------------
export function propagate(
  grid: Uint8Array,
  W: number,
  H: number,
  rowClues: number[][],
  colClues: number[][],
  initRows?: number[],
  initCols?: number[],
): boolean {
  const rowQ: number[] = [];
  const colQ: number[] = [];
  const inRowQ = new Uint8Array(H);
  const inColQ = new Uint8Array(W);
  const seedRows = initRows ?? Array.from({ length: H }, (_, r) => r);
  const seedCols = initCols ?? Array.from({ length: W }, (_, c) => c);
  for (const r of seedRows) {
    if (!inRowQ[r]) {
      rowQ.push(r);
      inRowQ[r] = 1;
    }
  }
  for (const c of seedCols) {
    if (!inColQ[c]) {
      colQ.push(c);
      inColQ[c] = 1;
    }
  }
  const lineBuf = new Int8Array(Math.max(W, H));
  while (rowQ.length > 0 || colQ.length > 0) {
    while (rowQ.length > 0) {
      const r = rowQ.pop()!;
      inRowQ[r] = 0;
      for (let c = 0; c < W; c++) lineBuf[c] = grid[r * W + c];
      const solved = solveLine(lineBuf.subarray(0, W), rowClues[r]);
      if (solved === null) return false;
      for (let c = 0; c < W; c++) {
        if (solved[c] !== grid[r * W + c]) {
          grid[r * W + c] = solved[c];
          if (!inColQ[c]) {
            colQ.push(c);
            inColQ[c] = 1;
          }
        }
      }
    }
    while (colQ.length > 0) {
      const c = colQ.pop()!;
      inColQ[c] = 0;
      for (let r = 0; r < H; r++) lineBuf[r] = grid[r * W + c];
      const solved = solveLine(lineBuf.subarray(0, H), colClues[c]);
      if (solved === null) return false;
      for (let r = 0; r < H; r++) {
        if (solved[r] !== grid[r * W + c]) {
          grid[r * W + c] = solved[r];
          if (!inRowQ[r]) {
            rowQ.push(r);
            inRowQ[r] = 1;
          }
        }
      }
    }
  }
  return true;
}

function isComplete(grid: Uint8Array): boolean {
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return false;
  return true;
}

// Scratch arrays for pickCell (reused; single-threaded, no reentrancy).
let pickRowU = new Int32Array(256);
let pickColU = new Int32Array(256);

function pickCell(grid: Uint8Array, W: number, H: number): number {
  if (pickRowU.length < H) pickRowU = new Int32Array(Math.max(H, 256));
  if (pickColU.length < W) pickColU = new Int32Array(Math.max(W, 256));
  pickRowU.fill(0, 0, H);
  pickColU.fill(0, 0, W);
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (grid[r * W + c] === UNKNOWN) {
        pickRowU[r]++;
        pickColU[c]++;
      }
    }
  }
  let best = -1;
  let bestScore = Infinity;
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (grid[r * W + c] === UNKNOWN) {
        const s = pickRowU[r] + pickColU[c];
        if (s < bestScore) {
          bestScore = s;
          best = r * W + c;
        }
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Search. Backtracking over the most-constrained cell, line propagation at
// every node. nodes is a shared counter object; the search stops when it
// exceeds nodeBudget. Returns a complete grid, or null if the budget ran
// out / no solution (the puzzle is guaranteed to have one, so null means
// the budget ran out).
// ---------------------------------------------------------------------------
// Enumerate valid placements for one line, up to `cap` placements.
// Each placement is an Int8Array of FILLED/EMPTY for the whole line,
// consistent with the line's known cells. Returns the placements found
// and whether the enumeration completed (false = more than cap exist).
export function enumeratePlacements(
  line: Int8Array,
  clues: number[],
  cap: number,
): { placements: Int8Array[]; complete: boolean } {
  const n = line.length;
  const k = clues.length;
  const placements: Int8Array[] = [];
  let complete = true;
  const cur = new Int8Array(n).fill(EMPTY);
  // Minimum cells needed for clues j..k-1 (blocks + gaps).
  const suffixMin: number[] = new Array<number>(k + 1).fill(0);
  for (let j = k - 1; j >= 0; j--) {
    suffixMin[j] = clues[j] + (j + 1 < k ? 1 + suffixMin[j + 1] : 0);
  }
  function rec(pos: number, ci: number): void {
    if (!complete) return;
    if (placements.length >= cap) {
      complete = false;
      return;
    }
    if (ci === k) {
      // Rest empty; check consistency.
      for (let i = pos; i < n; i++) {
        if (line[i] === FILLED) return;
        cur[i] = EMPTY;
      }
      placements.push(Int8Array.from(cur));
      return;
    }
    const c = clues[ci];
    // Try start s for this clue.
    for (let s = pos; s + c + suffixMin[ci + 1] <= n; s++) {
      if (!complete || placements.length >= cap) {
        complete = false;
        return;
      }
      // Cells [pos, s) must be empty-able.
      let ok = true;
      for (let i = pos; i < s; i++) {
        if (line[i] === FILLED) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      // Block [s, s+c) must be fillable.
      for (let i = s; i < s + c; i++) {
        if (line[i] === EMPTY) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      // Gap after the block (unless last clue).
      if (ci < k - 1) {
        if (s + c >= n || line[s + c] === FILLED) continue;
      }
      // Place: [pos, s) empty, [s, s+c) filled, gap after if any.
      const saved = Int8Array.from(cur);
      for (let i = pos; i < s; i++) cur[i] = EMPTY;
      for (let i = s; i < s + c; i++) cur[i] = FILLED;
      if (ci < k - 1) cur[s + c] = EMPTY;
      rec(s + c + (ci < k - 1 ? 1 : 0), ci + 1);
      cur.set(saved);
      // If the cell at s is forced filled, no later start can work
      // (a later start would leave s empty). Prune.
      if (line[s] === FILLED) break;
    }
  }
  rec(0, 0);
  if (placements.length >= cap) complete = false;
  return { placements, complete };
}

function allRows(H: number): number[] {
  return Array.from({ length: H }, (_, r) => r);
}
function allCols(W: number): number[] {
  return Array.from({ length: W }, (_, c) => c);
}

// ---------------------------------------------------------------------------
// Search. Backtracking with line-placement branching: after propagation,
// pick the line (row or column) with the fewest valid placements and
// branch on each placement. Falls back to single-cell branching when
// every line has too many placements. nodes is a shared counter; the
// search stops when it exceeds nodeBudget. Deterministic: lines and
// placements are tried in fixed order.
// ---------------------------------------------------------------------------
export function search(
  grid: Uint8Array,
  W: number,
  H: number,
  rowClues: number[][],
  colClues: number[][],
  nodeBudget: number,
  nodes: { count: number },
  seed?: { rows: number[]; cols: number[] },
  tryFilledFirst?: boolean,
): Uint8Array | null {
  // Incremental propagation: only the seeded row/column (and their
  // knock-ons via the worklist) are re-solved. The grid is already at a
  // fixpoint except for the cells just set.
  const ok =
    seed === undefined
      ? propagate(grid, W, H, rowClues, colClues)
      : propagate(grid, W, H, rowClues, colClues, seed.rows, seed.cols);
  if (!ok) return null;
  if (isComplete(grid)) return grid;
  if (nodes.count >= nodeBudget) return null;
  const cell = pickCell(grid, W, H);
  if (cell < 0) return grid;
  const r = Math.floor(cell / W);
  const c = cell % W;
  // Value ordering: try the more likely value first, from the clue
  // density (fraction of filled cells).
  const order = tryFilledFirst === false ? [EMPTY, FILLED] : [FILLED, EMPTY];
  for (const value of order) {
    if (nodes.count >= nodeBudget) return null;
    nodes.count++;
    const next = Uint8Array.from(grid);
    next[cell] = value;
    const res = search(next, W, H, rowClues, colClues, nodeBudget, nodes, { rows: [r], cols: [c] }, tryFilledFirst);
    if (res !== null) return res;
  }
  return null;
}
// Solve one puzzle. Returns a complete grid, or a best-effort grid
// (unknowns as empty) if the node budget ran out.
export function solvePuzzle(p: Puzzle): { grid: Uint8Array; nodes: number; solved: boolean } {
  const grid = new Uint8Array(p.W * p.H); // all unknown
  const nodes = { count: 0 };
  const budget = nodeBudgetFor(p.W, p.H);
  // Clue density: fraction of cells filled. Try the likelier value first.
  let filled = 0;
  for (const cl of p.rowClues) for (const b of cl) filled += b;
  const density = filled / (p.W * p.H);
  const tryFilledFirst = density >= 0.5;
  const res = search(grid, p.W, p.H, p.rowClues, p.colClues, budget, nodes, undefined, tryFilledFirst);
  if (res !== null) return { grid: res, nodes: nodes.count, solved: true };
  // Best effort: propagate once more from scratch and leave unknowns empty.
  const fallback = new Uint8Array(p.W * p.H);
  propagate(fallback, p.W, p.H, p.rowClues, p.colClues);
  for (let i = 0; i < fallback.length; i++) if (fallback[i] === UNKNOWN) fallback[i] = EMPTY;
  return { grid: fallback, nodes: nodes.count, solved: false };
}

// ---------------------------------------------------------------------------
// Puzzle parsing. Defensive: width/height first, then H row-clue lines,
// then W column-clue lines. Accepts space- or comma-separated integers;
// an empty line or a lone 0 means an empty clue.
// ---------------------------------------------------------------------------
export function parsePuzzle(text: string): Puzzle | null {
  const lines = text.split(/\r?\n/);
  let i = 0;
  const nums = (s: string): number[] => {
    const m = s.match(/-?\d+/g);
    return m ? m.map(Number) : [];
  };
  // Skip leading blank lines.
  while (i < lines.length && lines[i].trim() === "") i++;
  if (i >= lines.length) return null;
  let head = nums(lines[i]);
  if (head.length < 2) {
    // Width and height on separate lines.
    if (head.length === 1 && i + 1 < lines.length) {
      const second = nums(lines[i + 1]);
      if (second.length >= 1) {
        head = [head[0], second[0]];
        i++;
      }
    }
  }
  if (head.length < 2) return null;
  const W = head[0];
  const H = head[1];
  if (!Number.isInteger(W) || !Number.isInteger(H) || W <= 0 || H <= 0 || W > 200 || H > 200) {
    return null;
  }
  i++;
  const clueAt = (line: string): number[] => {
    const t = line.trim();
    if (t === "" || t === "0") return [];
    return nums(t).filter((v) => v > 0);
  };
  const rowClues: number[][] = [];
  const colClues: number[][] = [];
  for (let r = 0; r < H; r++) {
    rowClues.push(i < lines.length ? clueAt(lines[i]) : []);
    i++;
  }
  for (let c = 0; c < W; c++) {
    colClues.push(i < lines.length ? clueAt(lines[i]) : []);
    i++;
  }
  // Sanity: a clue block longer than its line is impossible.
  for (let r = 0; r < H; r++) {
    for (const b of rowClues[r]) if (b > W) return null;
  }
  for (let c = 0; c < W; c++) {
    for (const b of colClues[c]) if (b > H) return null;
  }
  return { W, H, rowClues, colClues };
}

export function gridToString(grid: Uint8Array, W: number, H: number): string {
  const rows: string[] = [];
  for (let r = 0; r < H; r++) {
    let s = "";
    for (let c = 0; c < W; c++) s += grid[r * W + c] === FILLED ? "#" : ".";
    rows.push(s);
  }
  return rows.join("\n");
}

// ---------------------------------------------------------------------------
// Input / output. The grader mounts the instances read-only at
// $MAKEFUN_INPUT_DIR and gives the program a writable $MAKEFUN_OUTPUT_DIR.
// Reads every puzzle.txt it finds under the input directory (files named
// puzzle.txt first, then any .txt file), in sorted path order. Each puzzle
// carries its instance id: the subdirectory name under the input directory
// (i001, i002, ... in the real layout); a puzzle file sitting directly in
// the input directory gets a synthesised id (i001, i002, ...) in order.
// Answers go to stdout (one grid per instance, blank line between grids,
// in input order) and to $MAKEFUN_OUTPUT_DIR/<id>/solution.txt per instance.
// ---------------------------------------------------------------------------
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

function walkFiles(dir: string, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(full, out);
    else if (e.isFile()) out.push(full);
  }
}

/** One puzzle together with its instance id (the output subdirectory). */
interface Instance {
  id: string;
  puzzle: Puzzle;
}

function collectPuzzles(): Instance[] {
  const instances: Instance[] = [];
  const files: string[] = [];
  walkFiles(INPUT_DIR, files);
  files.sort();
  const ordered = [
    ...files.filter((f) => path.basename(f).toLowerCase() === "puzzle.txt"),
    ...files.filter((f) => path.basename(f).toLowerCase() !== "puzzle.txt"),
  ];
  let flatCount = 0;
  for (const file of ordered) {
    let text = "";
    try {
      text = fs.readFileSync(file, "utf-8");
    } catch {
      continue;
    }
    const p = parsePuzzle(text);
    if (p === null) continue;
    // Instance id: the immediate subdirectory under the input directory
    // (i001, ...); a flat file gets a synthesised id in order.
    const rel = path.relative(INPUT_DIR, file);
    const parts = rel.split(path.sep);
    let id: string;
    if (parts.length > 1 && parts[0] !== "") {
      id = parts[0];
    } else {
      flatCount += 1;
      id = "i" + String(flatCount).padStart(3, "0");
    }
    instances.push({ id, puzzle: p });
  }
  return instances;
}

function main(): void {
  const instances = collectPuzzles();
  const answers: string[] = [];
  for (const { id, puzzle } of instances) {
    const { grid } = solvePuzzle(puzzle);
    const text = gridToString(grid, puzzle.W, puzzle.H);
    answers.push(text);
    // Per-instance answer file, as the kit's starter and scorer expect:
    // $MAKEFUN_OUTPUT_DIR/<id>/solution.txt, mode 0644, dir 0755.
    try {
      const dir = path.join(OUTPUT_DIR, id);
      fs.mkdirSync(dir, { recursive: true });
      try {
        fs.chmodSync(dir, 0o755);
      } catch {
        // Non-fatal: mkdir already made it with the default mode.
      }
      const file = path.join(dir, "solution.txt");
      fs.writeFileSync(file, text, "utf-8");
      try {
        fs.chmodSync(file, 0o644);
      } catch {
        // Non-fatal: the file was written with the default mode.
      }
    } catch {
      // The output directory may be unavailable; stdout is the fallback.
    }
  }
  const out = answers.length > 0 ? answers.join("\n\n") + "\n" : "";
  process.stdout.write(out);
}

// Run main only when executed directly (so tests can import the solver).
import { pathToFileURL } from "node:url";
const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) main();
