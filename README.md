# Rubik's Cube Solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Nadanese93/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Nadanese93/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

Entry for the Make.fun bounty **rubiks-cube-solver-01-run-20261206** — a from-scratch Rubik's Cube solver that reads a 54-letter facelet string per instance and writes a short move sequence (half-turn metric) that solves it.

## How it works

`main.ts` (Node 22, no network, no dependencies) implements Kociemba's two-phase algorithm from scratch:

- **Own cubie model** — corner/edge permutation and orientation tables built from the cube geometry, with a facelet parser (Kociemba order, faces U, R, F, D, L, B) verified against the kit's cube model move by move.
- **Phase 1** reaches the subgroup G1 (corners and edges oriented, middle-slice edges in the middle slice); **phase 2** solves within G1 using only quarter turns of U/D and half turns of R, L, F, B.
- **Pruning tables built at runtime** (twist×slice, flip×slice, twist×flip, corner-perm×slice-perm, edge-perm×slice-perm) — no data files shipped, so the repo stays tiny.
- **Three search stages per cube:** collect shallow G1 nodes first (finds any solution fast), then total-target searches that prove each shorter total unreachable until the two-phase minimum is found (phase-1 depth ≤ 12), then a bounded deeper phase-1 search (depth 13) that catches a few extra moves.
- **Deterministic by construction:** fixed node budgets per instance (never wall-clock time), no randomness — two runs write byte-identical `solution.txt` files.

## Practice results

- **Score 687,565** (baseline two-phase 1.0.0: 585,405) — 10/10 answered, 10/10 solved.
- Average **19.3 moves** (18–20 per instance; par 14–16).
- Runtime **~17.5 s** for all 10 instances on one local CPU (limit 60 s).

```sh
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts
```
