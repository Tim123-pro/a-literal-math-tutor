# Routine exam problems with 0 Claude calls (step E4)

`problems.json`: 81 problem texts as a student would type them, in the usual wording of Vietnamese grade-10 entrance exams.
They were **written for this test** (not copied from real papers) and before the reader and the templates were built.
63 have known answers; the 18 of group `trap` or without an answer look routine but carry an extra condition or a
different question, so the reader must **refuse** them (they go to Claude as before). `holdout.json` was written after
the tuning, to see how well it carries over.

    node dev-tests/routine-eval/read.js problems.json /tmp/jobs.json      # the app's own reader (src/js/03c-routine.js)
    python3 dev-tests/routine-eval/run.py problems.json /tmp/jobs.json    # the engine + the grade

Metric: share solved and checked with 0 Claude calls. A wrong answer, or any answer to a trap, is **WRONG** and must be 0.
