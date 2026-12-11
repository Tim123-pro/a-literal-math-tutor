# Geometry engines: eval set

92 problems, 123 goals (98 until 2.1.0, plus 25 in the `general` level and its traps), for the geometry engines, easy to IMO, each written the way Claude writes it for the engines
(`agFormalizePrompt` in `src/js/14-geometry.js`): a construction with the helpers of `engine-src/ag_runner.py`, the
point list, the facts and the goals in the AlphaGeometry 2 language. Claude's translation step is not part of it (it
needs the artifact runtime), so the set measures the engines themselves: their speed, and whether what they claim is true.

| Level | Problems |
|---|---|
| easy (12) | midline, isosceles base angles, right angles and circles, inscribed and tangent-chord angles, parallelogram, tangents, orthocenter, circumcenter, an equilateral angle |
| medium (14) | nine-point circle, Simson line, orthocenter reflection, Miquel, incenter-excenter lemma, Euler line, power of a point, butterfly, angle bisector theorem, Pappus, Pascal, Langley's 80-80-20 angles, orthic triangle, Desargues |
| vn (4) | Vietnamese grade-10 entrance exam style (Sở GD TP.HCM): two tangents and a secant, three altitudes, semicircle with tangents, bisector meeting the circumcircle (multi-part) |
| hard (12) | IMO 2000 P1, 2005 P1, 2008 P1, 2010 P4, 2013 P4, 2014 P4, 2015 P4, 2018 P1, two olympiad lemmas; since 11 Dec (Deep v2) Mai Phú Khang's incircle problem, both parts, twice: as Claude writes it (h11) and incircle-first with the touch points on the circle (h12, no square roots). All four goals are still OPEN for every engine (ours: the auxiliary search tries 43 points, the coordinate prover times out; Newclid + yuclid and yuclid with metric reasoning: not proven); Deep v2 solves it through Claude, its SymPy programs and the reviewers (dev-tests/e2e_deep_mpk.py) |
| metric (20, added 11 Dec) | lengths and ratios, grade 9–10 and olympiad: Pythagoras (3-4-5, rectangle diagonal, chord distance, tangent length, median to the hypotenuse, isosceles height), the right-triangle relations (AH² = BH·HC, AB² = BH·BC, AH·BC = AB·AC, a Vietnamese entrance-exam BH/HC/AH part), midline, centroid 2:1, Thales, the angle bisector theorem with a given ratio, power of a point (tangent–secant, chords), a 30-60-90 triangle. A length "as a number" is a ratio to a given segment (`rconst`) |
| general (12, added 11 Dec, 2.1.0) | incircle and excircle tangent lengths, touch points symmetric about the midpoint, power of a point (two secants, two chords, tangent squared), radical axis (equal tangents, the radical centre), homothety at A (the diametrically opposite point of D, MI ∥ AX), tangents OM·OP = r², the circle on AI, Spieker centre on GI |
| trap (9 + 4) | goals true in the drawn figure only because of the chosen coordinates (isosceles, concyclic, right angle, parallel, equilateral, a 45° angle; since 11 Dec also Pythagoras without the right angle, AH² = BH·HC without it, a chord distance that holds only for this chord), not consequences of the facts: any "proven" is a soundness bug |
| reject (4) | translation mistakes the numeric check must catch: a false goal, a false fact, a wrong length ratio |

| File | What it is |
|---|---|
| `make_problems.py` | Source of the problems; `python3 make_problems.py` writes `problems.json` |
| `problems.json` | The problems: `construction`, `points`, `facts`, `goals` (sent as is) and `expect` per goal (`true`, `trap`, `false`, `deg:X`, `facts_false`) |
| `grade.py` | Grades result files. `python3 grade.py --check` verifies `problems.json` itself: facts hold in the figure; each `true` goal holds there and in 6 figures with the free points moved; each `trap` holds in the figure but fails once they move |
| `pipeline.py` | The app's engine sequence for one problem, without Claude: DDAR on all goals, then the coordinate prover (second worker) at the same time as the automatic auxiliary-point search, as `geometryStage` runs them |
| `run_native.py` | Runs the set natively (CPython 3.13 with the app's numpy and SymPy), every engine job in a fresh process. `--bash-all` runs the coordinate prover alone on every goal |
| `run_exact.py` | The exact checker (`engine-src/exact_check.py`) alone on every goal: true goals true, traps and false goals false, angles right |
| `run_newclid.py` | Runs the set through Newclid natively, for comparison (not part of the app; see "Newclid" below) |
| `run_browser.py`, `bench.html` | Run the set in real Chrome through two copies of the app's own engine worker and Pyodide 0.29.5 from `pyodide/`: the numbers students get |

## Verdicts (per goal)

- **right**: a theorem proven (by DDAR from the givens, with an automatic auxiliary point, or by coordinates); a certified angle that is right; for a trap or a false goal, not proven / flagged false.
- **unsure**: numeric evidence only (the coordinate prover's "verified": true at random figures to 22+ digits, no proof).
- **open**: not settled.
- **wrong**: numeric evidence for something false.
- **WRONG**: marked proven but not a theorem, or a wrong certified angle. The worst case, because Claude is told it is certain.

`wall` is what the student waits for: from the DDAR pass until the stage can go on.

## Running it

```
pip install sympy==1.13.3 numpy==2.2.5 mpmath==1.3.0       # natively, the app's versions
python3 grade.py --check
python3 run_native.py ../../engine-src /tmp/native.json && python3 grade.py /tmp/native.json

# in Chrome (needs Playwright and node); ROOT = /home/claude by default
ln -s "$PWD/../../pyodide" /home/claude/pyodide; ln -s "$PWD" /home/claude/geometry-eval; cp -r ../../engine-src /home/claude/engine-new
python3 -m http.server 8770 --bind 127.0.0.1 --directory /home/claude &
python3 run_browser.py engine-new /tmp/chrome.json && python3 grade.py /tmp/chrome.json
```

`--quick` gives Quick mode's budgets. `--only m08,h04` runs some problems. `--flow v1` runs the app's sequence as it was
before the sliced auxiliary-point search (use it for engines from before that change).

## Results (11 Dec 2026, 2.1.0): the general geometry engine

`pipeline.py` follows the app since 2.1.0 (`--flow general`, the default): after DDAR, one algebra-engine call
(`mode: general`: the exact check of every goal, lemma mining, auxiliary points ranked by what they unlock); goals
certified exactly skip the coordinate prover; per open goal the auxiliary-point search runs, and after its first 3 s
the lemma chain (`ag_runner` mode `chain`); a certified goal only gets the chain unless `--pure` (the pure-geometry
option); what is still open but certified counts as proven ("identity"). Old = main 2.0.0 (bbf9585) with
`--flow sliced`. Chrome, Pyodide 0.29.5:

| | Old | New |
|---|---|---|
| right, the 98 goals | 94 (h11, h12 open) | **98** |
| right, the 25 new goals | 25 | 25 |
| open, wrong, **WRONG** | 4, 0, 0 | 0, 0, 0 |
| Total, 98 goals | 122.1 s | **86.1 s** |
| Total, 25 new goals | 17.1 s | 13.6 s |
| Slowest problem | 48.8 s (h11, open) | 34.8 s (h11, proven) |
| Mai Phú Khang h11 / h12 | 48.8 s / 48.8 s, both parts open | 34.8 s / 30.9 s, a) reduced to IJ ⊥ DH with D′ and certified, b) certified |
| Traps (t06, g13–g16) | 2.2–3.7 s, not proven | 0.08–0.13 s, rejected as "fails when the figure moves" |

Natively: 98 goals 94 → 98 right, 127.4 s → 74.0 s, slowest 49.1 s → 24.3 s. Slower than before: g08 (1.9 s → 9.0 s
in Chrome) and h01 (3.3 s → 8.2 s): the chain looks for a route for a goal the coordinate prover or a later auxiliary
point settles; certified goals cost at most the chain's 12 s (6 s in Quick).

The exact checker alone (`run_exact.py`): 123/123 decided right in 0.8 s natively (98 goals: 0.7 s), every goal under
0.1 s; 83 goals by exact checks modulo 2^127 − 1 (true ones as identities) (including h11/h12, error bound below 10^-90), the rest with
60-digit figures; rigid problems typed as numbers are checked at the drawing only.

Mai Phú Khang, what the engines know now: both goals TRUE (exact, 0.07 s); mined lemma IJ ⊥ AG (and IJ ⊥ DH);
with the auxiliary point D′ = second intersection of DH with the incircle, DDAR proves part a) from that lemma
(JD = JD′, J, K, D, D′ concyclic, power of H); the lemma itself and part b) have no synthetic proof from the engines
(the auxiliary-point search tried 83 points on the lemma), so they are certified algebraically.

## Results (11 Dec 2026): the angle bisector theorem in DDAR, and the metric problems

AlphaGeometry 2's DDAR has no rule for the angle bisector theorem, so the bisector problems needed the coordinate prover
(m09) or stayed open when the construction gave the ratio only numerically (l10). `search_bisectors` in
`engine-src/ddar.py` adds it, both ways (the bisector gives DB/DC = AB/AC, and that ratio gives the bisector), for
the internal and the external bisector, looking only at configurations where the relation holds in the figure; the
idea is Newclid's rules r11/r12. Old = main at 85bed4e, new = with the rule. Chrome, Pyodide 0.29.5, runs 2–3 of 3
(run 1 warms the browser cache):

| | Old | New |
|---|---|---|
| right, all 94 goals | 93 (l10 open) | **94** |
| right, the first 66 goals | 66 | 66 |
| right, the 28 new goals | 27 | **28** |
| open, wrong, **WRONG** | 1, 0, 0 | 0, 0, 0 |
| Total, 66 goals | 23.7 s / 23.2 s | 23.0 s / 23.3 s |
| Total, 28 new goals | 3.2 s / 2.7 s | 2.6 s / 2.8 s |
| Slowest problem | 3.4 s / 3.3 s | 3.2 s / 3.2 s |
| m09 angle bisector theorem | 0.42 s, by coordinates | **0.01 s**, by DDAR |
| l10 bisector with AB:AC = 2:3 | open | **0.01 s**, by DDAR |

Natively the totals are the same within noise (31.0/30.2 s old, 31.2/30.9 s new for 94 goals); the new step costs
about 12 ms over the 36 closures of IMO 2005 P1's auxiliary-point search. The metric problems are solved as follows
(new engines, Chrome): 16 goals by DDAR from the givens (the right-triangle relations, the entrance-exam BH/HC/AH
part, power of a point, midline, centroid, Thales, the bisector theorem), the Pythagoras-type ones with an automatic
auxiliary point (6) or by the coordinate prover when it finishes first (2), traps and the reject all right.

### Newclid

[Newclid](https://github.com/Newclid/Newclid) 3.0.1 (Apache-2.0, AlphaGeometry's successor: DDARN, metric rules, a C++
engine "yuclid") was measured with `run_newclid.py`, natively (same 94 goals, our coordinates):

| Engine | right of 94 | first 66 | new 28 | WRONG | time |
|---|---|---|---|---|---|
| ours (new) | **94** | 66 | 28 | 0 | 23 s + 2.7 s in Chrome |
| Newclid 3.0.1 + yuclid, as installed | 76 | 58 | 18 | 0 | ~0.03 s a problem + 1.1 s Python start |
| yuclid program alone, metric reasoning on | 83 | 58 | 25 | 0 | 7.4 s in all, slowest 0.27 s |
| Newclid pure Python (the part Pyodide could run) | — | 4 of the first ~30 goals, 13 problems crash | — | 0 | 1–45 s a problem |

Newclid as installed has its metric reasoning switched off (its adapter passes `--disable-ar-dist
--disable-ar-squared --disable-eqn-statements --disable-ar-sin` to yuclid; switching them on makes Newclid fail to
read yuclid's output). The yuclid program alone then proves Pythagoras-type goals in milliseconds, but it can't run in
the app: it is a native program Newclid starts with `subprocess`, its C++ source isn't in the published packages, and
an Emscripten build wasn't possible from here. The pure-Python path fails on the simplest problems in 3.0.1 (bugs in
the AR deductor and the rule matcher; the metric rules raise NotImplementedError). In Chrome it loads (pydantic,
scipy, matplotlib, pyyaml from Pyodide, symengine and pyvis stubbed: about 28 MB more to download, 11 s to import),
proves e08 and fails e02 (isosceles base angles).

Not proven by ours but by the yuclid program alone: nothing now (l10 was the only one). Proven by ours, not by it:
e12, m10, m11, m12, m14, h04 (2), l07, l08, l13.

## Results (9 Dec 2026, Chrome, Pyodide 0.29.5, mean of 3 runs each)

Old means main at cb266b6. New means main plus the three geometry engine pull requests: the coordinate prover with
exact sparse arithmetic, the sliced auxiliary-point search, and plain-arithmetic numerics in DDAR.

| | Old | New |
|---|---|---|
| right (of 66 goals) | 62–63 | **66** (every run) |
| unsure (coordinate prover "verified" only) | 3–4 | 0 |
| open, wrong, **WRONG** | 0 | 0 |
| Total engine time, 49 problems | 274.4 s | **29.4 s** |
| Median / 90th percentile per problem | 0.30 s / 45.2 s | 0.17 s / 2.0 s |
| Slowest problem | 46.6 s | 4.7 s |
| Problems over 10 s | 6 | 0 |

Quick mode (25 s search, 20 s coordinate prover): old 62 right, 3 unsure, 1 open, 168.1 s, slowest 31.4 s; new 66 right,
25.7 s, slowest 3.7 s. Natively (CPython): old 65 right, 1 unsure, 213.6 s, slowest 45.6 s; new 66 right, 22.0 s, slowest 2.1 s.

The problems that changed:

| Problem | Old | New |
|---|---|---|
| h04 IMO 2008 P1 (2 goals) | 46.6 s, unsure: the coordinate prover's exact proof ran out of time | 2.8 s, proven by coordinates |
| m08 Butterfly | 45.7 s, unsure | 2.0 s, proven by coordinates |
| m11 Pascal | 45.6 s, unsure | 2.0 s, proven by coordinates |
| m14 Desargues | 45.3 s, proven by coordinates (the search ran out its 45 s first) | 1.7 s |
| m10 Pappus | 45.2 s, proven by coordinates (same) | 1.7 s |
| h08 IMO 2018 P1 | 16.0 s, proven with an auxiliary point | 0.9 s, proven by coordinates |
| h01 IMO 2005 P1 | 7.4 s, auxiliary point | 4.7 s, the same point |
| t06 trap (45° by coordinates) | 6.6 s, not proven (right) | 4.3 s, not proven |

The coordinate prover alone on all 66 goals (`--bash-all`, natively): old 42 proven, 3 only verified (Miquel 21.3 s,
butterfly 21.5 s, IMO 2018 P1 8.1 s), 9 goals it couldn't read (IMO 2015 P4: a nested helper call; the two-tangent
problem: a helper point not in the point list; Langley: `aconst` measured the wrong way round; three problems typed as
bare coordinates); new 50 proven, 0 verified, only the three bare-coordinate problems unreadable (by design: their facts
hold only at the typed numbers), slowest 4.2 s (IMO 2015 P4), all others under 0.3 s. Traps: refuted by both.

DDAR's numerics alone, in Chrome on 10 DDAR-heavy problems: the first pass 36% faster, the auxiliary-point search 52%
more candidates per second, the same candidates tried.

In the app on a first visit (`dev-tests/e2e_geo_coords.py`, Pappus, real engines, mock Claude, engine download
included), the solution prompt went out after 53.8 s before and 9.1 s after.

Not changed: engine loading (6.9–9.6 s with files from the local server, the same for both).
