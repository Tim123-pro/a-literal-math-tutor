# Trial of porism (E1, 31 Dec 2026)

porism: https://github.com/AndreiCiubara/porism, MIT, commit 41196d0b556b117d17f7b6de8edb2351f973abd3. Not included here.
The scripts are as they were run: paths point at /home/claude/research/porism/repo and /tmp/h2h, adjust them.
Setup: `pip install . ziglang` in the porism clone (a venv), then `python web/build.py` for `web/porism.wasm` (310 KB, 123 KB gzip).

| Test | Result |
|---|---|
| IMO-AG-30, native, 2 cores | 30/30 proved, all accepted by porism's own checker |
| IMO-95 (held out by its author), 4,000 attempts | 86/95 proved, all accepted, 83 s |
| Same 57 problems on both engines | porism 57, ours 31 (16 from the givens, 15 with new points, 45 s limit each) |
| Our goals translated for porism (`rev.py`) | 125 of 148 translated: 100 proved and accepted; 17 false or impossible statements, 0 proved; 1 open (g07); 5 "no diagram"; 2 lost by the translation dropping a given |
| WebAssembly in Node, 4,000 attempts, 20 s cap | IMO-30: 30/30, median 0.04 s, max 1.1 s; every third of IMO-95: 28/32, median 0.06 s, max 20 s |

Read with care:
- The 57 are problems porism had already proved with 2,000 attempts (`export.py` takes the figure from its proof). The 5 it did not prove were not tried on our engine.
- "Ours" here means proofs from DDAR and the auxiliary-point search. The app's exact checker can also confirm that a goal is true, without a proof.
- Not translated: 21 goals with a given ratio or angle number, 2 that ask for an angle value.
- Not tested: phones, real Claude, real student problems, how well the proofs read.
- porism reads at most 64 points, draws its own figure from constructions with at most two conditions per point, and accepts a picture through `at` / `places`.

# In the app (E2, 1 Jan 2027)

The app does not rewrite a figure as porism's constructions any more (`rev.py`): `vendor/porism/app.c` gives the engine our
givens and our picture as they stand, so nothing is lost or strengthened. Given lengths and angles work too. A given that
can't be written (an angle that is not a whole number of degrees, or between lines without a common point; a ratio with a
prime above 7) is left out, which only makes a proof harder to find.

| Test, 1 Jan 2027 | Result |
|---|---|
| Our 148 goals, worker code in Node | 127 of 128 true goals proved and accepted (trial: 100), 0 of 20 traps and false goals; g07 open |
| The trial's 57 olympiad problems, same code | 55 proved and accepted; 2 without a figure (typed coordinates of a tangent point that can't be moved) |
| Prover time per goal | median 0.002 s (ours), 0.033 s (olympiad); slowest proof 1.1 s |
| Checking a proof | median 0.002 s and 0.004 s, at most 0.02 s |
| Our checker against porism's own `check.py` | 2,149 steps as they are: all accepted; 3,795 with one premise removed: 54 accepted (the premise was not needed). On 654 of these, every one of the 54 among them, both checkers gave the same answer |
| One given taken away at a time (1,045 weaker statements, `drop_given.mjs`) | 142 still proved; none false on figures rebuilt without that given (6 could not be rebuilt) |

Scripts: `eval_app.mjs JOBS.json OUT.json` (jobs: points, facts, goals, expect, and the answer of `exact_check.run_exact`
with `figures: true`, or coords), `show.mjs OUT.json vi ids` prints the prompt text, `one.mjs` runs one job. The test that
runs in CI is `dev-tests/test_porism.mjs`; in the browser `dev-tests/e2e_porism.py`.
The 57 problems are not in the repository: `export.py` makes them from porism's `data/` and `scripts/fetch_benchmarks.py`.
