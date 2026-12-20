#!/usr/bin/env node
// Tests for Job 30: Record-and-replay harness (record with fake upstream, strip keys/headers,
// replay with no key & upstream shut down -> byte-identical results, changed prompt detected).
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { createReplayProxy } = require("./proxy");
const { createServer } = require("../../../gemini/server/server");

const ROOT = path.resolve(__dirname, "..", "..", "..");
const FAKE_SECRET = "RECORD_TEST_SECRET_KEY_888999";

let failed = 0;
function ok(label, cond, detail = "") {
  console.log((cond ? "ok   " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!cond) failed++;
}

async function run() {
  const casDir = fs.mkdtempSync(path.join(os.tmpdir(), "mpt-replay-"));

  // 1. Start fake Gemini upstream
  const fakeUpstream = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if (req.url.startsWith("/v1beta/models?")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ models: [{ name: "models/gemini-2.5-flash", inputTokenLimit: 1048576 }] }));
      }
      if (req.url.includes(":streamGenerateContent")) {
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        res.write("data: " + JSON.stringify({ candidates: [{ content: { parts: [{ text: "Part A + " }] } }] }) + "\n\n");
        res.write("data: " + JSON.stringify({ candidates: [{ content: { parts: [{ text: "Part B" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 6 } }) + "\n\n");
        return res.end();
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "Exact answer: x = 7" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 18, candidatesTokenCount: 9 }
      }));
    });
  });
  await new Promise((r) => fakeUpstream.listen(0, "127.0.0.1", r));
  const upPort = fakeUpstream.address().port;

  // 2. Record through Route B server -> replay proxy (record mode) -> fake upstream
  const recProxy = createReplayProxy({ mode: "record", dir: casDir, upstreamUrl: `http://127.0.0.1:${upPort}` });
  await new Promise((r) => recProxy.listen(0, "127.0.0.1", r));
  const recPort = recProxy.address().port;

  const routeBRec = createServer({
    repoRoot: ROOT,
    geminiBaseUrl: `http://127.0.0.1:${recPort}`,
    apiKey: FAKE_SECRET,
    log: () => {}
  });
  await new Promise((r) => routeBRec.listen(0, "127.0.0.1", r));
  const rbRecBase = `http://127.0.0.1:${routeBRec.address().port}`;

  const genBody = JSON.stringify({ model: "gemini-2.5-flash", contents: [{ role: "user", parts: [{ text: "Solve 2x = 14" }] }] });
  const strBody = JSON.stringify({ model: "gemini-2.5-flash", contents: [{ role: "user", parts: [{ text: "Stream 3x = 21" }] }] });

  let recGenText, recStrText;
  try {
    recGenText = await (await fetch(rbRecBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: genBody })).text();
    recStrText = await (await fetch(rbRecBase + "/api/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body: strBody })).text();
    ok("record mode captures both generate and SSE stream calls", recProxy.stats.recorded === 2 && recGenText.includes("x = 7") && recStrText.includes("Part B"));
  } finally {
    routeBRec.close();
    recProxy.close();
    fakeUpstream.close(); // SHUT DOWN UPSTREAM completely before replay!
  }

  // Verify zero API key or auth header saved in any cassette file
  const files = fs.readdirSync(casDir);
  const leaked = files.some((f) => {
    const txt = fs.readFileSync(path.join(casDir, f), "utf8");
    return txt.includes(FAKE_SECRET) || /x-goog-api-key|authorization/i.test(txt);
  });
  ok("recorded cassette files contain no API key or auth headers", !leaked && files.length >= 3);

  // 3. Replay mode with NO upstream and NO real API key!
  const repProxy = createReplayProxy({ mode: "replay", dir: casDir, apiKey: "" });
  await new Promise((r) => repProxy.listen(0, "127.0.0.1", r));
  const repPort = repProxy.address().port;

  const routeBRep = createServer({
    repoRoot: ROOT,
    geminiBaseUrl: `http://127.0.0.1:${repPort}`,
    apiKey: "replay-dummy-not-sent",
    log: () => {}
  });
  await new Promise((r) => routeBRep.listen(0, "127.0.0.1", r));
  const rbRepBase = `http://127.0.0.1:${routeBRep.address().port}`;

  try {
    const repGenText = await (await fetch(rbRepBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: genBody })).text();
    const repStrText = await (await fetch(rbRepBase + "/api/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body: strBody })).text();
    ok("replay returns byte-identical /api/generate response with upstream offline", repGenText === recGenText);
    ok("replay returns byte-identical /api/stream SSE response with upstream offline", repStrText === recStrText);

    // Changed prompt MUST be detected as "needs a fresh recording"
    const changedBody = JSON.stringify({ model: "gemini-2.5-flash", contents: [{ role: "user", parts: [{ text: "Solve 2x = 16 (changed!)" }] }] });
    const missResp = await fetch(rbRepBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: changedBody });
    const missText = await missResp.text();
    ok("changed prompt is detected and reported as 'needs a fresh recording'",
      missResp.status === 404 && missText.includes("needs a fresh recording") && repProxy.stats.misses.length === 1);
  } finally {
    routeBRep.close();
    repProxy.close();
    try { fs.rmSync(casDir, { recursive: true, force: true }); } catch {}
  }

  console.log(failed ? `${failed} FAILED` : "ALL PASS");
  process.exit(failed ? 1 : 0);
}

run();
