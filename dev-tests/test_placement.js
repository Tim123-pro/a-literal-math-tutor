// Placement test (T2): src/js/22b-placement.js, its bank and its place in the learner. Run from the repo root:
//   node dev-tests/test_placement.js
// Answers of the bank: python3 dev-tests/placement/verify_bank.py. Simulated students: node dev-tests/placement/simulate.js
const { app, map, bank, read } = require("./placement/load.js");
let fails = 0;
const check = (name, ok, more) => { console.log((ok ? "ok   " : "FAIL ") + name + (ok || more == null ? "" : ": " + JSON.stringify(more))); if (!ok) fails++; };
const none = (name, bad) => check(name, bad.length === 0, bad.slice(0, 8));
const byId = new Map(map.map((t) => [t.id, t]));
const T0 = 1735000000000, DAY = 86400000;

(async () => {
  // ---- the bank ----
  const X = app(), P = X.P;
  P.load();
  none("bank: known topic, unique id, kind, both languages", bank.filter((b, i) => !byId.has(b.t) || b.id.split(".")[0] !== b.t || bank.findIndex((c) => c.id === b.id) !== i || !["n", "s", "l"].includes(b.k) || !b.vi || !b.en || b.vi === b.en).map((b) => b.id));
  none("bank: 3 versions, all different, every number filled in", bank.filter((b) => b.v.length < 3 || new Set(b.v.map(String)).size !== b.v.length ||
    b.v.some((v, i) => /@/.test(P.textOf(b, i, true) + P.textOf(b, i, false)) || new Set([b.vi, b.en].flatMap((t) => (t.match(/@\d/g) || []))).size !== v.length - 1)).map((b) => b.id));
  none("bank: an ordered answer names its unknowns", bank.filter((b) => b.k === "l" && (!b.n || b.v.some((v) => v[v.length - 1].split(";").length !== b.n.length))).map((b) => b.id));

  // ---- reading answers ----
  const all = bank.flatMap((b) => b.v.map((v, i) => [b, i, v[v.length - 1]]));
  const tex = (a) => "$" + a.replace(/(\d+)\/(\d+)/g, "\\frac{$1}{$2}").replace(/√(\d+)/g, "\\sqrt{$1}") + "$";
  none("the stored answer, typed or in LaTeX, is right (" + all.length + ")", all.filter(([b, i, a]) => P.check(b, i, a).r !== "right" || P.check(b, i, tex(a)).r !== "right").map(([b, i]) => b.id + "#" + i));
  const num = (a) => P._num(P._tidy(a), true).x;
  none("a changed answer is never right", all.flatMap(([b, i, a]) => {
    const p = a.split(";").map((x) => x.trim()), first = num(p[0]);
    const wrong = [[first + 1].concat(p.slice(1)), [first * 2 + 3].concat(p.slice(1)), [String(Math.round(first * 1000 + 1) / 1000)].concat(p.slice(1))].map((w) => w.join("; "));
    if (first) wrong.push([p[0][0] === "-" ? p[0].slice(1) : "-" + p[0]].concat(p.slice(1)).join("; "));
    if (b.k === "s") wrong.push(p.concat([99]).join("; "), p.length > 1 ? p.slice(1).join("; ") : "vô nghiệm");
    if (b.k === "l") wrong.push(p.slice().reverse().join("; "));
    return wrong.filter((w) => P.check(b, i, w).r === "right" && !(b.k === "s" && new Set(w.split(";").map((x) => num(x.trim()))).size === p.length && w.split(";").every((x) => p.some((y) => num(y) === num(x.trim()))))).map((w) => b.id + "#" + i + ": " + w);
  }));
  const B = (id) => P.bank.get(id);
  const says = (id, v, list) => list.filter(([text, r]) => P.check(B(id), v, text).r !== r).map(([text, r]) => id + " " + text + " is not " + r + " but " + P.check(B(id), v, text).r);
  none("ways of writing one answer", [
    says("t_linear_eq", 2, [["7/2", "right"], ["3,5", "right"], ["3.5", "right"], ["x = 3,5", "right"], ["3 1/2", "right"], ["x=7/2=3,5", "right"], ["\\dfrac{7}{2}", "right"], ["(7)/(2)", "right"], ["−7/2", "wrong"], ["7/3", "wrong"], ["", "unread"], ["abc", "unread"], ["3;5", "unread"]]),
    says("t_right_trig", 1, [["5√3", "right"], ["5 căn 3", "right"], ["5*sqrt(3)", "right"], ["5\\sqrt{3} cm", "right"], ["√75", "right"], ["10√3/2", "right"], ["8,66", "exact"], ["8.7", "exact"], ["8,5", "wrong"], ["5√2", "wrong"], ["10*√3*√3", "unread"]]),
    says("t_quad_eq", 0, [["3; 1/2", "right"], ["1/2; 3", "right"], ["x1 = 3, x2 = 0,5", "right"], ["x = 3 hoặc x = 1/2", "right"], ["x=3 or x=1/2", "right"], ["{3; 0.5}", "right"], ["S = {3; 1/2}", "right"], ["3", "wrong"], ["3; 1/2; 0", "wrong"], ["vô nghiệm", "wrong"]]),
    says("t_eq_biquad", 0, [["±2", "right"], ["x = ±2", "right"], ["2,-2", "right"], ["2", "wrong"]]),
    says("t_alg_frac", 0, [["0,4", "right"], ["0 và 4", "right"], ["x ≠ 0; x ≠ 4", "unread"]]),
    says("t_lin_system", 0, [["(3; 1)", "right"], ["x = 3; y = 1", "right"], ["y=1, x=3", "right"], ["(3,1)", "right"], ["1; 3", "wrong"], ["x=1; y=3", "wrong"], ["3", "unread"]]),
    says("t_ratio_percent", 0, [["45%", "right"], ["45", "right"], ["0,45", "wrong"]]),
    says("t_prob8", 0, [["2/3", "right"], ["8/12", "right"], ["0,67", "exact"], ["0,7", "exact"], ["66,7%", "unread"]].slice(0, 4)),
    says("t_sample_space", 0, [["1/6", "right"], ["6/36", "right"]]),
    says("t_cyclic", 0, [["90°", "right"], ["90^\\circ", "right"], ["90 độ", "right"]]),
    says("t_arc_length", 0, [["3", "right"], ["k = 3", "right"]]),
    // The unfinished calculation is not an answer
    says("t_order_ops", 0, [["5+3*(7-3)^2", "unread"], ["5 + 48", "unread"], ["53", "right"]]),
    says("t_frac_mul", 0, [["9/10 : 3/5", "unread"], ["3/2", "right"], ["1,5", "right"], ["1 1/2", "right"], ["11/2", "wrong"]])
  ].flat());

  // ---- choosing questions ----
  const start = (o) => { X.L.placement = null; P.cur = null; P.results = []; return P.begin(Object.assign({ grade: 9, goal: "so", max: 15, seed: 5, bgText: "" }, o)); };
  const M = P._map(), at = (id) => P.belief.idx.get(id), prob = () => P.probs(P.belief);
  const below = (id) => [...M.below([id])];
  start();
  const p0 = prob();
  const chosen = P.bank.get(P.cur.next.q).t;
  check("first question: neither sure nor hopeless (" + chosen + " " + p0[at(chosen)].toFixed(2) + ")", p0[at(chosen)] > 0.25 && p0[at(chosen)] < 0.75);
  P.cur.next = { q: "t_vieta", v: 0 }; P.answer("right", "43");
  const p1 = prob();
  check("right: the topic and the topics under it go up", p1[at("t_vieta")] > p0[at("t_vieta")] + 0.2 && below("t_vieta").every((id) => p1[at(id)] > p0[at(id)] - 0.02) && p1[at("t_quad_eq")] > p0[at("t_quad_eq")] + 0.1);
  start();
  P.cur.next = { q: "t_factor", v: 0 }; P.answer("wrong", "1;12");
  const p2 = prob(), above = map.filter((t) => below(t.id).includes("t_factor") && p0[at(t.id)] > 0.1).map((t) => t.id);
  none("wrong: the topics above it go down (" + above.length + ")", above.filter((id) => p2[at(id)] >= p0[at(id)]));
  start();
  P.cur.next = { q: "t_factor", v: 0 }; P.answer("skip", "");
  check("'not learnt' is stronger evidence than a wrong answer", prob()[at("t_factor")] < p2[at("t_factor")]);

  const play = (knows, o) => { const c = start(o); while (c.next) { const t = P.bank.get(c.next.q).t; P.answer(knows(byId.get(t)) ? "right" : "wrong", "x"); } return c; };
  const upTo = (n) => (t) => M.level(t) <= n;
  const strong = play(upTo(9)), so = P.outcome();
  check("15 questions, no topic twice", strong.answers.length === 15 && new Set(strong.answers.map((a) => P.bank.get(a.q).t)).size === 15);
  const weakOne = play(upTo(7)), wo = P.outcome();
  check("different answers lead to different questions", strong.answers[0].q.split(".")[0] === weakOne.answers[0].q.split(".")[0] && strong.answers.map((a) => a.q).join() !== weakOne.answers.map((a) => a.q).join());
  check("a student who knows grade 9 gets more solid topics than one who stops at grade 7 (" + Object.keys(so.known).length + " / " + Object.keys(wo.known).length + ")", Object.keys(so.known).length > Object.keys(wo.known).length + 30);
  check("gaps below the grade are marked for review", Object.keys(wo.weak).length >= 5 && Object.keys(wo.weak).every((id) => M.level(byId.get(id)) <= 9));
  check("strength is limited to 0.1 – 0.9", Object.values(so.known).concat(Object.values(wo.weak)).every((p) => p >= 0.1 && p <= 0.9));
  none("a topic answered wrong or not learnt is never called solid", weakOne.answers.filter((a) => a.r !== "right" && wo.known[P.bank.get(a.q).t]).map((a) => a.q));
  const off = [];
  P.GOALS.forEach((goal) => P.GRADES.forEach((grade) => {
    const c = play((t) => M.level(t) < grade, { grade, goal, max: 10 }), inScope = new Set(P.scope(M, grade, goal).map((i) => map[i].id));
    if (c.answers.length !== 10 || c.answers.some((a) => !inScope.has(P.bank.get(a.q).t))) off.push(goal + " / " + grade + ": " + c.answers.length);
  }));
  check("grade 6 has 10 topics with questions: the long test says 10", start({ grade: 6, goal: "school", max: 15 }).max === 10);
  none("every grade and goal: 10 questions, all inside the goal", off);
  const a1 = play(upTo(8), { seed: 77 }).answers, a2 = play(upTo(8), { seed: 77 }).answers;
  check("same seed and answers: same test", JSON.stringify(a1) === JSON.stringify(a2));

  // ---- saving, resuming, retaking ----
  const kv = {};
  const Y = app(kv);
  await Y.L.init(); await Y.P.init();
  Y.P.begin({ grade: 9, goal: "so", max: 10, seed: 9, bgText: "" });
  ["right", "wrong", "right", "skip", "right", "right"].forEach((r) => Y.P.answer(r, "1"));
  await Y.P.save();
  const Z = app(kv);
  await Z.L.init(); await Z.P.init();
  const next = JSON.stringify(Y.P.cur.next);
  Z.P.load();
  check("resume: same answers, same next question", Z.P.cur && Z.P.cur.answers.length === 6 && JSON.stringify(Z.P.cur.next) === next);
  Y.P.answer("right", "1"); Z.P.answer("right", "1");
  check("resume: the test goes on the same way", JSON.stringify(Y.P.cur.next) === JSON.stringify(Z.P.cur.next) && JSON.stringify(Y.P.outcome().known) === JSON.stringify(Z.P.outcome().known));
  const early = Z.P.finish(T0); Z.flush();
  check("stopping early gives a result", early.asked.length === 7 && Z.P.cur === null && kv["placement-v1"].cur === null && kv["learner-v1"].placement.at === T0);
  Z.P.begin({ grade: 9, goal: "so", max: 10, seed: 9, bgText: "" });
  check("retake: a version not seen before", !early.asked.some((a) => a.q === Z.P.cur.next.q && a.v === Z.P.cur.next.v));
  Z.P.finish(T0 + DAY); Z.flush();
  check("a test stopped before any answer changes nothing", Z.P.results.length === 1 && kv["learner-v1"].placement.at === T0);
  for (const bad of [{ version: 1, cur: { grade: 99 }, results: "x" }, { version: 7 }, "junk", { version: 1, cur: { seed: 1, grade: 9, goal: "so", answers: [{ q: "gone", v: 0, r: "right" }], next: { q: "gone", v: 5 } }, results: [null, { at: 1 }] }]) {
    const W = app({ "placement-v1": bad });
    let ok = true;
    try { await W.P.init(); W.P.load(); if (W.P.cur) W.P.advance(); } catch (e) { ok = false; }
    check("damaged or foreign saved data does no harm", ok && W.P.results.length === 0);
  }

  // ---- the learner ----
  const mk = (id, name, kbId, mastery, x) => Object.assign({ id, name, kbId, mastery, attempts: 4, right: 3, wrong: 1, intervalDays: 8, ease: 2.4, reps: 3, dueAt: T0 + 3 * DAY, lastAt: T0 - DAY, completedLesson: false }, x);
  const saved = { version: 1, mechs: [mk("m-sq", "Square of a difference", "alg_square_diff", 0.85), mk("m-vi-et", "Định lý Vi-ét", null, 0.4)], mistakes: [{ tag: "sign", count: 3, lastAt: T0, recent: [T0], examples: [] }], confirmedKnown: ["geom_pythagoras"] };
  const L1 = app({ "learner-v1": saved });
  await L1.L.init();
  check("old saved data loads and exports unchanged", JSON.stringify(L1.L.exportData()) === JSON.stringify(saved));
  const before = L1.L.sets({ bgText: "Đồng dư", now: T0 });
  L1.L.setPlacement({ at: T0, grade: 9, goal: "so", asked: 15, known: { t_quad_eq: 0.9, t_vieta: 0.9, t_inscribed: 0.85 }, weak: { t_congruence: 0.2, t_thales: 0.2 } });
  const after = L1.L.sets({ bgText: "Đồng dư", now: T0 });
  const ex = L1.L.exportData();
  check("the result deletes nothing", JSON.stringify([ex.mechs, ex.mistakes, ex.confirmedKnown]) === JSON.stringify([saved.mechs, saved.mistakes, saved.confirmedKnown]));
  none("everything known before is still known", [...before.known].filter((k) => !after.known.has(k)));
  check("weak and due mechanics are the same", JSON.stringify([before.weak, before.due]) === JSON.stringify([after.weak, after.due]));
  check("solid topics become known, with the topics under them implied", after.topics.known.has("t_quad_eq") && after.topics.placed.has("t_quad_eq") && !after.topics.named.has("t_quad_eq") && after.topics.implied.has("t_linear_eq"));
  check("the student's work and words are stronger than the test", after.topics.weak.has("t_vieta") && !after.topics.known.has("t_vieta") && after.topics.known.has("t_congruence") && after.topics.weak.has("t_thales"));
  check("'chưa học …' is stronger than the test", !L1.L.sets({ bgText: "chưa học góc nội tiếp" }).topics.known.has("t_inscribed"));
  check("the frontier moves up from the result", after.frontier.some((f) => f.topic === "t_tangent_chord" || (f.uses || []).some((u) => after.topics.placed.has(u))));
  check("noPlacement: as before the test", JSON.stringify([...L1.L.sets({ bgText: "Đồng dư", now: T0, noPlacement: true }).known]) === JSON.stringify([...before.known]));
  // Later work changes it, a little work only a little
  const work = (topic, name, p, scores) => {
    const W = app(); W.L.setPlacement({ at: T0, known: p > 0.5 ? { [topic]: p } : {}, weak: p > 0.5 ? {} : { [topic]: p } });
    return scores.map((s, i) => { W.L.recordSignal("m-1", { score: s, level: "apply", name, now: T0 + (i + 1) * DAY }); const t = W.L.sets({ bgText: "" }).topics; return t.known.has(topic) ? "known" : t.weak.has(topic) ? "weak" : "open"; });
  };
  const up = work("t_tangent", "Tiếp tuyến của đường tròn", 0.15, [1, 1, 1, 1, 1, 1, 1]);
  check("review topic: one right answer is not enough, steady right answers make it known (" + up.join(" ") + ")", up[0] === "weak" && up[up.length - 1] === "known");
  const down = work("t_tangent", "Tiếp tuyến của đường tròn", 0.9, [1, 0, 0, 0]);
  check("solid topic: still solid after a right answer, not after wrong ones (" + down.join(" ") + ")", down[0] === "known" && down[3] === "weak");

  // A whole test with the student's own words as a start
  const Q = app(); Q.P.begin({ grade: 9, goal: "so", max: 10, seed: 3, bgText: "Lớp 9, đã học Vi-ét" });
  const R = app(); R.P.begin({ grade: 9, goal: "so", max: 10, seed: 3, bgText: "Lớp 9" });
  check("what the student already said counts a little", Q.P.cur.ev.known.includes("t_vieta") && Q.P.probs(Q.P.belief)[at("t_vieta")] > R.P.probs(R.P.belief)[at("t_vieta")]);

  // Nothing in the test calls Claude
  check("0 Claude calls: the file never uses sample()", !/\bsample\s*\(|Platform\./.test(read("src/js/22b-placement.js")));
  console.log(fails ? fails + " FAILED" : "ALL PASS");
  process.exit(fails ? 1 : 0);
})();
