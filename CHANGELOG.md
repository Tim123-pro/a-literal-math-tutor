# Changelog

## 2.22.0 (2 Jan 2027): placement test, mistake loop, routine problems without Claude

- **Placement test** (Hub, #155): 10 or 15 short questions chosen from the topic map find what is solid, what to
  review and what to learn next. Optional, resumable, 0 Claude calls. 423 original questions on 137 topics, every
  answer checked by the algebra engine. The result is limited evidence that later work overrules.
- **Fix your mistakes** (Hub, #157): see your own error, get 3 of the same kind right in a row, then be asked again
  after 2, 7 and 21 days. 0 Claude calls; one light call only when the student asks for an explanation. Right work on
  an advanced topic now counts as a partial review of the topics under it.
- **Topic map** (#152): 266 topics from grade 6 to the chuyên entrance exam and olympiad basics, with prerequisites,
  exam weight and typical mistakes. "Teach me a new method" suggests the next topic from it.
- **Routine exam problems** (#154, #156): quadratic and biquadratic equations, Viète, find m, systems of two, … are
  solved and checked by the engine with no Claude call, in Vietnamese and English. A button lets Claude solve them
  instead, and a setting turns it off.
- **Inequalities** (#153): two new exact methods (difference substitution, Bernstein subdivision) and power weights;
  solver eval 119 → 122 of 125. Vietnamese notes for the new certificates in the step check.
- **Fixed** (#153): a strict inequality (>) that is an equality at some point was reported as proven.
- Gemini builds: prompt order measured, nothing to gain, prompts unchanged (#159).
- Not tried yet with real students, and the placement and review numbers come from simulated students only.

## 2.21.0 (24 Dec 2026): Grading works, marks tied to the key (grading audit, finding 4)

- Every marking item of the key gets a short id (k1, k2, …). The grader names the key item it awards, and the marks
  of that item come **from the key**: a grader that copied a 0.5 item as 0.75 can no longer give 0.75; the same key
  item awarded twice counts once; an official grading lists the key items it didn't award, at 0.
- A judged part (another route) is now the **sum of its items**, like an official one; it used to be the grader's own
  total, unchecked. When the grader's total differs by more than 0.25, the part is flagged for the teacher
  ("the grader's own mark was …, the mark follows the items").
- Gradings without ids (older saved results) keep exactly their old marks. Cost: about 50 tokens more per grading
  prompt plus a few per item; calls and time unchanged (e2e_grading_speed, e2e_adjudicate, e2e_long_paper).
- Grade my work is unchanged. Test: `node dev-tests/test_gw_keyids.js`.

## Gemini versions, 22 Dec 2026: Gemini 4 (Job 33)

The Claude version is unchanged (`index.html` is byte for byte the same), so the version number stays 2.19.0.
- **Models:** Carbon, Neon, Helium and Hydrogen in the server version and the own-key page; retired models removed
  (2.5 Pro and 2.5 Flash, the old defaults, are switched off at Google); prices checked on Google's page, with the
  Flash price rise of 1 Jan 2027 built in.
- **Model menu:** "Strongest available" names the real model; Gemini 4 first, "Older models" under a divider; a model
  a free key can't use is greyed "(needs a paid key)"; notes in Vietnamese and English.
- **One set of model rules** (`src/platform/gemini-models.js`) for both versions; it was written twice before.
- Fixed on the way:
  - a free key's "too many requests this minute" was read as "used up for today" and stopped the solve; the app now
    waits and goes on;
  - Google's "API key not valid" (a 400) wasn't recognised as a wrong key;
  - the server capped answers at 16k tokens including thinking, which would cut Gemini 4's answers short (now 32k–64k);
  - Deep mode with a hand-picked fast model was held to medium thinking;
  - a run said "Answered by X" even when another model had answered; Fast mode said "Answered by true";
  - the server's Docker image had no `sw.js`, manifest or icon, so "Add to Home Screen" and offline use failed there.

## 2.19.0 (20 Dec 2026): personalized lessons and homework (Antigravity round 3, reviewed and integrated)

Antigravity's jobs 10–17 (PRs #122–#129), merged here with review fixes.
- **Learner model** (`22-learner.js`): mastery per mechanic from quizzes, practice, Grade my work and the study coach
  (no Claude calls), spaced-repetition due dates, known / weak / due / frontier sets; Hub mastery bars and "due today".
- **Lessons** (`23-lessons.js`): "Teach me a new method": a 7-section lesson for this student (why, statement, why
  true, when to use, 3 worked examples, common mistakes, mini check), engine-checked, saved in the Hub, PDF and
  Markdown; reused with 0 calls; the method enters "What I've learnt" only when the student confirms.
- **Engine-made variants** (`engine-src/variants.py`, `11b-variants.js`): new problems from a template with 0 Claude
  calls, each solved and structure-checked by the engine.
- **Mistake log and drills** (`24-mistakes.js`): 10 tags, rule cards, 3-item drills (engine variants when possible).
- **Homework** (`25-homework.js`): today's set from the learner model (new method, review, drills, one challenge),
  difficulty aimed at 70–85 % right; variants and stored items first, at most one Claude call; worksheet and key PDFs.
- **Hints** (`26-homework-hints.js`): 3-step ladder, "I'm stuck" coach, solution only after an attempt, explain-back.
- **Teacher side** (`27-teacher-homework.js`): assign a homework set as a Grading works test, class report by mechanic
  and mistake tag, next set for the class.
- Review fixes (2.19.0):
  - a lesson's badge said "Checked by the engine" even when the engine REFUTED its statement, false steps remained,
    or nothing was checked: now green only when the statement, every answer and every step were checked; otherwise
    "Partly checked" with the reasons; a lesson whose statement is refuted is discarded; answers changed by the
    repair call are checked again;
  - engine variants never reached homework or drills (wrong `Variants` API and template format; the tests mocked an
    API that doesn't exist): `Variants.fromTemplate / findTemplate / remember / normTemplate`; the homework call also
    returns a template per item, so the NEXT set is made of variants with 0 Claude calls (mock: set 1 = 1 call,
    set 2 = 0 calls); drills come from real variants;
  - Grading works results (a teacher's class) were recorded as the device user's own mastery and mistakes: removed;
  - min/max answers were marked "checked" without comparing them with the engine's value (also in the Practice tab
    on main): `extremumVerdict` compares them; no match → "unchecked", mismatch → dropped;
  - explain-back gave mastery credit to any 12+ characters when the grading call failed: no credit then;
  - every hook into existing flows (grading, practice, coach, step check, Hub, start-up) is wrapped so the new code
    can't break them; `variants.py`: placeholders like `{(4*k*k - s)/2}` are filled, `{unknown}` fails, answers tidied;
  - `e2e_lesson.py` could not run (build() arguments swapped, no server, no output): fixed, plus checks for the badge
    and a refuted statement.
- Unchanged: Fast / Normal / Deep, grading (e2e_grading_speed, e2e_adjudicate same calls and times as 2.18.0),
  solver and geometry engines (variants are a separate mode); real worker 23/23.

## 2.18.0 (19 Dec 2026): inequalities with radicals proved exactly (engine)

The solver eval had 8 radical inequalities the engine could only call "holds numerically" (ag01, ag03, ag05, ag06,
ag08, ag09, ag10, ag12); it could not even prove sqrt(a^2 + 3) >= (a + 3)/2. A learned ranker can't fix that (it only
reorders strategies that already exist), so this adds two strategies (`engine-src/termwise.py`), tried in `prove`
after the certificates, only when a goal with radicals is still open:
- **One radical isolated**: A*R + B >= 0 with one radical R = P^(p/q) becomes R >= Q; where Q < 0 it holds, where
  Q >= 0 it is P^p >= Q^q, proved by the existing certificates (one variable: on the exact intervals where Q >= 0).
  Radicals multiplied in one term are merged first (sqrt(a)*sqrt(1/(1-a)) -> sqrt(a/(1-a))).
- **Termwise bounds (tangent / secant line trick)**: with a + b + c = k (or WLOG, when homogeneous) each term (one
  variable, or a pair for cyclic sums; b + c = k - a and ab + bc + ca = (k^2 - sum a^2)/2 are used) gets a linear bound
  learned from samples (the slope maximises a concave dual; tangent at a recognised equality point, or a small
  rational), then every bound is PROVED (via the first strategy) and the sum checked exactly. The proof text goes to
  Claude as "PROOF FOUND BY THE ENGINE".
- Numbers: solver eval 125 problems, native: right 113 → **119**, WRONG 0, total 51.2 → 47.3 s; Chrome (Pyodide):
  113 → **119**, 62.4 → 53.9 s. Newly proven: ag01, ag05, ag06, ag08, ag09, ag12 (ag09 0.4 → 2.4 s, the others faster).
  Still open: ag03 (IMO 2001), ag10 (abc = 1), pr09.
- Synthetic set `train/data/radical_ineq.jsonl` (120 tasks from `train/gen_ineq.py`, 29 true, 91 false): proven true
  2 → **27** of 29, proven FALSE 0, total time 49.7 → 51.6 s. Rows with features + outcomes in
  `radical_ineq_results.jsonl` (training data for the later strategy ranker).
- Tests: `python3 dev-tests/test_termwise.py` (10 true statements proved, 6 false ones never proved).
- `dev-tests/solver-eval/bench.html` now also loads fact_cache.py and theorem_kb.py (the app loads them; without them
  the Chrome eval showed tk04–tk10 open).

## 2.17.0 (19 Dec 2026): double grading is adjudicated; grades that need a teacher say so (grading)

Grading audit finding 2 (17 Dec): double grading flagged parts that differ by more than 0.25 but never resolved them,
and nothing told the teacher which grades to distrust.
- **Adjudicator** (Grading works, double grading on): when the two gradings differ on some parts, ONE more call
  ("You adjudicate between two independent gradings") sees both gradings of those parts with the paper, the key, the
  teacher's rules and the engines' verdicts, and picks the first or the second, or says it is unsure. The marks stay the
  chosen grading's items, added up in code. A picked part shows ⚖ with the reason and keeps the other grading (Agree /
  Use …); an unsure part stays ⚑ for the teacher with the adjudicator's reason. No call when the gradings agree or
  double grading is off. The marks appear as before; the adjudicator answers afterwards.
- **"A teacher should check"** (both screens, no Claude call; `reviewFlags` in 12): a part is flagged only on a hard
  signal: an item kept full marks although the engines found a claim FALSE in its lines; marks were lost on a line the
  reader was unsure of ([?] or [a|b]); full marks for work that doesn't reach the goal; a judged mark more than 0.25
  from the sum of its own items; two gradings differ and nobody decided. Grading works: a box on the student's card
  (line links), a badge on the part and in the class table, lines in the report's teacher notes. Grade my work: "Worth
  asking a teacher to check this mark".
- Numbers (mocked, latencies real / 20): gradings that agree, or single grading: calls and time unchanged (2 / 1
  grading calls; 1.97 vs 1.98 s, 1.96 vs 1.96 s). A paper with a disputed part: marks on screen at the same time
  (1.99 s), adjudicated 1.4 s later (≈ one call, ~20 s real), +1 call, and the teacher no longer has to decide it by
  hand. `e2e_grading_speed.py`, `e2e_long_paper.py`: unchanged. Tests: `node dev-tests/test_gw_review.js`,
  `python3 dev-tests/grading-eval/e2e_adjudicate.py NEW.html [OLD.html]`.

## 2.16.0 (19 Dec 2026): Antigravity's round 2 (jobs 6–9), reviewed and integrated

- **Theorem engine** (#115, `engine-src/theorem_kb.py`): a knowledge base of named theorems (identities, number theory,
  inequalities, trigonometry, metric geometry) with shape indexing, instantiation (a² + b² = c² used with 3, 4, 5 or
  with x+1, 2x, …), converses as their own entries, backward chaining (depth ≤ 3, every hypothesis proven), certificate
  `theorem_chain`. Solver eval: the 10 new problems tk01–tk10 right (main: 3 unsure, 7 open).
- **Fact cache** (#117): proven / false claims are remembered in a run and across runs (browser storage, size-capped,
  versioned); prompts get a short "ALREADY PROVEN" block. Review fix: results that carry their own proof (proof bank,
  SOS, substitution, interval) are not cached; a hit used to drop that proof and skip the proof bank's re-check
  (test_proof_bank, test_sos_radical failed; now pass).
- **More theorems** (#116): 9 geometry finders (6 eval goals now proved by deduction, were exact check / aux search) and
  22 inequality lemmas. Review change: the 22 lemmas proved nothing new on the eval set and made failing searches run to
  their 2.5 s cap (+3.2 s on the solver eval), so they are an extended set, used only when a claim is stuck
  (escalation strategy "lemmas", 8 s); all 156 lemmas pass the numeric test.
- **Learning path** (#118): the plan gets the theorems the verified solution used, prerequisites from the KB, a
  theorem's track is reused in later problems ("from your earlier path"), computational practice answers are checked.
- Numbers: solver eval 125 problems 103 → 113 right, 0 WRONG; one-process time on the 115 older problems 28.2 → 30.4 s
  (+8 %: theorem engine ≈ 1 s, fact cache ≈ 0.9 s). Geometry eval 148/148 right both, 0 WRONG; native old goals 23.7 →
  22.9 s; Chrome noise (22.9 / 23.9 → 23.5 / 23.1 s). Deep MPK mock: 7 calls, 17.6k tokens, unchanged.

## 2.15.0 (19 Dec 2026): every question of a long student paper gets an engine check (grading)

Grading audit finding 1 (17 Dec): the step breakdown of a student's work was one call with the first 16,000 characters
and at most 18 steps, so the last questions of a long paper were never checked by the engines.
- `stepCheckStudent` (15-step-check.js): a paper over 9,000 characters, or with more than 4 questions, is cut at its
  question headings (Câu / Bài / Question / Problem / Phần / "2." …) into pieces of at most 12,000 characters and 4
  questions; each piece gets its own breakdown + engine check, 2 at a time; line numbers stay those of the whole paper.
  Used by Grade my work (12) and Grading works (10). Shorter papers: exactly as before (one call).
- Mock e2e `dev-tests/grading-eval/e2e_long_paper.py` (8 questions, 23,400 characters): questions checked 6 → **8 of 8**,
  breakdown calls 1 → 2 (in parallel), Grade my work 2.66 → 3.38 s scaled (≈ +14 s real, the two breakdowns share the
  2 call slots with the mark scheme). `e2e_grading_speed.py` (short papers): unchanged (3.57/3.62 s, 12 calls, 1.25).

## 2.14.1 (19 Dec 2026): long formulas in the PDF

- A display formula wider than the page used to be squeezed sideways in the PDF (the image kept its height but lost width), so a long polynomial was unreadable. Now it breaks into aligned lines at its top-level + and − (`pdfSplitTex`, `pdfBreakWideMath` in 08-pdf.js), and a formula that still doesn't fit is scaled down evenly (`pdfFitWidth`); `svgToImg` always keeps the SVG's aspect ratio.
- Checked in Chromium with local MathJax/html2canvas: the 33-term P₃ of the cube-root proof prints on 5 aligned lines; short formulas are unchanged.

## 2.14.0 (19 Dec 2026): Antigravity's five jobs, reviewed and integrated

- **Geometry, 7 more named theorems** (#110): Pascal, butterfly, radical axis/centre, Desargues, Pappus, symmedian
  (Lemoine), Feuerbach, with eval problems g01–g07. Geometry eval 136/136 right (was 135 + 1 unsure), 0 WRONG; the 7 new
  goals are now proved by deduction (were exact-check only; g07 34.6 s unsure → 0.25 s). The 129 older goals: native
  23.2 → 22.9 s; Chrome 21.3 → 22.1 s and 24.6 s in two runs (+4 %–15 %, noisy); whole set in Chrome 66.7 → 26.6 s.
- **IneqMath, all 83 named theorems** (#106; was 32), CC BY-SA 4.0.
- **Solver eval +30 problems** ag01–ag30 (#108), expected answers checked numerically (`check_ag.py`): the engine gets
  22 right, 8 unsure (prove problems it can't certify yet), 0 WRONG.
- **`dev-tests/test_auto.py` fixed** (#107): no longer imports a missing module; ALL PASS.
- **Settings in Vietnamese** (#109) when the UI language is Vietnamese, including the 2.11–2.13 sentences.

## 2.13.1 (19 Dec 2026): no process notes in the answer key (radical-inequality brief, fix 4)

Reviewer B noticed (minor) that the pr15 answer key mixed in process notes: "Hướng suy nghĩ" paragraphs and failed
attempts, with "chưa có lời giải hoàn chỉnh" inside the solution.
- **Prompt** (`NO_PROCESS`, in `keyRules`, so in every solve and repair prompt of the answer-key style): the
  one-sentence "> Hướng suy nghĩ" line states the key idea of the finished solution; nothing else about how the
  solution was searched, no approaches tried or abandoned, no failed attempts; an unfinished part goes in ONE short
  note after the solution under "## Phần chưa giải được" ("## Not yet solved"): one or two sentences naming the claim
  still unproved.
- **Reviewers** (`keyPresentation`): process notes are a presentation breach; the separate note is not.
- **Safety net** (`stripProcessNotes`, applied in `setRunSolution` in the answer-key style only): inside the solution,
  a second "Hướng suy nghĩ" block, a process heading (Hướng suy nghĩ khác, Nhận xét, Ghi chú, Thought process, …) with
  its paragraph, lines narrating attempts ("Ta thử …", "… thất bại", "we tried …") are removed; the mathematics (also
  "Thử lại", figures, display math) stays; sentences saying a part is unsolved become ONE "## Phần chưa giải được"
  note (sentences about attempts are not copied). Idempotent. The detailed style is not touched.
- Cost: the same Claude calls; ~+280 prompt tokens per Normal run (the rule).
- Tests: `node dev-tests/test_process_notes.js`, `dev-tests/e2e_key_process.py [OLD.html]`.

## 2.13.0 (19 Dec 2026): engine strategies before giving up (radical-inequality brief, fix 3)

The research loop used to report a gap "open" as soon as web research brought nothing, with most of the budget left,
and with web search off it never ran at all. Now, before anything is reported open, the engines try their own
strategies on every stuck algebra claim (`researchEscalate`, 06g; `task.escalate` in `solver.prove`):

1. the verified proof bank (2.11.0), 2. the SOS module for radical inequalities (2.12.0), 3. a substitution x = t^2
   for every variable under a square root, then the ordinary prove on what is left (new: proves e.g. Schur with
   square roots, a^2+b^2+c^2 + 2 sqrt(abc)(sqrt a + sqrt b + sqrt c) >= 2(ab+bc+ca), which the solver stage only
   gets "holds numerically"), 4. **Deep only**: an interval-arithmetic proof (`engine-src/ivproof.py`, generalising
   `dev-tests/ivproof_pr15.py`): symmetry and homogeneity checked exactly on the factor forms, the radical
   denominators cleared, WLOG c = 1 = max; at an equality case a = b = c the interval Hessian is positive definite on a
   corner square, and branch and bound with outward rounding shows f > 0 on the rest of the triangle. pr15: 8.5 s
   natively, 19.6 s in Chrome (the prototype took ~70 s).
- What is tried: the claims of the stuck gaps that the engines have not refuted (steps that only hold numerically,
  reviewer issues with a claim) and, once per run, the problem's own claims the solver stage could not prove. One
  engine job for all (Normal 40 s, Deep 150 s), no Claude call. A proved claim becomes a PROVED finding for the next
  repair, with its proof outline; an interval proof is marked PROVED BY COMPUTER and the repair is told to say so in
  one line (máy chứng minh), never to invent a hand proof. Only when everything fails is the gap reported open.
- Also with web search off (`RESEARCH.escalateWebOff`, on): the engines only, so a run that ends open costs exactly
  the same Claude calls as before; only a run where an engine strategy finds a proof gets the extra repair + check.
- Checking panel: "The engines' own strategies on n stuck points: m proved"; saved with the run (`research.esc`).
- Tests: `dev-tests/test_escalate.py`, `dev-tests/e2e_escalate.py [OLD.html]`.

## 2.12.0 (19 Dec 2026): SOS module for symmetric inequalities with radicals (radical-inequality brief, fix 2)

The engine now proves pr15 by itself (proof bank switched off: 1.5–2.0 s natively, 3.5 s in Chrome), with the method
of the owner's hand proof, automated: `engine-src/sos_radical.py`.

1. **Clear the radical denominators**: a multiplier M > 0 (from the factor forms of the left terms) makes the left side
   a sum of three alpha_i beta_i (square roots of polynomials).
2. **Lagrange form**: the right side times M, squared, must be k · (sum alpha_i^2)(sum beta_i beta_j) with k <= 1, or
   k · (sum alpha_i^2) · GM(beta_i beta_j) with k <= 3 (then AM-GM); every split of the factors into alpha and beta is
   tried, and the check is exact (canonical factor forms, or the exact radical test).
3. **SOS form**: Lagrange's identity (checked once as a polynomial identity) and, for each pair, the rational identities
   beta_i^2 - beta_j^2 = d·D_beta, gamma_i^2 - gamma_j^2 = d·D_gamma (d = b-c, c-a, a-b) give
   S_a(b-c)^2 + S_b(c-a)^2 + S_c(a-b)^2 >= 0 with S = T1/(beta_i+beta_j)^2 - T2/(gamma_i+gamma_j)^2.
4. **Symmetry** checked exactly (canonical factor forms); WLOG a >= b >= c; the four standard SOS criteria are screened
   numerically and the first one whose claims are all proved is used.
5. **Claims**: S_k >= 0 by gamma >= kappa·beta (kappa^2 rational, a polynomial check) and N_k >= 0, or by a bound search
   on T1 (gamma_i+gamma_j)^2 - T2 (beta_i+beta_j)^2: each radical (product of irreducible factors) whose coefficient
   has a proven sign is replaced by a lower or upper bound from a small library (AM-GM, GM >= HM, Cauchy–Schwarz on a
   product of two-term sums of the same degree, sqrt >= 0), each screened numerically on 130 points first; the sum
   claims S_k + S_l >= 0 by the brief's case split on the sign of N. Every polynomial left is closed by the Buffalo Way
   (a = c+s+t, b = c+t) with positive coefficients or weighted AM-GM (`cert_amgm`).
- Also proves, for example: lemma (2) of pr15 in square-root form, pr15 with the constant 2.9, the a^2+ab+b^2 variant
  (0.2–0.6 s natively). Rejects false variants, cyclic-only ones and other forms in ~20 ms on average.
- In `solver.prove`: for a non-strict goal in 3 positive variables with radicals that holds numerically, before the
  lemma search (which is lossy on tight radical goals). Result `proven`, certificate `sos_radical`, the outline in
  `engine_proof`; like the proof bank's KNOWN PROOF it goes only to the prompts that write a solution
  ("PROOF FOUND BY THE ENGINE"), Claude writes it as an ordinary solution.
- Tests: `dev-tests/test_sos_radical.py`; `dev-tests/e2e_proof_bank.py --engine-proof` (engine without the bank).

## 2.11.0 (19 Dec 2026): verified proof bank (brief `claude/radical-ineq-fix-brief.md`, fix 1)

The app reduced pr15 (the cube-root inequality) to the right lemma and then gave up, although the owner had a full
proof. Now proofs the app (or the owner) has are kept and recognised.

- **`engine-src/proof_bank.py` + `proof_bank_data.py`**: each entry has its statements (the problem and every lemma a
  step may state on its own: pr15 has the problem, (1), (2), (3)), a full answer-key solution (vi + en) and
  machine-checkable certificates (exact identities, radical identities included, and polynomial positivity after the
  substitution a = c+s+t, b = c+t, with the weighted AM-GM pairs written out; P3 is also re-found by `cert_amgm`).
- **Recognition by fingerprint**: values at 8 fixed rational points of L − R and of log(L/R), each normalised, so the
  usual rewritings still match (renamed variables, sides swapped, both sides multiplied by the same positive factor or
  raised to a power, the cube root moved across). Confirmed at 12 fresh random points with 30 digits. The goal's
  variables must be at least as restricted as the entry's (positive), a strict goal never matches a statement with an
  equality case, and an entry with givens only matches the same givens. ~2 ms per lookup when nothing matches.
- **Nothing trusted without a check**: on a match every certificate of the entry is re-checked in that run (17 for
  pr15: 1.6 s natively, ≈ 2.5 s in Chrome, then cached by the worker). A failed certificate turns the entry off and is
  reported ("a stored proof matched, but its check failed").
- `solver.prove`: a match is `proven` with certificate `proof_bank` and the solution; step checks recognise lemmas too
  (a step stating (2) is PROVED). The KNOWN PROOF (in the run's language) goes only to the prompts that write a
  solution (solve, repair, Deep plan/solve/repair), not to the reviewers, to keep tokens down; the reviewers see that
  the statement is proven.
- New exact checker `proof_bank.radical_zero`: identities with square/cube roots of positive polynomials (each
  irreducible factor gets one radical symbol; sound and complete for this class).
- To add an entry: see the header of `proof_bank_data.py`, then `python3 engine-src/proof_bank.py --check`.
- Tests: `dev-tests/test_proof_bank.py` (recognition, hypotheses, tampered certificates, no false matches on the eval
  set), `dev-tests/e2e_proof_bank.py` (Normal run of pr15 with the real engine).

## 2.10.1 (18 Dec 2026): settings text

- "Web search" now says what 2.9.0 does: a search before solving, and while solving (Normal, Deep) more searches only when stuck, checked by the engines, within the token budget; none in Fast.
- "Use the proof engines" mentions the named theorems (2.6.0), the learned auxiliary-point order (2.10.0), the 134-lemma inequality library with roots (2.7.0) and the inequality step check with counterexamples (2.8.0).
- No behaviour change.

## 2.10.0 (18 Dec 2026): learned order for the auxiliary-point search, switched on (plan step E5)

The owner trained the ranker on Colab (`train/colab/aux_ranker.ipynb`, 10 000 random figures + the eval set: 114
relations, 2 847 rows). Leave-one-problem-out mean rank of the first useful auxiliary point: hand-tuned 3.55 → model 1.69.
- Gate (eval set, run_auto 15 s per goal), Colab: proven 6 = 6, 268.9 → 260.1 s, WRONG 0. Re-run here: proven 6 = 6,
  226.1 → 221.0 s, WRONG 0. On the goals that get proven the search finds the point much sooner (Colab: m12 24 → 2
  candidates, 1.4 → 0.3 s; l18 23 → 2; c11 35 → 13, 13.1 → 7.1 s; h01 13 → 6); goals that stay open use their full budget
  either way.
- Shipped as `engine-src/aux_model_data.py` (the page embeds .py files); `aux_model.load(True)` uses it.
  `GEO_AUX_MODEL` in `14-geometry.js` (true) passes `aux_model` to run_auto; false = the hand-tuned order.

## 2.9.0 (18 Dec 2026): research while solving

Web search used to run once, before solving (problem + curriculum queries). Now the research engine is also a tool used
WHILE solving, and only when the solver is really stuck (brief `claude/research-loop-brief.md`).

- **`research` tool** (06f/06g) next to solve / check / sympy / geo_*: Deep's solve calls can look up a missing lemma,
  theorem, formula or known result. One call = ≤ 3 queries, a 30 s deadline, cached per run; the useful lines (sharing
  words with the question or carrying a formula / named result) are kept, ≤ 1500 chars, with source numbers; logged in
  the checking panel and added to the sources panel under "Found while solving." The prompt says web results are
  unverified: check them, never cite them as proven.
- **Research when stuck** (`researchLoop`, 06g; used by `normalReview` in Normal, and by Deep after attempt 1 and the
  escalation have failed). A gap is stuck when it survived one ordinary repair (a step still false / configuration-
  dependent / only "holds numerically", a reviewer issue still open), a geometry goal the engines could not prove, or
  Claude says it lacks a fact (`<missing>…</missing>` at the end of a research repair). Targeted queries are built from
  the gap (its formula, then the step and the problem's topic), one light call reads the results into statements, each
  with one machine check, and the **engines verify every finding before use**: algebra claims through the solver's
  prove (with the 134-lemma library), geometry predicates with the exact check, then DDAR tries the gap's claim with the
  true lemma assumed. A finding the engine refutes is dropped and reported ("dropped (the engine found it false)").
- **Loop until solved**: research → repair with the verified findings (marked PROVED / TRUE in the figure / numeric /
  NOT checked) → engines + reviewers → again. No fixed number of rounds or searches. Stops when the solution passes, when
  the next round does not fit the budget, or when nothing new is found; what is still open is reported, no fake proof.
- **Budget**: before every research round and every repair the round is estimated (repair prompt chars / 3.2 +
  measured repair output + the search results kept + the most expensive review round measured in this run, + 20 %) and
  compared with what is left: Normal 200k estimated tokens per run, Deep `DEEP.tokenBudget` and `DEEP.maxCalls`
  (never the cap). The prompt must also fit `sample.limits().maxPromptBytes`. Carried context stays small: the open
  problems, ≤ 4 findings, source numbers.
- **No-progress guard** (not a round cap): a gap that gets nothing new twice is searched with a different query, then
  reported open.
- Unchanged: web off / not connected (same calls and prompts as 2.8.0), Fast mode, the ordinary repair's prompt, and
  every run whose first repair fixes it.
- Tests: `dev-tests/e2e_research_loop.py` (harness: `scenario.web` mocks Parallel Search; `window.__searches`).

## 2.8.0 (18 Dec 2026): checking Claude's inequality steps (algebra plan, layers 1 + 5)

- **Exact, simple counterexamples.** A false inequality (a step of Claude's solution, or the problem) is now refuted at a
  simple point: small integers and halves first, then the minimiser's point snapped and rescaled, each checked with a
  50-digit evaluation of the exact expression. The note gives both sides, e.g. the fake Hölder step of pr15: "fails at
  a = 1, b = 1, c = 2: left side 989.033, right side 1008 (exact point …)". Under a constraint (a + b + c = 3) the
  eliminated variable is part of the point. The repair prompts of Fast, Normal and Deep get this note as before.
- **A second net for counterexamples.** The minimiser can stop at the equality case and miss a negative region
  (a³+b³+c³ ≥ 3abc + (a−b)²(a+b+c), false at (1, 3, 2), was "holds numerically" in 1.9 s): the same small exact points
  are now screened for every inequality (≈ 10 ms) and refute it in 0.03 s.
- **Lossy steps.** The step check passes the problem's equality case (from the solver stage) to every inequality step of
  the same part. A step that is true but not an equality there is reported ("true, but it is not an equality at the
  problem's equality case …: a chain through it cannot reach the target"); it stays proved / numeric (a warning for the
  reviewers and the repair, never a false step). Sign facts (… > 0) and identities are never called lossy. A step that
  is false at that point is refuted there.
- **Tightness of the problem.** For a prove task with an equality case: LHS/RHS when one variable moves 20 % away, the
  relative Hessian of (LHS − RHS)/RHS (scale-free eigenvalues) and homogeneity. Very tight problems (pr15: 1.0002, eigenvalues
  0.0208) get one line in the solver summary that every solve prompt reads, telling Claude that estimates not exact to
  second order at the equality case will fail. Not computed for step tasks (`step: true`).
- Numbers: solver eval 85 problems native 80 right / 5 unsure / 0 WRONG before and after; the 17 prove problems 11.23 →
  11.38 s (mean of 3 runs, +9 ms per problem, within run-to-run noise of ±0.3 s). Six false intermediate inequalities: 2.7.0
  refuted 5 (float points such as a = 12, b = 6.32769), 2.8.0 all 6 at exact simple points.
- Tests: `dev-tests/test_ineq_steps.py` (engine), `dev-tests/e2e_ineq_steps.py` (Normal mode, mock Claude, real engine).

## 2.7.0 (18 Dec 2026): inequality lemma library for the algebra solver

The algebra solver could only certify inequalities that are polynomial after clearing denominators; anything with a
root (√, ∛) ended as "holds numerically". Now it searches chains of named inequalities.

- **Imported libraries.** 134 scaling lemmas from NeqLIPS (MIT; AM-GM, weighted AM-GM, Cauchy–Schwarz, Hölder, power
  mean, Chebyshev, rearrangement, Muirhead, Schur, Jensen, Karamata, Titu, Vasc, AM-HM) in `engine-src/ineq_lemmas_data.py`,
  and 32 named theorem statements from IneqMath (CC BY-SA 4.0) in `engine-src/ineq_theorems_data.py`. Of NeqLIPS's 164
  lemmas, 18 fail a numerical test (their Lean base lemmas end in `sorry`; mostly cyclic Muirhead variants) and 12 can't be
  tested; those 30 are not imported. Five Titu variants miss the premise u > 0 in Lean: every base variable now has to be ≥ 0.
- **Search** (`engine-src/ineq_lib.py`): own structural matcher (SymPy's `.match` binds u = 0 or k = 0), premises proved
  structurally, every new goal screened on ~200 sample points before anything else, beam search up to 3 steps, closed by
  the solver's certificates. Capped at 2.5 s, and only when the ordinary certificates failed.
- **New certificate `buffalo_amgm`:** Buffalo Way + weighted AM-GM covering of the negative terms, found by an exact LP
  over fractions (no scipy in Pyodide); the weights are printed so the write-up can use them.
- Claude gets the chain (lemma names, each intermediate goal) and a short statement of each theorem used.
- Solver eval (85 problems, 7 new root inequalities pr11–pr17): native 76 → 80 right, 0 WRONG; time changes only on the
  five problems that used to end unproven (≈ 1 s each). Chrome/Pyodide, prove problems: 4 → 8 right, 0 WRONG.
- Still open: the tight cube-root inequality pr15 (needs SOS on radicals; proved by hand and by interval arithmetic in a
  separate session, not yet automatic).

## 2.6.0 (18 Dec 2026): named-theorem library for the geometry engine

The geometry engine (DDAR) now knows a catalogue of well-known theorems, in the spirit of LeanGeo / Newclid's named lemmas, in `engine-src/theorems.py`: Simson line, Miquel's theorem, the nine-point circle, the Euler line, the incentre–excentre (trillium) lemma, the reflection of the orthocentre over a side / midpoint, Ceva's and Menelaus' theorems. When ordinary rules stop changing, the engine looks for these configurations in the figure (numerically first, so only real ones are checked), and if every premise is already proven it adds the conclusion and records the theorem's name.

- Goals the engine proves this way, or that coincide with a catalogue conclusion, carry the theorem's name. Claude's prompts now say "this is the Simson line (points …): a well-known theorem the solution may cite", so a solution can cite the theorem instead of re-deriving it.
- Ceva and Menelaus give DDAR length-ratio facts it could not get before: ratio goals (n07, n08, c09) went from "checked exactly" to proven by deduction. They run only when the problem has a ratio given or a ratio goal, so other problems pay nothing.
- The auxiliary-point search (run_auto clones) skips the catalogue, so it stays as fast as before.
- Eval: 8 new problems n01–n08 (102 problems, 129 goals). Chrome (Pyodide): 129/129 right, 0 wrong, total 21.6 s vs 22.8 s for 2.5.0 on the same set (noise level). Native: 22.9 s. n01–n06 were already proven by DDAR before; the gain there is the name, not the proof.

## 2.5.0 (17 Dec 2026): a learned order for the auxiliary-point search, training pipeline (plan step E4; off by default)

When DDAR can't prove a geometry goal, the engine tries standard auxiliary points one by one, in a hand-tuned order;
each try is one DDAR run. This version can learn that order from data and use it, **only when a job asks for it**
(`aux_model`): with the field absent the search is byte-for-byte the old one (tested), so the app is unchanged.

- `engine-src/aux_model.py` (stdlib, runs in the browser): 23 features per candidate (the measurements of the
  hand-tuned score, goal points used, distances, kind) and an evaluator for an exported logistic model or
  gradient-boosted trees. `ag_runner._rank` computes the features and, with a model, orders by it.
- `train/`: `generate.py` (labelled rows from the eval set or random figures), `train.py` (leave-one-problem-out
  cross-validation; exports only if better), `gate.py` (the search on the eval set, hand-tuned vs model),
  `colab/aux_ranker.ipynb` (all of it on Google Colab), `data/eval.jsonl` (495 rows).

| Leave-one-problem-out (18 relations), rank of the first useful candidate | mean | median | top-1 |
|---|---|---|---|
| hand-tuned order | 10.0 | 3.5 | 7/18 |
| gradient-boosted trees | **4.8** | 3.5 | 7/18 |

| Gate: search on the eval set, 15 s per goal (the model has seen these problems) | proven | candidates tried | time |
|---|---|---|---|
| hand-tuned | 7 | 2714 | 225 s |
| trees | 7 | 2581 | 219 s (the 7 proven goals: 9.7 s → 2.5 s, 123 → 8 tries) |

WRONG 0 in both. Not switched on: 18 relations are too few to trust, and the gate used problems the model was
trained on. Next: the owner's Colab run with many random figures (E5), then the gate again.

## 2.4.2 (17 Dec 2026): exact parameter-cell decomposition and symbolic loci

- Univariate rational parameter equations are partitioned over the entire real parameter line, not inferred from a finite parameter scan.
- Critical values include numerator and denominator discriminants, leading coefficients, domain-boundary evaluations and pairwise resultants (including denominator/pole collisions).
- Each open parameter cell is evaluated at an exact rational sample; every algebraic critical boundary is evaluated separately.
- Exact decomposition is limited to the supported rational-polynomial family without extra constraints; unsupported cases retain conservative scan/recognition statuses.
- Added regressions for discriminant, denominator-resultant, leading-coefficient and positive-domain-boundary transitions.
- Review (Claude): the critical values and the cell decomposition are time-limited again (4 s / 6 s, like the old
  critical-value step; on running out of time the scan answers as before). **Loci: the exact equation is added to
  the numeric result instead of replacing it** (the page reads status "locus", the curve, centre, radius and the
  trace; "locus_exact" showed nothing and dropped the drawing), within 3 s, and it now decides the kind of curve
  exactly (the numeric fit called y = x² an ellipse). The prompt line for a locus includes the exact equation.
- Review (Claude), more: **the same exact cell decomposition for polynomial inequalities** "for all x" / "for some
  x" when every critical value is rational (x² + mx + 1 ≥ 0 for all x → m ∈ [−2, 2], decided exactly by the real
  roots in each cell), and **givens that only bound x** ("x > 0", "0 ≤ x ≤ 3") are allowed in both decompositions
  (they are the domain). Without this, the PR had downgraded such problems to "recognised" (the app's own self-test
  failed on x² + mx + 1 ≥ 0). 7 more regression tests (12 in all).
- Numbers (solver eval, 78 problems, native): right 74 / unsure 4 / WRONG 0 before and after; 15.1 → 13.5 s; all
  8 parameter problems (pm01–pm08) are now proven by the exact decomposition (before: 6 "exact" partly from a scan,
  which was never a proof). App self-test (real Pyodide worker) 23/23; geometry unchanged (no geometry file changed).

## 2.4.1 (17 Dec 2026): more problem types for the engine scout (Job 1)

The engine scout now also recognises strictly isolated Vietnamese and English equation prompts with inline plain text, a formula on the next line,
or display math; "Tìm x, biết …" one-variable equations; and numeric-only "Tính giá trị biểu thức", "Tính",
"Evaluate" and "Compute" expressions (digits, roots, fractions, powers and \pi). It also reads systems written
with cases, matrix or aligned environments. Existing strict refusals remain in place: extra
conditions or prose, multiple parts/formulae, unknown variables, unsupported notation and ambiguous input are not
scouted.

| Engine scout checks | 2.3.0 | 2.4.1 |
|---|---:|---:|
| Node parser cases | 23 | 71 (23 new accepted + 25 new refusals) |
| Exact solver integration | not separately exercised | 19/19 accepted forms passed exact-solver integration on GitHub Actions run 16; the Node test starts/stops the native server itself and checks exact status, completeness and task shape |
| Browser end-to-end latency / call count | existing baseline only | not run here; the historical Playwright harness depends on private local assets outside this repository |

- New accepted tasks are sent individually to the local algebra server at 127.0.0.1:8766/alg with an 8-second
  budget; the test requires solved_exact for equations/systems and value_exact for evaluations.
- No engine code or Claude prompt text changes.
- Review (Claude): **an equation number after the formula is no longer read as a factor** ("Giải phương trình:
  2x = 4 (2)" was solved as 2x = 8; also `\quad (2)` and `\tag{1}`, which 2.3.0 already misread inside `$…$`): such
  problems are not scouted. "Tìm y / t / … biết" (any one-letter unknown except e and i), a closing full stop and
  "biểu thức sau" are accepted. The node test reuses an engine server already running on 8766. 71 parser cases.
- Measured with `e2e_engine_scout.py` against 2.4.0 (mock Claude at real latencies ÷ 10, 2 calls at once, real
  engine): "Tính giá trị của biểu thức $\sqrt{12}-\sqrt{3}$." and "Tìm $x$, biết: $2(x-1) = 3x + 4$" ≈ 158 s → 140 s
  (−11 %, one call fewer each); the forms 2.3.0 already took and the not-taken ones unchanged.

The version is shown at the bottom of Settings (`APP_VERSION` in `src/js/01-core.js`) and saved with every run.

## 2.4.0 (17 Dec 2026): squared lengths in the deduction engine (Pythagoras, median length; from Newclid's rule list)

The deduction engine (AlphaGeometry 2's DDAR) could chase angles and ratios but not squared lengths, so every
Pythagoras-type step (a 3-4-5 triangle, the distance from a chord to the centre, a tangent length, the median to the
hypotenuse) was only "certainly true" by the exact checker, never derived step by step. Newclid lists these as rules
r85/r86 (Pythagoras) and r89 (median length); its Python version never implemented them (only the C++ yuclid, which
can't run in a browser), so they are written here in our own `ddar.py` (no Newclid code).

| Geometry eval (94 problems / 120 goals, +1 new) | 2.3.0 | 2.4.0 |
|---|---|---|
| Right / WRONG | 119 / 0 (l21 open) | **120 / 0** |
| Goals proven by deduction (DDAR) from the givens | 73 | **80** (l01, l05, l06, l14, l15, l16, l21) |
| Total time, Chrome (Pyodide), second run | 23.2 s | 23.0 s |
| Total time, native | 27.2 s | 26.5 s |
| Synthetic route (`lemmas.run_chain`) for those 7 goals | none | found, in 0.02–0.04 s |

- **A squared-length table** (`elim_dist_sq`, linear relations between |ab|²) beside DDAR's angle, ratio and length
  tables. `search_pythagoras`: every right angle the angle table proves gives |bc|² = |ab|² + |ac|².
  `search_medians`: every midpoint the tables prove gives 4|am|² = 2|ab|² + 2|ac|² − |bc|². `transfer_dist_sq_mul`
  passes facts both ways with the ratio table (|ab| = r|cd| ⇔ |ab|² = r²|cd|², square roots allowed), so goals like
  "BC : AB = 5 : 3" are proven by deduction. Right angles and midpoints are found once from the drawn figure and
  each is used only after the tables prove it; nothing runs when the figure has neither.
- What it changes in the app: these goals become "PROVEN by deduction" instead of only "certainly true", and with the
  pure-geometry option the synthetic route is found at once (before: none, so the app searched for auxiliary points
  and asked Claude for constructions, up to 2 more calls).
- New eval problem l21 (median length, sides 7 : 9 : 8). All traps still unproven (0 WRONG).

## 2.3.0 (17 Dec 2026): the engine scout (session E3 of the engine-tools plan)

Measured with `dev-tests/e2e_engine_scout.py` (mock Claude at real latencies ÷ 10, 2 calls at once, real engine),
Normal mode, Vietnamese answer-key style, against 2.2.1:

| Problem | 2.2.1 | 2.3.0 |
|---|---|---|
| "Giải phương trình $\sqrt{x+3}=x-3$." | ≈ 158 s, 7 calls answered | ≈ 140 s (−11 %), 6 calls |
| "Giải bất phương trình $\frac{x-1}{x+2} \ge 0$" | ≈ 157 s | ≈ 142 s |
| Any other wording (not taken) | ≈ 158 s | ≈ 158 s, unchanged |

Together with 2.2.1: a plain equation in the default style ≈ 192 s → 140 s (−27 %) since 2.2.0.

- **The engine scout** (`src/js/03b-engine-scout.js`): when the whole problem is one command around one formula
  ("Giải phương trình / bất phương trình / hệ phương trình …", "Solve …"), the formula is turned into SymPy syntax in
  the page (fractions, roots, powers, absolute values, implicit products, decimal commas; anything unknown → no
  scout) and the solver runs at once, in parallel with Claude's translation call. If the solver settles it EXACTLY
  first, the translation call is stopped and the solve starts with the engine's exact answer; otherwise nothing
  changes. Parts, parameters, integer or interval conditions, extra words → no scout. `SCOUT.on = false` turns it off.
- Not done, on purpose: speculative geometry. Measured on MPK (h11, the hardest regression): the engines need ≈ 3.5 s
  after the translation (DDAR, exact check, mining); the wait before the solve is the translation call itself, which
  the solve needs (CERTAINLY TRUE and the lemmas go into its prompt). Starting earlier would save ≤ 3.5 s and risk
  the MPK result.
- Tests: `dev-tests/test_engine_scout.js` (23 cases, node), `dev-tests/e2e_engine_scout.py`.

## 2.2.1 (17 Dec 2026): faster Normal and Deep in the answer-key style (session E2 of the engine-tools plan)

Measured with `dev-tests/e2e_early_format.py` (mock Claude at real latencies ÷ 10, at most 2 calls at once as the real
platform does, real engine), against 2.1.2:

| Normal mode, Vietnamese answer-key style (the default) | 2.1.2 | 2.2.1 |
|---|---|---|
| Solution passes the review (the common case) | ≈ 192 s | ≈ 158 s (−18 %), same calls |
| Review repairs the solution | ≈ 339 s | ≈ 339 s, one light call more (the early rewrite is redone) |
| Detailed style (English default) | ≈ 158 s | unchanged |

- **The answer-key rewrite starts as soon as the solution is written**, in parallel with the engines and the two
  reviewers, instead of after them. If the review keeps the text (most runs), the rewrite is ready when the review
  ends; if the review repairs it, the early rewrite is dropped and the repaired text is rewritten as before (one extra
  light call only in that case). Same in Deep's attempt 1. `NORMAL.earlyFormat = false` turns it off.
- Not done, on purpose: engine tools in Normal's solve call. E1 measured that tool rounds add time and tokens, and
  Normal must not get slower. Fast already starts the engine on the answer while the steps are written (kept as is).
- Tools probe (real Claude, 17 Dec): **2 calls run at once per viewer**; a third waits its turn (≈ 0.7 s for a tiny
  call). The mock harness now models this (`slots` in a scenario), and the numbers above include it.

## 2.2.0 (17 Dec 2026): Deep hands small jobs to the engines while it solves (session E1 of the engine-tools plan)

Claude's solving calls in Deep thinking can now call the engines in the student's browser mid-solve, instead of
guessing or computing long things by hand. Measured with `dev-tests/e2e_engine_tools.py` (mock Claude, real engines)
and the tools probe (real Claude, 17 Dec):

| | 2.1.2 | 2.2.0 |
|---|---|---|
| Claude calls per Deep run (algebra / MPK geometry) | 10 / 7 | 10 / 7 (unchanged) |
| Estimated tokens in, no tool used (MPK) | 16.7k | 17.2k (+3 %: the tools block in the prompt) |
| Estimated tokens in, 6 tool calls in 3 rounds (algebra) | 14.1k | 20.3k (each tool round re-reads the prompt) |
| Engine time per tool call | – | 0.02–1.3 s (geo_prove with an assumed lemma ≈ 1.3 s) |
| One tool round with real Claude (probe, quick and default model) | – | ≈ 0.8–1 s; calls of one round run in parallel; at most 7 rounds |

- **Seven engine tools** (`src/js/06f-engine-tools.js`, `engineTools(R)`): `solve` (one solver task, exact answer or
  certificate), `check` (up to 10 claimed identities/inequalities: proven / false with a counterexample / numeric),
  `sympy` (a short SymPy program, 10 s), `geo_check` (exact check of geometry claims in the problem's figure),
  `geo_prove` (DDAR from the givens, optionally assuming lemmas and adding points), `geo_ideas` (the mined lemmas,
  ranked auxiliary points and synthetic routes, instant), `numeric` (evaluate / sign scan / integral). Only the tools
  that fit are offered (geometry tools only when the figure was translated).
- Every tool has a hard deadline ("timeout" instead of blocking), results are cached per run, at most 6 tool calls
  per Claude call (later ones are told to write the answer), every job is listed under "Engine jobs and numeric tests
  run in your browser", and each tool round is added to the token estimate (so Deep's budget sees it).
- Text written before a tool call is dropped: the solution is what Claude writes after its last tool call.
- Where: Deep's main solve (attempt 1) and the escalated approaches and their repairs. `ENGINE_TOOLS.deep = false`
  turns it off. Normal and Fast are unchanged (session E2 decides with real numbers).
- The engines start loading as soon as a problem is typed in Deep mode (as in Fast).
- New: `dev-tests/tools-probe.html` (a private probe page: async and parallel tools, round latency, round limit),
  `dev-tests/e2e_engine_tools.py` (24 checks, A/B with the tools off); the mock harness runs a page's tools when a
  route answers `{rounds, text}`.

## 2.1.2 (17 Dec 2026): grading, session 1 of the grading plan (faster, marks with a decimal comma counted)

Measured with `dev-tests/grading-eval/e2e_grading_speed.py` (mocked Claude with real latencies ÷ 20); nothing got slower
or less accurate:

| | 2.1.1 | 2.1.2 |
|---|---|---|
| Grading works: read a 6-page paper with proofreading | 9.8 s (≈ 3.3 min real) | 3.6 s (≈ 1.2 min real) |
| Grade my work: mark scheme + step check + grading | 3.6 s | 2.6 s (the mark scheme no longer waits) |
| A part graded "0,75" (decimal comma) | counted as 0 | 0.75 |
| Claude calls per paper | unchanged | unchanged |

- **Pages are read 3 at a time.** Grading works read every page (and proofread it) one after the other. Pages don't
  depend on each other, so up to 3 are read together; the transcript is the same, in page order.
- **Grade my work: the mark scheme and the step check run together.** They don't depend on each other; the grading
  starts when both are done.
- **Marks written with a decimal comma count.** A grader (or a structured test) writing "0,75" instead of 0.75 gave 0
  for that item or part, in both screens. Marks are now read as written ("0,75", "0.75", "0,75đ").
- An item without its marks is capped at the part's marks.
- New: `dev-tests/grading-eval/` with 15 seeded cases (three exam questions × five kinds of student work: correct,
  another method, missing condition, right answer from a wrong step, wrong direction, figure-only, blank),
  `score.py` (accuracy metrics against the teacher's marks) and the speed/robustness test above.

## 2.1.1 (17 Dec 2026): review of the changes merged 12–16 Dec (#75–#85), with fixes

What those changes added is kept: DDAR state cloning for the auxiliary-point search, deadline checks inside DDAR's
searches, the power-of-a-point and tangent–chord rules, more auxiliary-point kinds (orthocentre, incentre, angle
bisector, tangent touch points, circle intersections), the exact check of rewritten certificates, exact matrix powering
for linear recurrences, the grading save status, and the "work changed — regrade" marks. Fixed:

- **Certificates: the Ravi substitution proves triangle inequalities again.** #81 accepted a certificate only when the
  substitution could be shown to cover a whole box of parameter values. Triangle sides are not a box, so every Ravi
  certificate (the substitution the app itself tells Claude to use) and every non-linear one (squares to remove roots)
  ended "partial cover": IMO 1964 (a²(b+c−a)+… ≤ 3abc) was proven in 2.1.0 and only "holds numerically" after #81.
  A certificate is again proven when the substitution covers every sampled figure of the problem (the figures follow
  the problem's own constraints), or exactly when the inverse is affine; corners on the box's edge (0) are allowed.
  The exact check of a rewritten goal from #81 stays.
- **Geometry: DDAR's time budget is cooperative.** #77 ran the closure under the hard budget of guard.py, which raises
  from inside any Python call. Inside DDAR that can stop an update half-way, and run_auto now keeps that state and clones
  it for every candidate. It also swallowed an outer budget's deadline, and its call hook made every geometry run about
  25 % slower (eval: 25.0 s in 2.1.0, 35.7 s after #77, 26.9 s now). DDAR now checks `guard.expired()` at safe points
  (`guard.soft_budget`), an outer deadline propagates, and a cached state interrupted by one is dropped.
- **Tangent–chord step**: a near-degenerate figure skips the step instead of failing DDAR's numeric assertion.
- **Grading: the PDF report state (#83) is merged in.** #84 froze transcripts and "Grade again" while a report is made
  by reading `GW.report`, which only #83 (still open, conflicting) defined, so the freeze never happened. Reports now
  keep their progress and disabled buttons across redraws, and only one is made at a time.
- **Grading: grades saved before 2.1.1** take the transcript as it is now as the graded one, instead of showing
  "Transcript version not recorded" on every older paper and asking again at every CSV/PDF export.
- **Grading: a failed workspace save** (rules learned, examples, settings) shows the save error with Retry and is
  retried, instead of an unhandled promise rejection nobody sees (#85 made the shared save function throw).
- The removed-code CI comment dropped by #85 is back; the JS regression tests print a real newline.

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
