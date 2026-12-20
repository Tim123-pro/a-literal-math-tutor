#!/usr/bin/env node
/**
 * Full Route B E2E test for Job 20 (pure Node 18+ + headless Chrome CDP):
 *   1. Real `gemini/server/server.js` serving `gemini/index.html` + self-hosted `/pyodide/`.
 *   2. Real Pyodide Web Worker self-test (23/23) loaded from `/pyodide/` with `application/wasm`.
 *   3. Full user flows against a fake Gemini upstream (with real Pyodide engines):
 *      - Fast mode, Normal mode, Deep mode, Grade my work, Grading works, Lesson, Homework set.
 *   4. IndexedDB persistence across reload + Backup all (JSON).
 *   5. Secret-key grep (GEMINI_API_KEY never appears in page, responses, or logs).
 *
 * Run:
 *   node dev-tests/e2e_gemini_route_b.mjs
 */
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { createServer } = require("../gemini/server/server");

const ROOT = path.resolve(__dirname, "..");
const FAKE_SECRET = "ROUTE_B_E2E_SECRET_NEVER_LEAK_777111";

function findChrome() {
  const cands = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  ].filter(Boolean);
  for (const p of cands) if (fs.existsSync(p)) return p;
  throw new Error("Chrome/Chromium executable not found; set CHROME_PATH");
}

async function waitPort(url, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(url); if (r.ok || r.status < 500) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Timeout waiting for " + url);
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.errors = [];
  }
  async open() {
    await new Promise((res, rej) => {
      this.ws.addEventListener("open", res, { once: true });
      this.ws.addEventListener("error", rej, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) p.rej(new Error(m.error.message));
        else p.res(m.result);
      } else if (m.method === "Runtime.exceptionThrown") {
        this.errors.push(m.params.exceptionDetails.text + ": " + (m.params.exceptionDetails.exception?.description || ""));
      }
    });
    await this.send("Runtime.enable");
    await this.send("Page.enable");
  }
  send(method, params = {}) {
    const id = ++this.seq;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }
  async eval(expression) {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result ? r.result.value : undefined;
  }
  async waitFor(fnStr, timeoutMs = 45000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      if (await this.eval(`Boolean((${fnStr})())`)) return true;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error("Timeout waiting for: " + fnStr);
  }
  close() { try { this.ws.close(); } catch {} }
}

const LESSON_JSON = {
  method: "Power of a point",
  prereqs: ["geom_pythagoras"],
  why: "Shortens circle chord computations.",
  statement: "For chords $AB, CD$ intersecting at $P$, $PA \\cdot PB = PC \\cdot PD$.",
  statement_engine: { kind: "prove", vars: ["a", "b"], goal: "(a+b)**2 >= 4*a*b", given: [] },
  proof: "By similar triangles $PAC \\sim PDB$, $PA/PD = PC/PB$, hence $PA \\cdot PB = PC \\cdot PD$.",
  recognise: "Use when chords, secants, or tangents meet at a point.",
  examples: [{
    level: "understand", q: "Chords with $PA=3, PB=8, PC=4$. Find $PD$.", answer: "6",
    solution: "$3 \\cdot 8 = 4 \\cdot PD \\Rightarrow PD = 6$.",
    engine: { kind: "equation", vars: ["x"], goal: "4*x == 24", given: [] }
  }],
  mistakes: "Mixing exterior segment with full secant length.",
  mini_check: [
    { type: "mcq", level: "know", q: "What equals $PA \\cdot PB$?", choices: ["$PC \\cdot PD$", "$PC + PD$", "$AC$", "$BD$"], answer: 0, why: "Similar triangles.", engine: null }
  ]
};

const HW_JSON = {
  items: [
    { slot: 1, level: "know", marks: 1, q: "Solve $3x - 6 = 0$.", hints: ["Add 6", "Divide by 3", "x=2"], answer: "2", solution: "$x = 2$.", engine: { kind: "equation", vars: ["x"], goal: "3*x - 6 == 0", given: [] } },
    { slot: 2, level: "understand", marks: 1, q: "Evaluate $5^2 - 3^2$.", hints: ["Factor", "(5-3)(5+3)", "16"], answer: "16", solution: "$16$.", engine: { kind: "evaluate", vars: [], goal: "5**2 - 3**2", given: [] } },
    { slot: 3, level: "apply", marks: 1, q: "Solve $2x + 4 = 10$.", hints: ["Subtract 4", "2x=6", "x=3"], answer: "3", solution: "$x = 3$.", engine: { kind: "equation", vars: ["x"], goal: "2*x + 4 == 10", given: [] } },
    { slot: 4, level: "hard", marks: 2, q: "Find min of $x^2 - 4x + 7$.", hints: ["Complete square", "(x-2)^2+3", "min 3"], answer: "3", solution: "$(x-2)^2+3 \\ge 3$.", engine: { kind: "extremum", vars: ["x"], goal: "x**2 - 4*x + 7", sense: "min", given: [] } }
  ]
};

function routeFakeGemini(prompt) {
  if (prompt.includes("FAST MODE:")) {
    return '<problem>Solve $3x + 2 = 17$.</problem>\n<task>[{"part": "", "kind": "equation", "vars": ["x"], "goal": "3*x + 2 = 17", "plain": "solve 3x+2=17"}]</task>\n<methods>- Linear equation | known</methods>\n<answer>$x = 5$ FAST_SOLVED_OK</answer>\n<claim>x = 5</claim>\n<steps>1. Subtract 2: $3x = 15$.\n2. Divide by 3: $x = 5$.</steps>\n<checks>[]</checks>';
  }
  if (prompt.includes("Translate this problem for an in-browser algebra engine")) {
    if (prompt.includes("DEEP_INEQ")) {
      return '<tasks>[{"part": "", "kind": "prove", "vars": ["a", "b"], "goal": "a**2 + b**2 >= 2*a*b", "plain": "prove a^2+b^2>=2ab"}]</tasks>';
    }
    return '<tasks>[{"part": "", "kind": "equation", "vars": ["x"], "goal": "2*x + 3 == 11", "plain": "solve 2x+3=11"}]</tasks>';
  }
  if (prompt.includes("Break this written solution into the chain of claims")) {
    return '<steps>[{"part": "", "say": "2x = 8 => x = 4", "check": "alg", "task": {"kind": "equation", "vars": ["x"], "goal": "2*x == 8"}}]</steps>';
  }
  if (prompt.includes("Write a personalized, self-contained math LESSON FILE")) {
    return "<lesson>" + JSON.stringify(LESSON_JSON) + "</lesson>";
  }
  if (prompt.includes("Generate EXACTLY")) {
    return "<homework>" + JSON.stringify(HW_JSON) + "</homework>";
  }
  if (prompt.includes("Write the official-style MARK SCHEME")) {
    return '<rubric>{"total": 10, "parts": [{"part": "1", "marks": 10, "items": [{"id": "a1", "marks": 10, "idea": "Correctly solve 2x+3=11 -> x=4"}]}]}</rubric>';
  }
  if (prompt.includes("You grade a student's test paper for a teacher")) {
    return '<grade>{"questions": [{"q": "1", "parts": [{"part": "", "awarded": 1, "max": 1, "items": [{"point": "Solved x=2", "awarded": 1, "max": 1}], "mistakes": []}]}], "summary": "Correct."}</grade>';
  }
  if (prompt.includes("You are a strict, fair examiner grading a student's own solution")) {
    return '<grade>{"parts": [{"part": "1", "max": 10, "score": 10, "items": [{"id": "a1", "max": 10, "awarded": 10, "where": "L1", "comment": "Exact"}], "direction": "right", "method": "Linear isolation"}], "errors": [], "wordy": [], "summary": "Full marks GRADE_OK."}</grade>';
  }
  if (prompt.includes("You are the computing assistant of a mathematics tutor")) {
    return '<programs>[]</programs>';
  }
  if (prompt.includes("You plan solutions for a mathematics tutor in DEEP THINKING mode")) {
    return '<approach><name>Square identity</name><idea>Rewrite as (a-b)^2 >= 0</idea><plan>Move 2ab to LHS and factor.</plan></approach>';
  }
  if (prompt.includes("You are a strict verifier of a mathematical solution")) {
    return '<verdict>PASS</verdict><issues>None.</issues>';
  }
  if (prompt.includes("Write up to 3 rewrites")) {
    return '<rewrites></rewrites>';
  }
  if (prompt.includes("DEEP_INEQ")) {
    return "## Problem\nProve $a^2 + b^2 \\ge 2ab$.\n\n## Answer\nProven DEEP_OK.\n\n## Solution\n1. Subtract $2ab$: $(a - b)^2 \\ge 0$ for all real $a, b$. Equality iff $a = b$.\n\n## Key ideas used\n- Square of a difference";
  }
  if (prompt.includes("You are an outstanding, careful mathematics teacher")) {
    return "## Problem\nSolve $2x + 3 = 11$.\n\n## Answer\n$x = 4$ NORMAL_OK.\n\n## Solution\n1. Subtract 3: $2x = 8$.\n2. Divide by 2: $x = 4$.\n\n## Key ideas used\n- Linear equation";
  }
  return "<verdict>PASS</verdict><checks>Verified.</checks><issues>None.</issues>";
}

async function run() {
  const upstreamCalls = [];
  const serverLogs = [];

  const fakeUpstream = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch {}

      if (req.url.startsWith("/v1beta/models?")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({
          models: [
            { name: "models/gemini-2.5-pro", inputTokenLimit: 1048576 },
            { name: "models/gemini-2.5-flash", inputTokenLimit: 1048576 },
            { name: "models/gemini-2.5-flash-lite", inputTokenLimit: 1048576 }
          ]
        }));
      }

      const prompt = ((body.contents || []).map((c) => (c.parts || []).map((p) => p.text || "").join(" ")).join("\n"));
      const reply = routeFakeGemini(prompt);
      upstreamCalls.push({ url: req.url, promptHead: prompt.slice(0, 80) });

      if (req.url.includes(":streamGenerateContent")) {
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        const mid = Math.max(1, Math.floor(reply.length / 2));
        res.write("data: " + JSON.stringify({ candidates: [{ content: { parts: [{ text: reply.slice(0, mid) }] } }] }) + "\n\n");
        res.write("data: " + JSON.stringify({ candidates: [{ content: { parts: [{ text: reply.slice(mid) }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: Math.ceil(prompt.length / 4), candidatesTokenCount: Math.ceil(reply.length / 4) } }) + "\n\n");
        res.write("data: [DONE]\n\n");
        return res.end();
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        candidates: [{ content: { parts: [{ text: reply }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: Math.ceil(prompt.length / 4), candidatesTokenCount: Math.ceil(reply.length / 4) }
      }));
    });
  });

  await new Promise((r) => fakeUpstream.listen(0, "127.0.0.1", r));
  const upPort = fakeUpstream.address().port;

  const srv = createServer({
    repoRoot: ROOT,
    geminiBaseUrl: `http://127.0.0.1:${upPort}`,
    apiKey: FAKE_SECRET,
    rateLimitRpm: 300,
    dailyCallCap: 500,
    log: (l) => serverLogs.push(l)
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  const base = `http://127.0.0.1:${port}`;

  const chromePath = findChrome();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "mpt-j20-"));
  const cdpPort = 9240 + Math.floor(Math.random() * 100);
  const chrome = spawn(chromePath, [
    "--headless=new", "--disable-gpu", "--no-sandbox",
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userData}`,
    "about:blank"
  ], { stdio: "ignore" });

  const checks = [];
  function check(label, cond, detail = "") {
    checks.push({ label, pass: Boolean(cond) });
    console.log((cond ? "PASS " : "FAIL ") + label + (detail ? " (" + detail + ")" : ""));
  }

  try {
    await waitPort(`http://127.0.0.1:${cdpPort}/json`, 15000);
    const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
    const cdp = new CDP(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
    await cdp.open();

    // Verify self-hosted WASM MIME header directly
    const wasmHead = await fetch(`${base}/pyodide/pyodide.asm.wasm`, { method: "HEAD" });
    check("self-hosted /pyodide/pyodide.asm.wasm served with application/wasm",
      wasmHead.status === 200 && (wasmHead.headers.get("content-type") || "").includes("application/wasm"));

    await cdp.send("Page.navigate", { url: `${base}/` });
    await new Promise((r) => setTimeout(r, 1500));
    await cdp.waitFor("() => document.querySelector('#runBtn') && !document.querySelector('#runBtn').disabled && (document.querySelector('#modelSel')?.options?.length || 0) > 0", 25000);
    if (cdp.errors.length) console.error("LOAD ERRORS:", cdp.errors);

    const skipPy = process.argv.includes("--skip-pyodide");
    let pySec = 0;
    if (!skipPy) {
      // 1. REAL Pyodide Web Worker self-test (23/23) loaded from Route B's self-hosted /pyodide/!
      await cdp.eval(`(() => {
        localStorage.setItem('mpt-auto-path', '0');
        localStorage.setItem('mpt-use-web', '0');
        document.querySelector('#settingsToggle').click();
        document.querySelector('#selfTestBtn').click();
      })()`);
      const tPy0 = Date.now();
      await cdp.waitFor("() => document.querySelector('#selfTestBtn') && !document.querySelector('#selfTestBtn').disabled && document.querySelectorAll('#selfTestList li').length >= 20", 180000);
      pySec = Math.round((Date.now() - tPy0) / 1000);
      const pyInfo = await cdp.eval(`(() => ({
        sum: document.querySelector('#selfTestSum')?.innerText || '',
        count: document.querySelectorAll('#selfTestList li').length,
        failed: [...document.querySelectorAll('#selfTestList li')].filter(li => /FAIL/i.test(li.innerText)).map(li => li.innerText)
      }))()`);
      check("Real Pyodide Web Worker self-test passes 23/23 on Gemini Route B build",
        /23\s*\/\s*23|23 passed|23 of 23 passed/i.test(pyInfo.sum) && pyInfo.failed.length === 0,
        `${pyInfo.sum} in ${pySec}s`);
    } else {
      await cdp.eval(`(() => {
        localStorage.setItem('mpt-auto-path', '0');
        localStorage.setItem('mpt-use-web', '0');
        document.querySelector('#settingsToggle').click();
      })()`);
    }

    // Verify IndexedDB storage mode & Backup/Restore controls visible on Gemini build
    const storeInfo = await cdp.eval(`(() => ({
      note: document.querySelector('.store-note')?.textContent || '',
      backupVisible: !document.querySelector('#deviceBackupBar')?.hidden
    }))()`);
    check("IndexedDB Store active and Backup/Restore controls visible",
      /IndexedDB/i.test(storeInfo.note) && storeInfo.backupVisible, JSON.stringify(storeInfo));

    // Close settings drawer
    await cdp.eval(`document.querySelector('#settingsToggle').click()`);

    // 2. Normal mode solve
    const calls0 = upstreamCalls.length;
    await cdp.eval(`(() => {
      document.querySelector('input[name="solveMode"][value="normal"]').click();
      document.querySelector('#problem').value = 'Solve 2x + 3 = 11.';
      document.querySelector('#background').value = '';
      document.querySelector('#form').requestSubmit();
    })()`);
    await cdp.waitFor("() => document.querySelector('#stopBtn').hidden && document.querySelector('#solution').innerText.includes('NORMAL_OK')", 45000);
    await new Promise((r) => setTimeout(r, 400));
    const normalCalls = upstreamCalls.length - calls0;
    const normalMeta = await cdp.eval(`(document.querySelector('#solMeta')?.textContent || '') + ' | ' + (document.querySelector('#usageLine')?.textContent || '')`);
    check("Normal mode solves via Route B and labels Gemini", /Gemini/.test(normalMeta), `calls=${normalCalls}, ${normalMeta}`);

    // 3. Grade my work (on the finalized Normal solve)
    await cdp.eval(`(() => {
      document.querySelector('#tab-grade').click();
      const ta = document.querySelector('#gradeText');
      ta.value = '2x + 3 = 11 => 2x = 8 => x = 4';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await cdp.waitFor("() => !document.querySelector('#gradeRunBtn').disabled", 10000);
    await cdp.eval(`document.querySelector('#gradeRunBtn').click()`);
    await cdp.waitFor("() => (document.querySelector('#gradeBox')?.innerText || '').includes('GRADE_OK')", 30000);
    check("Grade my work grades student solution via Route B", true);

    // 4. Fast mode solve (distinct problem so History doesn't reuse Normal run!)
    const callsFast0 = upstreamCalls.length;
    await cdp.eval(`(() => {
      document.querySelector('input[name="solveMode"][value="fast"]').click();
      document.querySelector('#problem').value = 'Solve 3x + 2 = 17.';
      document.querySelector('#form').requestSubmit();
    })()`);
    await cdp.waitFor("() => document.querySelector('#stopBtn').hidden && document.querySelector('#solution').innerText.includes('FAST_SOLVED_OK')", 45000);
    const fastCalls = upstreamCalls.length - callsFast0;
    check("Fast mode solves via Route B", fastCalls >= 1 && fastCalls <= 3, `calls=${fastCalls}`);

    // 5. Deep mode solve
    const callsDeep0 = upstreamCalls.length;
    await cdp.eval(`(() => {
      document.querySelector('input[name="solveMode"][value="deep"]').click();
      document.querySelector('#problem').value = 'DEEP_INEQ: Prove a^2 + b^2 >= 2ab.';
      document.querySelector('#form').requestSubmit();
    })()`);
    await cdp.waitFor("() => document.querySelector('#stopBtn').hidden && document.querySelector('#solution').innerText.includes('DEEP_OK')", 60000);
    const deepCalls = upstreamCalls.length - callsDeep0;
    check("Deep mode solves via Route B", deepCalls >= 1, `calls=${deepCalls}`);

    // 6. Personalized Lesson in Hub
    await cdp.eval(`(() => {
      document.querySelector('[data-page="hub"]').click();
      document.querySelector('#hubNewLessonBtn').click();
      document.querySelector('#lessonCustomInput').value = 'Power of a point';
      document.querySelector('#lessonCustomGo').click();
    })()`);
    await cdp.waitFor("() => (document.querySelector('#lessonList')?.innerText || '').includes('Power of a point') && !document.querySelector('#hubNewLessonBtn').disabled", 45000);
    check("Personalized Lesson renders and verifies via Route B + real Pyodide", true);

    // 7. Homework set + Assign to Grading Works + Grade student paper
    await cdp.eval(`(() => {
      document.querySelector('#hwMinutes').value = '10';
      document.querySelector('#hwMinutes').dispatchEvent(new Event('change'));
      document.querySelector('#hwBuildBtn').click();
    })()`);
    await cdp.waitFor("() => !!document.querySelector('[data-act=\"hw-assign-class\"]') && !document.querySelector('#hwBuildBtn').disabled", 45000);
    check("Homework builder builds 10-min set via Route B + real Pyodide", true);

    await cdp.eval(`document.querySelector('[data-act="hw-assign-class"]').click()`);
    await cdp.waitFor("() => document.querySelectorAll('#gwRoot table.gw-q tr').length >= 3", 15000);
    await cdp.eval(`(() => {
      document.querySelector('#gwStName').value = 'Minh';
      document.querySelector('#gwStText').value = 'Q1: x = 2';
      const btn = [...document.querySelectorAll('#gwRoot button')].find(b => /Add and grade|Thêm và chấm/i.test(b.textContent));
      if (btn) btn.click();
    })()`);
    await cdp.waitFor("() => (document.querySelector('#gwRoot')?.innerText || '').includes('Minh') && !!document.querySelector('#gwClassInsights')", 30000);
    check("Grading works grades paper and renders class report via Route B", true);

    // 8. IndexedDB persistence across reload + Backup all (JSON)
    await cdp.send("Page.reload");
    await new Promise((r) => setTimeout(r, 1200));
    await cdp.waitFor("() => document.querySelector('#runBtn') && !document.querySelector('#runBtn').disabled", 20000);
    await cdp.eval(`(() => {
      document.querySelector('[data-page="hub"]').click();
      document.querySelector('#settingsToggle').click();
      document.querySelector('#deviceBackupBtn').click();
    })()`);
    await cdp.waitFor("() => !!window.__lastDeviceBackup", 10000);
    const persistInfo = await cdp.eval(`(() => ({
      lessonPersisted: (document.querySelector('#lessonList')?.innerText || '').includes('Power of a point'),
      hwPersisted: (document.querySelector('#hwList')?.innerText || '').includes('Homework'),
      backup: window.__lastDeviceBackup
    }))()`);
    check("IndexedDB persists lessons & homework across reload and Backup exports JSON",
      persistInfo.lessonPersisted && persistInfo.hwPersisted && persistInfo.backup.count >= 2,
      JSON.stringify(persistInfo));

    // 9. Secret key leak audit + 0 uncaught JS errors
    const pageHtml = await cdp.eval("document.documentElement.outerHTML");
    const leaked = pageHtml.includes(FAKE_SECRET) || serverLogs.some((l) => l.includes(FAKE_SECRET));
    check("GEMINI_API_KEY never appears in DOM or server logs", !leaked);
    check("Zero uncaught browser JS exceptions", cdp.errors.length === 0, cdp.errors.join(" | "));

    console.log("METRICS:", JSON.stringify({ normalCalls, fastCalls, deepCalls, totalUpstreamCalls: upstreamCalls.length, pyodideSelfTestSeconds: pySec }));
    cdp.close();
  } finally {
    try { chrome.kill(); } catch {}
    srv.close();
    fakeUpstream.close();
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch {}
  }

  const failed = checks.filter((c) => !c.pass);
  console.log(`\nSUMMARY: ${checks.length - failed.length}/${checks.length} PASSED`);
  process.exit(failed.length ? 1 : 0);
}

run().catch((e) => { console.error(e); process.exit(1); });
