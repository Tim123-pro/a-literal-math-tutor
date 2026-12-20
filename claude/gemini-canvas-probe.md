# Gemini Canvas Capability Probe Results (Job 18)

> **Instructions for owner:** Paste `gemini/probe-canvas.html` into a Gemini Canvas app on `gemini.google.com`, click **Run all probes**, reload once and re-run **4–5. Storage & Net only** to check persistence, paste `gemini/probe-size-1mb.html` / `3mb` / `5mb` to test code size limits, test opening the shared link from a second Google account, then click **Copy results (Markdown)** and paste below.

- **Date tested:** _TBD_
- **Canvas URL / environment:** _TBD_
- **Browser / OS:** _TBD_

## 1. Models with Built-in Access (`apiKey = ""`)

| Probe | Status (200 / 403 / 404) | Latency (ms) | Notes / `modelVersion` |
|---|---|---|---|
| `apiKey injected (length > 0)` | _TBD_ | — | _TBD_ |
| `models.list` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-3-flash-preview` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-2.5-flash-preview-09-2025` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-2.5-flash-preview-05-20` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-2.0-flash` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-3.1-pro-preview` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-3-pro` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-3-pro-preview` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-2.5-pro` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-3.8-flash` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-3-flash` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-2.5-flash` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-3.1-flash-lite` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-3.1-flash-lite-preview` | _TBD_ | _TBD_ | _TBD_ |
| `gemini-2.5-flash-lite` | _TBD_ | _TBD_ | _TBD_ |

## 2. Features on Working Model (`_TBD_`)

| Feature | Status | Latency (ms) | Notes |
|---|---|---|---|
| Streaming (`:streamGenerateContent?alt=sse`) | _TBD_ | _TBD_ | _TBD_ |
| `thinkingConfig` (`low`) | _TBD_ | _TBD_ | _TBD_ |
| `thinkingConfig` (`high`) | _TBD_ | _TBD_ | _TBD_ |
| Function calling (1 tool round) | _TBD_ | _TBD_ | _TBD_ |
| `responseMimeType` + `responseSchema` | _TBD_ | _TBD_ | _TBD_ |
| Inline image (`inlineData` PNG) | _TBD_ | _TBD_ | _TBD_ |
| `systemInstruction` | _TBD_ | _TBD_ | _TBD_ |
| Prompt size 50 KB | _TBD_ | _TBD_ | _TBD_ |
| Prompt size 200 KB | _TBD_ | _TBD_ | _TBD_ |
| Prompt size 1 MB | _TBD_ | _TBD_ | _TBD_ |
| **Largest prompt accepted** | _TBD_ | — | _TBD_ |

## 3. Engines (Pyodide CDN + SymPy + Web Worker)

| Probe | Status | Time (ms) | Notes |
|---|---|---|---|
| Blob Web Worker | _TBD_ | _TBD_ | _TBD_ |
| Pyodide load from jsDelivr CDN (`v0.29.5`) | _TBD_ | _TBD_ | _TBD_ |
| `loadPackage("sympy")` + `factor(x**2 - 1)` | _TBD_ | _TBD_ | _TBD_ |

## 4. Storage & Persistence

| Probe | Status | Notes / Quota / Persistence Across Reload |
|---|---|---|
| `localStorage` | _TBD_ | _TBD_ |
| `IndexedDB` | _TBD_ | _TBD_ |
| `navigator.storage.estimate()` | _TBD_ | _TBD_ |
| Canvas built-in "Save data across sessions" / globals | _TBD_ | _TBD_ |
| Cache Storage | _TBD_ | _TBD_ |

## 5. Network & File Downloads

| Probe | Status | Time (ms) | Notes |
|---|---|---|---|
| Cross-host `fetch` (jsDelivr JSON) | _TBD_ | _TBD_ | _TBD_ |
| Blob file download (`a[download]`) | _TBD_ | — | _TBD_ |

## 6. Paste Size Limits (Today's `gemini/index.html` is ~2.0–2.5 MB; check up to 5 MB)

| File | Size | Accepted by Canvas? | Notes |
|---|---|---|---|
| `gemini/probe-size-1mb.html` | 1 MB | _TBD_ | _TBD_ |
| `gemini/probe-size-3mb.html` | 3 MB | _TBD_ | _TBD_ |
| `gemini/probe-size-5mb.html` | 5 MB | _TBD_ | _TBD_ |

## 7. Who Pays (Shared Canvas App Opened by Another Account)

- **Does a second Google account get answers?** _TBD_
- **Whose Gemini quota/account is used (viewer's or owner's)?** _TBD_
- **Does Canvas inherit the viewer's selected Gemini model, or always use the model in the URL?** _TBD_

---

## Decision

> Fill in after the owner pastes the probe results above:

- [ ] **(a) Route A can hold the whole app** (Gemini + engines + storage + full HTML size)
- [ ] **(b) Route A can hold the app without engines** (or lite build without heavy features)
- [ ] **(c) Route A cannot hold the app → Route B only**
