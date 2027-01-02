#!/usr/bin/env node
// Tests for Job 19: Provider layer (`Platform`), Gemini API adapter (`src/platform/gemini-api.js`),
// Gemini Canvas stub (`src/platform/gemini-canvas.js`), and fenced/surrounding-text tag & JSON parsing.
const fs = require("fs");
const http = require("http");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const modelsCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "dev-tests/fixtures/models-gemini-3.json"), "utf8"));
const geminiApiSrc = fs.readFileSync(path.join(ROOT, "src/platform/gemini-models.js"), "utf8") + "\n" + fs.readFileSync(path.join(ROOT, "src/platform/gemini-api.js"), "utf8");
const geminiCanvasSrc = fs.readFileSync(path.join(ROOT, "src/platform/gemini-canvas.js"), "utf8");
const claudeSrc = fs.readFileSync(path.join(ROOT, "src/platform/claude.js"), "utf8");
const coreSrc = fs.readFileSync(path.join(ROOT, "src/js/01-core.js"), "utf8");
const gradeSrc = fs.readFileSync(path.join(ROOT, "src/js/12-grade-my-work.js"), "utf8");

function loadAdapter(src, cfg) {
  return new Function("cfg", src + "\nreturn createPlatform(cfg);")(cfg);
}

// Extract stripFence, tag, lastTag, parseJsonTag from real source files to test exact shipped behavior
function loadParsers() {
  const sf = coreSrc.match(/function stripFence[\s\S]*?function lastTag[\s\S]*?\n  \}/)[0];
  const pj = gradeSrc.match(/function parseJsonTag[\s\S]*?\n  \}/)[0];
  return new Function(sf + "\n" + pj + "\nreturn { stripFence, tag, lastTag, parseJsonTag };")();
}

let failed = 0;
function ok(label, cond, detail = "") {
  console.log((cond ? "ok   " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!cond) failed++;
}

async function run() {
  let reqLog = [];
  let transientHits = 0;

  // Fake Gemini REST / SSE / Search / Models server
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch {}
      reqLog.push({ url: req.url, method: req.method, body });

      if (req.url === "/api/models") {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({
          inputTokenLimit: 1048576,
          roles: {
            best: { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", tier: "complex", thinkingMode: "budget", inputTokenLimit: 1048576 },
            default: { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", tier: "default", thinkingMode: "budget", inputTokenLimit: 1048576 },
            quick: { id: "gemini-2.5-flash-lite", name: "Gemini 2.5 Flash-Lite", tier: "quick", thinkingMode: "budget", inputTokenLimit: 1048576 }
          }
        }));
      }

      if (req.url === "/api/search") {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({
          results: [
            { title: "Cauchy-Schwarz inequality", url: "https://example.org/cs", snippet: "Standard sum-of-squares proof." }
          ]
        }));
      }

      const firstText = (body.contents && body.contents[0] && body.contents[0].parts && body.contents[0].parts[0] && body.contents[0].parts[0].text) || "";

      // Slow endpoint for Abort test
      if (firstText.includes("ABORT_ME")) {
        const t = setTimeout(() => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: "late" }] } }] }));
        }, 5000);
        req.on("close", () => clearTimeout(t));
        return;
      }

      // Safety block
      if (firstText.includes("SAFETY_BLOCK")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" }, candidates: [] }));
      }

      // Empty candidates
      if (firstText.includes("EMPTY_CAND")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ candidates: [], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 0 } }));
      }

      // Daily 429 quota (NO_RETRY)
      if (firstText.includes("DAILY_429")) {
        res.writeHead(429, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ code: "daily_cap", daily: true, message: "Daily quota reached" }));
      }

      // Transient 429 (retryable)
      if (firstText.includes("TRANSIENT_429")) {
        transientHits++;
        if (transientHits === 1) {
          res.writeHead(429, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ code: "burst_limit", message: "Too many requests per minute" }));
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Recovered after 429" }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 5 }
        }));
      }

      // 2-round tool call test (Round 1: 2 parallel calls; Round 2: 1 call; Round 3: final answer)
      if (firstText.includes("TOOL_TEST")) {
        const turns = body.contents.length;
        res.writeHead(200, { "Content-Type": "application/json" });
        if (turns === 1) {
          return res.end(JSON.stringify({
            candidates: [{
              content: {
                role: "model",
                parts: [
                  { thought: true, text: "Hidden internal thought should never appear." },
                  { functionCall: { name: "add", args: { a: 2, b: 3 } } },
                  { functionCall: { name: "mul", args: { a: 4, b: 5 } } }
                ]
              }
            }],
            usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 30 }
          }));
        }
        if (turns === 3) {
          return res.end(JSON.stringify({
            candidates: [{
              content: {
                role: "model",
                parts: [{ functionCall: { name: "add", args: { a: 5, b: 20 } } }]
              }
            }],
            usageMetadata: { promptTokenCount: 150, candidatesTokenCount: 10, thoughtsTokenCount: 15 }
          }));
        }
        return res.end(JSON.stringify({
          candidates: [{
            content: {
              role: "model",
              parts: [
                { thought: true, text: "Final hidden thought." },
                { text: "Tool total is 25." }
              ]
            },
            finishReason: "STOP"
          }],
          usageMetadata: { promptTokenCount: 180, candidatesTokenCount: 12, thoughtsTokenCount: 10 }
        }));
      }

      // Streaming SSE endpoint
      if (req.url === "/api/stream") {
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        const events = [
          { candidates: [{ content: { parts: [{ thought: true, text: "SECRET THOUGHT" }] } }] },
          { candidates: [{ content: { parts: [{ text: "Hello " }] } }] },
          { candidates: [{ content: { parts: [{ text: "Gemini " }] } }] },
          { candidates: [{ content: { parts: [{ text: "stream!" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 15, thoughtsTokenCount: 5 } }
        ];
        events.forEach((ev) => res.write("data: " + JSON.stringify(ev) + "\n\n"));
        res.write("data: [DONE]\n\n");
        return res.end();
      }

      // Job 25 structured output check: broken JSON when no responseSchema, valid JSON when responseSchema is sent
      if (firstText.startsWith("SCHEMA_TEST:")) {
        const tagKey = firstText.slice("SCHEMA_TEST:".length).trim();
        const gc = body.generationConfig || {};
        const hasSchema = gc.responseMimeType === "application/json" && gc.responseSchema && typeof gc.responseSchema === "object";
        const VALID_BY_KEY = {
          gw_grade: { questions: [{ q: "1", parts: [{ part: "", awarded: 2, max: 2 }] }], summary: "OK" },
          student_grade: { parts: [{ part: "1", score: 10, max: 10 }], summary: "OK" },
          result: { score: 1, verdict: "correct", feedback: "Good" },
          practice: { levels: [{ level: "know", items: [{ q: "2+2?" }] }] },
          rules: ["Check domain first"],
          adjudicate: { parts: [{ q: "1", part: "", pick: "first", why: "Matches key" }] },
          rubric: { total: 10, parts: [{ part: "1", marks: 10, items: [{ id: "a1", marks: 10, idea: "Solve" }] }] },
          steps: [{ say: "x = 2", check: "alg" }],
          lesson: { method: "AM-GM", why: "w", statement: "s", proof: "p", recognise: "r", examples: [{ q: "q", answer: "1", solution: "s" }], mistakes: "m", mini_check: [{ q: "q" }] },
          homework: { items: [{ q: "2x=4", answer: "2", solution: "x=2" }] },
          fix: { slip: "s", steps: ["a"], answer: "2", tip: "t" },
          tags: ["domain_condition"],
          hints: ["Step 1", "Step 2", "Step 3"],
          explain: { good: true, feedback: "Clear" }
        };
        res.writeHead(200, { "Content-Type": "application/json" });
        const replyText = hasSchema
          ? JSON.stringify(VALID_BY_KEY[tagKey] || { ok: true })
          : `<${tagKey}>{ "broken": true, trailing_comma: , \\bad }</${tagKey}>`;
        return res.end(JSON.stringify({
          candidates: [{ content: { parts: [{ text: replyText }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 15 }
        }));
      }

      // Default plain answer (verifies thought filtering + image inlineData echo)
      const hasImg = (body.contents[0].parts || []).some((p) => p.inlineData && p.inlineData.mimeType === "image/png");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        candidates: [{
          content: {
            role: "model",
            parts: [
              { thought: true, text: "DO NOT LEAK THOUGHT" },
              { text: hasImg ? "Saw PNG image!" : "Plain answer 42." }
            ]
          },
          finishReason: "STOP"
        }],
        usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 12, thoughtsTokenCount: 8 }
      }));
    });
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  try {
    const P = loadAdapter(geminiApiSrc, Object.assign({ apiBase: base }, modelsCfg));
    await P.init();

    // 1. Plain answer + thought filtering + thinkingBudget + usage
    const rPlain = await P.sample("What is 6*7?", { model: "gemini-2.5-pro", effort: "high" });
    ok("plain answer returns text and filters out thought parts", rPlain.text === "Plain answer 42." && !rPlain.text.includes("DO NOT LEAK"));
    ok("usage extracted from usageMetadata (prompt + candidates + thoughts)", rPlain.usage.input_tokens === 50 && rPlain.usage.output_tokens === 20, JSON.stringify(rPlain.usage));
    const plainReq = reqLog.find((x) => x.url === "/api/generate");
    ok("effort maps to thinkingBudget for Gemini 2.5", plainReq.body.generationConfig.thinkingConfig.thinkingBudget === 8192);

    // 1b. Gemini 3+ model maps effort to thinkingLevel
    reqLog.length = 0;
    await P.sample("Level check", { model: "gemini-3.5-flash", effort: "high" });
    ok("effort maps to thinkingLevel for Gemini 3+ models", reqLog[0].body.generationConfig.thinkingConfig.thinkingLevel === "high");

    // 2. Streamed answer via SSE + thought chunk filtered out
    const streamSnaps = [];
    const rStream = await P.sample("Stream test", { onText: ({ text }) => streamSnaps.push(text) });
    ok("streamed answer invokes onText progressively and omits thoughts",
      rStream.text === "Hello Gemini stream!" && streamSnaps.length === 3 && streamSnaps.every((s) => !s.includes("SECRET THOUGHT")),
      JSON.stringify(streamSnaps));
    ok("streamed answer reports usageMetadata", rStream.usage.input_tokens === 40 && rStream.usage.output_tokens === 20);

    // 3. 2-round tool call with parallel execution in round 1 + accumulated usage
    const starts = [];
    const tools = [
      {
        name: "add", description: "Add two numbers",
        inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] },
        execute: async ({ a, b }) => { starts.push({ n: "add", t: Date.now() }); await new Promise((r) => setTimeout(r, 40)); return { sum: a + b }; }
      },
      {
        name: "mul", description: "Multiply two numbers",
        inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] },
        execute: async ({ a, b }) => { starts.push({ n: "mul", t: Date.now() }); await new Promise((r) => setTimeout(r, 40)); return { prod: a * b }; }
      }
    ];
    const rTool = await P.sample("TOOL_TEST compute", { tools });
    ok("2-round tool loop completes with final text and no leaked thoughts", rTool.text === "Tool total is 25.");
    ok("round 1 tool calls ran in parallel (start delta < 30ms)", starts.length === 3 && Math.abs(starts[1].t - starts[0].t) < 30);
    ok("tool usage accumulated across all 3 turns", rTool.usage.input_tokens === 430 && rTool.usage.output_tokens === 97, JSON.stringify(rTool.usage));

    // 4. Image prompt (inlineData part)
    const rImg = await P.sample("Read this photo", { images: [{ data: "iVBORw0KGgo=", mediaType: "image/png" }] });
    ok("image prompt sends inlineData part", rImg.text === "Saw PNG image!");

    // 5. Safety block -> empty_completion
    let blockErr = null;
    try { await P.sample("SAFETY_BLOCK"); } catch (e) { blockErr = e; }
    ok("safety block throws empty_completion", blockErr && blockErr.code === "empty_completion" && blockErr.blocked === true);

    // 6. Empty candidates -> empty_completion
    let emptyErr = null;
    try { await P.sample("EMPTY_CAND"); } catch (e) { emptyErr = e; }
    ok("empty candidates throws empty_completion", emptyErr && emptyErr.code === "empty_completion");

    // 7. 429 daily quota -> rate_limited (in NO_RETRY); transient 429 -> retryable
    let dailyErr = null;
    try { await P.sample("DAILY_429"); } catch (e) { dailyErr = e; }
    ok("daily 429 maps to NO_RETRY code 'rate_limited'", dailyErr && dailyErr.code === "rate_limited" && dailyErr.retryable === false);

    let transErr = null;
    try { await P.sample("TRANSIENT_429"); } catch (e) { transErr = e; }
    const transOk = await P.sample("TRANSIENT_429");
    ok("transient 429 is marked retryable and succeeds on retry", transErr && transErr.retryable === true && transOk.text === "Recovered after 429");

    // 8. Abort signal -> cancelled
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 50);
    let abortErr = null;
    try { await P.sample("ABORT_ME", { signal: ac.signal }); } catch (e) { abortErr = e; }
    ok("abort signal throws 'cancelled'", abortErr && abortErr.code === "cancelled");

    // 9. limits() & search.call()
    const lim = await P.limits();
    ok("limits() derives maxPromptBytes from live inputTokenLimit", lim && lim.inputTokenLimit === 1048576 && lim.maxPromptBytes > 3000000);
    const sr = await P.search.call({ objective: "find CS proof", search_queries: ["Cauchy-Schwarz"] }, {});
    ok("search adapter normalizes /api/search results for searchWeb", sr.payload.results.length === 1 && sr.payload.results[0].url === "https://example.org/cs");

    // 10. Canvas stub & Claude adapter contract shape
    const CStub = loadAdapter(geminiCanvasSrc, modelsCfg);
    let stubErr = null;
    try { await CStub.init(); } catch (e) { stubErr = e; }
    ok("gemini-canvas stub exposes Platform interface and throws 'not built yet'", CStub.name === "gemini-canvas" && stubErr && /not built yet/i.test(stubErr.message));
    const Cl = loadAdapter(claudeSrc, null);
    ok("claude adapter preserves exact 6 Claude models and brand", Cl.name === "claude" && Cl.brand === "Claude" && Cl.models.length === 6);

    // 11. Fenced & surrounding-text tag/JSON parsing (both builds)
    const { tag, lastTag, parseJsonTag } = loadParsers();
    const fencedReply = "Here is the JSON you asked for:\n```xml\n<grade>\n```json\n{\"score\": 2, \"verdict\": \"correct\"}\n```\n</grade>\n```\nHope this helps!";
    const parsed = parseJsonTag(fencedReply, "grade");
    ok("parseJsonTag handles outer ``` fence, inner ```json fence, and surrounding prose", parsed && parsed.score === 2 && parsed.verdict === "correct");
    const fencedTag = "Intro\n<answer>\n```\nx = 3\n```\n</answer>\nOutro";
    ok("tag() unwraps fenced content cleanly", tag(fencedTag, "answer") === "x = 3" && lastTag(fencedTag, "answer") === "x = 3");
    ok("parseJsonTag remains strict on malformed JSON (returns null)", parseJsonTag("<grade>{not valid json</grade>", "grade") === null);

    // 12. Job 25: Structured output schemas before vs after (fake Gemini returns broken JSON without schema, valid JSON with schema)
    const schemasSrc = fs.readFileSync(path.join(ROOT, "src/js/00-schemas.js"), "utf8");
    const SCHEMAS = new Function(schemasSrc + "\nreturn SCHEMAS;")();
    const TEST_KEYS = ["gw_grade", "student_grade", "result", "practice", "rules", "adjudicate", "rubric", "steps", "lesson", "homework", "fix", "tags", "hints", "explain"];
    let failBefore = 0, failAfter = 0;
    for (const k of TEST_KEYS) {
      const sc = SCHEMAS[k];
      const rBefore = await P.sample("SCHEMA_TEST:" + k, {});
      if (!parseJsonTag(rBefore.text, sc.tag)) failBefore++;
      const rAfter = await P.sample("SCHEMA_TEST:" + k, { schema: sc });
      if (!parseJsonTag(rAfter.text, sc.tag)) failAfter++;
    }
    console.log(`SCHEMA_METRICS tags=${TEST_KEYS.length} parse_fail_before=${failBefore}/${TEST_KEYS.length} (${Math.round(100 * failBefore / TEST_KEYS.length)}%) parse_fail_after=${failAfter}/${TEST_KEYS.length} (${Math.round(100 * failAfter / TEST_KEYS.length)}%)`);
    ok("structured output reduces parse failure rate from 100% -> 0% across all 14 schemas", failBefore === TEST_KEYS.length && failAfter === 0);

    // Verify Claude adapter strips Gemini-only opts (schema, __deep, __deepMain) cleanly (Rule 2)
    let claudeSeenOpts = null;
    const origWin = global.window;
    global.window = {
      claude: {
        use: async (cap) => cap === "sample" ? Object.assign(async (_in, opts) => { claudeSeenOpts = opts; return { text: "ok" }; }, { limits: async () => ({}) }) : null
      }
    };
    const Cl2 = loadAdapter(claudeSrc, null);
    await Cl2.init();
    await Cl2.sample("hi", { effort: "high", schema: SCHEMAS.result, __deep: true, __deepMain: true });
    global.window = origWin;
    ok("claude adapter strips opts.schema, __deep, and __deepMain before forwarding to window.claude",
      claudeSeenOpts && !("schema" in claudeSeenOpts) && !("__deep" in claudeSeenOpts) && !("__deepMain" in claudeSeenOpts) && claudeSeenOpts.effort === "high");

    // 13. Job 31: Strongest available menu, user-picked model for main calls, light model for small jobs, max thinking for Deep
    const j31Reqs = [];
    const j31MenuSrv = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
        j31Reqs.push({ url: req.url, body });
        if (req.url === "/api/models") {
          res.writeHead(200, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({
            roles: {
              best: { id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro Preview", thinkingMode: "level", maxThinkingLevel: "high", inputTokenLimit: 1048576 },
              default: { id: "gemini-3-flash", name: "Gemini 3 Flash", thinkingMode: "level", maxThinkingLevel: "high", inputTokenLimit: 1048576 },
              quick: { id: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash-Lite", thinkingMode: "level", maxThinkingLevel: "high", inputTokenLimit: 1048576 }
            },
            strongest: { id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro Preview", upgraded: true, notice: "đã chuyển sang gemini-3.1-pro-preview (mới hơn)" },
            availableModels: [
              { id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro Preview", family: "pro", tier: "complex", thinkingMode: "level", maxThinkingLevel: "high", note: "Strongest Pro", noteVi: "Pro mạnh nhất" },
              { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", family: "pro", tier: "complex", thinkingMode: "budget", maxThinkingBudget: 24576, note: "2.5 Pro", noteVi: "2.5 Pro" },
              { id: "gemini-3-flash", name: "Gemini 3 Flash", family: "flash", tier: "default", thinkingMode: "level", maxThinkingLevel: "high", note: "Fast Flash", noteVi: "Flash nhanh" }
            ],
            inputTokenLimit: 1048576
          }));
        }
        res.writeHead(200, { "Content-Type": "application/json", "X-Gemini-Model-Used": body.model === "strongest" ? "gemini-3.1-pro-preview" : body.model });
        res.end(JSON.stringify({
          candidates: [{ content: { parts: [{ text: "OK" }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 }
        }));
      });
    });
    await new Promise((r) => j31MenuSrv.listen(0, "127.0.0.1", r));
    try {
      const p31 = loadAdapter(geminiApiSrc, Object.assign({ apiBase: `http://127.0.0.1:${j31MenuSrv.address().port}` }, modelsCfg));
      await p31.limits();
      ok("Job 31: defaultModel is 'strongest' and Platform.models lists Strongest first + live allowed models",
        p31.defaultModel === "strongest" && p31.models[0].id === "strongest" &&
        p31.models[0].nameVi.includes("Mạnh nhất hiện có") &&
        p31.models.map((m) => m.id).join(",") === "strongest,gemini-3.1-pro-preview,gemini-2.5-pro,gemini-3-flash");

      // User picks gemini-2.5-pro for main Deep call + lightModel stays cheaper Flash for small jobs
      await p31.sample("Main problem", { model: "gemini-2.5-pro", effort: "high", __deep: true, __deepMain: true });
      const mainCall = j31Reqs[j31Reqs.length - 1];
      await p31.sample("Small helper", Object.assign({}, p31.lightModel, { effort: "low" }));
      const lightCall = j31Reqs[j31Reqs.length - 1];
      ok("Job 31: user-picked Pro model handles main Deep call with maxThinking (24576), while lightModel routes small jobs to cheaper Flash",
        p31.isBigModel("gemini-2.5-pro") === true && p31.isBigModel("gemini-3-flash") === false &&
        mainCall.body.model === "gemini-2.5-pro" && mainCall.body.maxThinking === true && mainCall.body.deepMainSolve === true &&
        mainCall.body.generationConfig.thinkingConfig.thinkingBudget === 24576 &&
        lightCall.body.model === "gemini-3-flash" && !lightCall.body.maxThinking);
    } finally {
      j31MenuSrv.close();
    }

  } finally {
    server.close();
  }

  console.log(failed ? `${failed} FAILED` : "ALL PASS");
  process.exit(failed ? 1 : 0);
}

run();
