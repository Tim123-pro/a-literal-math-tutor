#!/usr/bin/env node
/**
 * What could Gemini 4's implicit cache reuse in the recorded requests? (capture.js writes them.)
 *   node dev-tests/gemini-eval/prefix/analyse.js CAPTURE.json [--chars-per-token 3.2]
 * Rules from aistudio.google.com/docs/caching (read 1 Jan 2027): only an identical beginning is reused; order = thinking
 * level, JSON mode, tools, system instruction, contents; at least 4,096 tokens; the last 2,050 tokens are always new;
 * cached tokens cost 5 %; from 12 January 2027 what is written to the cache costs 125 % unless cacheControl is OFF.
 * Tokens are ESTIMATED from characters. This is arithmetic on the rules, not a measurement of Google's cache.
 */
const FLOOR = 4096, TAIL = 2050, READ = 0.05, WRITE = 1.25;
function serial(c) {
  const g = c.body.generationConfig || {}, t = g.thinkingConfig || {};
  return { head: [c.model, t.thinkingLevel || t.thinkingBudget || "-", g.responseMimeType || "text"].join("|"),
    text: (c.body.tools ? JSON.stringify(c.body.tools) : "") + ((c.body.systemInstruction && JSON.stringify(c.body.systemInstruction)) || "") +
      (c.body.contents || []).map((m) => "<" + m.role + ">" + (m.parts || []).map((p) => (p.text != null ? p.text : JSON.stringify(p))).join("")).join("") };
}
function lcp(a, b) { let i = 0; const n = Math.min(a.length, b.length); while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++; return i; }
function analyse(calls, cpt = 3.2) {
  const S = calls.map((c) => Object.assign({ label: c.label, off: !!(c.body.cacheControl && /off/i.test(c.body.cacheControl.mode)), kind: kindOf(c) }, serial(c)));
  const tok = (n) => Math.round(n / cpt);
  S.forEach((s, i) => {
    s.tokens = tok(s.text.length); s.hit = 0; s.writes = false;
    for (let j = 0; j < i; j++) if (S[j].head === s.head && !S[j].off) {
      const same = lcp(S[j].text, s.text);
      let p = Math.min(tok(same), s.tokens - TAIL);
      // a follow-up that adds under 2,050 tokens snaps back to 2,050 tokens before the end of the earlier request
      if (same === S[j].text.length && s.tokens - S[j].tokens < TAIL) p = Math.min(p, S[j].tokens - TAIL);
      if (p >= FLOOR && p > s.hit) { s.hit = p; s.sameRun = S[j].label === s.label; }
    }
    const cacheable = Math.max(0, s.tokens - TAIL);
    s.writes = !s.off && cacheable >= FLOOR;
    s.now = s.tokens - s.hit * (1 - READ);                                        // input paid until 11 January, in full-price tokens
    s.jan12 = s.now + (s.writes ? (cacheable - s.hit) * (WRITE - 1) : 0);          // … and from 12 January
  });
  return S;
}
function kindOf(c) {
  const t = ((c.body.contents || [])[0] || { parts: [] }).parts.map((p) => p.text || "").join("");
  return t.trim().split("\n")[0].slice(0, 62) + ((c.body.contents || []).length > 1 ? " [+tool round]" : "");
}
// the most any reordering could share between two problems: the lines that are the same for every problem of that kind
function fixedTokens(list, cpt = 3.2) {
  const sets = list.map((s) => new Set(s.text.split("\n")));
  return Math.round(list[0].text.split("\n").filter((l) => sets.every((x) => x.has(l))).reduce((a, l) => a + l.length + 1, 0) / cpt);
}
module.exports = { analyse, fixedTokens, kindOf, FLOOR, TAIL };
if (require.main === module) {
  const i = process.argv.indexOf("--chars-per-token"), cpt = i > 0 ? Number(process.argv[i + 1]) : 3.2;
  const S = analyse(JSON.parse(require("fs").readFileSync(process.argv[2], "utf8")), cpt);
  const by = new Map(); S.forEach((s) => { const k = s.head.replace(/^gemini-/, "") + "  " + s.kind; by.set(k, (by.get(k) || []).concat(s)); });
  console.log("calls problems tokens(max)  fixed  hits  writes  kind");
  [...by].sort((a, b) => b[1].reduce((x, s) => x + s.tokens, 0) - a[1].reduce((x, s) => x + s.tokens, 0)).forEach(([k, l]) => {
    const probs = new Map(); l.forEach((s) => probs.has(s.label) || probs.set(s.label, s));
    console.log(String(l.length).padStart(5), String(probs.size).padStart(8), String(Math.max(...l.map((s) => s.tokens))).padStart(10), String(probs.size > 1 ? fixedTokens([...probs.values()], cpt) : "-").padStart(7), String(l.filter((s) => s.hit).length).padStart(5), String(l.filter((s) => s.writes).length).padStart(6), " " + k);
  });
  const fx = [...by].map(([k, l]) => { const m = new Map(); l.forEach((s) => m.has(s.label) || m.set(s.label, s)); return m.size > 1 ? [fixedTokens([...m.values()], cpt), k] : [0, k]; }).sort((a, b) => b[0] - a[0])[0];
  if (fx && fx[0]) console.log("\nlongest fixed text: " + fx[0] + " tokens (" + fx[1].trim() + "); a cache hit needs " + FLOOR);
  const sum = (f) => Math.round(S.reduce((a, s) => a + f(s), 0));
  console.log("\ninput tokens " + sum((s) => s.tokens) + "; reused " + sum((s) => s.hit) + " (same run " + sum((s) => (s.sameRun ? s.hit : 0)) + ")");
  console.log("paid input, in full-price tokens: until 11 Jan " + sum((s) => s.now) + "; from 12 Jan " + sum((s) => s.jan12));
}
