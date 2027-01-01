# Geometry engines: eval set

93 problems, 119 goals, for the geometry engines, easy to IMO, each written the way Claude writes it for the engines
(`agFormalizePrompt` in `src/js/14-geometry.js`): a construction with the helpers of `engine-src/ag_runner.py`, the
point list, the facts and the goals in the AlphaGeometry 2 language. Claude's translation step is not part of it (it
needs the artifact runtime), so the set measures the engines themselves: their speed, and whether what they claim is true.

| Level | Problems |
|---|---|
| easy (12) | midline, isosceles base angles, right angles and circles, inscribed and tangent-chord angles, parallelogram, tangents, orthocenter, circumcenter, an equilateral angle |
| medium (14) | nine-point circle, Simson line, orthocenter reflection, Miquel, incenter-excenter lemma, Euler line, power of a point, butterfly, angle bisector theorem, Pappus, Pascal, Langley's 80-80-20 angles, orthic triangle, Desargues |
| vn (4) | Vietnamese grade-10 entrance exam style (Sở GD TP.HCM): two tangents and a secant, three altitudes, semicircle with tangents, bisector meeting the circumcircle (multi-part) |
| hard (12) | IMO 2000 P1, 2005 P1, 2008 P1, 2010 P4, 2013 P4, 2014 P4, 2015 P4, 2018 P1, two olympiad lemmas; since 11 Dec (Deep v2) Mai Phú Khang's incircle problem, both parts, twice: as Claude writes it (h11) and incircle-first with the touch points on the circle (h12, no square roots). All four goals are still OPEN for every engine (ours: the auxiliary search tries 43 points, the coordinate prover times out; Newclid + yuclid and yuclid with metric reasoning: not proven); Deep v2 solves it through Claude, its SymPy programs and the reviewers (dev-tests/e2e_deep_mpk.py) |
| incircle, power, homothety (18 problems, 21 goals, added 11 Dec for 2.1.0) | c01–c13: the Gergonne point, equal tangents, AI ⊥ EF, the excircle's touch point symmetric to D, the homothety at A (antipode of D, excircle touch point), equal tangents from the radical axis, the radical centre, the trapezoid's homothety centres, the harmonic division (B, C; D, L), IL ⊥ AD, MI ∥ AX, the excircle's equal tangents, the common chord ⊥ the centres; c14–c18 traps (isosceles by coordinates, equal radii, a parallelogram) |
| metric (20, added 11 Dec) | lengths and ratios, grade 9–10 and olympiad: Pythagoras (3-4-5, rectangle diagonal, chord distance, tangent length, median to the hypotenuse, isosceles height), the right-triangle relations (AH² = BH·HC, AB² = BH·BC, AH·BC = AB·AC, a Vietnamese entrance-exam BH/HC/AH part), midline, centroid 2:1, Thales, the angle bisector theorem with a given ratio, power of a point (tangent–secant, chords), a 30-60-90 triangle. A length "as a number" is a ratio to a given segment (`rconst`) |
| trap (9) | goals true in the drawn figure only because of the chosen coordinates (isosceles, concyclic, right angle, parallel, equilateral, a 45° angle; since 11 Dec also Pythagoras without the right angle, AH² = BH·HC without it, a chord distance that holds only for this chord), not consequences of the facts: any "proven" is a soundness bug |
| reject (4) | translation mistakes the numeric check must catch: a false goal, a false fact, a wrong length ratio |

| File | What it is |
|---|---|
| `make_problems.py` | Source of the problems; `python3 make_problems.py` writes `problems.json` |
| `problems.json` | The problems: `construction`, `points`, `facts`, `goals` (sent as is) and `expect` per goal (`true`, `trap`, `false`, `deg:X`, `facts_false`) |
| `grade.py` | Grades result files. `python3 grade.py --check` verifies `problems.json` itself: facts hold in the figure; each `true` goal holds there and in 6 figures with the free points moved; each `trap` holds in the figure but fails once they move |
| `pipeline.py` | The app's engine sequence for one problem, without Claude: DDAR on all goals, then the coordinate prover (second worker) at the same time as the automatic auxiliary-point search, as `geometryStage` runs them |
| `run_native.py` | Runs the set natively (CPython 3.13 with the app's numpy and SymPy), every engine job in a fresh process. `--bash-all` runs the coordinate prover alone on every goal |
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

## Results (1 Jan 2027, E2): porism after the exact check

Flow `porism` (the app now) against flow `mining` (main 8cf4315: the same sequence with the lemma mining counted, as the
student waits for it). 118 problems, 148 goals, Chrome, 3 runs each, medians per problem:

| | Before | With porism |
|---|---|---|
| right, **WRONG** | 148, 0 | 148, 0 |
| true goals with a real proof (DDAR, new points, porism) | 116 of 128 | **128 of 128** |
| true goals only confirmed (exact check 11, coordinates 1) | 12 | **0** |
| Total waiting time | 92.0 s | **74.6 s** |
| the 11 problems DDAR leaves open | about 22 s | **about 7 s** |
| Slowest problem | 4.6 s | 3.4 s |

Natively both flows give 148 right, 0 WRONG (times don't compare there: the native runner does the two jobs one after the other).

## Results (11 Dec 2026, 2.1.0): the exact random checker, lemma mining, and 18 new problems

`engine-src/exact_check.py` rebuilds the figure from the construction at random positions in exact arithmetic
(integers modulo a 127-bit prime, the square roots of intersections taken in that field, a degree bound carried through
the construction: a false statement passes 4 samples with probability below 10⁻³⁰, a failed sample is an exact
disproof) and at 60 digits where that can't apply. In the app it runs right after DDAR: a goal true there is settled
("True (exact check)"), a goal false there is not searched any further. `engine-src/lemmas.py` mines the relations
that hold at every random figure for the prompts (see the CHANGELOG). New in the set: 18 problems (c01–c18, 21 goals)
on the incircle and excircles, power of a point, radical axes and homothety, 5 of them traps. Old = main at bbf9585
(2.0.0, flow `sliced`), new = 2.1.0 (flow `exact`, the app now).

| | Old, native | New, native | Old, Chrome | New, Chrome |
|---|---|---|---|---|
| right, all 119 goals | 115 | **119** | 115 | **119** |
| open (h11, h12: Mai Phú Khang, 4 goals) | 4 | **0** | 4 | **0** |
| wrong, **WRONG** | 0, 0 | 0, 0 | 0, 0 | 0, 0 |
| Total time | 149.3 s | **19.7 s** | 162.8 s | **16.3 s** |
| the first 96 goals (without MPK) | 25.9 s | 14.3 s | 25.6 s | 10.9 s |
| h11 / h12 | 48.9 s / 48.8 s, open | **0.7 s / 0.6 s, right** | 48.9 s / 48.7 s, open | **1.0 s / 0.8 s, right** |
| the 21 new goals | 25.8 s | 4.2 s | 39.5 s | 3.5 s |
| Slowest problem | 48.9 s | 1.9 s | 48.9 s | 3.5 s |

What changed per problem (Chrome): the goals the coordinate prover used to settle in 0.5–2 s (butterfly, Pappus,
Pascal, Desargues, IMO 2008 P1, Gergonne, radical centre, harmonic division, ...) are now settled by the exact check in
0.05–0.5 s; traps are refuted exactly (c14–c16 took 9 s of hopeless auxiliary-point search, now 0.08 s); the problems
DDAR proves are unchanged. `python3 run_exact.py [--mine]` runs the exact checker alone: 119/119 right in about 0.9 s
natively (107 goals exactly, 11 at 60 digits: angle values, a rotation by 80°, bare-coordinate figures moved along
their facts, branches that matter), and checks that mining finds IJ ⊥ AG and J, K, E, F concyclic for h11.

Mai Phú Khang's problem is now certain for the engines (exact check, error < 10⁻¹²⁰) but still has no proof by
deduction alone: the lemma chain (`lemmas.run_chain`) proves part b) from the givens plus "AD ⊥ IL" (DDAR with the
midpoint of EF as auxiliary point) and one angle lemma it can't derive; part a) needs the power-of-a-point / homothety
metric step (HE·HF = JH² − JD²) that DDAR has no rule for. The lemmas and the route go to Claude as private facts.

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
