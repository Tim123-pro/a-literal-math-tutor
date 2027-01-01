# Placement test (T2)

- `verify_bank.py`: every answer of `src/data/placement-bank.json` against the app's algebra engine (run after any change to the bank).
- `make_versions.py`: writes the extra versions (`"x"`) used by the mistake loop (T3, `src/js/24b-fix-loop.js`), from closed formulas; the placement test uses only `"v"`.
- `simulate.js [students per profile] [seed]`: simulated students (hand-written profiles, not the test's own model). About 10 minutes with 20.
- `load.js`: the learner and the test without the page, for node.
- `../test_placement.js` (node), `../e2e_placement.py` (browser, Vietnamese and English).

Result of `node dev-tests/placement/simulate.js 20 2`. "No test" and "random questions" use the same model of the student; only the questions differ.

```
20 students for each of 14 profiles, seed 2
known found = known topics called solid; solid right = topics called solid that are known;
unknown found = unknown topics given p <= 0.4; right side = topics on the correct side of 50%

                                known found | solid right | unknown found | not-known right | right side | review right | least eff. states | slowest step
no test (grade and goal only)         42.7% |       91.3% |         65.6% |           73.2% |      77.3% |            – |              2000 |        89 ms
random questions, 10                  67.4% |       92.1% |         70.2% |           77.6% |      81.7% |        57.3% |               401 |       175 ms
random questions, 15                  69.5% |       92.5% |         73.3% |           78.5% |      83.0% |        61.2% |               409 |       173 ms
placement test, 10                    80.5% |       91.7% |         72.7% |           83.8% |      85.8% |        67.8% |               400 |       176 ms
placement test, 15                    82.7% |       91.9% |         76.2% |           85.0% |      86.7% |        69.6% |               400 |       193 ms

Topics on the right side of 50%, by profile: no test (grade and goal only) / random questions, 10 / random questions, 15 / placement test, 10 / placement test, 15
  average, middle of grade 9                         89.6%  84.5%  87.4%  91.1%  92.1%
  finished grade 9                                   74.2%  86.5%  86.5%  89.6%  90.0%
  good algebra, weak geometry                        73.5%  85.0%  88.4%  88.3%  89.7%
  good geometry, weak algebra                        77.4%  84.7%  86.6%  90.5%  91.8%
  low base in grade 9                                69.5%  79.4%  79.8%  79.4%  81.4%
  known at random, ignoring prerequisites            78.8%  77.4%  77.9%  78.7%  79.7%
  grade 9, gap: fractions and rational equations     82.1%  77.7%  81.3%  84.9%  86.2%
  PTNK candidate                                     67.6%  79.3%  76.3%  80.9%  81.4%
  PTNK candidate, no number theory                   69.2%  80.1%  81.8%  86.5%  87.6%
  grade 8, good at number theory                     87.4%  82.2%  84.3%  86.7%  87.4%
  olympiad student                                   78.4%  83.1%  85.0%  87.6%  88.0%
  middle of grade 8                                  85.6%  82.3%  83.3%  89.1%  90.4%
  grade 7, behind                                    82.7%  85.5%  85.1%  88.2%  88.2%
  grade 6                                            66.7%  85.8%  85.8%  89.8%  89.8%
```
