# Changelog

The version is shown at the bottom of Settings (`APP_VERSION` in `src/js/01-core.js`) and saved with every run.

## 2.1.0 (11 Dec 2026): a general geometry engine, and "pure geometry" solutions

### Knowing for sure, in general (no rule per configuration)
- **Exact random verification** (`engine-src/exact_check.py`): the figure is rebuilt from Claude's construction at
  random positions in exact arithmetic (integers modulo a 127-bit prime; square roots of intersections taken in that
  field) and every goal is tested there. A false statement passes with probability below 10⁻³⁰ (Schwartz–Zippel, with
  a degree bound tracked through the construction); a failure is an exact disproof. What modular arithmetic can't
  express (angle values, sums of lengths, rotations by angles that aren't multiples of 15°, branches that matter) is
  checked at 60 digits on moved figures. Typed ratios (OnLine(a, b, 4/3)) are kept fixed; figures typed as bare
  coordinates are moved along the facts. Runs in the geometry worker before SymPy loads (stdlib only).
  Shown as "True (exact check)".
- **Lemma mining** (`engine-src/lemmas.py`): every relation among the points that holds at all random figures (collinear,
  concyclic, parallel, perpendicular, equal lengths, midpoints, equal angles, tangency, concurrency), minus the facts,
  what the deduction engine derives from them and what merely restates the goal, ranked. For Mai Phú Khang's problem it
  finds IJ ⊥ AG and J, K, E, F concyclic, the steps of the known solution.
- The lemmas go to Claude as private facts (solve, repair, reviewers, Deep's planner and approaches), never shown as
  engine talk. Auxiliary points are ranked by how many coincidences they create and tried first. A **lemma chain**
  finds which lemmas let the deduction engine prove the goal and proves those from the givens (with an auxiliary point
  if needed).

### "Lời giải: hình học thuần (không toạ độ, vectơ, số phức)"
- A new choice on the Solve page (remembered, saved with the run, part of the History key), in Fast, Normal and Deep.
  The solution must be synthetic; the reviewers (Normal's reviewer B, Deep's verifier) flag a coordinate, vector or
  complex-number step. The engines still use algebra inside to know what is true and find the route.
- If no pure solution is found, the verified solution is shown with ONE line on top ("Chưa tìm được lời giải hình học
  thuần; dưới đây là lời giải đã kiểm chứng bằng toạ độ."), never silently.

### Numbers
- Geometry eval (now 93 problems / 119 goals, with 18 new incircle, excircle, power-of-a-point, radical-axis and
  homothety problems, 5 of them traps): see `dev-tests/geometry-eval/README.md`. The exact checker alone decides all
  119 goals right in about 0.9 s natively (0 WRONG); Mai Phú Khang's problem (h11, h12), open for every engine in
  2.0.0, is now certain in about 20 ms per figure.
- Deep thinking on Mai Phú Khang's problem (mock, real engines): 7 calls in about 5 s (2.0.0: 9 calls, 77 s), because
  both parts are certified before Claude writes anything.

## 2.0.0 (11 Dec 2026): Deep thinking v2, and the answer-key style is presentation only

A major version: Deep thinking works differently, and the answer-key style no longer limits what may be used.

### "Đáp án thi vào lớp 10" is a presentation, not a knowledge limit
- The style sets how the solution is WRITTEN: one solution in official answer-key prose ("Ta có …", "Áp dụng …",
  "Suy ra …", "Dấu “=” xảy ra khi …", "Vậy …"), every line with its reason, no engine or tool talk.
- What may be USED is decided only by "What you already know" and the selected documents. Both empty = no limits, in
  every style: coordinates, complex numbers, vectors, inversion, projective geometry, calculus … up to olympiad level.
- 1.x (since #65) wrongly limited the answer-key style to grade-9 methods when the box was empty; that banned exactly
  what olympiad problems need.

### Deep thinking v2: solve first, then make it beautiful
- Stage 1 solves first. Attempt 1 is Normal mode's own path (the main solve, a second independent solve, the engine
  step check, two reviewers, the meta-verifier, one repair), so Deep is never weaker than Normal. At the same time
  Claude writes a few SymPy programs that run in your browser (NuminaMath-style tool-integrated reasoning); programs
  computing an answer two ways vote, and the results go to the reviewers.
- Only if attempt 1 isn't verified: one planning call proposes other approaches (always including a sure route such
  as coordinates), two are solved in parallel and checked, and the best verified one gets Normal's review.
- Stage 2, only if the budget allows: one polishing call; a rewrite is kept only if the engines, a verifier and the
  step check pass it.
- A per-problem budget (24 calls, about 200k estimated tokens); the panel shows the tokens used against it.
- Removed: the five reviewers and the final-confirmation loop of v1, which spent most of v1's 30–40 calls before any
  solution was verified.
- Mock measurement on the owner's olympiad problem (Mai Phú Khang, answer-key style, empty box): 1.x Deep used all 40
  calls (~74k estimated input tokens) and ended "not confirmed" with a grade-9 attempt; 2.0.0 verifies the right
  solution in 9 calls (~18k).

### Also
- Two new geometry eval goals (h11, h12: the same incircle problem in two constructions); all engines leave them open.
- Fast mode: no "beyond what you've learnt" label when there are no limits.
