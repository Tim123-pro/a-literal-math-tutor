#!/usr/bin/env node
// Tests for Job 16: 3-step hint ladder, stuck coach, attempt gate, hint-adjusted mastery credit, and explain-back.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const learnerSrc = fs.readFileSync(path.join(ROOT, "src/js/22-learner.js"), "utf8");
const hwSrc = fs.readFileSync(path.join(ROOT, "src/js/25-homework.js"), "utf8");
const hintsSrc = fs.readFileSync(path.join(ROOT, "src/js/26-homework-hints.js"), "utf8");

function makeEnv(vi = false) {
  const kv = new Map();
  const Store = { mode: "db", async readKV(k) { return kv.has(k) ? { ok: true, v: kv.get(k) } : { ok: false }; }, setKV(k, v) { kv.set(k, v); } };
  const Hub = {
    mechs: new Map(),
    norm: (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
    idFor: (s) => "m-" + String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    findByName: () => null
  };
  const KBPrereqs = { load: () => ({}), resolveId: () => null };
  const byteSize = (o) => Buffer.byteLength(JSON.stringify(o), "utf8");
  const uiVi = () => vi;
  const parseJsonTag = (txt, name) => {
    const m = String(txt || "").match(new RegExp(`<${name}>([\\s\\S]*?)<\\/${name}>`, "i"));
    try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
  };
  const lightOpts = (x) => x || {};
  const fn = new Function("Store", "Hub", "KBPrereqs", "byteSize", "uiVi", "parseJsonTag", "lightOpts",
    learnerSrc + "\n" + hwSrc + "\n" + hintsSrc + "\nreturn { Learner, Homework, HomeworkHints };");
  return fn(Store, Hub, KBPrereqs, byteSize, uiVi, parseJsonTag, lightOpts);
}

let failed = 0;
function ok(label, cond, detail = "") {
  console.log((cond ? "ok   " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!cond) failed++;
}

(async () => {
  // 1. 3-step hint ladder: 0 calls if item already has 3 hints; 1 call if generated on demand
  const e1 = makeEnv(false);
  const setA = {
    id: "hw-1", lang: "English", answers: {},
    items: [
      { topic: "AM-GM", mechId: "m-amgm", level: "apply", marks: 1, q: "Find min of $x + 9/x$ for $x>0$.", answer: "6", solution: "By AM-GM, min is 6.", hints: ["Look at the product of the two terms.", "Apply AM-GM to $x$ and $9/x$.", "Compute $2\\sqrt{x \\cdot 9/x}$ and check $x=3$."] },
      { topic: "Quadratic", mechId: "m-quad", level: "apply", marks: 1, q: "Solve $x^2 - 5x + 6 = 0$.", answer: "2, 3", solution: "$(x-2)(x-3)=0$.", hints: [] }
    ]
  };
  let calls = 0;
  const mockAsk = async (p) => {
    calls++;
    if (p.includes("3-step progressive hint ladder")) return { text: '<hints>["Factor the quadratic.", "Find two numbers multiplying to 6 and summing to 5.", "Write $(x-a)(x-b)=0$."]</hints>' };
    if (p.includes("Socratic math coach")) return { text: "What two numbers multiply to 6 and add up to -5? Try factoring from there." };
    if (p.includes("ONE-SENTENCE explanation")) return { text: '<explain>{"good": true, "feedback": "Exact AM-GM justification!"}</explain>' };
    return { text: "{}" };
  };

  await e1.HomeworkHints.revealNextHint(setA, setA.items[0], 0, mockAsk);
  await e1.HomeworkHints.revealNextHint(setA, setA.items[0], 0, mockAsk);
  await e1.HomeworkHints.revealNextHint(setA, setA.items[0], 0, mockAsk);
  ok("3-step ladder on pre-hinted item uses 0 Claude calls", calls === 0 && setA.answers[0].hintStep === 3);

  await e1.HomeworkHints.revealNextHint(setA, setA.items[1], 1, mockAsk);
  await e1.HomeworkHints.revealNextHint(setA, setA.items[1], 1, mockAsk);
  await e1.HomeworkHints.revealNextHint(setA, setA.items[1], 1, mockAsk);
  ok("3-step ladder generated on demand in 1 light call (cached for rungs 2-3)", calls === 1 && setA.items[1].hints.length === 3);

  // 2. "I'm stuck here" coach does NOT reveal the final answer
  const reply = await e1.HomeworkHints.askStuckCoach(setA, setA.items[1], 1, "I expanded it and got stuck", mockAsk);
  ok("stuck coach replies without giving the final answer '2, 3'", reply.length > 10 && !reply.includes("2, 3") && setA.answers[1].hintsUsed >= 4);

  // 3. Attempt gate for "Show solution"
  const freshA = (setA.answers[2] = {});
  ok("attempt gate blocks solution BEFORE any submitted attempt", !e1.HomeworkHints.canShowSolution(freshA) && !e1.HomeworkHints.toggleSolution(setA, 2));
  freshA.attempts = 1;
  ok("attempt gate unlocks solution AFTER first submitted attempt", e1.HomeworkHints.canShowSolution(freshA) && e1.HomeworkHints.toggleSolution(setA, 2));

  // 4. Mastery credit comparison: 0 hints vs 2 hints on identical problem!
  const envNoHint = makeEnv(false);
  const envWithHints = makeEnv(false);
  const mkSet = () => ({
    id: "hw-m", lang: "English", answers: { 0: { text: "6" } },
    items: [{ topic: "AM-GM", mechId: "m-amgm", level: "apply", marks: 1, q: "Min of $x+9/x$?", answer: "6", solution: "AM-GM.", hints: ["H1", "H2", "H3"] }]
  });
  const sNo = mkSet();
  const sHi = mkSet();
  await envWithHints.HomeworkHints.revealNextHint(sHi, sHi.items[0], 0, mockAsk);
  await envWithHints.HomeworkHints.revealNextHint(sHi, sHi.items[0], 0, mockAsk);
  await envNoHint.Homework.gradeItem(sNo, 0);
  await envWithHints.Homework.gradeItem(sHi, 0);
  const mNo = envNoHint.Learner.masteryOf("m-amgm");
  const mHi = envWithHints.Learner.masteryOf("m-amgm");
  ok("mastery credit is strictly higher without hints than with 2 hints", mNo > mHi, `noHints=${mNo} vs 2hints=${mHi}`);

  // 5. Explain-back after correct answer boosts mastery even further (and is idempotent)
  const gExp = await envNoHint.HomeworkHints.gradeExplainBack(sNo, sNo.items[0], 0, "Because x > 0, AM-GM gives x + 9/x >= 2*sqrt(9) = 6 with equality at x = 3.", mockAsk);
  const mAfterExplain = envNoHint.Learner.masteryOf("m-amgm");
  await envNoHint.HomeworkHints.gradeExplainBack(sNo, sNo.items[0], 0, "Repeated submit should not double-credit.", mockAsk);
  const mAfterRepeat = envNoHint.Learner.masteryOf("m-amgm");
  ok("good explain-back increases mastery beyond correct answer alone", gExp && gExp.good && mAfterExplain > mNo, `before=${mNo} -> after=${mAfterExplain}`);
  ok("explain-back mastery bonus is idempotent (no double credit)", mAfterRepeat === mAfterExplain);

  console.log(failed ? `${failed} FAILED` : "ALL PASS");
  process.exit(failed ? 1 : 0);
})();
