# Math Path Tutor — Gemini Web App (Route B)

This folder contains the **Gemini API (Route B)** build of Math Path Tutor (`gemini/index.html`), its model configuration (`gemini/models.json`), and a zero-dependency Node server (`gemini/server/`) that keeps `GEMINI_API_KEY` strictly on the server while serving the app and the self-hosted Pyodide proof engines (`pyodide/`).

> **Who pays?** In Route B, the **owner's `GEMINI_API_KEY`** pays for every user who opens your deployed URL. Always configure the built-in daily cap and per-IP rate limit below before sharing the link publicly.
>
> **Why Route B only (no Gemini Canvas build)?** The Job 18 capability probe (`claude/gemini-canvas-probe.md`, tested 2026-12-20) confirmed that Gemini Canvas leaves `apiKey` empty (`length=0`) and returns `HTTP 403: Permission denied on the service.` for `models.list` and all 14 tested Gemini model IDs (including `gemini/canvas-sample.html` itself). Route A (Canvas) is therefore not shipped. The two ways to use the Gemini version are **Route B** (this server, the owner's key) and the **own-key page** `gemini/byok.html` (section 7, the student's own key).

---

## 1. Run Locally

```bash
# 1. Build gemini/index.html from src/
python3 tools/build.py --provider gemini-api

# 2. Start the server (never commit your key!)
export GEMINI_API_KEY="your-ai-studio-key"
node gemini/server/server.js
```

Open `http://127.0.0.1:8080`.

On PowerShell:
```powershell
$env:GEMINI_API_KEY = "your-ai-studio-key"
node gemini/server/server.js
```

---

## 2. Deploy to Google Cloud Run (Recommended)

Store your API key in Google Cloud Secret Manager (never commit it to git), then deploy from the repository root:

```bash
# Store your Gemini API key once in Secret Manager
printf '%s' "YOUR_KEY_HERE" | gcloud secrets create gemini-api-key --data-file=-

# Build and deploy (uses gemini/server/Dockerfile)
gcloud run deploy math-path-tutor-gemini \
  --source . \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --max-instances=1 \
  --set-secrets="GEMINI_API_KEY=gemini-api-key:latest" \
  --set-env-vars="DAILY_CALL_CAP=500,DAILY_TOKEN_CAP=2000000,RATE_LIMIT_RPM=30"
```

`--max-instances=1` matters: the daily caps and the per-IP limit are counted in the server's memory, so each extra instance would get its own full daily cap (and a restart resets the counts). With one instance the caps hold as written.

*(Copy `gemini/server/Dockerfile` to `Dockerfile` if deploying with `--source .`, or pass `--dockerfile=gemini/server/Dockerfile` via Cloud Build.)*

---

## 3. Deploy with Google AI Studio Build

1. Import this GitHub repository into **Google AI Studio Build**.
2. Set the build command to `python3 tools/build.py --provider gemini-api` and start command to `node gemini/server/server.js`.
3. Add **`GEMINI_API_KEY`** in the project's **Secrets / Environment Variables** panel (never in client code).
4. Share the generated URL.

---

## 4. Changing Models, Rate Limits, and Daily Caps

- **Models:** everything is in `gemini/models.json`; the rules that use it are in `src/platform/gemini-models.js`, shared by the server and the own-key page. Prices, levels and free-tier facts were checked on Google's own pages on 22 Dec 2026 ([models](https://aistudio.google.com/docs/models), [pricing](https://aistudio.google.com/docs/pricing), [thinking](https://aistudio.google.com/docs/thinking), [deprecations](https://aistudio.google.com/docs/deprecations)).

| Model | Used for | $ in / out per 1M tokens | Free key? | Highest thinking level |
|---|---|---|---|---|
| `gemini-4-carbon` | "Strongest available" on a paid key | 4 / 20 | no | `high` |
| `gemini-4-neon` | next strongest | 3 / 15 | no | `xhigh` |
| `gemini-helium` (18 Dec 2026) | small jobs and Fast mode; "Strongest available" on a free key | 1.50 / 7.50 | yes | `xhigh` |
| `gemini-4-hydrogen` | small jobs on a free key | 1.50 / 7.50 | yes | `xhigh` |
| `gemini-3.1-pro-preview` | older | 2 / 12 (4 / 18 above 200k) | no | `high` |
| `gemini-3.8-flash`, `gemini-3.6-flash` | older | 0.75 / 3.75, **1.50 / 7.50 from 1 Jan 2027** | yes | `high` |
| `gemini-3-flash-preview` | older | 0.50 / 3 | yes | `high` |
| `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-2.5-flash-lite` | quick helper steps | 0.30 / 2.50, 0.25 / 1.50, 0.10 / 0.40 | yes | `high` / `high` / budget |

  - **A model is offered only when Google's `models.list` returns it and it has a price here.** To add one: a line in `strength` (in order of strength; `freeTier`, `maxThinkingLevel`, `note`, `noteVi`), its price, and its family in `allowedFamilies` if the name is new. An announced price change goes in `from: [{ "date", "input", "output" }]`.
  - **`retired`** maps ids Google has switched off to the model it answers with (Argon → Carbon, 2.5 Pro → 3.8 Flash, 2.5 Flash → 3.5 Flash-Lite). They are never listed; a saved choice goes back to "Strongest available" and the page says so once.
  - **Free keys.** Google refuses Carbon, Neon and Pro ("limit: 0"). After the first refusal the paid-only models are shown greyed "(needs a paid key)", the next strongest free model answers, and the page says so once; this is remembered until midnight Pacific, when Google's daily quotas restart, or until the key is saved again. Free keys also have small limits per model (reported in Dec 2026: about 5 requests a minute and 20 a day for Helium, Hydrogen and Flash): the app waits out a busy minute, gives small jobs a different model from the main solve, and moves to the next free model when a day's quota is used up. The main solve stops rather than drop to a Flash-Lite model. Google Search isn't in the free tier of Gemini 3 and newer.
  - **A wrong key never changes the model.**
- **Cost & abuse controls (environment variables):**

| Variable | Default | Purpose |
|---|---:|---|
| `GEMINI_API_KEY` | *(required)* | Server-only API key from Google AI Studio. Never sent to the browser or logged. |
| `PORT` | `8080` | HTTP listening port. |
| `DAILY_CALL_CAP` | `500` | Maximum total Gemini API calls per UTC day across all users. |
| `DAILY_TOKEN_CAP` | `2000000` | Maximum total Gemini tokens per UTC day across all users. |
| `DAILY_COST_CAP_USD` | `5.0` | Maximum total estimated USD spend per UTC day (computed from `pricingPerMillionUsd` in `gemini/models.json`). |
| `DEVICE_DAILY_CALL_CAP` | `60` | Fair-share max calls per anonymous device per UTC day. |
| `DEVICE_DAILY_COST_CAP_USD` | `0.75` | Fair-share max USD spend per anonymous device per UTC day. |
| `RATE_LIMIT_RPM` | `30` | Maximum requests per minute per client IP and per device. |
| `ALLOWED_ORIGINS` | *(same host)* | Comma-separated extra origins allowed to call `/api/*`; all other cross-origin browser requests get `403`. |
| `COUNTERS_FILE` | *(empty)* | Optional JSON file path so today's counters survive server restarts. |
| `COUNTERS_BUCKET` | *(empty)* | Optional Cloud Storage bucket name for persisting today's counters on Cloud Run. |
| `TRUST_PROXY_HOPS` | `1` on Cloud Run, else `0` | How many proxies in front of the server append to `X-Forwarded-For`. The client's address is taken that many entries from the END (the first entry is written by the client and can be faked). Set `0` when the server is reached directly. |
| `MAX_BODY_BYTES` | `12582912` (12 MB) | Maximum request body size (protects against huge uploads). |

When the daily cap is reached, users see a clear message stating when the quota resets (midnight UTC), and the client stops retrying immediately (`NO_RETRY`).

---

## 5. Browser Storage & Backup / Restore

In Route B, runs, the Mechanics Hub, lessons, homework sets, mistake logs, and Grading Works workspaces are stored locally in the user's browser via **IndexedDB** (`mpt-gemini-v1`) behind the same `Store` interface (250 KB per-record cap).

To move data across browsers or devices, open **Settings → Backup all (JSON) / Restore (JSON)** (**Sao lưu toàn bộ / Khôi phục**) to export or import everything in one `.json` file.

---

## 6. Publishing a New Version from `main` (Checklist)

Use this checklist whenever publishing an updated Gemini build from `main`:

1. **Sync `main` and check version metadata**
   - `git checkout main && git pull --ff-only origin main`
   - Verify `APP_VERSION` in `src/js/01-core.js` and `CHANGELOG.md` are up to date (bump `APP_VERSION` automatically updates `gemini/sw.js`'s cache bucket `mpt-app-v<APP_VERSION>`).
   - Verify `pricingPerMillionUsd` and `pricingCheckedDate` in `gemini/models.json` match [Google's pricing page](https://aistudio.google.com/docs/pricing), and that `retired` matches [its deprecations page](https://aistudio.google.com/docs/deprecations).
2. **Build and verify all outputs**
   - `python3 tools/build.py --all`
   - `python3 tools/build.py --all --check` (must report `index.html`, `gemini/index.html`, `gemini/sw.js`, and `gemini/byok.html` up to date).
3. **Run the Gemini & parity test suites**
   - `node dev-tests/test_gemini_identity.js` (0 visible "Claude" strings in `gemini/index.html`, first-run & usage checks)
   - `node dev-tests/test_gemini_byok.js` (BYOK adapter, key safety, header-only auth, EN/VI strict Claude-vs-BYOK parity)
   - `node dev-tests/test_gemini4.js` and `python3 dev-tests/e2e_gemini4_menu.py` (Gemini 4 models, free and paid keys, the model menu in both pages)
   - `node dev-tests/test_platform_gemini.js`
   - `node dev-tests/test_gemini_server.js`
   - `node dev-tests/test_trusted_storage.js`
   - `node dev-tests/gemini-eval/replay/test_replay.js`
   - `node dev-tests/e2e_gemini_route_b.js` (13/13 including real Pyodide 23/23)
   - `node dev-tests/e2e_gemini_offline.js` (10/10 offline & 0-network 2nd-visit check)
4. **Deploy to Cloud Run or AI Studio Build**
   - Confirm `GEMINI_API_KEY` is configured as a server secret (never committed, never in client HTML).
   - Confirm `--max-instances=1` (or `COUNTERS_BUCKET` set) plus `DAILY_COST_CAP_USD`, `DEVICE_DAILY_COST_CAP_USD`, `DAILY_CALL_CAP`, `RATE_LIMIT_RPM`, and `ALLOWED_ORIGINS`.
   - Deploy (`gcloud run deploy ...` or AI Studio Build redeploy).
5. **Post-deploy smoke check**
   - `GET /healthz` → `{ "ok": true, "provider": "gemini-api" }`.
   - `GET /api/models` → confirm `checked: true`, expected `strongest.id` and `availableModels`, and healthy `quota` (`callsRemaining`, `costRemainingUsd`).
   - Open the deployed URL in an incognito window: verify the first-run screen works and is skippable, Settings About shows the model & engine verification note, and a short solve returns a verified answer with usage & remaining cap.

---

## 7. Bring Your Own Key (BYOK) Standalone Build (`gemini/byok.html`)

For users who want to run Math Path Tutor directly in their browser with **their own Gemini API key** (no server required):

- **Build:** `python3 tools/build.py --provider gemini-byok` writes a single self-contained HTML file at `gemini/byok.html` (~2.29 MB).
- **porism (optional):** the geometry prover is a separate file. Put the repository's `porism/` folder beside the page to use it; without it geometry works as before, with the other engines only.
- **Direct to Google (header-only):** calls `https://generativelanguage.googleapis.com/v1beta/models/<id>:generateContent` and `:streamGenerateContent?alt=sse` directly from the browser using the `x-goog-api-key` HTTP header (verified CORS-allowed by Google with HTTP 200). The key is never placed in any URL (`?key=`), never stored in History, IndexedDB, backups/exports, logs, or error messages, and is shown only as `AIza…last4`.
- **On-device controls:** Settings → **Your Gemini API key** provides **Save**, **Forget my key**, and a per-device daily spending limit (default `$1/day`, calculated with `gemini/models.json` pricing; calls on a key known to be free count as $0). On a paid key Carbon can use $1 in one or two long solves: raise the limit, or pick Neon or Helium.
- **Canvas & GitHub Pages + Add to Home Screen:**
  - If pasted into Gemini Canvas and Canvas injects `apiKey` at runtime, the key box is skipped automatically.
  - Because `gemini/byok.html` is ~2.29 MB (including all embedded Python engines), if Gemini Canvas rejects pasting a file of this size, host the repo on **GitHub Pages** and open `https://<owner>.github.io/<repo>/gemini/byok.html` (or open `gemini/byok.html` directly):
    - **iPhone / iPad (Safari):** open the link → tap **Share** → **Add to Home Screen**.
    - **Android (Chrome):** open the link → tap **⋮** → **Add to Home screen** / **Install app**.

---

## 8. Prompt caching (checked 1 January 2027)

Gemini 4 reuses only identical beginnings of 4,096 tokens or more. Fixed text in the app's prompts is shorter (about 3,300 tokens at most, estimated), so reordering the prompts would save nothing; they were left unchanged. From 12 January 2027 Google charges 125 % for input it writes to the cache: none of the recorded requests was long enough for that, but very long tests, chats or documents can be. Numbers, limits and how to repeat the check: `dev-tests/gemini-eval/prefix/README.md`. Real savings or costs have not been measured (no key).
