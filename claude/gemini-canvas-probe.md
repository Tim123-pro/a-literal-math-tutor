# Gemini Canvas Capability Probe Results (Job 18)

- **Date tested:** `2026-12-20` (full probe `06:10:07Z`, Quick mode follow-up `06:16:03Z`)
- **Canvas Origins:**
  - `https://4cqmal3gh0ehsyx7m56kr8nj5uig869ytr9krg2m4c83eye1oh-h1045175073.scf.usercontent.goog`
  - `https://0drgx4olulsyvcil67g753woqg8rt104z6e56h00gh15m9o00b-h1045175073.scf.usercontent.goog`
- **Browser / OS:** `Chrome 159 / Windows 10 (x64)`
- **Baseline check (`gemini/canvas-sample.html`):** Even Gemini's own generated `canvas-sample.html` (created with **Add Gemini features** enabled) did **not** answer without a user-pasted key — it hit `HTTP 403` and prompted for a custom API key.

## 1. Models with Built-in Access (`apiKey = ""`)

| Probe | Status | Latency (ms) | Details |
|---|---|---|---|
| `apiKey injected (length > 0)` | **NO** | — | `apiKey` is empty string (`length=0`) |
| `models.list` | HTTP 403 | 162 ms | `Permission denied on the service.` |
| `gemini-3-flash-preview` | HTTP 403 | 168 ms | `Permission denied on the service.` |
| `gemini-2.5-flash-preview-09-2025` | HTTP 403 | 152 ms | `Permission denied on the service.` |
| `gemini-2.5-flash-preview-05-20` | HTTP 403 | 199 ms | `Permission denied on the service.` |
| `gemini-2.0-flash` | HTTP 403 | 185 ms | `Permission denied on the service.` |
| `gemini-3.1-pro-preview` | HTTP 403 | 149 ms | `Permission denied on the service.` |
| `gemini-3-pro` | HTTP 403 | 185 ms | `Permission denied on the service.` |
| `gemini-3-pro-preview` | HTTP 403 | 149 ms | `Permission denied on the service.` |
| `gemini-2.5-pro` | HTTP 403 | 149 ms | `Permission denied on the service.` |
| `gemini-3.8-flash` | HTTP 403 | 146 ms | `Permission denied on the service.` |
| `gemini-3-flash` | HTTP 403 | 150 ms | `Permission denied on the service.` |
| `gemini-2.5-flash` | HTTP 403 | 191 ms | `Permission denied on the service.` |
| `gemini-3.1-flash-lite` | HTTP 403 | 145 ms | `Permission denied on the service.` |
| `gemini-3.1-flash-lite-preview` | HTTP 403 | 155 ms | `Permission denied on the service.` |
| `gemini-2.5-flash-lite` | HTTP 403 | 167 ms | `Permission denied on the service.` |

## 2. Features on Working Model (`none`)

| Feature | Status | Latency (ms) | Notes |
|---|---|---|---|
| Streaming (`:streamGenerateContent?alt=sse`) | HTTP 403 | 149 ms | `Permission denied on the service.` |
| `thinkingConfig` (`low`) | HTTP 403 | 74 ms | `Permission denied on the service.` |
| `thinkingConfig` (`high`) | HTTP 403 | 66 ms | `Permission denied on the service.` |
| Function calling (1 tool round) | HTTP 403 | 79 ms | `Permission denied on the service.` |
| `responseMimeType` + `responseSchema` | HTTP 403 | 79 ms | `Permission denied on the service.` |
| Inline image (`inlineData` PNG) | HTTP 403 | 79 ms | `Permission denied on the service.` |
| `systemInstruction` | HTTP 403 | 71 ms | `Permission denied on the service.` |
| Prompt size 50 KB | HTTP 403 | 143 ms | `Permission denied on the service.` |
| Prompt size 200 KB | HTTP 403 | 174 ms | `Permission denied on the service.` |
| Prompt size 1 MB | HTTP 403 | 353 ms | `Permission denied on the service.` |
| **Largest prompt accepted** | **FAIL** | — | `none` |

## 3. Engines (Pyodide CDN + SymPy + Web Worker)

| Probe | Status | Time (ms) | Notes |
|---|---|---|---|
| Blob Web Worker | **PASS** | 7 ms | `pong={"pong":42}` |
| Pyodide load from jsDelivr CDN (`v0.29.5`) | **PASS** | 2156 ms | loaded from `https://cdn.jsdelivr.net/pyodide/v0.29.5/full/` |
| `loadPackage("sympy")` + `factor(x**2 - 1)` | **PASS** | 3112 ms | `factor(x^2-1) = (x - 1)*(x + 1)` |

## 4. Storage & Persistence

| Probe | Status | Notes / Quota |
|---|---|---|
| `localStorage` | **PASS** | Write/read OK (reload persistence skipped after Section 1 failed) |
| `IndexedDB` | **PASS** | Write/read OK (reload persistence skipped after Section 1 failed) |
| `navigator.storage.estimate()` | **PASS** | `usage=1.8 KB`, `quota=10240.0 MB`, `persisted=false` |
| Canvas built-in globals | **INFO** | `globals=[__firebase_config(string), __app_id(string), __initial_auth_token(string)]` |
| Cache Storage | **INFO** | Relative URL rejected in run 1; skipped after Section 1 failed |

## 5. Network & File Downloads

| Probe | Status | Time (ms) | Notes |
|---|---|---|---|
| Cross-host `fetch` (jsDelivr JSON) | **PASS** | 3 ms | HTTP 200, 122,027 bytes |
| Blob file download (`a[download]`) | **PASS** | — | Blob URL + `a[download]` supported |

## 6–7. Paste Size Limits & Who Pays

- Skipped (not applicable because Gemini Canvas does not inject a working credential for any model; even `gemini/canvas-sample.html` failed without a custom key).

---

## Decision

- [ ] **(a) Route A can hold the whole app**
- [ ] **(b) Route A can hold the app without engines**
- [x] **(c) Route A cannot hold the app → Route B only**

**Why:** Although Canvas can run Web Workers, Pyodide, and SymPy, it leaves `apiKey` empty (`length=0`) and returns `HTTP 403: Permission denied on the service.` for `models.list` and all 14 tested Gemini model IDs (including `gemini-3-flash-preview`, `gemini-2.5-flash-preview-09-2025`, `gemini-2.5-flash-preview-05-20`, and `gemini-2.0-flash`). Because we never ship a browser-side "enter your API key" box, **Route A (Gemini Canvas) is dropped / deferred (`Job 21` skipped)** and all Gemini deployment goes through **Route B (`gemini/index.html` + `gemini/server/`)**.
