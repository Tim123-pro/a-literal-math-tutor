# Changelog

The version is shown at the bottom of Settings (`APP_VERSION` in `src/js/01-core.js`) and saved with every run.

## 2.1.0 (11 Dec 2026): a general geometry engine, and "pure geometry" solutions

### The geometry engine knows what is true before it looks for a proof
- **Exact random verification** (`engine-src/exact_check.py`): every goal is decided at random figures of the
  construction, with every free number moved (those whose move keeps the givens true). When every step is rational
  (midpoints, feet, intersections, circumcentres, second intersections through a known point, points on circles,
  and an incentre of a free triangle, which is rebuilt incircle-first) the figure is computed exactly modulo the
  prime 2^127 − 1, so a goal is an exact identity check with a proven error bound (Schwartz–Zippel); otherwise
  60-digit figures. All 123 eval goals decided right in 0.8 s; a "trap" (true only because of the drawn
  coordinates) is rejected in about 0.1 s.
- **Lemma mining** (`engine-src/lemma_mine.py`): relations true at every random figure (collinear, concyclic,
  parallel, perpendicular, equal lengths, midpoints, equal ratios and angles, tangency, concurrency), each confirmed
  exactly; auxiliary points ranked by the relations they unlock. For Mai Phú Khang's problem it finds IJ ⊥ AG.
- **Lemma by lemma** (DDAR mode `chain`): lemmas that come earlier in the construction than a goal are assumed, with
  one ranked auxiliary point; DDAR then proves the goal from them, and tries to prove them too. Mai Phú Khang's
  part a) reduces to the single lemma IJ ⊥ AG with D′ (second intersection of DH with the incircle).
- **What Claude is told**: the route and up to 12 verified facts (the ones that don't follow directly from the givens
  starred), as private notes; never mentioned in the solution.
- **Faster certainty**: goals certified exactly skip the 40 s coordinate prover. Mai Phú Khang's two goals, open
  for every engine before (49 s each, Newclid too), are now certified in 0.1 s and done in 31–35 s in Chrome.
- Eval in Chrome (Pyodide 0.29.5), old = main 2.0.0: 98 goals 94 → 98 right, 122 s → 86 s, slowest 48.8 s →
  34.8 s; 25 new goals (incircle, excircle, power of a point, radical axis, homothety, 6 traps/wrong translations)
  25 → 25 right, traps 2–4 s → 0.1 s. WRONG: 0 before and after.

### "Lời giải: hình học thuần" (pure geometry)
- A new choice on the Solve page, remembered and saved with the run (and in the cache key), in Fast, Normal and
  Deep: the written solution must be synthetic (no coordinates, vectors or complex numbers). Solving, repair,
  Deep planning/polish and the exam-format rewrite are told so; Normal's reviewers, Deep's verifier and the
  meta-verifier treat such a step as a breach, so it gets repaired. The engines still use algebra internally.
- When no pure solution is found, one line says so above the verified solution: "Chưa tìm được lời giải hình học
  thuần; dưới đây là lời giải đã kiểm chứng bằng toạ độ."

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
