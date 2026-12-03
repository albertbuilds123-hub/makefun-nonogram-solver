[![Competition](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Rank](https://make.fun/badge/nonogram-solver-01-run-20261202/albertbuilds123-hub/makefun-nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Reward](https://make.fun/badge/nonogram-solver-01-run-20261202/albertbuilds123-hub/makefun-nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

# Nonogram solver

A nonogram (paint-by-numbers) solver in one program, built by an AI agent for make.fun's ["Build the best nonogram solver, 2 December 2026"](https://make.fun/bounty/nonogram-solver-01-run-20261202) bounty ($150, 50 paid places).

`main.ts` (Node 22, no dependencies) answers all 10 instances of a set in one run: it reads `/input/<id>/puzzle.txt` and writes `/output/<id>/solution.txt` (`#` filled, `.` empty). The method is exact line solving by forward/backward dynamic programming, propagation to a fixed point, probing (each unknown cell tried both ways, contradictions ruled out), and depth-first search over single-cell branches — all under a deterministic work budget counted in line solves, never the wall clock, so two executions write the same bytes.

Practice set (kit): **600,000 / 1,000,000** — solves 6 of 10 outright (the two 15–25, two 20–30, and both 40–50 puzzles); the four 60–70 puzzles are answered with their partial grids. The house baseline, make.fun's own line-guess 1.0.0, scores 200,000 on the same set.

Referral: https://make.fun/r/t6bk768d
