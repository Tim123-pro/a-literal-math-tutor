# Changelog

The version is shown at the bottom of Settings (`APP_VERSION` in `src/js/01-core.js`) and saved with every run.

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
