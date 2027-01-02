# Math Path Tutor

A math tutor for high-school and olympiad problems (geometry and algebra). Claude solves the problem, and engines running inside the browser check the work. It builds a learning path, practice sets, grades a student's own write-up, and — on the **Grading works** page — grades a whole class against an official answer key the way the teacher grades.

Live version (Claude artifact): https://claude.ai/artifact/8kMqhLxt2Zdn2LEhnPxSVz

## What's in this folder

| Path | What it is |
|---|---|
| `CHANGELOG.md` | What changed in each version (the app shows its version under Settings) |
| `index.html` | The built app, ready to publish: one self-contained page. **Don't edit it by hand** — it is assembled from `src/` and `engine-src/` by `tools/build.py`. |
| `src/page.html` | The page template: the HTML of every page, with `{{include:…}}` markers where the styles, scripts, engines and data go |
| `src/styles.css` | All the styles |
| `src/head.js` | The small script that runs before the page (MathJax set-up) |
| `src/worker/` | `porism-worker.js`: runs porism in its own worker and checks every proof it gives |
| `porism/` | `porism.wasm`, the geometry prover porism as WebAssembly (236 KB), shipped with the page like `pyodide/`; built by `tools/build_porism.py`. Without it the app works as before, only without these proofs |
| `vendor/porism/` | The C sources of porism the file is built from (MIT licence, unchanged, commit recorded) and our entry point `app.c` |
| `src/js/` | The app's script in numbered pieces, one per area (see below) |
| `src/data/` | The engine self-test suite, the worked demo shown on first load, and the AlphaGeometry licence text |
| `engine-src/` | The 9 Python engines — the only copy; the build embeds them into the page |
| `tools/unpack_pyodide.py` | Turns the official Pyodide archives into the archive-free files in `pyodide/unpacked/` (run it again when upgrading Pyodide) |
| `tools/build.py` | Builds `index.html`; `--check` tells you if it is out of date |
| `tools/check_removed.py` | Run on every pull request: fails if functions were removed but are still used, or if 5 or more were removed (usually a file replaced by an older copy). Add the `large-removal-ok` label to allow an intended removal. |
| `pyodide/` | Python 3.13 in WebAssembly (Pyodide 0.29.5) with numpy 2.2.5, SymPy 1.13.3 and mpmath 1.3.0, shipped with the page so the engines load from its own files. It holds **no archives**: the artifact review refuses content that embeds one, which would block the app for everyone outside the owner's organization. `unpacked/` has each archive Pyodide needs (the standard library zip and the numpy, SymPy and mpmath wheels) as one JSON bundle of its text files plus its compiled modules as real `.wasm` files; the engine worker rebuilds the archive in memory when Pyodide asks for it. To upgrade: download `pyodide-<version>.tar.bz2` from Pyodide's GitHub release, copy `pyodide.js`, `pyodide.asm.js`, `pyodide.asm.wasm` and `pyodide-lock.json` here, put `python_stdlib.zip` and the four wheels in a folder, run `tools/unpack_pyodide.py` on it, and change the version in `src/js/07-engine-loader.js`. python-flint and gmpy2 are left out on purpose: flint unpacks to 208 MB, and gmpy2 made SymPy slower in WebAssembly. |
| `dev-tests/` | The development test kit: `build.py` (makes a test page from `index.html` + a mock), `harness.js.html` (mock Claude runtime, fake database, worker bridge), `server2.py` (runs the engines natively for fast tests) and the end-to-end Playwright scripts `e2e_*.py`. Paths inside them are absolute (`/home/claude/...`); adjust them to your folder. |
| `dev-tests/test_engine_scout.js` | Engine Scout parser and exact-solver regression suite. Run from the repository root with `node dev-tests/test_engine_scout.js`; it starts and stops `server2.py` automatically. |

### The script, piece by piece (`src/js/`)

| File | Area |
|---|---|
| `01-core.js` | Start of the app: models, rendering helpers, tagged-output parsing, in-page numeric tools |
| `02-runs.js` | One run per problem, its display, status, and the main pipeline |
| `03-algebra-solver.js` | Calling the algebra solver portfolio and reading its results |
| `04-learning-path.js` | Saving runs, tabs, learning path pages, quiz |
| `05-prompts.js` | Main prompts and the exam-format pass |
| `06-pipeline-stages.js` | The stages of a run |
| `06b-fast-mode.js` | Fast mode: one call, checked by the engines |
| `06c-deep-mode.js` | Deep thinking v2: solve first along Normal mode's path (with Claude's own SymPy programs, NuminaMath-style), other approaches only if that isn't verified, then make the verified solution elegant; a per-problem token budget |
| `06d-normal-review.js` | Normal mode's check: engines first, then 2 independent reviewers, one repair, "not fully verified" if still blocked |
| `06e-meta-verify.js` | DeepSeekMath-V2-style checking shared by Normal and Deep: the 0 / 0.5 / 1 score a reviewer gives after listing its flags, and the meta-verifier that rules whether a reviewer's flag is real and as serious as it says before it may block |
| `07-engine-loader.js` | Loading Pyodide and the engines in a worker (shared download, cache, time limits) |
| `07b-porism.js` | porism, the second geometry prover: loading it, which goals it gets, what it may use for this student, and its proofs as short text for the prompts |
| `08-pdf.js` | PDF of the write-up |
| `09-explanations.js` | Guided walkthrough of a verified solution |
| `10-grading-works.js` | The Grading works page (teacher mode) |
| `11-practice.js` | Practice sets by level and the study guide |
| `12-grade-my-work.js` | Grading a student's own write-up |
| `13-study-mode.js` | Study mode: the student's own steps, checked and continued |
| `14-geometry.js` | Engine self-test and the geometry stage |
| `15-step-check.js` | Step-by-step verification (Lean-style `have` chain) |
| `16-figures.js` | Geometry panel and interactive figures |
| `17-algebra-engine.js` | Coordinates + SymPy for what AlphaGeometry can't express |
| `18-intake-and-prompts.js` | More prompts, "Practice this ×2", splitting typed problems |
| `18b-materials.js` | The student's own documents (PDF, Word, photos, text): reading them, summing up what they teach, and the passages used when solving |
| `19-storage-and-hub.js` | Saving (Claude account or this browser), the mechanics hub, interface language |
| `20-pages.js` | Solve · History · Hub pages |
| `21-ui-wiring.js` | Inputs, settings, chat, highlight-to-ask, demo, start-up |

The pieces are consecutive parts of **one** script that runs inside a single function, so they share its variables. They are not separate modules: keep the number prefixes (they set the order), and a piece on its own won't parse.

## Changing the app

1. Start from the **latest `main`** (`git pull`, or a fresh branch on GitHub). Change the lines you need inside the current file; never paste in a whole file from an older copy, because that undoes everything merged since.
2. Edit the files in `src/` or `engine-src/` — never `index.html`.
3. Run `python3 tools/build.py` to rebuild `index.html`.
4. Commit both the source change and the rebuilt `index.html`.

A GitHub check runs on every push and pull request: it fails if `index.html` doesn't match the sources, if the script doesn't parse, or if a Python engine doesn't compile. On pull requests a second check (`tools/check_removed.py`) fails if functions were removed by accident. The published Claude artifact is `index.html` plus `pyodide/` and `porism/porism.wasm`.

## The pages

- **Solve** — Claude solves (shortest rigorous method, optional second method), engines check it, step-by-step check, figures, learning path on demand, Grade my work, Practice (4 levels), quiz.
- **History** and **Hub** — saved problems and every theorem/technique used across them.
- **Grading works** — learning beforehand from the teacher's graded papers, test + official key reading, brief engine-checked solutions, per-student grading (official items, or judgement for other routes with mistakes + corrected version + conclusion), feedback-based learning, class table, CSV export.

## The engines (all in the browser, in a Web Worker)

- **AlphaGeometry 2 DDAR** (`parse.py`, `numericals.py`, `elimination.py`, `ddar.py`, `ag_runner.py`): synthetic geometry deduction with a time budget, plus the angle bisector theorem (both ways), a rule AlphaGeometry 2 lacks, after Newclid's rules r11/r12.
- **porism** (`porism/porism.wasm`, `src/worker/porism-worker.js`): a prover by Andrei Vasile Ciubara with the law of sines, Pythagoras and its own search for new points. It gets the goals AlphaGeometry 2's engine leaves open, right after the exact check. A proof counts only if our checker accepts every line: each given is one of ours, each step holds as a theorem on its own at random figures (60 digits), everything holds on fresh figures of the problem. Measured in `dev-tests/porism-trial/` and `dev-tests/geometry-eval/`.
- **Coordinate prover** (`bash_engine.py`): rebuilds a construction with symbolic coordinates and proves goals exactly.
- **Algebra solver** (`solver.py`, `alg_runner.py`): equations and systems, integer equations, inequalities (solving and proving: positive coefficients, Sturm, Buffalo Way, exact SOS, difference substitution, Bernstein subdivision), extrema, sums, sequences, functional equations, combinatorics patterns, parameter ("find m") problems.
- **Routine exam problems** (`routine.py`, read by `src/js/03c-routine.js`): common grade-9/10 equations, systems, simple inequalities, Vi-ét and "find m" problems are solved, written in answer-key style and checked twice without a Claude call; anything the reader does not know word for word goes to Claude. Measured in `dev-tests/routine-eval/`. Setting "Built-in solver for routine problems" (`#useRoutine`) turns it off.
- **Time guard** (`guard.py`): hard time limits inside Python via `sys.monitoring`, so nothing hangs.

## Running it

- **As a Claude artifact (how it's meant to run):** everything works. The Claude-powered parts use the artifact runtime (`window.claude.use("sample")`, `"downloads"`), and each person's use counts against their own Claude account.
- **Any static host (GitHub Pages, etc.):** the page opens and the engines load, but the Claude-powered features need the artifact runtime and won't work outside it. Making them work elsewhere means replacing `sample` with calls to the Claude API through your own small server holding an API key (paid per use).

Local preview:

```bash
python3 -m http.server 8000
# open http://localhost:8000/
```

## Sharing outside your organization

Every file of a published artifact is reviewed before people outside the owner's organization can open it, and content that embeds an archive is refused. Pyodide's archives were the blocker (issue #2), so the page now ships none (see `pyodide/` above); a GitHub check keeps archives out of `pyodide/`. Whether outside people can open the app then depends on the review accepting real WebAssembly files (`pyodide.asm.wasm` and numpy's compiled modules), which is only known once it is published.

## Credits and licences

- AlphaGeometry DDAR code adapted from Google DeepMind's AlphaGeometry (Apache License 2.0). The angle bisector step follows the rule list of Newclid (Apache License 2.0); no Newclid code is included.
- porism by Andrei Vasile Ciubara (MIT License, `vendor/porism/LICENSE`, also inside the page), https://github.com/AndreiCiubara/porism, commit 41196d0.
- Pyodide (MPL 2.0), numpy (BSD), SymPy (BSD), mpmath (BSD) bundled unchanged (their archives unpacked, see `pyodide/`).
- MathJax, marked, DOMPurify, math.js, pdf.js, jsPDF and html2canvas load from public CDNs.
