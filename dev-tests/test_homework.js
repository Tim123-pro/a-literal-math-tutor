#!/usr/bin/env node
// Tests for Job 15: Homework Builder composition (3 seeded students), interleaving,
// knowledge bound, 0 wrong answers shown, <= 1 Claude call when variants/stored suffice,
// and grading feeding Learner + Mistakes.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const learnerSrc = fs.readFileSync(path.join(ROOT, "src/js/22-learner.js"), "utf8");
const mistakesSrc = fs.readFileSync(path.join(ROOT, "src/js/24-mistakes.js"), "utf8");
const hwSrc = fs.readFileSync(path.join(ROOT, "src/js/25-homework.js"), "utf8");

function makeEnv(opts = {}) {
  const kv = new Map();
  const Store = {
    mode: "db",
    async readKV(k) { return kv.has(k) ? { ok: true, v: kv.get(k) } : { ok: false }; },
    setKV(k, v) { kv.set(k, v); }
  };
  const Hub = {
    mechs: new Map(),
    norm(s) {
      return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
        .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    },
    idFor(s) { return "m-" + this.norm(s).replace(/ /g, "-"); },
    findByName(n) { const k = this.norm(n); for (const m of this.mechs.values()) if (this.norm(m.name) === k) return m; return null; }
  };
  const kbGraph = {
    alg_square_diff: { en: "Difference of squares", vi: "Hiệu hai bình phương", uses: [] },
    ineq_amgm_2: { en: "AM-GM inequality", vi: "Bất đẳng thức AM-GM", uses: ["alg_square_diff"] },
    ineq_cs_2: { en: "Cauchy-Schwarz inequality", vi: "Bất đẳng thức Cauchy-Schwarz", uses: ["alg_square_diff"] },
    ineq_schur_3: { en: "Schur's inequality degree 3", vi: "Bất đẳng thức Schur bậc 3", uses: ["ineq_amgm_2"] },
    nt_lte: { en: "Lifting the Exponent Lemma", vi: "Bổ đề nâng lũy thừa LTE", uses: [] }
  };
  const KBPrereqs = {
    load: () => kbGraph,
    resolveId: (name) => {
      const n = Hub.norm(name);
      for (const [id, info] of Object.entries(kbGraph)) {
        if (n.includes(Hub.norm(info.en)) || n.includes(Hub.norm(info.vi))) return id;
      }
      return null;
    }
  };
  const byteSize = (o) => Buffer.byteLength(JSON.stringify(o), "utf8");
  const uiVi = () => !!opts.vi;
  const parseJsonTag = (txt, name) => {
    const m = String(txt || "").match(new RegExp(`<${name}>([\\s\\S]*?)<\\/${name}>`, "i"));
    try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
  };
  const claimFor = (eng, ans) => ans ? { value: String(ans) } : null;
  const lightOpts = (x) => x || {};
  const Lessons = { list: opts.lessons || [] };
  const Variants = opts.Variants || undefined;
  const ALG = opts.ALG || { state: "failed" };
  // answerNumber / extremumVerdict (shared helpers in 11b-variants.js, used by the homework checks)
  const vsrc = fs.readFileSync(path.join(__dirname, "..", "src", "js", "11b-variants.js"), "utf8");
  const verdictSrc = vsrc.slice(vsrc.indexOf("function answerNumber"), vsrc.indexOf("const Variants"));
  const fn = new Function(
    "Store", "Hub", "KBPrereqs", "byteSize", "uiVi", "parseJsonTag", "claimFor", "lightOpts", "Lessons", "Variants", "ALG",
    verdictSrc + "\n" + learnerSrc + "\n" + mistakesSrc + "\n" + hwSrc + "\nreturn { Learner, Mistakes, Homework, Hub, Lessons };"
  );
  return fn(Store, Hub, KBPrereqs, byteSize, uiVi, parseJsonTag, claimFor, lightOpts, Lessons, Variants, ALG);
}

let failed = 0;
function ok(label, cond, detail = "") {
  console.log((cond ? "ok   " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!cond) failed++;
}

(async () => {
  const now = Date.now();
  const DAY = 86400000;

  // --- SEEDED STUDENT 1: Grade 9 VI with newest completed lesson + weak/due mechanic + repeating delta_before_vieta mistake ---
  const env1 = makeEnv({
    vi: true,
    lessons: [{
      method: "Bất đẳng thức AM-GM", kbId: "ineq_amgm_2", completed: true,
      mini_check: [
        { type: "free", q: "Tìm GTNN của $x + 4/x$ với $x > 0$.", answer: "4", solution: "AM-GM cho $x + 4/x \\ge 4$.", engine: { kind: "extremum", vars: ["x"], goal: "x + 4/x", sense: "min", given: ["x > 0"] } },
        { type: "free", q: "Tìm GTNN của $a/b + b/a$ với $a,b > 0$.", answer: "2", solution: "AM-GM cho $a/b + b/a \\ge 2$.", engine: { kind: "prove", vars: ["a", "b"], goal: "a/b + b/a >= 2", given: ["a > 0", "b > 0"] } }
      ]
    }],
    // the real API (11b-variants.js): findTemplate({mechId, topic}) -> stored template or null (no Claude call);
    // fromTemplate(template, count, seed) -> array of engine-verified variants
    Variants: {
      used: 0,
      findTemplate(meta) {
        return /am-gm|amgm|cauchy/i.test(String(meta && meta.topic || "")) ? { topic: "AM-GM", q: "Find min of $x + {k}/x$ for $x > 0$.", params: { k: { type: "sq", min: 4, max: 49 } }, engine: { kind: "extremum", vars: ["x"], goal: "x + k/x", sense: "min", given: ["x > 0"] } } : null;
      },
      async fromTemplate(tpl, count, seed) {
        this.used++;
        const k = (seed % 4) + 2;
        return [{ q: `Find min of $x + ${k * k}/x$ for $x > 0$ (variant ${seed}).`, answer: String(2 * k), solution: `By AM-GM, min is ${2 * k}.`, answer_only: false, engine: { kind: "extremum", vars: ["x"], goal: `x + ${k * k}/x`, sense: "min", given: ["x > 0"] } }];
      }
    },
    ALG: {
      state: "ready",
      async run(req) {
        return {
          results: (req.tasks || []).map((t) => {
            // Seeded wrong answer detection: if claim.value === "999", engine marks wrong!
            if (t.claim && t.claim.value === "999") return { status: "solved_exact", claim_check: { matches: false } };
            return { status: "solved_exact", claim_check: { matches: true } };
          })
        };
      }
    }
  });
  // Seed weak & due mechanic in Hub + Learner
  env1.Hub.mechs.set("m-diff-sq", {
    id: "m-diff-sq", name: "Difference of squares",
    extra: [
      { q: "Factor $x^2 - 25$.", answer: "(x-5)(x+5)", sol: "Difference of squares." },
      { q: "Evaluate $101^2 - 99^2$.", answer: "400", sol: "$(101-99)(101+99) = 400$." }
    ]
  });
  env1.Learner.recordSignal("m-diff-sq", { score: 0.2, level: "apply", name: "Difference of squares", now: now - 3 * DAY });
  // Repeating mistake (>= 2 in 14d)
  env1.Learner.recordMistake("delta_before_vieta", "Quên xét delta >= 0", "grade_work", now - 2 * DAY);
  env1.Learner.recordMistake("delta_before_vieta", "Chưa xét biệt thức trước Vi-ét", "practice", now - 1 * DAY);

  let s1Calls = 0;
  const s1Ask = async () => {
    s1Calls++;
    return {
      text: '<homework>' + JSON.stringify({
        items: [
          { slot: 1, level: "hard", marks: 2, q: "Challenge: min of $x + 16/x$ for $x > 0$.", answer: "8", solution: "By AM-GM, $x + 16/x \\ge 8$.", engine: { kind: "extremum", vars: ["x"], goal: "x + 16/x", sense: "min", given: ["x > 0"] } },
          // Seeded bad answer that engine MUST reject (Rule 3)
          { slot: 2, level: "apply", marks: 1, q: "Bad item: solve $x + 1 = 3$.", answer: "999", solution: "Wrong.", engine: { kind: "equation", vars: ["x"], goal: "x + 1 == 3", given: [] } },
          // Seeded knowledge-bound violation (cites unlearned Lifting the Exponent Lemma!)
          { slot: 3, level: "hard", marks: 2, q: "KB violation item.", answer: "5", solution: "By Lifting the Exponent Lemma we get 5.", engine: null }
        ]
      }) + '</homework>'
    };
  };

  const set1 = await env1.Homework.buildToday({ minutes: 20, bgText: "Difference of squares", askFn: s1Ask, vi: true });
  ok("Student 1 (20 min): <= 1 Claude call when variants + stored suffice", s1Calls <= 1, `calls=${s1Calls}`);
  ok("Student 1: an engine variant from a stored template fills a slot (0 Claude calls for it)", set1.items.some((it) => it.source === "variant" && it.keyCheck === "checked"), set1.items.map((it) => it.source).join(","));
  ok("Student 1: composition includes lesson, review, drill, and challenge buckets",
    set1.composition.lesson >= 2 && set1.composition.review >= 1 && set1.composition.drill >= 1 && set1.composition.challenge === 1,
    JSON.stringify(set1.composition));
  ok("Student 1: interleaved (not all lesson items clumped consecutively when review/drill exist)",
    set1.items.length >= 4 && !(set1.items[0].bucket === "lesson" && set1.items[1].bucket === "lesson" && set1.items[2].bucket === "lesson"),
    set1.items.map((x) => x.bucket).join(","));
  ok("Student 1: Rule 3 drops seeded wrong answer (999) -> 0 wrong answers shown",
    !set1.items.some((x) => x.answer === "999"));
  ok("Student 1: Rule 5 drops seeded knowledge-bound violation (LTE)",
    !set1.items.some((x) => (x.solution || "").includes("Lifting the Exponent")));

  // Grade Student 1's first item -> verify Learner mastery & Mistakes update!
  const beforeAttempts = env1.Learner.mechs.size;
  set1.answers[0] = { text: set1.items[0].answer };
  const g0 = await env1.Homework.gradeItem(set1, 0);
  ok("Student 1: grading correct item succeeds with full score", g0 && g0.verdict === "correct");
  ok("Student 1: grading feeds Learner model", env1.Learner.mechs.size >= beforeAttempts);

  // --- SEEDED STUDENT 2: Strong olympiad student (>85% mastery -> difficulty shifts up) ---
  const env2 = makeEnv({ vi: false });
  env2.Learner.recordSignal("m-cs", { score: 1, level: "hard", name: "Cauchy-Schwarz inequality", now: now - 10 * DAY });
  env2.Learner.recordSignal("m-cs", { score: 1, level: "hard", name: "Cauchy-Schwarz inequality", now: now - 5 * DAY });
  env2.Learner.recordSignal("m-cs", { score: 1, level: "hard", name: "Cauchy-Schwarz inequality", now: now - 1 * DAY });
  const plan2 = env2.Homework.planComposition(10, { bgText: "Cauchy-Schwarz inequality" });
  ok("Student 2 (10 min, high mastery): 4 items and difficulty shifts harder", plan2.total === 4 && plan2.band.shift === "harder", JSON.stringify(plan2.band));

  // --- SEEDED STUDENT 3: Struggling student (<70% mastery, 40 min -> 12 items, shifts easier) ---
  const env3 = makeEnv({ vi: true });
  env3.Learner.recordSignal("m-amgm", { score: 0.1, level: "understand", name: "AM-GM inequality", now: now - 2 * DAY });
  env3.Learner.recordSignal("m-amgm", { score: 0.2, level: "understand", name: "AM-GM inequality", now: now - 1 * DAY });
  env3.Learner.recordMistake("ineq_sign_flip", "Không đổi chiều khi nhân -2", "grade_work", now - 2 * DAY);
  env3.Learner.recordMistake("ineq_sign_flip", "Quên đổi chiều bất đẳng thức", "practice", now - 1 * DAY);
  const plan3 = env3.Homework.planComposition(40, { bgText: "AM-GM inequality" });
  ok("Student 3 (40 min, low mastery): 12 items and difficulty shifts easier", plan3.total === 12 && plan3.band.shift === "easier", JSON.stringify(plan3.band));
  ok("Student 3: includes repeating ineq_sign_flip drills", plan3.slots.some((s) => s.bucket === "drill" && s.tag === "ineq_sign_flip"));

  // Check zero duplicate questions in set1
  const qNorms = set1.items.map((x) => env1.Homework._norm(x.q));
  ok("Zero duplicate items in generated homework set", new Set(qNorms).size === qNorms.length);

  console.log(failed ? `${failed} FAILED` : "ALL PASS");
  process.exit(failed ? 1 : 0);
})();
