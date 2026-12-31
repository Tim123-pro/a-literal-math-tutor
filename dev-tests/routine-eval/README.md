# Routine exam problems with 0 Claude calls (step E4)

`problems.json`: 81 problem texts as a student would type them, in the usual wording of Vietnamese grade-10 entrance exams.
They were **written for this test** (not copied from real papers) and before the reader and the templates were built.
62 have known answers; the other 19 (18 of group `trap` and v08) look routine but carry an extra condition or a
different question, so the reader must **refuse** them (they go to Claude as before). `holdout.json` was written after
the first set passed, to see how well it carries over.

    node dev-tests/routine-eval/read.js problems.json /tmp/jobs.json      # the app's own reader (src/js/03c-routine.js)
    python3 dev-tests/routine-eval/run.py problems.json /tmp/jobs.json    # the engine + the grade

Metric: share solved and checked with 0 Claude calls. A wrong answer, or any answer to a trap, is **WRONG** and must be 0.

## Results (31 Dec 2026)

| | known answers | solved with 0 Claude calls | wrong | traps refused |
|---|---|---|---|---|
| `problems.json` | 62 | 62 | 0 | 19 of 19 |
| `holdout.json`, first try | 30 | 18 (60 %) | 0 | 10 of 10 |
| `holdout.json`, after adding the missing wordings | 30 | 29 | 0 | 10 of 10 |

The 60 % is the honest estimate for new texts of these types; real papers also have geometry and word problems, which are
not covered. Correctness of the written lines: `python3 dev-tests/test_routine.py`; the page: `dev-tests/e2e_routine.py`.
