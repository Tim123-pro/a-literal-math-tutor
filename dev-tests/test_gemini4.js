#!/usr/bin/env node
/**
 * Job 33: Gemini 4 (Carbon / Neon / Helium / Hydrogen) with TODAY's gemini/models.json, in both Gemini versions:
 *   server = gemini/server/server.js (Route B), own key = src/platform/gemini-byok.js.
 * A fake Google answers like the real one: a free key gets 429 "limit: 0" for paid-only models, a small number of
 * requests a minute and a day per model; a thinking level a model doesn't have is a 400.
 */
const fs = require("fs"), http = require("http"), path = require("path"), vm = require("vm");
const { createServer } = require("../gemini/server/server");
const G = require("../src/platform/gemini-models.js");
const ROOT = path.join(__dirname, "..");
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, "gemini", "models.json"), "utf8"));
const KEY = "AIzaFAKE_test_key_for_gemini4_0123456789";
let failed = 0;
const ok = (label, cond, detail = "") => { console.log((cond ? "ok   " : "FAIL ") + label + (detail !== "" && !cond ? " — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : "")); if (!cond) failed++; };

const PAID_ONLY = /carbon|neon|pro/;
const LEVELS = { "gemini-4-carbon": ["low", "medium", "high"], "gemini-4-neon": ["low", "medium", "high", "xhigh"], "gemini-helium": ["minimal", "low", "medium", "high", "xhigh"], "gemini-4-hydrogen": ["low", "medium", "high", "xhigh"] };
const LIST = ["gemini-3.5-flash-lite", "gemini-4-argon", "gemini-4-hydrogen", "gemini-2.5-pro", "gemini-4-neon", "gemini-3.8-flash", "gemini-4-live", "gemini-3.1-pro-preview", "gemini-helium",
  "gemini-2.5-flash", "gemini-4-carbon", "gemini-3.6-flash", "gemini-carbon-latest", "gemini-4-neon-cyber-permissive", "gemini-2.5-flash-lite", "gemini-nano-banana-3", "gemini-transcribe-1"];

function fakeGoogle() {
  const F = { reqs: [], free: false, wrongKey: 0, rpm: {}, used: {}, daily: {}, noXhigh: {}, clock: { t: Date.parse("2026-12-22T03:00:00Z") } };
  const err = (res, code, message, status) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: { code, message, status } })); };
  const quota = (id, n, what, wait) => "You exceeded your current quota, please check your plan and billing details.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: " + n + ", model: " + id +
    ", description: Generate content requests per " + what + " limit exceeded on Free Tier.\nPlease retry in " + wait + ".";
  const srv = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : {};
      if (req.url.startsWith("/v1beta/models?")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ models: LIST.map((id) => ({ name: "models/" + id, displayName: id, inputTokenLimit: 1048576, outputTokenLimit: 65536, supportedGenerationMethods: ["generateContent"] })) }));
      }
      const id = decodeURIComponent(req.url.match(/models\/([^:]+):/)[1]);
      const tc = (body.generationConfig && body.generationConfig.thinkingConfig) || {};
      const search = (body.tools || []).some((t) => t.google_search);
      F.reqs.push({ id, tc, body, search, stream: req.url.includes("stream") });
      if (F.wrongKey === 403) return err(res, 403, "Your API key was reported as leaked. Please use another API key.", "PERMISSION_DENIED");
      if (F.wrongKey === 400) return err(res, 400, "API key not valid. Please pass a valid API key.", "INVALID_ARGUMENT");
      if (LEVELS[id] && tc.thinkingBudget != null) return err(res, 400, "thinking_budget is not supported for this model.", "INVALID_ARGUMENT");
      if (tc.thinkingLevel && LEVELS[id] && (!LEVELS[id].includes(tc.thinkingLevel) || (F.noXhigh[id] && tc.thinkingLevel === "xhigh"))) return err(res, 400, "Thinking level is unsupported: THINKING_LEVEL_" + tc.thinkingLevel.toUpperCase(), "INVALID_ARGUMENT");
      if (F.free && (PAID_ONLY.test(id) || (search && id !== "gemini-2.5-flash-lite"))) return err(res, 429, quota(id, 0, "day", "10h17m5.72s"), "RESOURCE_EXHAUSTED");
      if (F.daily[id] != null && (F.used[id] = (F.used[id] || 0) + 1) > F.daily[id]) return err(res, 429, quota(id, F.daily[id], "day", "9h54m1.2s"), "RESOURCE_EXHAUSTED");
      if (F.rpm[id]) {
        const a = (F.rpm[id].at = (F.rpm[id].at || []).filter((t) => F.clock.t - t < 60000));
        if (a.length >= F.rpm[id].n) return err(res, 429, quota(id, F.rpm[id].n, "minute", ((60000 - (F.clock.t - a[0])) / 1000).toFixed(3) + "s"), "RESOURCE_EXHAUSTED");
        a.push(F.clock.t);
      }
      const out = { candidates: [{ content: { parts: [{ text: "from " + id }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 1000 } };
      if (req.url.includes("stream")) { res.writeHead(200, { "Content-Type": "text/event-stream" }); return res.end("data: " + JSON.stringify(out) + "\n\n"); }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(out));
    });
  });
  F.start = () => new Promise((r) => srv.listen(0, "127.0.0.1", () => { F.url = "http://127.0.0.1:" + srv.address().port; r(F); }));
  F.stop = () => srv.close();
  F.waits = [];
  F.sleep = async (ms) => { F.waits.push(ms); F.clock.t += ms; };
  return F;
}
function storage() {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => Array.from(m.keys())[i] || null, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), dump: () => JSON.stringify(Array.from(m)) };
}
const src = (n) => fs.readFileSync(path.join(ROOT, "src", "platform", n), "utf8");
function ownKey(F, st) {
  const code = "(function(){" + src("gemini-models.js") + "\nconst createGeminiApiPlatform = (fetch) => {" + src("gemini-api.js") + "\nreturn createPlatform;};" + src("gemini-byok.js") + "\nreturn createPlatform;})()";
  const make = vm.runInNewContext(code, { fetch, Response, Headers, ReadableStream, TextDecoder, TextEncoder, URL, Blob, Intl, localStorage: st, console, setTimeout, clearTimeout, AbortController, window: { __CANVAS_API_KEY: "" } });
  return make(Object.assign({}, CFG, { googleApiBase: F.url, keyStorage: st, now: () => F.clock.t, sleep: F.sleep }));
}
async function serverPlatform(F, over) {
  const srv = createServer(Object.assign({ repoRoot: ROOT, geminiBaseUrl: F.url, apiKey: KEY, rateLimitRpm: 500, dailyCallCap: 500, deviceDailyCallCap: 500, dailyCostCapUsd: 100, deviceDailyCostCapUsd: 100, log: () => {}, now: () => F.clock.t, sleep: F.sleep }, over || {}));
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const st = storage();
  const make = vm.runInNewContext("(function(){" + src("gemini-models.js") + src("gemini-api.js") + "\nreturn createPlatform;})()", { fetch, Response, Headers, ReadableStream, TextDecoder, TextEncoder, URL, Blob, Intl, localStorage: st, console, setTimeout, clearTimeout, AbortController });
  const P = make(Object.assign({}, CFG, { apiBase: "http://127.0.0.1:" + srv.address().port }));
  P.stop = () => srv.close();
  return P;
}

async function both(title, setup, test) {
  for (const kind of ["own key", "server"]) {
    const F = await fakeGoogle().start();
    Object.assign(F, JSON.parse(JSON.stringify(setup || {})));
    const st = storage();
    let P;
    if (kind === "own key") { P = ownKey(F, st); P.byok.setKey(KEY); } else P = await serverPlatform(F);
    P.notices = [];
    P.onModelNotice((n) => P.notices.push(n));
    await P.limits();
    try { await test(P, F, (l, c, d) => ok(kind + ": " + title + ": " + l, c, d), kind, st); }
    catch (e) { ok(kind + ": " + title + " ran", false, String((e && e.stack) || e)); }
    if (P.stop) P.stop();
    F.stop();
  }
}
const ids = (F) => F.reqs.map((r) => r.id);
const last = (F) => F.reqs[F.reqs.length - 1];

(async () => {
  // ---------- the list itself ----------
  const J = (o) => JSON.stringify({ error: o });
  ok("models.json: every named model has a price, a Vietnamese note and says whether free keys have it",
    CFG.strength.filter((x) => x.id).every((x) => G.priceAt(CFG.pricingPerMillionUsd, x.id, Date.now()) && x.noteVi && typeof x.freeTier === "boolean"));
  ok("models.json: no retired model is still in a list", !CFG.strength.some((x) => CFG.retired[x.id]) && !Object.values(CFG.roles).some((r) => CFG.retired[r.id] || r.preferences.some((p) => CFG.retired[p])));
  ok("3.8 Flash costs $0.75/$3.75 until 31 Dec 2026 and $1.50/$7.50 from 1 Jan 2027",
    G.priceAt(CFG.pricingPerMillionUsd, "gemini-3.8-flash", Date.parse("2026-12-31T12:00:00Z")).output === 3.75 && G.priceAt(CFG.pricingPerMillionUsd, "gemini-3.8-flash", Date.parse("2027-01-01T12:00:00Z")).output === 7.5);
  ok("Google's structured 429 (details, no text) is understood too",
    G.classifyError(429, J({ message: "quota", details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", quotaValue: "20" }] }] }), "m").kind === "day" &&
    G.classifyError(429, J({ message: "quota", details: [{ violations: [{ quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier", quotaValue: "5" }] }, { retryDelay: "31s" }] }), "m").rpm === 5 &&
    G.classifyError(429, J({ message: "quota", details: [{ violations: [{ quotaMetric: "generate_content_free_tier_requests", limit: 0 }] }] }), "m").kind === "free");
  ok("a limit such as 20 or 100 is never read as 0", G.classifyError(429, J({ message: "limit: 20, requests per day" }), "m").kind === "day" && G.classifyError(429, J({ message: "limit: 100, requests per minute" }), "m").kind === "minute");

  await both("paid key", {}, async (P, F, t) => {
    t("menu order: Strongest, the Gemini 4 models, then older ones",
      P.models.map((m) => m.id).join() === "strongest,gemini-4-carbon,gemini-4-neon,gemini-helium,gemini-4-hydrogen,gemini-3.1-pro-preview,gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite,gemini-2.5-flash-lite", P.models.map((m) => m.id));
    t("older models are marked, Gemini 4 isn't", P.models.every((m) => m.id === "strongest" || !!m.older === /-(3|2)\./.test(m.id)));
    t("Argon, retired, unpriced, live, image and speech models are never offered", !P.models.some((m) => /argon|2\.5-pro|2\.5-flash$|latest|cyber|live|banana|transcribe/.test(m.id)));
    t("Strongest names the real model", P.models[0].name === "Strongest available (Gemini 4 Carbon)" && P.models[0].nameVi === "Mạnh nhất hiện có (Gemini 4 Carbon)");
    let r = await P.sample("x", { model: "strongest", effort: "high", __deep: true, __deepMain: true });
    t("Deep mode on Carbon asks for its top level, high", last(F).id === "gemini-4-carbon" && last(F).tc.thinkingLevel === "high" && last(F).tc.thinkingBudget === undefined && r.modelApplied === "gemini-4-carbon", last(F).tc);
    await P.sample("x", { model: "gemini-4-neon", effort: "high", __deep: true });
    t("Deep mode on Neon asks for xhigh", last(F).id === "gemini-4-neon" && last(F).tc.thinkingLevel === "xhigh", last(F).tc);
    await P.sample("x", { model: "gemini-helium", effort: "high", __deep: true });
    t("Deep mode on a picked Helium also gets xhigh (not the small-job limit)", last(F).id === "gemini-helium" && last(F).tc.thinkingLevel === "xhigh", last(F).tc);
    await P.sample("x", { model: "gemini-helium", effort: "high" });
    t("a normal high-effort call on a picked Helium stays high", last(F).tc.thinkingLevel === "high", last(F).tc);
    await P.sample("x", Object.assign({}, P.fastModels.solve));
    t("Fast mode uses Helium with low thinking", last(F).id === "gemini-helium" && last(F).tc.thinkingLevel === "low", last(F));
    t("small jobs go to Helium; Carbon and Neon count as big, Helium doesn't", P.lightModel.model === "gemini-helium" && P.isBigModel("gemini-4-neon") && P.isBigModel("strongest") && !P.isBigModel("gemini-helium"));
    await P.sample("x", { model: "gemini-2.5-pro", effort: "low" });
    t("an old id from a saved run is answered by Google's own replacement", last(F).id === "gemini-3.8-flash", last(F).id);
    t("nothing was said about models when none was changed for a reason", P.notices.length === 0, P.notices);
  });

  await both("free key", { free: true }, async (P, F, t, kind, st) => {
    const r = await P.sample("x", { model: "strongest", effort: "high" });
    t("one refusal, then Helium answers (Neon isn't tried)", ids(F).join() === "gemini-4-carbon,gemini-helium" && r.text === "from gemini-helium", ids(F));
    await new Promise((x) => setTimeout(x, 60));
    t("told once, in plain words, in both languages", P.notices.length === 1 && P.notices[0].en === "This key is on Google's free tier, which doesn't include Gemini 4 Carbon, so Gemini Helium answered." && /gói miễn phí/.test(P.notices[0].vi), P.notices);
    t("Strongest now names Helium; paid models stay listed but locked", P.models[0].name === "Strongest available (Gemini Helium)" &&
      P.models.filter((m) => m.locked).map((m) => m.id + ":" + m.locked).join() === "gemini-4-carbon:free,gemini-4-neon:free,gemini-3.1-pro-preview:free", P.models.map((m) => m.id + ":" + m.locked));
    t("small jobs take another free model, so they don't use up the main one", P.lightModel.model === "gemini-4-hydrogen" && P.fastModels.solve.model === "gemini-4-hydrogen", P.lightModel);
    F.reqs.length = 0;
    await P.sample("x", { model: "strongest", effort: "high", onText() {} });
    t("remembered: the next call (streamed) goes straight to Helium", ids(F).join() === "gemini-helium", ids(F));
    F.reqs.length = 0;
    const n = await P.sample("x", { model: "gemini-4-neon", effort: "high" });
    t("picking Neon anyway: Helium answers at once, and the run says so", ids(F).join() === "gemini-helium" && n.modelApplied === false && P.answeredBy(P.models.find((m) => m.id === "gemini-4-neon"), n) === "Gemini 4 Neon wasn't available, so Gemini Helium answered", ids(F));
    F.reqs.length = 0;
    const s1 = await P.search.call({ objective: "AM-GM" }).catch((e) => e);
    t("web search falls back to the one older model whose free tier has it", s1 && s1.payload && ids(F).join() === "gemini-4-hydrogen,gemini-2.5-flash-lite", ids(F));
    t("no second notice", P.notices.length === 1);
    if (kind === "own key") {
      t("a free key's calls don't use up the $ limit", P.byok.getDailySpend().costUsd === 0 && P.byok.getDailySpend().calls > 0, P.byok.getDailySpend());
      t("what is remembered never contains the key", !st.dump().replace(/"mpt-byok-gemini-key","[^"]+"/, "").includes(KEY));
      F.reqs.length = 0;
      const P2 = ownKey(F, st); await P2.limits(); await P2.sample("x", { model: "strongest", effort: "high" });
      t("remembered after reloading the page", ids(F).join() === "gemini-helium", ids(F));
      F.free = false; F.reqs.length = 0;
      P2.byok.setKey(KEY); await P2.refreshModels(); await P2.sample("x", { model: "strongest", effort: "high" });
      t("saving the key again (billing now on) tries Carbon again", ids(F).join() === "gemini-4-carbon" && !P2.models.some((m) => m.locked), ids(F));
    }
    F.free = false; F.clock.t += 24 * 3600000; F.reqs.length = 0;
    if (kind === "server") { await P.sample("x", { model: "strongest", effort: "high" }); t("the next day everything is tried again", ids(F).join() === "gemini-4-carbon", ids(F)); }
  });

  await both("free key without 2.5 Flash-Lite", { free: true }, async (P, F, t) => {
    F.free = true;
    const cut = LIST.splice(LIST.indexOf("gemini-2.5-flash-lite"), 1);
    try {
      if (P.byok) P.byok.setKey(KEY);
      await P.refreshModels();
      if (!P.byok) { P.stop(); P = await serverPlatform(F); await P.limits(); }
      F.reqs.length = 0;
      const e1 = await P.search.call({ objective: "a" }).catch((e) => e), e2 = await P.search.call({ objective: "b" }).catch((e) => e);
      t("web search is switched off after one try, with its own message", e1.code === "search_not_free" && e2.code === "search_not_free" && F.reqs.length === 1, { e1, e2, n: F.reqs.length });
      await P.sample("x", { model: "gemini-helium", effort: "low" });
      t("a refused search doesn't lock the model itself", last(F).id === "gemini-helium");
    } finally { LIST.push(cut[0]); }
  });

  for (const code of [403, 400]) await both("wrong key (" + code + ")", { wrongKey: code }, async (P, F, t, kind) => {
    const e = await P.sample("x", { model: "strongest", effort: "high" }).catch((x) => x);
    t("no other model is tried", F.reqs.length === 1 && !!(e && e.code), ids(F));
    t("no model is locked and nothing is blamed on the free tier", P.notices.length === 0 && !P.models.some((m) => m.locked));
    if (kind === "own key") t("the message says the key was rejected", /key was rejected/.test(e.message), e.message);
  });

  await both("5 requests a minute", { rpm: { "gemini-helium": { n: 5 } } }, async (P, F, t) => {
    const rs = [];
    for (let i = 0; i < 12; i++) rs.push(await P.sample("x" + i, { model: "gemini-helium", effort: "low" }));
    t("all 12 calls are answered by the same model", rs.every((r) => r.text === "from gemini-helium"));
    t("only the first surprise costs a failed request; later calls wait their turn", F.reqs.length === 13, F.reqs.length);
    t("waits stay under 66 s each", F.waits.length >= 2 && Math.max.apply(null, F.waits) <= 66000, F.waits);
    t("a busy minute isn't reported as a used-up day", P.notices.length === 0 && !P.models.some((m) => m.locked));
  });

  await both("20 requests a day", { free: true, daily: { "gemini-helium": 1, "gemini-4-hydrogen": 1, "gemini-3.8-flash": 1, "gemini-3.6-flash": 1 } }, async (P, F, t) => {
    const by = [];
    for (let i = 0; i < 4; i++) by.push((await P.sample("x", { model: "strongest", effort: "high" })).text.replace("from ", ""));
    t("when one model's day is used up the next strongest free one answers", by.join() === "gemini-helium,gemini-4-hydrogen,gemini-3.8-flash,gemini-3.6-flash", by);
    F.reqs.length = 0;
    const e = await P.sample("x", { model: "strongest", effort: "high" }).catch((x) => x);
    t("the main solve stops rather than drop to a Flash-Lite model", e.code === "rate_limited" && !ids(F).some((x) => /lite/.test(x)), { c: e.code, i: ids(F) });
    t("it says when new uses come back", P.notices.some((n) => n.why === "stop" && /\d\d:\d\d/.test(n.en) && /\d\d:\d\d/.test(n.vi)), P.notices);
    const q = await P.sample("x", Object.assign({}, P.fastModels.intake, { effort: "low" }));
    t("quick jobs still run on Flash-Lite", /flash-lite/.test(q.text), q.text);
  });

  await both("xhigh refused by Google", { noXhigh: { "gemini-4-neon": true } }, async (P, F, t) => {
    const r = await P.sample("x", { model: "gemini-4-neon", effort: "high", __deep: true });
    t("asked again with high, same model", r.text === "from gemini-4-neon" && F.reqs.map((x) => x.tc.thinkingLevel).join() === "xhigh,high", F.reqs.map((x) => x.tc));
    F.reqs.length = 0;
    await P.sample("x", { model: "gemini-4-neon", effort: "high", __deep: true });
    t("and remembered", F.reqs.map((x) => x.tc.thinkingLevel).join() === "high", F.reqs.map((x) => x.tc));
  });

  {
    const F = await fakeGoogle().start(), P = await serverPlatform(F);
    await P.limits();
    await P.sample("x", { model: "gemini-4-carbon", effort: "high" });
    const a = last(F).body.generationConfig.maxOutputTokens;
    await P.sample("x", { model: "gemini-4-carbon", effort: "high", onText() {} });
    const b = last(F).body.generationConfig.maxOutputTokens;
    ok("server: output room fits Google's advice for Gemini 4 (Carbon 32k at once, 64k streamed), so thinking doesn't cut the answer", a === 32768 && b === 65536, { a, b });
    ok("server: spend is counted at the answering model's price", Math.abs(P.lastQuota.costUsedUsd - 0.048) < 1e-6, P.lastQuota);
    P.stop(); F.stop();
  }
  const claude = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  ok("the Claude build has none of this code", !/GeminiModels|dressModelMenu|search_not_free|Carbon/.test(claude));
  console.log(failed ? failed + " FAILED" : "ALL PASS");
  process.exit(failed ? 1 : 0);
})();
