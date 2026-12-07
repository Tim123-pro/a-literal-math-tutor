# Math Path Tutor

A math tutor for high-school and olympiad problems (geometry and algebra). Claude solves the problem, and engines running inside the browser check the work. It builds a learning path, practice sets, grades a student's own write-up, and — on the **Grading works** page — grades a whole class against an official answer key the way the teacher grades.

Live version (Claude artifact): https://claude.ai/artifact/8kMqhLxt2Zdn2LEhnPxSVz

## What's in this folder

| Path | What it is |
|---|---|
| `index.html` | The whole app: page, styles, script, and the Python engine sources embedded as `<script type="text/plain" data-pyfile="…">` blocks |
| `engine-src/` | Readable copies of the 9 Python engine files, extracted from `index.html` (identical to what runs) |
| `pyodide/` | Python 3.12 in WebAssembly (Pyodide 0.26.4) with numpy 1.26.4 and SymPy 1.12, bundled so the engines load from the page's own files. `.whl.wasm` / `.zip.wasm` files are ordinary wheels/zips renamed so the artifact host accepts them; the page adds the suffix back when it fetches them. mpmath 1.3.0 ships as plain Python source in `mpmath-src.json` and is written into the engine's file system at start-up (`pyodide-lock.json` is edited accordingly). |
| `dev-tests/` | The development test kit: `build.py` (makes a test page from `index.html` + a mock), `harness.js.html` (mock Claude runtime, fake database, worker bridge), `embed.py` (puts edited engine files back into `index.html`), `server2.py` (runs the engines natively for fast tests) and the end-to-end Playwright scripts `e2e_*.py`. Paths inside them are absolute (`/home/claude/...`); adjust them to your folder. |

## The pages

- **Solve** — Claude solves (shortest rigorous method, optional second method), engines check it, step-by-step check, figures, learning path on demand, Grade my work, Practice (4 levels), quiz.
- **History** and **Hub** — saved problems and every theorem/technique used across them.
- **Grading works** — learning beforehand from the teacher's graded papers, test + official key reading, brief engine-checked solutions, per-student grading (official items, or judgement for other routes with mistakes + corrected version + conclusion), feedback-based learning, class table, CSV export.

## The engines (all in the browser, in a Web Worker)

- **AlphaGeometry 2 DDAR** (`parse.py`, `numericals.py`, `elimination.py`, `ddar.py`, `ag_runner.py`): synthetic geometry deduction with a time budget.
- **Coordinate prover** (`bash_engine.py`): rebuilds a construction with symbolic coordinates and proves goals exactly.
- **Algebra solver** (`solver.py`, `alg_runner.py`): equations and systems, integer equations, inequalities (solving and proving: positive coefficients, Sturm, Buffalo Way, exact SOS), extrema, sums, sequences, functional equations, combinatorics patterns, parameter ("find m") problems.
- **Time guard** (`guard.py`): hard time limits inside Python via `sys.monitoring`, so nothing hangs.

## Running it

- **As a Claude artifact (how it's meant to run):** everything works. The Claude-powered parts use the artifact runtime (`window.claude.use("sample")`, `"downloads"`), and each person's use counts against their own Claude account.
- **Any static host (GitHub Pages, etc.):** the page opens and the engines load, but the Claude-powered features need the artifact runtime and won't work outside it. Making them work elsewhere means replacing `sample` with calls to the Claude API through your own small server holding an API key (paid per use).

Local preview:

```bash
python3 -m http.server 8000
# open http://localhost:8000/
```

## Known limit

Claude's file review for public sharing currently rejects the bundled binary engine files (`numpy…whl.wasm`, possibly others), so people outside the owner's organization can't open the artifact. A public copy would need to download Pyodide/numpy/SymPy from the public Pyodide CDN instead of bundling them.

## Credits and licences

- AlphaGeometry DDAR code adapted from Google DeepMind's AlphaGeometry (Apache License 2.0).
- Pyodide (MPL 2.0), numpy (BSD), SymPy (BSD), mpmath (BSD) bundled unchanged (mpmath repackaged as source).
- MathJax, marked, DOMPurify, math.js, pdf.js, jsPDF and html2canvas load from public CDNs.
