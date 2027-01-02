// Mistake loop and partial review credit (T3), without the page. Run from the repo root:
//   node dev-tests/test_fix_loop.js
const { app, read } = require("./fix-loop-load.js");
let fails = 0;
const check = (name, ok, more) => { console.log((ok ? "ok   " : "FAIL ") + name + (ok || more == null ? "" : ": " + JSON.stringify(more))); if (!ok) fails++; };
const DAY = 86400000, T0 = 1767225600000;
const map = JSON.parse(read("src/data/topic-map.json")), bank = JSON.parse(read("src/data/placement-bank.json"));
const byId = new Map(map.map((t) => [t.id, t]));

(async () => {
  // ---- partial review credit ----
  {
    const { L, TM } = app();
    const put = (topic, o) => { const s = L.stateFor("m-" + topic, byId.get(topic).vi); return Object.assign(s, { mastery: 0.8, attempts: 4, reps: 2, intervalDays: 10, lastAt: T0 - 10 * DAY, dueAt: T0 }, o); };
    const top = map.find((t) => t.uses.length && t.uses.some((u) => byId.get(u).uses.length) && t.kb.length === 0);
    const d1 = top.uses.find((u) => byId.get(u).uses.length), d2 = byId.get(d1).uses.find((u) => !top.uses.includes(u));
    const far = map.find((t) => !TM.below.call(L._map(), [top.id]).has(t.id) && t.id !== top.id).id;
    const a = put(d1), b = put(d2), c = put(far), before = JSON.stringify([a.mastery, a.intervalDays, a.reps, a.attempts]);
    L.recordSignal("m-top", { score: 1, level: "apply", name: top.vi, now: T0 });
    check("direct prerequisite: next review half an interval later", a.dueAt === T0 + 5 * DAY, [top.id, d1, (a.dueAt - T0) / DAY]);
    check("one level lower: a quarter of an interval", b.dueAt === T0 + 2.5 * DAY, [d2, (b.dueAt - T0) / DAY]);
    check("a topic not under it: unchanged", c.dueAt === T0);
    check("mastery, interval, reps and attempts unchanged", before === JSON.stringify([a.mastery, a.intervalDays, a.reps, a.attempts]));
    L.recordSignal("m-top", { score: 1, level: "apply", name: top.vi, now: T0 }); L.recordSignal("m-top", { score: 1, level: "apply", name: top.vi, now: T0 });
    check("repeating it the same day adds nothing", a.dueAt === T0 + 5 * DAY);
    for (let i = 1; i < 60; i++) L.recordSignal("m-top", { score: 1, level: "apply", name: top.vi, now: T0 + i * DAY });
    check("never later than two intervals after the last direct answer", a.dueAt === T0 + 10 * DAY, (a.dueAt - T0) / DAY);
    const same = (o, sig) => { const x = put(d1, o); L.recordSignal("m-top", Object.assign({ score: 1, level: "apply", name: top.vi, now: T0 }, sig)); return x.dueAt === T0; };
    check("no credit: wrong answer, many hints, multiple choice", same({}, { score: 0 }) && same({}, { hints: 3 }) && same({}, { level: "know" }) && same({}, { level: "quiz" }));
    check("no credit for a weak topic or one last answered wrong", same({ mastery: 0.55 }) && same({ reps: 0 }));
    const e = put(d1, { dueAt: T0 + 9 * DAY, lastAt: T0 - DAY });
    L.recordSignal("m-top", { score: 1, level: "apply", name: top.vi, now: T0 });
    check("a review already later than that is not moved", e.dueAt === T0 + 9 * DAY);
  }

  // ---- questions ----
  {
    const { P, F, L } = app();
    const per = [...new Set(bank.map((b) => b.t))].map((t) => F.versions(t).length);
    check("every topic with questions has at least 6 versions (" + Math.min(...per) + " to " + Math.max(...per) + ", " + per.length + " topics)", Math.min(...per) >= 6);
    P.load();
    const bad = [];
    bank.forEach((b) => b.v.concat(b.x).forEach((v, i) => {
      for (const vi of [true, false]) { const t = P.textOf(b, i, vi); if (/@\d|\bundefined\b(?!\?)/.test(t)) bad.push([b.id, i, t]); }
      if (P.check(b, i, v[v.length - 1]).r !== "right") bad.push([b.id, i, v]);
      if (b.k !== "l" && P.check(b, i, "98765").r !== "wrong") bad.push([b.id, i, "98765"]);
    }));
    check("every version reads well and accepts its own answer only", !bad.length, bad.slice(0, 5));
    const odd = bank.flatMap((b) => b.x.map((v, i) => P.textOf(b, b.v.length + i, true))).filter((t) => /(^|[^\d}])1[xa](?![a-z])|\+ -|- -|\+ 0x/.test(t));
    check("no '1x' or '+ -' in the new versions", !odd.length, odd.slice(0, 5));
    const lost = [...new Set(bank.map((b) => b.t))].filter((t) => L._topicOf({ name: byId.get(t).vi }, L._map(), {}).id !== t);
    check("a method named after a topic leads back to that topic", !lost.length, lost);
  }

  // ---- which skill a mistake belongs to ----
  {
    const { F } = app();
    const C = [
      [{ topic: "Hệ thức Vi-ét" }, ["t_vieta"]],
      [{ topic: "t_lin_system" }, ["t_lin_system"]],
      [{ q: "Giải hệ phương trình bậc nhất hai ẩn sau", wrong: "Em tính sai y." }, ["t_lin_system"]],
      [{ wrong: "Áp dụng hệ thức Vi-ét mà chưa xét điều kiện Δ >= 0." }, ["t_vieta", "t_quad_sign_roots"]],
      [{ wrong: "Nhân hai vế bất đẳng thức với biểu thức âm nhưng không đổi chiều." }, ["t_lin_ineq"]],
      [{ wrong: "Forgot to flip the inequality sign when multiplying by -2." }, ["t_lin_ineq"]],
      [{ wrong: "Quên đặt ĐKXĐ nên không loại nghiệm ngoại lai x = -1." }, ["t_eq_rational"]],
      [{ wrong: "Em dùng sai định lí Pythagore: cạnh huyền là BC.", names: ["Tam giác đồng dạng"] }, ["t_pythagoras"]],
      [{ wrong: "Em nhầm dấu.", names: ["Định lí Pythagore"] }, ["t_pythagoras"]],
      [{ wrong: "Tính nhầm 5^2 + 12^2 thành 159." }, [null]],
      [{ wrong: "Trình bày chưa rõ." }, [null]],
      [{ note: "Em dùng đúng hệ thức Vi-ét.", wrong: "Chưa đối chiếu điều kiện xác định.", names: [] }, ["t_eq_rational"]],
      [{}, [null]]
    ];
    C.forEach(([o, want]) => { const got = F.topicFor(o); check("skill of " + JSON.stringify(o).slice(0, 90), want.includes(got), got); });
  }

  // ---- the loop ----
  {
    const A = app(), { F, P, L, M, kv } = A;
    await L.init(); await F.init();
    const R = { mechMap: ["m-x"], ctx: { problem: "P" } }; A.mechs.set("m-x", { id: "m-x", name: "Định lí Pythagore", quiz: {} });
    L.mechs.clear();
    const good = { result: { score: 2, verdict: "correct" } }; F.fromPractice(R, { q: "Bài", marks: 2 }, good);
    check("a right answer opens nothing", F.items.length === 0 && !good.fix);
    const a = { text: "AC = 13 + 5", result: { score: 0.5, verdict: "partial", feedback: "Cần dùng hiệu hai bình phương.", missing: ["Bình phương từng cạnh."] } };
    F.fromPractice(R, { q: "Tính AC.", marks: 2, answer: "12", solution: "AC² = 13² − 5²" }, a);
    const e = F.get(a.fix);
    check("a practice mistake keeps the student's own answer, the remark and the right way", e && e.topic === "t_pythagoras" && e.mine === "AC = 13 + 5" && /hiệu hai bình phương/.test(e.note) && /Bình phương từng cạnh/.test(e.note) && /^12/.test(e.right) && e.stage === "walk", e);
    F.fromPractice(Object.assign({ demo: true }, R), { q: "x", marks: 1 }, { result: { score: 0 } });
    check("the demo problem opens nothing", F.items.length === 1);
    const ask = (how, now) => { const c = F.next(e), b = P.bank.get(c.q); F.answer(e, how, how === "right" ? P.answerOf(b, c.v) : "1", now); return c.q + "#" + c.v; };
    e.stage = "drill";
    const seen = [ask("right", T0), ask("right", T0), ask("wrong", T0)];
    check("a wrong answer starts the count again", e.streak === 0 && e.stage === "drill");
    check("nothing recorded in the learner yet", L.mechs.size === 0);
    seen.push(ask("right", T0), ask("right", T0)); check("two in a row are not enough", e.stage === "drill" && e.streak === 2);
    seen.push(ask("right", T0));
    check("three in a row: asked again in 2 days", e.stage === "later" && e.dueAt === T0 + 2 * DAY && F.today(T0 + DAY).length === 0 && F.today(T0 + 2 * DAY).length === 1);
    check("six questions, all different", new Set(seen).size === 6, seen);
    const s = L.mechs.get("m-dinh-li-pythagore") || [...L.mechs.values()][0];
    check("the learner gets one result for the whole round", L.mechs.size === 1 && s.attempts === 1 && s.reps === 1, s);
    ask("right", T0 + 2 * DAY); check("right after 2 days: again in 7 days", e.stage === "later" && e.dueAt === T0 + 9 * DAY);
    ask("wrong", T0 + 9 * DAY); check("wrong later: back to practice", e.stage === "drill" && e.streak === 0 && s.reps === 0 && s.attempts === 3, s);
    for (let i = 0; i < 3; i++) ask("right", T0 + 9 * DAY);
    [11, 18, 39].forEach((d) => ask("right", T0 + d * DAY));
    check("passed after 2, 7 and 21 days: finished", F.items.length === 0 && F.done === 1);
    // stuck, and the basics under it
    const e2 = F.add({ topic: "t_vieta", mine: "1" }, T0); e2.stage = "drill";
    for (let i = 0; i < 10; i++) { F.next(e2); F.answer(e2, "wrong", "0", T0); }
    check("ten answers without three in a row: the basics are offered", F.stuck(e2) && F.basics(e2).length > 0 && F.basics(e2).every((id) => F.has(id)), F.basics(e2));
    const again = F.add({ topic: "t_vieta", mine: "new one" }, T0 + 1);
    check("a second mistake on the same topic updates the entry", again === e2 && F.items.length === 1 && e2.mine === "new one" && e2.stage === "walk" && e2.tries === 0 && e2.times === 2);
    // saved and loaded
    F.next(e2); A.flush();
    const B = app({ kv: JSON.parse(JSON.stringify(kv)) }); await B.L.init(); await B.F.init();
    check("saved and loaded again", JSON.stringify(B.F.items) === JSON.stringify(F.items) && B.F.done === 1);
    const old = app({ kv: { "learner-v1": { version: 1, mechs: [{ id: "m-a", name: "A", mastery: 0.8, attempts: 3, reps: 2, intervalDays: 3, dueAt: T0, lastAt: T0 - DAY }], mistakes: [], confirmedKnown: [] } } });
    await old.L.init(); await old.F.init();
    check("data saved before this version loads unchanged", old.F.items.length === 0 && old.L.mechs.get("m-a").dueAt === T0);
    const broken = app({ kv: { "fix-v1": { version: 1, done: "x", items: [null, { id: "fx-1", topic: "t_gone", stage: "walk" }, { id: "fx-t_vieta", topic: "t_vieta", stage: "drill", cur: { q: "t_gone", v: 0 }, dueAt: 1, at: 1 }] } } });
    await broken.F.init();
    check("unknown topics and questions in saved data are dropped", broken.F.items.length === 1 && broken.F.items[0].cur === null && broken.F.next(broken.F.items[0]));
  }
  // ---- other sources ----
  {
    const { F } = app();
    F.fromPlacement({ asked: [{ q: "t_vieta", v: 0, r: "wrong", text: "7" }, { q: "t_cs", v: 0, r: "wrong", text: "1" }, { q: "t_slope", v: 0, r: "skip", text: "" }], weak: ["t_vieta", "t_slope"] }, T0);
    check("placement test: only weak topics answered wrong, with the answer given", F.items.length === 1 && F.items[0].mine === "7" && F.items[0].bank.q === "t_vieta");
    F.fromGrade({ ctx: { problem: "Bài 1" } }, { transcript: "L1: a\nL2: b sai\nL3: c sai\nL4: d", result: { errors: [{ where: "L1", severity: "minor", what: "Tính nhầm." }, { where: "L2–L3", severity: "fatal", what: "Nhân với số âm mà không đổi chiều bất phương trình", fix: "Đổi chiều." }] } });
    check("graded work: the student's own lines", F.items.length === 2 && F.items[0].topic === "t_lin_ineq" && F.items[0].mine === "L2: b sai\nL3: c sai", F.items[0]);
    F.fromQuiz({ view: { plan: { theorems: [{ name: "Định lí Pythagore" }] } } }, { q: "Q", options: ["a", "b"], chosen: 1, correct: 0, why: "W", thm: 1 });
    check("quiz question", F.items[0].topic === "t_pythagoras" && F.items[0].mine === "b" && F.items[0].right === "a");
    const A = {}; F.fromHomework({ q: "Q", topic: "domain_condition", tag: "domain_condition", bucket: "drill", answer: "2" }, Object.assign(A, { text: "-1" }), { feedback: "Chưa đúng", missing: ["x"] });
    check("homework trap question: by its kind of mistake", F.get(A.fix).topic === "t_eq_rational", A);
  }
  // ---- the explanation on request ----
  {
    const reply = (answer) => "<fix>" + JSON.stringify({ slip: "s", steps: ["a", "b"], answer, tip: "t" }) + "</fix>";
    let n = 0, text = reply("999"), prompt = "";
    const { F, P } = app({ sample: async (p) => { n++; prompt = p; return { text }; } });
    const e = F.add({ topic: "t_vieta", bank: { q: "t_vieta", v: 0 }, mine: "7" }, T0), a = { q: "t_vieta", v: 0, text: "7" };
    check("no call before the student asks", n === 0);
    await F.explain(e, a);
    check("an explanation ending at another answer is not shown", n === 1 && !e.why && F.msg.length > 10, F.msg);
    text = reply(P.answerOf(P.bank.get("t_vieta"), 0)); await F.explain(e, a);
    check("one that ends at the checked answer is shown", n === 2 && e.why && e.why.steps.length === 2 && !F.msg);
    check("the prompt holds the question, the right answer and the student's answer", prompt.includes(P.textOf(P.bank.get("t_vieta"), 0, true)) && prompt.includes("engine): 43") && /STUDENT'S ANSWER: 7/.test(prompt), prompt);
  }
  console.log(fails ? fails + " FAILED" : "ALL PASS");
  process.exit(fails ? 1 : 0);
})();
