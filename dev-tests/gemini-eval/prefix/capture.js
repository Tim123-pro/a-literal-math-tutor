#!/usr/bin/env node
/**
 * Record every request the Gemini server build sends to Google, for several problems in every mode,
 * against a FAKE Google (no key, no cost). `analyse.js` then measures what Gemini's prefix cache could reuse.
 *
 *   node dev-tests/gemini-eval/prefix/capture.js OUT.json [--heavy] [--long] [--class-only] [--libs DIR]
 * --heavy = the longest prompts: Vietnamese page, answer-key style, a student background. Both also ask two chat
 * questions and grade three students of one class on one test.
 * --long = a test three times as long; --class-only = only the chat and the class.
 * DIR is a folder whose node_modules holds marked@12.0.2, dompurify@3.1.6 and mathjs@11.8.0 (used when the CDN is not
 * reachable). Needs Playwright. The engines are the real ones (Pyodide from /pyodide/).
 */
const fs = require("fs"), http = require("http"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, "../../..");
const OUT = process.argv[2] || "capture.json";
const LIBS = process.argv.includes("--libs") ? process.argv[process.argv.indexOf("--libs") + 1] : "";
const HEAVY = process.argv.includes("--heavy");
const BG = "Lớp 9 chuyên Toán ở TP.HCM. Đã học: hằng đẳng thức, phương trình bậc hai, hệ thức Vi-ét, căn thức, bất đẳng thức Cô-si cho hai và ba số, Bunyakovsky, tam giác đồng dạng, tứ giác nội tiếp, tiếp tuyến, phương tích. Chưa học: đạo hàm, vectơ, lượng giác nâng cao.";
// one test and three students from the seeded grading cases, as the app stores them
const GC = JSON.parse(fs.readFileSync(path.join(ROOT, "dev-tests/grading-eval/cases.json"), "utf8"));
// --long: a test as long as a real one (each seeded problem three times)
const reps = process.argv.includes("--long") ? 3 : 1;
if (reps > 1) Object.keys(GC.problems).forEach((k) => { for (let i = 2; i <= reps; i++) { GC.problems[k + i] = GC.problems[k]; GC.cases.filter((c) => c.problem === k).forEach((c) => GC.cases.push(Object.assign({}, c, { problem: k + i }))); } });
const probs = Object.keys(GC.problems), Q = (k) => String(probs.indexOf(k) + 1);
const TEST = { id: "tS", title: "T", format: 2, keySource: "official", studentIds: ["s0", "s1", "s2"],
  text: probs.map((k) => GC.problems[k].text).join("\n\n"),
  questions: probs.map((k) => ({ q: Q(k), label: "Câu " + Q(k), parts: Object.keys(GC.problems[k].parts).map((p) => ({ part: p, marks: GC.problems[k].parts[p] })) })),
  key: probs.flatMap((k) => GC.problems[k].key.map((x) => Object.assign({ q: Q(k) }, x))),
  solutions: probs.flatMap((k) => Object.keys(GC.problems[k].parts).map((p) => ({ q: Q(k), part: p, answer: "", solution: GC.problems[k].key.filter((x) => x.part === p).map((x) => x.idea).join(". ") }))) };
const papers = [0, 1, 2].map((i) => probs.map((k) => { const c = GC.cases.filter((x) => x.problem === k); return c.length ? "Câu " + Q(k) + "\n" + c[i % c.length].transcript : ""; }).join("\n\n"));
const { createServer } = require(path.join(ROOT, "gemini/server/server.js"));

// Problems the routine solver does not take (so the model is asked). Two per mode: what they share is the fixed text.
const P = {
  alg1: "Cho a, b, c là các số thực dương thoả mãn a + b + c = 3. Chứng minh rằng a^2 + b^2 + c^2 + abc >= 4.",
  alg2: "Cho x, y là các số thực dương thoả mãn x + y + xy = 8. Tìm giá trị nhỏ nhất của P = x^2 + y^2 rồi chỉ ra khi nào đạt được.",
  geo1: "Cho tam giác ABC nhọn nội tiếp đường tròn (O). Các đường cao AD, BE, CF cắt nhau tại H. Chứng minh tứ giác BFEC nội tiếp và AE.AC = AF.AB.",
  geo2: "Cho đường tròn (O) và điểm M nằm ngoài (O). Kẻ hai tiếp tuyến MA, MB tới (O) với A, B là tiếp điểm. Gọi H là giao điểm của MO và AB. Chứng minh MA^2 = MH.MO."
};
const SOL = "## Problem\nBài toán.\n\n## Answer\nĐiều phải chứng minh.\n\n## Solution\n" + Array.from({ length: 12 }, (_, i) => (i + 1) + ". Ta có $(a-b)^2 \\ge 0$ nên $a^2+b^2 \\ge 2ab$ (bước " + (i + 1) + ").").join("\n") + "\n\n## Key ideas used\n- Bình phương của một hiệu";
let failReviews = 0;
function reply(p, body) {
  // one engine-tool round for a request that offers tools, then the answer
  const last = (body.contents || []).slice(-1)[0] || {};
  if (body.tools && (body.contents || []).length < 5 && /DEEP THINKING|outstanding, careful/.test(p)) {
    const fn = body.tools[0].functionDeclarations.find((f) => f.name === "check") || body.tools[0].functionDeclarations[0];
    return { call: { name: fn.name, args: { claims: [{ claim: "a**2 + b**2 >= 2*a*b", vars: ["a", "b"] }] } } };
  }
  if (/FAST MODE/.test(p)) return "<problem>x</problem><task>[]</task><methods>- AM-GM | known</methods><answer>OK</answer><claim>none</claim><steps>1. OK.</steps><checks>[]</checks>";
  if (/Translate this problem for an in-browser algebra engine/.test(p)) return "<tasks>[]</tasks>";
  if (/Break this written solution into the chain of claims/.test(p)) return "<steps>[]</steps>";
  if (/You translate a plane-geometry problem/.test(p)) return "<geometry>none</geometry>";
  if (/MARK SCHEME/.test(p)) return '<rubric>{"total": 10, "parts": [{"part": "1", "marks": 10, "items": [{"id": "a1", "marks": 10, "idea": "x"}]}]}</rubric>';
  if (/You grade a student's test paper/.test(p)) return '<grade>{"questions": [{"q": "1", "parts": [{"part": "", "awarded": 1, "max": 1, "items": [], "mistakes": []}]}], "summary": "ok"}</grade>';
  if (/strict, fair examiner grading/.test(p)) return '<grade>{"parts": [{"part": "1", "max": 10, "score": 10, "items": []}], "errors": [], "wordy": [], "summary": "ok"}</grade>';
  if (/reviewer [AB] of 2|strict verifier/.test(p) && failReviews > 0) { failReviews--; return "<verdict>FAIL</verdict><checks>x</checks><score>0</score><issues>- [Step 3] [serious] The inequality is used in the wrong direction; the step is false.</issues>"; }
  if (/reviewer [AB] of 2|strict verifier|META-VERIFIER/.test(p)) return "<verdict>PASS</verdict><checks>ok</checks><score>1</score><issues>None.</issues>";
  if (/computing assistant/.test(p)) return "<programs>[]</programs>";
  if (/You plan solutions/.test(p)) return "<approach><name>A</name><idea>x</idea><plan>y</plan></approach><approach><name>B</name><idea>z</idea><plan>w</plan></approach>";
  return SOL;
}

(async () => {
  const calls = []; let label = "";
  const models = JSON.parse(fs.readFileSync(path.join(ROOT, "gemini/models.json"), "utf8"));
  const up = http.createServer((req, res) => {
    let raw = ""; req.setEncoding("utf8"); req.on("data", (c) => raw += c); req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      if (/\/models\?/.test(req.url)) return res.end(JSON.stringify({ models: models.strength.filter((m) => m.id).map((m) => ({ name: "models/" + m.id, inputTokenLimit: 1048576, supportedGenerationMethods: ["generateContent"] })) }));
      const body = raw ? JSON.parse(raw) : {};
      const text = (body.contents || []).map((c) => (c.parts || []).map((p) => p.text || "").join("")).join("\n");
      calls.push({ label, t: Date.now(), model: (req.url.match(/models\/([^:]+):/) || [])[1], body });
      const r = reply(text, body);
      const cand = { candidates: [{ content: { parts: r.call ? [{ functionCall: r.call }] : [{ text: r }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: Math.ceil(text.length / 4), candidatesTokenCount: 100 } };
      if (/stream/.test(req.url)) { res.setHeader("Content-Type", "text/event-stream"); return res.end("data: " + JSON.stringify(cand) + "\n\n"); }
      res.end(JSON.stringify(cand));
    });
  });
  await new Promise((r) => up.listen(0, "127.0.0.1", r));
  const srv = createServer({ repoRoot: ROOT, geminiBaseUrl: "http://127.0.0.1:" + up.address().port, apiKey: "FAKE", rateLimitRpm: 9999, dailyCallCap: 9999, deviceDailyCallCap: 9999, deviceDailyCostCapUsd: 999, dailyCostCapUsd: 999, dailyTokenCap: 1e9, log: () => {} });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch(); const pg = await b.newPage();
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  if (LIBS) await pg.route(/cdnjs|jsdelivr/, (r) => {
    const u = r.request().url();
    const f = /marked/.test(u) ? "marked/marked.min.js" : /purify/.test(u) ? "dompurify/dist/purify.min.js" : /mathjs/.test(u) ? "mathjs/lib/browser/math.js" : "";
    return f ? r.fulfill({ contentType: "text/javascript", body: fs.readFileSync(path.join(LIBS, "node_modules", f)) }) : r.abort();
  });
  await pg.addInitScript(() => { localStorage.setItem("mpt-auto-path", "0"); localStorage.setItem("mpt-use-web", "0"); });
  if (HEAVY) await pg.addInitScript(() => { localStorage.setItem("mpt-lang", "vi"); localStorage.setItem("mpt-ui-lang", "vi"); });
  const kv = (k) => "data/users/local-device/lib/kv/" + k, ws = { profiles: [{ id: "p1", name: "", rules: [], exemplars: [], calib: { n: 0, mean: 0 } }], profileId: "p1", tests: [{ id: "tS", title: "T", at: 1, n: 3 }] };
  const recs = [[kv("gw-ws"), { v: ws }], [kv("gw-test-tS"), { v: TEST }]].concat(papers.map((t, i) => [kv("gw-st-tS-s" + i), { v: { id: "s" + i, name: "HS" + i, transcript: t, history: [] } }]));
  const url = "http://127.0.0.1:" + srv.address().port + "/";
  await pg.goto(url); await pg.waitForTimeout(1500);
  await pg.evaluate((rs) => new Promise((ok, no) => { const q = indexedDB.open("mpt-gemini-v1", 1); q.onerror = no; q.onsuccess = () => { const tx = q.result.transaction("docs", "readwrite"); rs.forEach(([k, v]) => tx.objectStore("docs").put(v, k)); tx.oncomplete = ok; tx.onerror = no; }; }), recs);
  await pg.goto("http://127.0.0.1:" + srv.address().port + "/");
  await pg.waitForFunction(() => document.querySelector("#runBtn") && !document.querySelector("#runBtn").disabled && document.querySelector("#modelSel").options.length > 0, null, { timeout: 30000 });
  for (const mode of process.argv.includes("--class-only") ? [] : ["fast", "normal", "deep"]) for (const k of Object.keys(P)) {
    label = mode + ":" + k; failReviews = k === "alg2" || k === "geo2" ? 1 : 0;
    const n0 = calls.length;
    await pg.evaluate(([m, text, bg]) => {
      document.querySelector('input[name="solveMode"][value="' + m + '"]').click();
      document.querySelector("#problem").value = text; document.querySelector("#background").value = bg;
      document.querySelector("#form").requestSubmit();
    }, [mode, P[k], HEAVY ? BG : ""]);
    await pg.waitForTimeout(1500);
    await pg.waitForFunction(() => document.querySelector("#stopBtn").hidden, null, { timeout: 240000 }).catch(() => console.log("  (no end: " + label + ")"));
    await pg.waitForTimeout(500);
    console.log(label, calls.length - n0, "calls");
  }
  label = "chat"; let n1 = calls.length;
  await pg.evaluate(() => { const t = document.querySelector("#tab-chat"); if (t) t.click(); });
  for (const q of ["Vì sao bước 2 đúng?", "Còn cách nào khác không?"]) {
    await pg.evaluate((x) => { const i = document.querySelector("#chatInput"); i.value = x; i.closest("form") ? i.closest("form").requestSubmit() : document.querySelector("#chatSend").click(); }, q);
    await pg.waitForTimeout(1500);
  }
  console.log("chat", calls.length - n1, "calls");
  label = "class"; n1 = calls.length;
  await pg.evaluate(() => document.querySelector('[data-page="grading"]').click()); await pg.waitForTimeout(1500);
  for (const i of [0, 1, 2]) {
    await pg.evaluate((name) => { const all = [...document.querySelectorAll(".gw-class *")].filter((n) => n.textContent.trim() === name); (all.pop() || {}).click?.(); }, "HS" + i);
    await pg.waitForTimeout(500);
    await pg.evaluate(() => [...document.querySelectorAll("#gwRoot button")].find((x) => /^(Grade again|Chấm lại)$/.test(x.textContent.trim())).click());
    await pg.waitForTimeout(4000);
  }
  console.log("class", calls.length - n1, "calls");
  fs.writeFileSync(OUT, JSON.stringify(calls));
  console.log(calls.length + " requests, page errors: " + errs.length, errs.slice(0, 3));
  await b.close(); srv.close(); up.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
