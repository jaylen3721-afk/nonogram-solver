# Nonogram solver

A nonogram solver for make.fun's "Build the best nonogram solver, 2 December 2026" bounty (`nonogram-solver-01-run-20261202`).

Pure TypeScript, no dependencies, no build step. Node 22 runs `node /bot/main.ts`.

## Method

1. **Exact line solving by dynamic programming.** Each row and column is solved on its own: a DP over placements computes which cells are forced (filled in every valid placement, or empty in every valid placement). The DP is verified against brute-force placement enumeration on 3000 random small lines (0 mismatches).
2. **Propagation.** Line solving runs repeatedly over rows and columns via a worklist until no line changes (fixpoint). When a search step sets cells, only the affected row/column (and their knock-ons) are re-solved, so propagation stays incremental.
3. **Backtracking search.** Puzzles that line solving alone cannot finish are searched: pick the most-constrained unknown cell (fewest unknowns in its row + column), try the more likely value first (from the clue density), and recurse. A per-puzzle node budget keeps the whole 10-puzzle set inside the 60-second wall; if the budget runs out the solver falls back to its best-effort propagated grid (unknowns as empty) rather than failing.

## Input / output format

Verified against the official kit (downloaded 2026-12-03): the generator header (`program/generator/subject/generate.mjs`), the checker (`program/scorer/checker/check.mjs`), the scorer (`program/scorer/score.ts`) and the starter (`starter/main.ts`).

- **Input.** The grader mounts the instances read-only at `$MAKEFUN_INPUT_DIR` (default `/input`), one subdirectory per instance (`i001`, `i002`, …, `i010`), each holding a `puzzle.txt`. First line: `W H` (width, height). Then H lines of row clues (top to bottom), then W lines of column clues (left to right). Each clue line is a space-separated list of block lengths; `0` means an empty clue (no filled cells in that line). The solver also accepts comma-separated integers and a blank line for an empty clue.
- **Output.** One answer grid per instance, written to `$MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (e.g. `/output/i001/solution.txt`), each file mode 0644, each directory 0755. Each grid is H lines of W characters: `#` = filled, `.` = empty, a newline after each line. The same grids are also printed to stdout, separated by a blank line. Scoring is all-or-nothing per puzzle: a grid satisfying every clue earns 1,000 points, any other grid earns 0; there is no partial credit and no time term.

## Running

```sh
node main.ts
```

Set `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` to override the default `/input` / `/output` paths.

## Self-test results

Scored with the kit's own checker (`program/scorer/checker/check.mjs`) on the kit's practice set (10 puzzles, the real distribution and densities).

- **Practice set: 5/10 solved, score 500,000 / 1,000,000** (solved i001, i002, i003, i004, i006; the four 60–70 puzzles and one 44×43 fail). Total runtime 17s for the set, well inside the 60s wall. Two runs produce identical bytes (deterministic).
- **House baseline (line-guess 1.0.0) on the same practice set: 2/10, score 200,000.** Our solver beats the baseline by 300,000 on the practice set. A reward needs a score strictly above the baseline, so this entry clears that bar on the practice set; the final set is a new draw and can be harder.
- The line solver itself is exact: 3000 random small lines checked against brute force, 0 mismatches.
- Larger search budgets were tried and reverted: they did not solve any additional practice puzzle but pushed the runtime past 112s, over the 60s wall. The hard puzzles need a better search heuristic, not more nodes.

## Repository

- `main.ts` — the solver (line DP + propagation + search + CLI).
- `package.json` — metadata (no dependencies).
- `LICENSE` — MIT.
- `.makefun/owner.json` — wallet address for make.fun repo-owner proof.
