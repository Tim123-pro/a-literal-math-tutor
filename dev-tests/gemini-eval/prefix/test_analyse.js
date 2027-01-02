// The cache arithmetic on cases with a known answer.   node dev-tests/gemini-eval/prefix/test_analyse.js
const { analyse, fixedTokens } = require("./analyse.js");
let fails = 0; const check = (n, ok, d) => { console.log((ok ? "ok   " : "FAIL ") + n + (ok ? "" : " " + JSON.stringify(d))); if (!ok) fails++; };
let seed = 7; const txt = (n) => { let s = ""; while (s.length < n) { seed = (seed * 48271) % 2147483647; s += seed.toString(36); } return s.slice(0, n); };
// one character = one token here, so the numbers can be read directly ("<user>" = 6)
const call = (parts, o = {}) => ({ label: o.label || "a", model: o.model || "gemini-4-neon", body: { contents: parts.map((t, i) => ({ role: i % 2 ? "model" : "user", parts: [{ text: t }] })), generationConfig: Object.assign({ thinkingConfig: { thinkingLevel: o.level || "medium" } }, o.json ? { responseMimeType: "application/json" } : {}), cacheControl: o.off ? { mode: "OFF" } : undefined } });
const run = (...c) => analyse(c, 1);
const fixed = txt(5000), a = txt(3000), b = txt(3000);
check("fixed text first: reused", run(call([fixed + a]), call([fixed + b]))[1].hit === 5006, run(call([fixed + a]), call([fixed + b]))[1].hit);
check("problem first: nothing reused", run(call([a + fixed]), call([b + fixed]))[1].hit === 0);
check("another thinking level: nothing reused", run(call([fixed + a]), call([fixed + b], { level: "high" }))[1].hit === 0);
check("JSON mode on and off: nothing reused", run(call([fixed + a]), call([fixed + b], { json: true }))[1].hit === 0);
check("another model: nothing reused", run(call([fixed + a]), call([fixed + b], { model: "gemini-helium" }))[1].hit === 0);
const small = fixed.slice(0, 3900);
check("fixed text under 4,096 tokens: nothing reused", run(call([small + a]), call([small + b]))[1].hit === 0);
// Google's two worked examples (docs/caching, "How Gemini 4 caches follow-up turns"); role marks count 6 and 7
const t1 = txt(9994), short = run(call([t1]), call([t1, txt(193), txt(194)]))[1], long = run(call([t1]), call([t1, txt(1593), txt(1594)]))[1];
check("Google's example: 10,000 + 400 tokens -> 7,950 cached", short.tokens === 10400 && short.hit === 7950, short);
check("Google's example: 10,000 + 3,200 tokens -> 10,000 cached", long.tokens === 13200 && long.hit === 10000, long);
check("cacheControl OFF: no write, so no later hit", (() => { const x = run(call([fixed + a], { off: true }), call([fixed + b])); return !x[0].writes && x[0].jan12 === x[0].tokens && x[1].hit === 0; })());
check("an unused write costs 25 % more from 12 January", (() => { const x = run(call([fixed + a]))[0]; return Math.abs(x.jan12 - (x.tokens + 0.25 * (x.tokens - 2050))) < 1e-6; })());
check("fixedTokens = the lines every problem shares", fixedTokens([{ text: "r1\nP one\nr2" }, { text: "r1\nP two\nr2" }], 1) === 6);
process.exit(fails ? 1 : 0);
