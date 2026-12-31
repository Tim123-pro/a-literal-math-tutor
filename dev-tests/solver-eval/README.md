# Number and algebra solver: eval set

148 problems for the algebra solver (`engine-src/solver.py`), easy to olympiad, each with a known answer:
equations (radicals, absolute values, logs, exponentials), systems, parameter problems ("find m"), inequalities
(solve and prove), minimum and maximum, sums, limits and nested radicals, sequences, integer equations and number
theory, counting, and one functional equation.

Each problem is stored as the **task Claude writes** for the solver (`solverPrompt` in `src/js/03-algebra-solver.js`),
so the set measures the engine itself: its speed, and whether its answer and its confidence are right. Claude's
translation step is not part of it, since it needs the artifact runtime.

| File | What it is |
|---|---|
| `problems.json` | The problems: `task` (sent to the solver as is) and `expect` (the known answer) |
| `grade.py` | Grades result files. `python3 grade.py --check` verifies `problems.json` itself (every expected solution is plugged into the original equation at 40 digits) |
| `run_native.py` | Runs the set natively (CPython with the app's SymPy 1.13.3), one process per problem. Fast for iterating |
| `run_browser.py`, `bench.html`, `extract_worker.js` | Run the set in real Chrome through the app's own engine worker and Pyodide 0.29.5 from `pyodide/`: the numbers students get |
| `selftest_native.py` | The app's built-in algebra self-test (`src/data/selftest-suite.json`), natively, with the app's pass rule |

## Verdicts

- **right**: the answer matches and the engine marked it settled (exact, proven or computed).
- **unsure**: the answer matches, but the engine gave it as evidence only (numeric, or a pattern from small cases).
- **open**: no answer (error, timeout, not settled).
- **wrong**: the answer is wrong, but the engine flagged it as numeric evidence.
- **WRONG**: the answer is wrong and marked settled. This is the worst case, because Claude is told an exact result is certain.

## Running it

```
pip install sympy==1.13.3 numpy==2.2.5 mpmath==1.3.0       # natively, the app's versions
python3 grade.py --check
python3 run_native.py ../../engine-src /tmp/native.json && python3 grade.py /tmp/native.json

# in Chrome (needs Playwright and node); ROOT = /home/claude by default
ln -s "$PWD/../../pyodide" /home/claude/pyodide; ln -s "$PWD" /home/claude/solver-eval; cp -r ../../engine-src /home/claude/engine-new
python3 -m http.server 8770 --bind 127.0.0.1 --directory /home/claude &
python3 run_browser.py engine-new /tmp/chrome.json && python3 grade.py /tmp/chrome.json
```

`--seconds 14` gives Quick mode's budget (Normal is 30). `--only eq07,pm07` runs some problems.

## The iq problems (31 Dec 2026, step E3)

`iq01`–`iq23` were written before the exact subdivision engine (`engine-src/diffsub.py`) was built: 14 true inequalities
(bounded variables, ordered variables, equality at an uneven point, abc = 1, a radical one) and 9 false ones, most of
them false only next to one point; `iq20` is a strict inequality that is an equality at a = b = c. Report them apart
from the 125 older problems. Unit tests, traps and random polynomials: `python3 dev-tests/test_diffsub.py`.

| | old 125: right / unsure / WRONG | iq01–iq23: right / unsure / WRONG | time, old 125 / iq |
|---|---|---|---|
| 2.21.0, Chrome (2 runs) | 119 / 6 / 0 | 13 / 9 / 1 | 51.7, 49.1 s / 23.9, 23.5 s |
| with E3, Chrome (2 runs) | 122 / 3 / 0 | 23 / 0 / 0 | 46.4, 46.1 s / 6.1, 6.6 s |

The 3 left unsure are counting patterns (evidence by design).

## Results (9 Dec 2026, Chrome, Pyodide 0.29.5, mean of 3 runs each)

Old means main at 12baed6. New means main plus the five solver pull requests (fast numeric evaluation, parameter
scan, real roots, fast sequences, exact inequality boundaries).

| | Old | New |
|---|---|---|
| right | 71 | **74** |
| unsure (evidence by design: 3 counting patterns, 1 olympiad inequality without a certificate) | 4 | 4 |
| open | 1 | 0 |
| wrong | 1 | 0 |
| **WRONG** | **1** | **0** |
| Total engine time, 78 problems | 49.0 s | **18.3 s** |
| Median / 90th percentile per problem | 0.17 s / 1.02 s | 0.08 s / 0.56 s |
| Slowest problem | 20.5 s | 1.7 s |
| Problems over 1 s | 9 | 2 |

Quick mode (14 s budget) gives the same verdicts: old 71 right, 1 WRONG; new 74 right, 0 wrong.

The problems that changed:

| Problem | Old | New |
|---|---|---|
| pm07 find m: x² − mx + 1 ≥ 0 for every x > 0 | WRONG, 20.5 s: "m ∈ (−∞, ∞)" (the scan ran out of time half-way) | right, 0.07 s: m ≤ 2 |
| sq03 a(2024) of a(n) = 1/(1 − a(n−1)) | right, 3.1 s | right, 0.01 s |
| in03 √(x + 2) > x | right, 3.2 s | right, 0.55 s |
| eq10 log₂x + log₂(x − 2) = 3 | right, 1.5 s | right, 0.08 s |
| eq16 √x + √(x+7) + 2√(x²+7x) = 35 − 2x | right, 1.7 s | right, 0.34 s |
| eq07 √(3x − 2) + √(x − 1) = 3 | right, 1.1 s | right, 0.08 s |
| eq03 √(x + 3) = x − 3 | right, 0.84 s | right, 0.06 s |
| eq06 √(x + 5) + √x = 5 | right, 0.63 s | right, 0.06 s |
| in05 2ˣ > x + 1 | wrong: "[−60, 0] ∪ [1.02, 60]" | right: (−∞, 0) ∪ (1, ∞), boundaries checked exactly |
| sy06 x² + y = 7, x + y² = 11 | open: TypeError (roots written with i) | right, 1.7 s: all four solutions, exact and real |

Not changed: loading Pyodide and SymPy took 5.6 to 6.4 s with files cached, the same for both.
