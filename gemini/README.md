# Math Path Tutor — Gemini Web App (Route B)

This folder contains the **Gemini API (Route B)** build of Math Path Tutor (`gemini/index.html`), its model configuration (`gemini/models.json`), and a zero-dependency Node server (`gemini/server/`) that keeps `GEMINI_API_KEY` strictly on the server while serving the app and the self-hosted Pyodide proof engines (`pyodide/`).

> **Who pays?** In Route B, the **owner's `GEMINI_API_KEY`** pays for every user who opens your deployed URL. Always configure the built-in daily cap and per-IP rate limit below before sharing the link publicly.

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

- **Models:** Edit `gemini/models.json` (`best`, `default`, `quick` roles + `thinkingMode`: `"budget"` for Gemini 2.5 or `"level"` for Gemini 3+). The server automatically checks configured model IDs against `models.list` on startup and exposes the live input token limit to the browser.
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
