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
