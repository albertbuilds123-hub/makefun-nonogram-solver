// Nonogram solver: one program answers 10 nonogram instances in a single run.
// main.ts (Node 22, erasable TypeScript only). Reads /input/<id>/puzzle.txt,
// writes /output/<id>/solution.txt ('#' filled, '.' empty, one line a row).
//
// Method, written from scratch for this entry:
//  - exact line solving by forward/backward dynamic programming over the clue
//    (every cell all consistent placements agree on is forced; a line with no
//    consistent placement is a contradiction),
//  - propagation to a fixed point over rows and columns with dirty-line queues,
//  - depth-first search over single-cell branches, always on the unknown cell
//    of the line (row or column) with the fewest unknown cells, FILLED first,
//  - a deterministic work budget counted in line solves (never the wall clock),
//    so two executions write the same bytes. Each puzzle gets a share of the
//    budget; an unsolved puzzle is answered with its partial grid (unknowns
//    empty), which is valid format and scores 0 rather than timing the run out.
//
// The puzzles are drawn so line solving alone cannot finish them, so the
// search is what earns the points: the house baseline (line solving plus at
// most 100 shallow guesses, no nesting) scores 200,000 on the practice set
// (2 of 10); this solver's search is nested and budgeted, and it solves the
// practice set's six smaller puzzles outright.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------------------
// Puzzle input
// ---------------------------------------------------------------------------

type Puzzle = { width: number; height: number; rows: number[][]; cols: number[][] };

function readPuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l: string): number[] => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

// ---------------------------------------------------------------------------
// Exact line solving by forward/backward DP.
// line holds UNKNOWN/FILLED/EMPTY per cell; clue the block lengths.
// Writes the forced value of every cell into out and answers true, or false
// when no placement of the blocks fits the known cells (a contradiction).
// ---------------------------------------------------------------------------

function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  // Prefix counts of EMPTY and FILLED, for O(1) "no EMPTY in [a,b)" tests.
  const emptyBefore = new Int32Array(L + 1);
  const filledBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b] - filledBefore[a] === 0;
  // fwd[j*(L+1)+i]: blocks 0..j-1 fit in [0,i). bwd[j*(L+2)+i]: blocks j..k-1 fit in [i,L).
  const W1 = L + 1;
  const fwd = new Uint8Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  const W2 = L + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  // A cell can be empty when some split leaves it outside every block;
  // it can be filled when some block covers it with both sides fitting.
  const canEmpty = new Uint8Array(L);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  const fillMark = new Int32Array(L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Propagation to a fixed point. grid is changed in place.
// Returns 'solved' | 'stuck' | 'contradiction', and the line solves spent.
// ---------------------------------------------------------------------------

type Status = 'solved' | 'stuck' | 'contradiction';

function propagate(
  p: Puzzle,
  grid: Int8Array,
  budget: number,
  startRow = -1,
  startCol = -1,
): { status: Status; work: number } {
  const W = p.width;
  const H = p.height;
  const rowDirty = new Uint8Array(H);
  const colDirty = new Uint8Array(W);
  if (startRow < 0) rowDirty.fill(1);
  else rowDirty[startRow] = 1;
  if (startCol < 0) colDirty.fill(1);
  else colDirty[startCol] = 1;
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  let work = 0;
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(rowBuf, p.rows[y], rowOut)) return { status: 'contradiction', work };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(colBuf, p.cols[x], colOut)) return { status: 'contradiction', work };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  // No unknown cell left: solved only if every line still fits (a full line
  // was skipped above, so check the clues directly).
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck', work };
  return { status: verify(p, grid) ? 'solved' : 'contradiction', work };
}

/** Whether a grid with no unknown cell satisfies every clue. */
function verify(p: Puzzle, grid: Int8Array): boolean {
  const W = p.width;
  const H = p.height;
  const same = (a: number[], b: number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) {
    const cells: number[] = [];
    for (let x = 0; x < W; x++) cells.push(grid[y * W + x]);
    if (!same(lineClue(cells), p.rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    const cells: number[] = [];
    for (let y = 0; y < H; y++) cells.push(grid[y * W + x]);
    if (!same(lineClue(cells), p.cols[x])) return false;
  }
  return true;
}

/** The block lengths of one line of cells (FILLED or not). */
function lineClue(cells: number[]): number[] {
  const out: number[] = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

// ---------------------------------------------------------------------------
// Probing: line solving, then every unknown cell tried both ways. A value
// that contradicts rules the cell out (the other value, with its propagation,
// is applied); the cells both trials agree on are set. Repeats until a full
// pass moves nothing. This is what cracks the medium puzzles that line
// solving alone leaves stuck, and it is skipped for the big ones, where it
// spends thousands of line solves to settle a handful of cells.
// ---------------------------------------------------------------------------

function probe(p: Puzzle, grid: Int8Array, budget: number): { status: Status; work: number } {
  const W = p.width;
  const H = p.height;
  let work = 0;
  let r = propagate(p, grid, budget);
  work += r.work;
  if (r.status !== 'stuck' || work > budget) return { status: r.status, work };
  const trial = (cell: number, value: number): { grid: Int8Array; status: Status; work: number } => {
    const g = grid.slice();
    g[cell] = value;
    const s = propagate(p, g, budget - work, (cell / W) | 0, cell % W);
    return { grid: g, status: s.status, work: s.work };
  };
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(cell, FILLED);
      work += a.work;
      if (a.status === 'solved') {
        grid.set(a.grid);
        return { status: 'solved', work };
      }
      const b = trial(cell, EMPTY);
      work += b.work;
      if (work > budget) return { status: 'stuck', work };
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return { status: 'solved', work };
      }
      if (a.status === 'contradiction' && b.status === 'contradiction') return { status: 'contradiction', work };
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            changed = true;
          }
        }
        if (changed) {
          r = propagate(p, grid, budget - work);
          work += r.work;
          if (r.status !== 'stuck') return { status: r.status, work };
        }
      }
      if (changed) moved = true;
    }
  }
  return { status: 'stuck', work };
}

// ---------------------------------------------------------------------------
// Depth-first search. Branches on the unknown cell of the line (row or
// column) with the fewest unknown cells, FILLED first; every node propagates
// to a fixed point. work counts line solves, so the search is deterministic
// and budgeted by work, never by the clock.
// ---------------------------------------------------------------------------

function branchCell(p: Puzzle, grid: Int8Array): number {
  const W = p.width;
  const H = p.height;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

function search(
  p: Puzzle,
  budget: number,
  probing: boolean,
): { grid: Int8Array; solved: boolean; work: number } {
  let work = 0;
  let out = false;
  let answer: Int8Array | null = null;
  const settle = (grid: Int8Array): Status => {
    const r = probing ? probe(p, grid, budget - work) : propagate(p, grid, budget - work);
    work += r.work;
    if (work > budget) out = true;
    return r.status;
  };
  const visit = (grid: Int8Array): void => {
    if (out || answer) return;
    const status = settle(grid);
    if (out || status === 'contradiction') return;
    if (status === 'solved') {
      answer = grid;
      return;
    }
    const cell = branchCell(p, grid);
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      visit(g);
      if (out || answer) return;
    }
  };
  const start = new Int8Array(p.width * p.height);
  visit(start);
  return { grid: answer ?? start, solved: answer !== null, work };
}

// ---------------------------------------------------------------------------
// Driver: one run answers every instance. Budgets are in line solves, so the
// whole run is deterministic and bounded well inside the 60 s wall.
// Small puzzles are cheap; the big ones share the remaining budget.
// ---------------------------------------------------------------------------

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Work budget for the whole set, in line solves. At ~30k line solves a
// second this is roughly 17 s of work; the small puzzles take a few thousand,
// and a big puzzle that cannot be cracked in its cap is left partial rather
// than allowed to eat the run's wall.
const TOTAL_WORK = 500000;

function gridText(p: Puzzle, grid: Int8Array): string {
  const out: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += grid[y * p.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

const ids = readdirSync(INPUT).sort();
const puzzles = ids.map((id) => ({ id, p: readPuzzle(readFileSync(join(INPUT, id, 'puzzle.txt'), 'utf8')) }));
// Smallest first, so the cheap solves are banked before the big ones draw
// on the shared budget.
puzzles.sort((a, b) => a.p.width * a.p.height - b.p.width * b.p.height);

let remaining = TOTAL_WORK;
const results = new Map<string, string>();
for (const { id, p } of puzzles) {
  const share = Math.floor(remaining / (puzzles.length - results.size));
  // A puzzle never needs more than a generous per-puzzle cap; the rest stays
  // in the pool for the puzzles after it. Probing is what cracks the medium
  // puzzles, so it runs where a grid is at most 50 a side; on the big ones
  // it spends thousands of line solves to settle a handful of cells, so the
  // search there propagates only.
  const cap = Math.min(share * 4, 120000);
  const probing = p.width * p.height <= 2500;
  const r = search(p, Math.min(cap, remaining), probing);
  remaining -= r.work;
  results.set(id, gridText(p, r.grid));
  if (remaining <= 0) break;
}
// Any puzzle left unattempted (budget exhausted) is answered with an empty
// grid of its size: valid format, 0 points, and the run still finishes.
for (const { id, p } of puzzles) {
  if (!results.has(id)) results.set(id, gridText(p, new Int8Array(p.width * p.height)));
}
for (const id of ids) {
  mkdirSync(join(OUTPUT, id), { recursive: true });
  writeFileSync(join(OUTPUT, id, 'solution.txt'), results.get(id)!);
}
