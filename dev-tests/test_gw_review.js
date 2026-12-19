// "A teacher should check" signals (reviewFlags, 12) and double-grading adjudication (10). Run from the repo root:
//   node dev-tests/test_gw_review.js
const fs = require("node:fs");
const vm = require("node:vm");
const src12 = fs.readFileSync("src/js/12-grade-my-work.js", "utf8");
const src10 = fs.readFileSync("src/js/10-grading-works.js", "utf8");
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error("not found: " + a); return s.slice(i, j); };
const code = [
  cut(src12, "  const markNum = ", "  function normaliseGrade("),
  cut(src12, "  const UNSURE_READING = ", "  async function gradeRead("),
  cut(src10, "  function gwRetotal(", "  // Text on the paper that speaks to the grader"),
  cut(src10, "  function gwDisputes(", "  function gwAdjudicatePrompt("),
  cut(src10, "  function gwApplyAdjudication(", "  // The parts a teacher should look at"),
].join("\n");
const ctx = { fmtMark: (x, vi) => { const s = (Math.round(x * 100) / 100).toString(); return vi ? s.replace(".", ",") : s; }, globalThis: null };
ctx.globalThis = ctx;
vm.runInNewContext(code + "\nObject.assign(globalThis, { refLines, reviewFlags, gradeReview, gwCompare, gwApplyAdjudication, gwDisputes });", ctx);
let fails = 0;
const check = (name, ok) => { console.log((ok ? "ok   " : "FAIL ") + name); if (!ok) fails++; };
const kinds = (list) => list.map((x) => x.kind).sort().join(",");

check("refLines ranges and lists", JSON.stringify(ctx.refLines("L3–L5, L9; L12-14")) === "[3,4,5,9,12,13,14]");
const paper = "L1: x^2 - 5x + 6 = 0\nL2: Δ = 1\nL3: x = [2|3] hoặc x = 3\nL4: tổng = 5";
const item = (idea, max, awarded, where) => ({ idea, max, awarded, where });
// clean grading: nothing to check
check("clean part: no flag", ctx.reviewFlags([{ label: "a", awarded: 1, max: 1, items: [item("Δ", 0.5, 0.5, "L2"), item("nghiệm", 0.5, 0.5, "L3")] }], [{ line: 2, status: "proven" }], "L1: a\nL2: b\nL3: c", false).length === 0);
// engine FALSE inside an item that kept full marks
let r = ctx.reviewFlags([{ label: "a", awarded: 1, max: 1, items: [item("Δ", 0.5, 0.5, "L2"), item("nghiệm", 0.5, 0.5, "L3")] }], [{ line: 2, status: "false" }], "L1: a\nL2: b\nL3: c", false);
check("engine FALSE + full item → engine", kinds(r) === "engine" && r[0].where === "L2");
// engine FALSE where the item already lost its marks: the grader agreed, no flag
check("engine FALSE + item lost → none", ctx.reviewFlags([{ label: "a", awarded: 0.5, max: 1, items: [item("Δ", 0.5, 0, "L2"), item("nghiệm", 0.5, 0.5, "L3")] }], [{ line: 2, status: "false" }], "L1: a\nL2: b\nL3: c", false).length === 0);
// marks lost on a doubtful reading
r = ctx.reviewFlags([{ label: "a", awarded: 0.75, max: 1, items: [item("Δ", 0.5, 0.5, "L2"), item("nghiệm", 0.5, 0.25, "L3")] }], [], paper, true);
check("lost on [a|b] line → reading", kinds(r) === "reading" && r[0].where === "L3" && /chưa chắc/.test(r[0].text));
check("full marks on a doubtful line → none", ctx.reviewFlags([{ label: "a", awarded: 1, max: 1, items: [item("nghiệm", 1, 1, "L3")] }], [], paper, false).length === 0);
check("mistake on a doubtful line → reading", kinds(ctx.reviewFlags([{ label: "a", awarded: 1, max: 1, items: [], mistakes: [{ where: "L3", what: "?" }] }], [], paper, false)) === "reading");
// judgement: full marks without reaching the goal; judged mark far from its items
check("full marks, goal not reached → goal", kinds(ctx.reviewFlags([{ label: "b", awarded: 1, max: 1, judged: true, reaches: false, items: [] }], [], "", false)) === "goal");
check("judged 1 vs items 0.5 → sum", kinds(ctx.reviewFlags([{ label: "b", awarded: 1, max: 1, judged: true, items: [item("x", 0.5, 0.25, ""), item("y", 0.5, 0.25, "")] }], [], "", false)) === "sum");
check("judged 0.75 vs items 0.5 → none (within 0.25)", ctx.reviewFlags([{ label: "b", awarded: 0.75, max: 1, judged: true, items: [item("x", 0.5, 0.25, ""), item("y", 0.5, 0.25, "")] }], [], "", false).length === 0);
check("undecided → undecided", kinds(ctx.reviewFlags([{ label: "b", awarded: 1, max: 1, undecided: true }], [], "", false)) === "undecided");
// Grade my work adapter: errors of the whole work, direction "wrong" with full marks
const G = { transcript: paper, steps: [{ line: 4, status: "false" }], result: { parts: [{ part: "a", max: 1, score: 1, direction: "wrong", items: [item("tổng", 1, 1, "L4")] }], errors: [{ where: "L3", severity: "minor", what: "?" }] } };
check("gradeReview: engine + goal + reading", kinds(ctx.gradeReview(G, true)) === "engine,goal,reading");

// adjudication
const part = (awarded, route) => ({ part: "a", max: 1, awarded, basis: "official", items: [{ idea: "i", max: 1, awarded }], route, reaches_goal: true, mistakes: [], corrected: "" });
const grading = (a1, b1, route) => ({ questions: [{ q: "1", parts: [part(a1, route), Object.assign(part(b1, route), { part: "b" })] }] });
const fresh = () => { const g = ctx.gwCompare(grading(1, 0.5, "first route"), grading(0.25, 0.5, "second route")); ctx.gwRetotal(g); return g; };
let g = fresh();
check("compare flags part a only", ctx.gwDisputes(g).length === 1 && g.double.flagged === 1 && g.total === 1.5);
ctx.gwApplyAdjudication(g, { parts: [{ q: "1", part: "a", pick: "second", why: "L3 thiếu" }] });
let P = g.questions[0].parts[0];
check("pick second: marks swapped, other kept, total redone", P.awarded === 0.25 && P.second.awarded === 1 && P.route === "second route" && P.second.route === "first route" && !P.flag && P.adj.pick === "second" && g.total === 0.75 && g.double.adjudicated === 1);
g = fresh(); ctx.gwApplyAdjudication(g, { parts: [{ q: 1, part: "a", pick: "first", why: "ok" }] });
P = g.questions[0].parts[0];
check("pick first (q as number): kept, decided", P.awarded === 1 && P.second.awarded === 0.25 && !P.flag && g.total === 1.5);
g = fresh(); ctx.gwApplyAdjudication(g, { parts: [{ q: "1", part: "a", pick: "unsure", why: "L3 đọc chưa chắc" }] });
P = g.questions[0].parts[0];
check("unsure: stays flagged with the reason", P.flag && P.adj.pick === "unsure" && g.double.adjudicated === 0);
check("unsure shows in review", kinds(ctx.reviewFlags([{ label: "a", awarded: P.awarded, max: 1, undecided: true, unsureWhy: P.adj.why }], [], "", true)) === "undecided");
g = fresh(); ctx.gwApplyAdjudication(g, { parts: [] });
check("missing verdict → unsure, flagged", g.questions[0].parts[0].flag && g.questions[0].parts[0].adj.pick === "unsure");
g = fresh(); ctx.gwApplyAdjudication(g, { parts: [{ q: "1", part: "a", pick: "both", why: "" }] });
check("bad pick → unsure", g.questions[0].parts[0].flag);

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
