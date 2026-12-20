# Gemini Eval Record-and-Replay Harness (Job 30)

Record live Gemini API responses once during Job 22, then replay them offline with **zero API key and zero cost**.

## Record once (uses `GEMINI_API_KEY`)
```bash
# Terminal 1: start recording proxy
GEMINI_API_KEY="..." node dev-tests/gemini-eval/replay/proxy.js --mode record --dir dev-tests/gemini-eval/replay/cassettes --port 8779

# Terminal 2: point Route B server at the proxy
GEMINI_API_KEY="..." GEMINI_BASE_URL="http://127.0.0.1:8779" node gemini/server/server.js
```
API keys, `Authorization` headers, and cookies are stripped before writing each `<sha256>.json` cassette file.

## Replay forever ($0, no API key)
```bash
# Terminal 1: start replay proxy (no key needed)
node dev-tests/gemini-eval/replay/proxy.js --mode replay --dir dev-tests/gemini-eval/replay/cassettes --port 8779

# Terminal 2: point Route B server at the replay proxy (any dummy key works; never leaves localhost)
GEMINI_API_KEY="replay-dummy" GEMINI_BASE_URL="http://127.0.0.1:8779" node gemini/server/server.js
```
Unchanged requests return byte-identical responses. Any changed prompt or parameter produces a different canonical SHA-256 hash and returns HTTP `404` with `code: "needs_fresh_recording"` ("needs a fresh recording").
