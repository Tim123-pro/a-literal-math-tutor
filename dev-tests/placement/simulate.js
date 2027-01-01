// How well does the placement test find what a student knows? Simulated students, not real ones.
//   node dev-tests/placement/simulate.js [students per profile = 20] [seed = 1]
// The students are made here by hand-written profiles and rules that differ from the test's own model (22b-placement.js):
// topics up to a point in each strand, gaps, and topics known at random against the map's prerequisites. They answer with
// careless slips and lucky guesses at rates the test doesn't know.
const { app, map } = require("./load.js");
const per = Number(process.argv[2] || 20), seed0 = Number(process.argv[3] || 1);
const A = app(), P = A.P;
P.load();
const TM = P._map();
const LV = (t) => TM.level(t);
const count = {}, seen = {}, pos = {};
map.forEach((t) => { const k = t.grade + t.strand; count[k] = (count[k] || 0) + 1; });
map.forEach((t) => { const k = t.grade + t.strand; seen[k] = (seen[k] || 0) + 1; pos[t.id] = (seen[k] - 0.5) / count[k]; });
const ALG = ["number", "algebra", "function"], GEO = ["geometry", "solid"], NT = ["nt", "comb"];
// upTo: how far the student got (9.4 = 40 % of grade 9), by strand; miss: share of learnt topics forgotten; extra: share of later topics known
const upTo = (f, miss, extra) => (t, rnd) => LV(t) + pos[t.id] < f(t) ? rnd() > (miss || 0) : rnd() < (extra || 0);
const is = (t, L) => L.includes(t.strand);
const PROFILES = [
  ["average, middle of grade 9", 9, "so", upTo((t) => is(t, GEO) ? 9.35 : 9.55, 0.06, 0.02)],
  ["finished grade 9", 9, "so", upTo(() => 10, 0.06, 0.05)],
  ["good algebra, weak geometry", 9, "so", upTo((t) => is(t, GEO) ? 8.2 : is(t, ALG) ? 10.4 : 9.3, 0.05, 0.02)],
  ["good geometry, weak algebra", 9, "so", upTo((t) => is(t, GEO) ? 10 : is(t, ALG) ? 8.4 : 9, 0.05, 0.02)],
  ["low base in grade 9", 9, "so", (t, rnd) => rnd() < [0, 0.92, 0.65, 0.3, 0.08, 0][Math.min(5, LV(t) - 5)]],
  ["known at random, ignoring prerequisites", 9, "ptnk", (t, rnd) => rnd() < [0, 0.95, 0.85, 0.65, 0.4, 0.1][Math.min(5, LV(t) - 5)]],
  ["grade 9, gap: fractions and rational equations", 9, "so", (t, rnd) => /frac|rational/.test(t.id) ? false : upTo(() => 9.6, 0.05, 0.02)(t, rnd)],
  ["PTNK candidate", 9, "ptnk", upTo((t) => is(t, NT) ? 10.35 : 10.65, 0.07, 0.05)],
  ["PTNK candidate, no number theory", 9, "ptnk", upTo((t) => is(t, NT) ? 7 : 10.75, 0.05, 0.03)],
  ["grade 8, good at number theory", 8, "ptnk", upTo((t) => is(t, NT) ? 10.6 : 8.6, 0.05, 0.03)],
  ["olympiad student", 10, "olympiad", upTo(() => 12.3, 0.08, 0.05)],
  ["middle of grade 8", 8, "school", upTo(() => 8.5, 0.07, 0.03)],
  ["grade 7, behind", 7, "school", upTo((t) => is(t, GEO) ? 6.6 : 7.1, 0.1, 0.03)],
  ["grade 6", 6, "school", upTo(() => 6.5, 0.08, 0.03)]
];
function run(prof, n, how, max) {
  const [, grade, goal, knows] = prof;
  const rnd = P._rng(seed0 * 100003 + n * 977 + PROFILES.indexOf(prof) * 31);
  const K = new Set(map.filter((t) => knows(t, rnd)).map((t) => t.id));
  const slip = 0.03 + 0.17 * rnd(), guess = 0.02 + 0.13 * rnd(), says = 0.3 + 0.5 * rnd();
  P.cur = null; P.belief = null; P.results = [];
  const t0 = performance.now();
  P.begin({ grade, goal, max: Math.max(1, max), seed: Math.floor(rnd() * 1e9), bgText: "" });
  let slow = performance.now() - t0;
  const c = P.cur, scope = P.scope(TM, grade, goal).map((i) => map[i]);
  const topics = [...new Set([...P.bank.values()].map((b) => b.t))].filter((id) => scope.some((t) => t.id === id));
  while (c.next && c.answers.length < max) {
    if (how === "random") {
      const left = topics.filter((id) => !c.answers.some((a) => P.bank.get(a.q).t === id));
      const id = left[Math.floor(rnd() * left.length)];
      c.next = { q: id, v: 0 };
    }
    const id = P.bank.get(c.next.q).t;
    const r = K.has(id) ? (rnd() < slip ? "wrong" : "right") : rnd() < says ? "skip" : rnd() < guess ? "right" : "wrong";
    const t1 = performance.now();
    P.answer(r, "");
    slow = Math.max(slow, performance.now() - t1);
  }
  const o = P.outcome(), pOf = (t) => o.P[P.belief.idx.get(t.id)];
  let ess = 0; P.belief.w.forEach((w) => { ess += w * w; });
  const m = { known: 0, unknown: 0, solid: 0, solidOk: 0, not: 0, notOk: 0, half: 0, n: scope.length, rev: 0, revOk: 0, ess: 1 / ess, slow, asked: c.answers.length };
  scope.forEach((t) => {
    const k = K.has(t.id), p = pOf(t);
    if (k) m.known++; else m.unknown++;
    if (o.known[t.id]) { m.solid++; if (k) m.solidOk++; }
    if (p <= P.SHAKY) { m.not++; if (!k) m.notOk++; }
    if ((p >= 0.5) === k) m.half++;
    if (o.weak[t.id]) { m.rev++; if (!k) m.revOk++; }
  });
  return m;
}
const add = (a, b) => { Object.keys(b).forEach((k) => { a[k] = k === "slow" ? Math.max(a[k] || 0, b[k]) : (a[k] || 0) + b[k]; }); return a; };
const pc = (a, b) => b ? (100 * a / b).toFixed(1).padStart(5) + "%" : "    –";
const MODES = [["no test (grade and goal only)", "best", 0], ["random questions, 10", "random", 10], ["random questions, 15", "random", 15], ["placement test, 10", "best", 10], ["placement test, 15", "best", 15]];
console.log(per + " students for each of " + PROFILES.length + " profiles, seed " + seed0);
console.log("known found = known topics called solid; solid right = topics called solid that are known;");
console.log("unknown found = unknown topics given p <= " + P.SHAKY + "; right side = topics on the correct side of 50%\n");
console.log("".padEnd(32) + "known found | solid right | unknown found | not-known right | right side | review right | least eff. states | slowest step");
const byProfile = {};
const out = {};
MODES.forEach(([name, how, max]) => {
  const all = {}; let least = 1e9;
  PROFILES.forEach((prof) => {
    const one = {};
    for (let n = 0; n < per; n++) { const m = run(prof, n, how, max); least = Math.min(least, m.ess); add(one, m); }
    add(all, one);
    (byProfile[prof[0]] = byProfile[prof[0]] || []).push(pc(one.half, one.n));
  });
  out[name] = all;
  console.log(name.padEnd(32) + [pc(all.solidOk, all.known).padStart(11), pc(all.solidOk, all.solid).padStart(11), pc(all.notOk, all.unknown).padStart(13), pc(all.notOk, all.not).padStart(15), pc(all.half, all.n).padStart(10), pc(all.revOk, all.rev).padStart(12), String(Math.round(least)).padStart(17), (all.slow.toFixed(0) + " ms").padStart(12)].join(" | "));
});
console.log("\nTopics on the right side of 50%, by profile: " + MODES.map((m) => m[0]).join(" / "));
Object.entries(byProfile).forEach(([k, v]) => console.log("  " + k.padEnd(50) + v.join(" ")));
