// Partial review credit (T3) on simulated students: the real learner code, a simple forgetting model for the student.
//   node dev-tests/review-credit/simulate.js [students] [days]
// Two ways of working, see the headings of the output. New topics come in the order of the map.
// The student remembers a topic with chance 2^(-days/h); a right answer makes h longer, more so when it was nearly forgotten.
// "real transfer": how much of a true review the topics underneath really get from work on the topic above. The app
// assumes 0.5 for direct prerequisites and 0.25 one level lower; nobody has measured it, so 0 (the worst case) is shown too.
const { app, read } = require("../fix-loop-load.js");
const map = JSON.parse(read("src/data/topic-map.json")), byId = new Map(map.map((t) => [t.id, t]));
const level = (t) => (typeof t.grade === "number" ? t.grade : 10);
const ORDER = []; { const seen = new Set(), go = (t) => { if (seen.has(t.id)) return; seen.add(t.id); t.uses.forEach((u) => go(byId.get(u))); ORDER.push(t); }; map.filter((t) => level(t) >= 8 && level(t) <= 9).forEach(go); }
const N = +process.argv[2] || 30, DAYS = +process.argv[3] || 120, DAY = 86400000, T0 = 1767225600000;
const rng = (a) => () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function run(seed, credit, transfer, all) {
  const { L } = app(); L.saveSoon = () => {}; if (!credit) L.REVIEW_CREDIT = [];
  const R = rng(seed), mem = new Map(); let reviews = 0, recall = 0, rn = 0, pos = 0, got = 0;
  const p = (m, d) => Math.pow(2, -(d - m.at) / m.h);
  const good = (m, d, w) => { const q = p(m, d); m.h *= 1 + 2.2 * w * (1 - q) * 2; m.at += w * (d - m.at); };
  const ask = (t, d) => {
    const m = mem.get(t.id), ok = R() < (m ? 0.1 + 0.88 * p(m, d) : 0.5);
    L.recordSignal("m-" + t.id, { score: ok ? 1 : 0, level: "apply", name: t.vi, now: T0 + d * DAY });
    if (!m) { mem.set(t.id, { h: ok ? 3 : 1.5, at: d }); return ok; }
    if (ok) good(m, d, 1); else { m.h = Math.max(1, m.h * 0.6); m.at = d; }
    if (ok && transfer) { let lv = [t.id]; [0.5, 0.25].forEach((f) => { lv = [...new Set(lv.flatMap((id) => byId.get(id).uses))]; lv.forEach((id) => { const x = mem.get(id); if (x) good(x, d, f * transfer); }); }); }
    return ok;
  };
  for (let d = 0; d < DAYS; d++) {
    const due = [...L.mechs.values()].filter((s) => s.dueAt <= T0 + d * DAY + DAY / 2).sort((a, b) => a.dueAt - b.dueAt).slice(0, all ? 999 : 6);
    due.forEach((s) => { reviews++; ask(byId.get(s.id.slice(2)), d); });
    for (let k = all ? 5 : due.length; k < 8 && pos < ORDER.length; k++) { got = ask(ORDER[pos], d) ? got + 1 : 0; if (got >= 2) { pos++; got = 0; } }
    if (d >= 30) mem.forEach((m) => { recall += p(m, d + 0.5); rn++; });
  }
  return { reviews: reviews / DAYS, recall: recall / rn, topics: pos };
}
console.log(N + " students, " + DAYS + " days, " + ORDER.length + " topics");
for (const all of [false, true]) {
  console.log((all ? "\nEvery due review is done, plus 3 questions on new topics a day" : "\n8 questions a day: at most 6 due reviews, the rest on new topics") + "\nreal transfer | credit | review questions a day | topics learnt | remembered (day 30 on)");
  for (const tr of [1, 0.5, 0]) for (const c of [false, true]) {
    const r = []; for (let i = 0; i < N; i++) r.push(run(1000 + i, c, tr, all));
    const m = (k) => r.reduce((a, x) => a + x[k], 0) / N;
    console.log([(tr * 100 + "%").padStart(13), (c ? "on" : "off").padStart(6), m("reviews").toFixed(2).padStart(22), m("topics").toFixed(1).padStart(13), (100 * m("recall")).toFixed(1).padStart(21) + "%"].join(" | "));
  }
}
