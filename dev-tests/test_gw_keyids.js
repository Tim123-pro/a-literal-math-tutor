// Grading works, audit finding 4: marking items tied to key items by id; judged marks = the sum of their items.
//   node dev-tests/test_gw_keyids.js
const fs = require("node:fs");
const vm = require("node:vm");
const src12 = fs.readFileSync("src/js/12-grade-my-work.js", "utf8");
const src10 = fs.readFileSync("src/js/10-grading-works.js", "utf8");
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error("not found: " + a); return s.slice(i, j); };
const code = [
  cut(src12, "  const markNum = ", "  function normaliseGrade("),
  cut(src12, "  const UNSURE_READING = ", "  async function gradeRead("),
  cut(src10, "  function gwQLabel(", "  // ---------- grading one student"),
  cut(src10, "  function gwKeyIds(", "  // A feedback regrade returns"),
  cut(src10, "  function gwNormalise(", "  function gwHash("),
].join("\n");
const ctx = { gwL: (a, b) => b, fmtMark: (x) => String(Math.round(x * 100) / 100) };
ctx.globalThis = ctx;
vm.runInNewContext(code + "\nObject.assign(globalThis, { gwKeyIds, gwKeyText, gwNormalise, reviewFlags });", ctx);
let fails = 0;
const check = (name, ok) => { console.log((ok ? "ok   " : "FAIL ") + name); if (!ok) fails++; };
const J = (x) => JSON.parse(JSON.stringify(x));

const test = () => ({
  text: "", questions: [{ q: "1", parts: [{ part: "a", marks: 1 }, { part: "b", marks: 1 }] }],
  key: [{ q: "1", part: "a", idea: "Δ", marks: 0.5 }, { q: "1", part: "a", idea: "roots", marks: 0.5 },
        { q: "1", part: "b", idea: "Vieta", marks: 1 }]
});
const part = (g, p) => g.questions[0].parts.find((x) => x.part === p);
const T = test();
ctx.gwKeyIds(T);
check("ids k1..k3", T.key.map((k) => k.id).join() === "k1,k2,k3");
check("ids are stable", ctx.gwKeyIds(T).map((k) => k.id).join() === "k1,k2,k3");
T.key.push({ q: "1", part: "b", idea: "new", marks: 0 }); T.key.push(Object.assign({}, T.key[0]));
ctx.gwKeyIds(T);
check("new and duplicated items get fresh ids", T.key.map((k) => k.id).join() === "k1,k2,k3,k4,k5");
const kt = ctx.gwKeyText(test());
check("key text shows ids", /- k1 \[0\.5\] Δ/.test(kt) && /- k3 \[1\] Vieta/.test(kt) && !/id:/.test(kt));

// the grader copies an item's marks wrong (0.75 for a 0.5 item): the key's marks win
let g = ctx.gwNormalise(test(), { questions: [{ q: "1", parts: [
  { part: "a", basis: "official", awarded: 1, items: [{ key: "k1", idea: "Δ", max: 0.75, awarded: 0.75 }, { key: "k2", idea: "roots", max: 0.5, awarded: 0.25 }] },
  { part: "b", basis: "official", awarded: 1, items: [{ key: "k3", max: 1, awarded: 1 }] }] }] });
check("item marks come from the key", part(g, "a").items[0].max === 0.5 && part(g, "a").items[0].awarded === 0.5 && part(g, "a").awarded === 0.75);
check("total follows", g.total === 1.75);
// the same key item awarded twice counts once (the higher)
g = ctx.gwNormalise(test(), { questions: [{ q: "1", parts: [
  { part: "a", basis: "official", awarded: 1, items: [{ key: "k1", awarded: 0.25 }, { key: "k1", awarded: 0.5 }, { key: "k2", awarded: 0.5 }] }] }] });
check("duplicate key item counted once", part(g, "a").items.filter((x) => x.key === "k1").length === 1 && part(g, "a").awarded === 1);
// an official grading that names key items lists the ones it left out, at 0
g = ctx.gwNormalise(test(), { questions: [{ q: "1", parts: [{ part: "a", basis: "official", awarded: 0.5, items: [{ key: "k1", awarded: 0.5 }] }] }] });
const miss = part(g, "a").items.find((x) => x.key === "k2");
check("unawarded key item shown at 0", miss && miss.awarded === 0 && miss.max === 0.5 && miss.notAwarded && part(g, "a").awarded === 0.5);
// a key id from another part is not trusted as this part's item (kept, as before, with its own capped marks)
g = ctx.gwNormalise(test(), { questions: [{ q: "1", parts: [{ part: "a", basis: "official", awarded: 1, items: [{ key: "k3", max: 0.5, awarded: 0.5 }, { key: "k1", awarded: 0.5 }] }] }] });
check("other part's id dropped", !part(g, "a").items.some((x) => x.key === "k3") && part(g, "a").awarded === 1);
// items without ids (older replies, other routes): exactly the old behaviour
const old = { questions: [{ q: "1", parts: [{ part: "a", basis: "official", awarded: "0,75", items: [{ idea: "Δ", max: "0,5", awarded: "0,5" }, { idea: "r", max: "0,5", awarded: "0,25" }] },
  { part: "b", basis: "judgement", awarded: "0,5", items: [] }] }] };
g = ctx.gwNormalise(test(), J(old));
check("no ids: unchanged marks", part(g, "a").awarded === 0.75 && part(g, "a").items.length === 2 && part(g, "b").awarded === 0.5 && g.total === 1.25);
// judgement: the mark is the sum of its items; the grader's own total is kept and flagged
g = ctx.gwNormalise(test(), { questions: [{ q: "1", parts: [{ part: "b", basis: "judgement", awarded: 1, reaches_goal: false,
  items: [{ key: "", idea: "set-up", max: 0.5, awarded: 0.25 }, { idea: "half way", max: 0.5, awarded: 0.25 }] }] }] });
const pb = part(g, "b");
check("judged = items' sum", pb.awarded === 0.5 && pb.claimed === 1);
let fl = ctx.reviewFlags([{ label: "b", awarded: pb.awarded, claimed: pb.claimed, max: 1, judged: true, items: pb.items }], [], "", false);
check("judged sum differs → flag says the items are used", fl.length === 1 && fl[0].kind === "sum" && /follows the items/.test(fl[0].text));
g = ctx.gwNormalise(test(), { questions: [{ q: "1", parts: [{ part: "b", basis: "judgement", awarded: 0.5, items: [{ idea: "x", max: 0.5, awarded: 0.5 }] }] }] });
check("judged agrees → no claimed, no flag", part(g, "b").claimed === undefined && ctx.reviewFlags([{ label: "b", awarded: 0.5, max: 1, judged: true, items: part(g, "b").items }], [], "", false).length === 0);
// judgement without items keeps its own mark
g = ctx.gwNormalise(test(), { questions: [{ q: "1", parts: [{ part: "b", basis: "judgement", awarded: 0.75, items: [] }] }] });
check("judged without items keeps its mark", part(g, "b").awarded === 0.75);
// never more than the part
g = ctx.gwNormalise(test(), { questions: [{ q: "1", parts: [{ part: "b", basis: "judgement", awarded: 3, items: [{ max: 2, awarded: 2 }] }] }] });
check("capped at the part's marks", part(g, "b").awarded === 1);
// a normalised result normalises to itself (feedback regrades and saved results)
g = ctx.gwNormalise(test(), { questions: [{ q: "1", parts: [{ part: "a", basis: "official", awarded: 1, items: [{ key: "k1", awarded: 0.5 }] }, { part: "b", basis: "judgement", awarded: 1, items: [{ max: 1, awarded: 0.5 }] }] }] });
const again = ctx.gwNormalise(test(), J(g));
check("idempotent", JSON.stringify(again) === JSON.stringify(g));
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
