// Unit tests for Job 11 (src/js/22-learner.js): mastery updates, hint weighting, SM-2 spaced repetition,
// frontier calculation, and non-destructive Hub migration. Run from repo root:
//   node dev-tests/test_learner.js
const fs = require("node:fs");
const vm = require("node:vm");

const src = fs.readFileSync("src/js/22-learner.js", "utf8");
const kbGraph = JSON.parse(fs.readFileSync("src/data/kb-prereqs.json", "utf8"));

const savedKV = {};
const hubMechs = new Map();
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
  .replace(/\$[^$]*\$/g, " ").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const ctx = {
  Store: {
    mode: "local",
    readKV: async (k) => ({ ok: true, v: savedKV[k] }),
    setKV: async (k, v) => { savedKV[k] = JSON.parse(JSON.stringify(v)); return true; }
  },
  Hub: {
    mechs: hubMechs,
    norm,
    idFor: (n) => "m-" + norm(n).replace(/ /g, "-"),
    findByName: (n) => { for (const m of hubMechs.values()) if (norm(m.name) === norm(n)) return m; return null; }
  },
  KBPrereqs: {
    load: () => kbGraph,
    resolveId: (name) => {
      if (kbGraph[name]) return name;
      const n = norm(name);
      for (const [id, info] of Object.entries(kbGraph)) {
        if (norm(info.en) === n || norm(info.vi) === n) return id;
      }
      return null;
    }
  },
  byteSize: (x) => Buffer.byteLength(JSON.stringify(x), "utf8"),
  setTimeout, clearTimeout, Date, Math, Map, Set, Array, Object, Number, String, JSON,
  globalThis: null
};
ctx.globalThis = ctx;
vm.runInNewContext(src + "\nObject.assign(globalThis, { Learner });", ctx);

const L = ctx.Learner;
let fails = 0;
const check = (name, ok) => { console.log((ok ? "ok   " : "FAIL ") + name); if (!ok) fails++; };
const DAY = 86400000;
const T0 = 1735000000000;

// 1. Correct answers increase mastery; harder items count more than easier items
L.mechs.clear();
const sEasy = L.recordSignal("m-easy", { score: 1, level: "know", hints: 0, now: T0 });
const sHard = L.recordSignal("m-hard", { score: 1, level: "hard", hints: 0, now: T0 });
check("hard item increases mastery more than know item", sHard.mastery > sEasy.mastery && sEasy.mastery > 0.45);

// 2. Hints lower mastery credit on a correct answer
const sNoHint = L.recordSignal("m-nh", { score: 1, level: "apply", hints: 0, now: T0 });
const sWithHints = L.recordSignal("m-wh", { score: 1, level: "apply", hints: 2, now: T0 });
check("hints reduce mastery gain on correct answer", sNoHint.mastery > sWithHints.mastery);

// 3. Wrong answer lowers mastery and resets SM-2 reps & interval
L.recordSignal("m-nh", { score: 1, level: "apply", hints: 0, now: T0 + DAY });
L.recordSignal("m-nh", { score: 1, level: "apply", hints: 0, now: T0 + 4 * DAY });
const beforeFail = L.stateFor("m-nh").intervalDays;
const afterFail = L.recordSignal("m-nh", { score: 0, level: "apply", hints: 0, now: T0 + 10 * DAY });
check("SM-2 grows interval on consecutive successes (" + beforeFail + "d)", beforeFail >= 5);
check("failure drops mastery and resets reps to 0", afterFail.reps === 0 && afterFail.intervalDays <= 1);

// 4. Spaced repetition due date detection
const sDue = L.recordSignal("m-due", { score: 1, level: "understand", hints: 0, now: T0 });
check("not due right after practice", !L.isDue("m-due", T0 + 1000));
check("due after interval passes", L.isDue("m-due", sDue.dueAt + 1000));

// 5. Known / weak / due / frontier sets from KB `uses`
L.mechs.clear();
L.confirmedKnown.clear();
// Mark alg_square_diff as mastered (> 0.75) -> ineq_amgm_2 (which uses alg_square_diff) should appear in frontier!
const stSq = L.stateFor("m-sq", "Square of a difference");
stSq.kbId = "alg_square_diff";
stSq.mastery = 0.85; stSq.attempts = 4; stSq.dueAt = T0 + 5 * DAY;
const stWeak = L.recordSignal("m-weak", { score: 0, level: "apply", now: T0 - 2 * DAY, name: "Weak topic" });
const sets = L.sets({ bgText: "", now: T0, kbGraph });
check("mastered mechanic is in known set", sets.known.has("alg_square_diff"));
check("low-mastery practised mechanic is in weak set", sets.weak.some((x) => x.id === "m-weak"));
check("overdue mechanic is in due set", sets.due.some((x) => x.id === "m-weak"));
check("frontier contains theorem whose prerequisites are known (ineq_amgm_2)",
      sets.frontier.some((f) => f.id === "ineq_amgm_2"));
check("frontier excludes already-known alg_square_diff",
      !sets.frontier.some((f) => f.id === "alg_square_diff"));

// 6. Rule 5: completing a lesson without confirmation does NOT add to confirmedKnown; confirming DOES
L.markLessonCompleted("Bernoulli's inequality", "ineq_bernoulli", false, T0);
check("unconfirmed lesson completion does not enter confirmedKnown", !L.confirmedKnown.has("ineq_bernoulli"));
L.markLessonCompleted("Bernoulli's inequality", "ineq_bernoulli", true, T0);
check("confirmed lesson enters confirmedKnown", L.confirmedKnown.has("ineq_bernoulli"));

// 7. Old Hub records migrate cleanly without mutating Hub schema
L.mechs.clear();
const legacyMech = {
  id: "m-legacy-vieta",
  name: "Vieta's formulas (quadratic)",
  summary: "Sum & product",
  statement: "x1+x2=-b/a",
  chain: ["Quadratics", "Vieta"],
  uses: [{ pid: "old1", title: "Old problem", at: T0 - 5 * DAY }],
  quiz: { right: 1, wrong: 4 },
  practiced: 2,
  extra: [],
  firstSeen: T0 - 10 * DAY,
  lastSeen: T0 - 5 * DAY
};
const snapshot = JSON.stringify(legacyMech);
hubMechs.set(legacyMech.id, legacyMech);
const migrated = L.migrateFromHub(T0);
const lm = L.stateFor(legacyMech.id);
check("legacy Hub record migrated into Learner (" + migrated + ")", migrated === 1 && lm.mastery < 0.5 && L.isDue(legacyMech.id, T0));
check("legacy Hub record object is completely unchanged", JSON.stringify(legacyMech) === snapshot);

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
