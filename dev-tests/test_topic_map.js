// Topic map (T1): src/data/topic-map.json and its use in src/js/22-learner.js. Run from the repo root:
//   node dev-tests/test_topic_map.js
const fs = require("node:fs");
const vm = require("node:vm");
const read = (p) => fs.readFileSync(p, "utf8");

const map = JSON.parse(read("src/data/topic-map.json"));
const kb = JSON.parse(read("src/data/kb-prereqs.json"));
const evalTopics = JSON.parse(read("dev-tests/topic-map/eval-topics.json"));
let fails = 0;
const check = (name, ok, more) => { console.log((ok ? "ok   " : "FAIL ") + name + (ok || more == null ? "" : ": " + JSON.stringify(more))); if (!ok) fails++; };
const none = (name, bad) => check(name, bad.length === 0, bad.slice(0, 8));

// ---- the data file ----
const LEVEL = { 6: 6, 7: 7, 8: 8, 9: 9, chuyen: 10, thpt: 11, olympiad: 12 };
const STRANDS = ["number", "algebra", "function", "inequality", "nt", "comb", "geometry", "solid", "stats"];
const W = ["low", "medium", "high"];
const byId = new Map(map.map((t) => [t.id, t]));
check("200 to 300 topics (" + map.length + ")", map.length >= 200 && map.length <= 300);
none("no missing or badly formed id", map.filter((t) => !/^t_[a-z0-9_]+$/.test(t.id || "")));
none("no duplicate id", map.map((t) => t.id).filter((id, i, a) => a.indexOf(id) !== i));
none("no topic id is also a KB id", map.filter((t) => kb[t.id]).map((t) => t.id));
none("grade and strand are known values", map.filter((t) => !LEVEL[t.grade] || !STRANDS.includes(t.strand)).map((t) => t.id));
none("exam weights filled; exam = the higher of the two", map.filter((t) => !W.includes(t.examSo) || !W.includes(t.examPtnk) ||
  W.indexOf(t.exam) !== Math.max(W.indexOf(t.examSo), W.indexOf(t.examPtnk))).map((t) => t.id));
const text = (s) => typeof s === "string" && s.trim() === s && s.length >= 3;
none("both languages filled", map.filter((t) => !text(t.vi) || !text(t.en)).map((t) => t.id));
none("1 to 3 mistakes, in both languages", map.filter((t) => !Array.isArray(t.mistakes) || t.mistakes.length < 1 || t.mistakes.length > 3 ||
  !t.mistakes.every((m) => text(m.vi) && text(m.en))).map((t) => t.id));
none("every prerequisite exists", map.flatMap((t) => t.uses.filter((u) => !byId.has(u)).map((u) => t.id + " -> " + u)));
none("every prerequisite is of an equal or lower level", map.flatMap((t) => t.uses.filter((u) => byId.has(u) && LEVEL[byId.get(u).grade] > LEVEL[t.grade]).map((u) => t.id + " -> " + u)));
const state = {};
const cycles = [];
const visit = (id) => {
  if (state[id] === 2 || !byId.has(id)) return;
  if (state[id] === 1) { cycles.push(id); return; }
  state[id] = 1; byId.get(id).uses.forEach(visit); state[id] = 2;
};
map.forEach((t) => visit(t.id));
none("no cycles", cycles);
const under = (id, seen = new Set()) => { (byId.get(id) ? byId.get(id).uses : []).forEach((u) => { if (!seen.has(u)) { seen.add(u); under(u, seen); } }); return seen; };
if (!cycles.length) none("direct prerequisites only", map.flatMap((t) => t.uses.filter((u) => t.uses.some((v) => v !== u && under(v).has(u))).map((u) => t.id + " -> " + u)));
const links = map.flatMap((t) => t.kb);
none("every KB link exists", links.filter((k) => !kb[k]));
none("every KB theorem belongs to exactly one topic", Object.keys(kb).filter((k) => links.filter((x) => x === k).length !== 1));

// ---- the eval problems ----
["solver-eval", "geometry-eval"].forEach((set) => {
  const probs = JSON.parse(read("dev-tests/" + set + "/problems.json"));
  none(set + ": every problem maps to a topic (" + probs.length + ")", probs.filter((p) => !(evalTopics[set][p.id] || []).length || !evalTopics[set][p.id].every((t) => byId.has(t))).map((p) => p.id));
  none(set + ": no mapping without a problem", Object.keys(evalTopics[set]).filter((id) => !probs.some((p) => p.id === id)));
});

// ---- the learner ----
const hubSrc = read("src/js/19-storage-and-hub.js");
const cut = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error("not found: " + a); return src.slice(i, j); };
const kbSrc = cut(hubSrc, "  const KBPrereqs = {", "  function trackLevelKey");
function app(withMap, saved) {
  const kv = { "learner-v1": saved };
  const mechs = new Map();
  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .replace(/\$[^$]*\$/g, " ").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const findByName = (n) => [...mechs.values()].find((m) => norm(m.name) === norm(n)) || null;
  const ctx = {
    Store: { mode: "local", readKV: async (k) => ({ ok: true, v: kv[k] }), setKV: async (k, v) => { kv[k] = v; } },
    Hub: { mechs, norm, findByName, idFor: (n) => "m-" + norm(n).replace(/ /g, "-") },
    q: (sel) => sel === "#kb-prereqs" ? { textContent: JSON.stringify(kb) } : sel === "#topic-map" && withMap ? { textContent: JSON.stringify(map) } : null,
    byteSize: (x) => JSON.stringify(x).length, setTimeout: () => 0, clearTimeout() {}
  };
  vm.runInNewContext(kbSrc + read("src/js/22-learner.js") + "\nthis.L = Learner; this.TM = TopicMap; this.KB = KBPrereqs;", ctx);
  return ctx;
}
const T0 = 1735000000000, DAY = 86400000;
const fr = (s) => s.frontier.map((f) => f.topic || f.id);

(async () => {
  // Data saved by 2.21.0 (written by the learner before the map)
  const mk = (id, name, kbId, mastery, x) => Object.assign({ id, name, kbId, mastery, attempts: 4, right: 3, wrong: 1, intervalDays: 8, ease: 2.4, reps: 3, dueAt: T0 + 3 * DAY, lastAt: T0 - DAY, completedLesson: false }, x);
  const saved = {
    version: 1,
    mechs: [mk("m-sq", "Square of a difference", "alg_square_diff", 0.85), mk("m-vi-et", "Định lý Vi-ét", null, 0.4, { dueAt: T0 - DAY }),
      mk("m-bern", "Bernoulli's inequality", "ineq_bernoulli", 0.55, { completedLesson: true }), mk("m-x", "A trick of its own", null, 0.9)],
    mistakes: [{ tag: "sign", count: 3, lastAt: T0, recent: [T0], examples: [{ text: "a", source: "", at: T0 }] }],
    confirmedKnown: ["bernoulli s inequality", "ineq_bernoulli", "geom_pythagoras"]
  };
  const copy = JSON.stringify(saved);
  const neu = app(true, saved), old = app(false, saved);
  await neu.L.init(); await old.L.init();
  const a = neu.L.sets({ bgText: "", now: T0 }), b = old.L.sets({ bgText: "", now: T0 });
  check("old saved data loads and exports unchanged", JSON.stringify(neu.L.exportData()) === copy && JSON.stringify(saved) === copy);
  none("everything known before is still known", [...b.known].filter((k) => !a.known.has(k)));
  check("weak and due lists are the same as before", JSON.stringify([a.weak, a.due]) === JSON.stringify([b.weak, b.due]));
  check("a weak topic does not count as known", a.topics.weak.has("t_vieta") && !a.topics.known.has("t_vieta") && !a.topics.implied.has("t_vieta"));
  none("every KB id still resolves to itself", Object.keys(kb).filter((k) => neu.KB.resolveId(k) !== k));

  // Without the map (or with a broken one) the learner works as before
  check("no map: the old frontier", b.topics === null && fr(b).includes("ineq_amgm_2"));

  const sets = (bgText) => { const x = app(true); return x.L.sets({ bgText, now: T0 }); };
  check("nothing known: empty frontier", sets("").frontier.length === 0);
  const s9 = sets("Phương trình bậc hai, hệ phương trình bậc nhất hai ẩn, tứ giác nội tiếp");
  check("a known topic implies the topics under it", s9.topics.implied.has("t_linear_eq") && s9.topics.implied.has("t_inscribed"));
  check("quadratics known: Vieta is offered", s9.frontier.some((f) => f.topic === "t_vieta"));
  none("frontier: nothing known, all direct prerequisites known", ["Phương trình bậc hai", "Vi-ét, Pythagore", "AM-GM, đồng dư", "similar triangles, linear functions", "Hằng đẳng thức đáng nhớ"]
    .flatMap((bg) => { const s = sets(bg); const has = (id) => s.topics.known.has(id) || s.topics.implied.has(id);
      return s.frontier.filter((f) => f.topic && (has(f.topic) || !byId.get(f.topic).uses.every(has))).map((f) => bg + ": " + f.topic); }));
  check("frontier: no duplicate ids", new Set(s9.frontier.map((f) => f.id)).size === s9.frontier.length);
  check("frontier entries have both names", s9.frontier.every((f) => f.vi && f.en && Array.isArray(f.uses) && Array.isArray(f.tags)));
  check("Vi-ét, Viète and Vieta are one topic", ["Vi-ét", "định lí Viète", "Vieta's formulas"].every((x) => sets(x).topics.known.has("t_vieta")));
  const neg = sets("Đã học phương trình bậc hai, chưa học Vi-ét, AM-GM. Biết đồng dư");
  check("'chưa học …' is not read as known", neg.topics.known.has("t_quad_eq") && neg.topics.known.has("t_congruence") && !neg.topics.known.has("t_vieta") && !neg.topics.known.has("t_amgm2"));
  check("'chủ yếu' is not read as weak", sets("Chủ yếu học Vi-ét").topics.known.has("t_vieta"));

  // A lesson on a topic that is not a single KB theorem
  const les = app(true);
  les.L.markLessonCompleted("Góc nội tiếp", "t_inscribed", true, T0);
  const ls = les.L.sets({ bgText: "", now: T0 });
  check("a finished topic lesson makes the topic known", ls.known.has("t_inscribed") && ls.topics.known.has("t_inscribed"));

  // Names shown in the frontier must not open another theorem's saved lesson (fuzzy KB names)
  none("frontier names never resolve to a theorem of another topic", map.filter((t) => t.kb.length !== 1).flatMap((t) => [t.vi, t.en].filter((nm) => {
    const id = neu.KB.resolveId(nm); return id && !t.kb.includes(id); }).map((nm) => t.id + ": " + nm + " = " + neu.KB.resolveId(nm))));
  none("every topic name resolves to its own topic", map.flatMap((t) => [t.vi, t.en].filter((nm) => neu.TM.resolve(neu.L._norm(nm)) !== t.id).map((nm) => t.id + ": " + nm)));

  console.log(fails ? fails + " FAILED" : "ALL PASS");
  process.exit(fails ? 1 : 0);
})();
