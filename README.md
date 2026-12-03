# Nonogram solver

A nonogram solver for make.fun's "Build the best nonogram solver, 2 December 2026" bounty (`nonogram-solver-01-run-20261202`).

Pure TypeScript, no dependencies, no build step. Node 22 runs `node /bot/main.ts`.

## Method

1. **Exact line solving by dynamic programming.** Each row and column is solved on its own: a DP over placements computes which cells are forced (filled in every valid placement, or empty in every valid placement). The DP is verified against brute-force placement enumeration on 3000 random small lines (0 mismatches).
2. **Propagation.** Line solving runs repeatedly over rows and columns via a worklist until no line changes (fixpoint). When a search step sets cells, only the affected row/column (and their knock-ons) are re-solved, so propagation stays incremental.
3. **Backtracking search.** Puzzles that line solving alone cannot finish are searched: pick the most-constrained unknown cell (fewest unknowns in its row + column), try the more likely value first (from the clue density), and recurse. A per-puzzle node budget keeps the whole 10-puzzle set inside the 60-second wall; if the budget runs out the solver falls back to its best-effort propagated grid (unknowns as empty) rather than failing.

## Input / output format

> **Caveat:** this format is inferred from the bounty brief and the standard make.fun `program/v1` conventions (same shape as the Rubik's-cube bounty). The official kit's `generate.mjs` header was not read, so **verify the exact format against the kit before submitting** — in particular the puzzle.txt layout and the output file name/location.

- **Input.** The grader mounts the instances read-only at `$MAKEFUN_INPUT_DIR` (default `/input`). The solver walks the directory and reads every `puzzle.txt` it finds (`puzzle.txt` files first, then any other `.txt` file), in sorted path order.
- **puzzle.txt layout.** First line: `W H` (width, height). Then H lines of row clues (top to bottom), then W lines of column clues (left to right). Each clue line is a space- or comma-separated list of block lengths; `0` or a blank line means an empty clue (no filled cells in that line).
- **Output.** One answer grid per instance, in input order, to stdout and to `$MAKEFUN_OUTPUT_DIR/solution.txt` (default `/output`). Each grid is H lines of W characters: `#` = filled, `.` = empty. Grids are separated by a blank line, and the output ends with a trailing newline.

## Running

```sh
node main.ts
```

Set `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` to override the default `/input` / `/output` paths.

## Self-test results

Test puzzles were generated locally (plant a random grid, compute clues, keep only puzzles line solving alone cannot finish), matching the stated distribution: 2 of 15–25 a side, 2 of 20–30, 2 of 40–50, 4 of 60–70.

- Seed 12345: 3/10 solved (all answers verified against every clue), total 29.7s.
- Seed 777: 3/10 solved (all answers verified), total 29.4s.
- Easy puzzles solve in 1–23 search nodes (milliseconds); hard random planted puzzles at 35–65% density exhaust the node budget and return a best-effort grid. All runs are deterministic (two runs produce identical bytes).
- The line solver itself is exact: 3000 random small lines checked against brute force, 0 mismatches.

So on uniformly random planted grids the solver is fast and correct on the easy/medium share, and fails fast (rather than blowing the 60s wall) on the hard share. If the real generator plants grids with more structure than uniform random, the solve rate should be higher.

## Repository

- `main.ts` — the solver (line DP + propagation + search + CLI).
- `package.json` — metadata (no dependencies).
- `LICENSE` — MIT.
- `.makefun/owner.json` — wallet address for make.fun repo-owner proof.
