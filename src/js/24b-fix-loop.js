  // ---------- mistake loop (T3): look at the mistake -> the same skill until 3 right in a row -> asked again days later ----------
  // Built from what the grader already said about the student's own answer, so it costs no Claude call; one light call only
  // when the student asks for an explanation. Questions: the placement bank (22b), versions "v" and "x", all engine-checked.
  // Only mistakes on a topic that has such questions enter the loop; every mistake still goes to the mistake log (24).
  var FixLoop = {
    VERSION: 1,
    STREAK: 3,
    LATER_DAYS: [2, 7, 21],   // one question after each; a wrong one goes back to practice
    STUCK: 10,                // that many answers without 3 in a row: more of the same rarely helps, go to the basics
    MAX: 40,
    MAX_BYTES: 120000,
    DAY_MS: 86400000,
    // Only the tags whose trap is exactly what the questions of that topic test
    TAG_TOPIC: { delta_before_vieta: "t_quad_sign_roots", ineq_sign_flip: "t_lin_ineq", domain_condition: "t_eq_rational", equality_case: "t_amgm_point" },
    items: [],                // newest first
    done: 0,
    openId: null, draft: "", msg: "", note: "", busy: false, shown: "", byTopic: null,

    // ---- skills and questions ----
    _bank() {
      const bank = Placement.load();
      if (!this.byTopic) {
        this.byTopic = new Map();
        bank.forEach((b) => this.byTopic.set(b.t, (this.byTopic.get(b.t) || []).concat([b])));
      }
      return bank;
    },
    _map() { return Learner._map(); },
    has(topic) { this._bank(); return this.byTopic.has(topic) && this._map().byId.has(topic); },
    versions(topic) { this._bank(); return (this.byTopic.get(topic) || []).flatMap((b) => b.v.concat(b.x || []).map((x, v) => ({ q: b.id, v }))); },
    // The topic of a mistake, or null. o: { topic (an id or a name), wrong (what went wrong; not the
    // whole remark, which also names what was right), tag, q (the question), names (its methods) }
    topicFor(o) {
      const map = this._map(), norm = (x) => Learner._norm(x);
      if (!map.list.length) return null;
      const find = (x) => (x ? map.find(norm(x)) : []);
      const tag = o.tag || (typeof Mistakes !== "undefined" && o.wrong ? Mistakes.classifyRule(o.wrong) : null);
      const c = [o.topic && (map.byId.has(o.topic) ? o.topic : map.resolve(norm(o.topic)))]
        .concat(find(o.wrong), [this.TAG_TOPIC[tag]], find(o.q), (o.names || []).map((n) => map.resolve(norm(n))));
      return c.find((id) => id && this.has(id)) || null;
    },

    // ---- the list ----
    get(id) { return this.items.find((x) => x.id === id) || null; },
    _clip(s, n) { const t = String(s == null ? "" : Array.isArray(s) ? s.join("; ") : s).trim(); return t.length > n ? t.slice(0, n).replace(/\$[^$]*$/, (m) => ((t.slice(0, n).split("$").length - 1) % 2 ? "" : m)) + "…" : t; },
    // One entry per topic: a new mistake on it replaces the example and starts the loop again
    add(o, now) {
      const topic = this.topicFor(o);
      if (!topic) return null;
      const t = now || Date.now();
      let e = this.items.find((x) => x.topic === topic);
      if (!e) { e = { id: "fx-" + topic, topic, used: [], times: 0 }; }
      Object.assign(e, { src: o.src || "", at: t, bank: o.bank || null, q: o.bank ? "" : this._clip(o.q, 900), mine: this._clip(o.mine, 500), note: this._clip(o.note, 700), right: this._clip(o.right, 900),
        stage: o.stage || "walk", streak: 0, tries: 0, wrongs: 0, step: 0, dueAt: t, cur: null, last: null, why: null, seen: false });
      e.times++;
      if (o.bank) this._use(e, o.bank);
      this.items = [e].concat(this.items.filter((x) => x !== e)).slice(0, this.MAX);
      if (this.openId === e.id) { this.draft = ""; this.msg = ""; this.note = ""; }
      this.saveSoon(); renderHubSoon();
      return e;
    },
    remove(id) { this.items = this.items.filter((x) => x.id !== id); if (this.openId === id) this.openId = null; this.saveSoon(); },
    today(now) { const t = now || Date.now(); return this.items.filter((e) => e.dueAt <= t); },
    later(now) { const t = now || Date.now(); return this.items.filter((e) => e.dueAt > t).sort((a, b) => a.dueAt - b.dueAt); },

    // ---- the questions of one entry ----
    _use(e, c) { const k = c.q + "#" + c.v; e.used = e.used.filter((x) => x !== k).concat([k]).slice(-40); },
    next(e) {
      const all = this.versions(e.topic), key = (x) => x.q + "#" + x.v;
      if (!all.length) return null;
      const fresh = all.filter((x) => !e.used.includes(key(x)));
      e.last = null;
      // A question not seen yet; when all were seen, the one seen longest ago
      e.cur = fresh.length ? fresh[Math.floor(Placement._rng(e.at + 7919 * e.used.length)() * fresh.length)]
        : all.slice().sort((a, b) => e.used.indexOf(key(a)) - e.used.indexOf(key(b)))[0];
      return e.cur;
    },
    _signal(e, score, hints, now) {
      const map = this._map(), t = map.byId.get(e.topic), kb = typeof KBPrereqs !== "undefined" ? KBPrereqs.load() : {};
      // The method the student already has on this topic, otherwise a new one with the topic's name
      const own = [...Learner.mechs.values()].filter((s) => Learner._topicOf(s, map, kb).id === e.topic).sort((a, b) => b.attempts - a.attempts)[0];
      Learner.recordSignal(own ? own.id : Hub.idFor(t.vi), { score, hints, level: "understand", name: own ? own.name : t.vi, now });
    },
    // r: "right" | "wrong". The learner gets one result per round of practice, not one per question: three answers in
    // five minutes are not three reviews.
    answer(e, r, text, now) {
      if (!e || !e.cur) return null;
      const t = now || Date.now(), c = e.cur;
      this._use(e, c);
      e.cur = null; e.why = null;
      e.last = { q: c.q, v: c.v, r, text: this._clip(text, 80) };
      if (e.stage === "later") {
        if (r === "right") {
          e.step++;
          this._signal(e, 1, 0, t);
          if (e.step >= this.LATER_DAYS.length) { this.done++; this.remove(e.id); this.openId = null; this.note = "done"; }
          else { e.dueAt = t + this.LATER_DAYS[e.step] * this.DAY_MS; this.note = "later"; }
        } else {
          this._signal(e, 0, 0, t);
          Object.assign(e, { stage: "drill", streak: 0, tries: 0, wrongs: 0, step: 0 });
        }
      } else {
        e.tries++;
        if (r === "right") e.streak++; else { e.streak = 0; e.wrongs++; }
        if (e.streak >= this.STREAK) {
          this._signal(e, 1, Math.min(2, e.wrongs), t);
          Object.assign(e, { stage: "later", step: 0, dueAt: t + this.LATER_DAYS[0] * this.DAY_MS });
          this.note = "later";
        }
      }
      this.saveSoon();
      return e;
    },
    stuck(e) { return e.stage === "drill" && e.tries >= this.STUCK && e.streak < this.STREAK; },
    // The nearest topics under this one that have questions
    basics(e) {
      const map = this._map();
      let level = [e.topic];
      for (let d = 0; d < 2; d++) {
        level = [...new Set(level.flatMap((id) => map.byId.get(id).uses))];
        const ok = level.filter((id) => this.has(id));
        if (ok.length) return ok.slice(0, 3);
      }
      return [];
    },

    // ---- where mistakes come from ----
    fromPractice(R, item, A) {
      if (!R || R.demo || !A || !A.result) return;
      const g = A.result, mcq = item.type === "mcq";
      if (mcq ? g.correct : Number(g.score) >= 0.8 * (Number(item.marks) || 1)) return;
      const names = (R.mechMap || []).map((id) => (Hub.mechs.get(id) || {}).name).filter(Boolean);
      const ch = (i) => String((item.choices || [])[i] || "");
      const e = this.add({ src: "practice", q: item.q, names, wrong: mcq ? item.why : [].concat(g.missing || []).join("; "), mine: mcq ? ch(A.pick) : String(A.text || "").trim() || g.final_answer || "",
        note: mcq ? item.why : [g.feedback, [].concat(g.missing || []).join("; ")].filter(Boolean).join("\n\n"), right: mcq ? ch(Number(item.answer)) : [item.answer, item.solution].filter(Boolean).join("\n\n") });
      A.fix = e ? e.id : null;
    },
    fromHomework(it, A, g) {
      const e = this.add({ src: "homework", topic: it.tag && it.bucket === "drill" ? null : it.topic, tag: it.tag, q: it.q, mine: A.text, wrong: [].concat(g.missing || []).join("; "),
        note: [g.feedback, g.wrong_line && g.wrong_line !== String(A.text || "").trim().slice(0, 120) ? g.wrong_line : "", g.missing].flat().filter(Boolean).join("\n\n"), right: g.fix || it.solution || it.answer });
      A.fix = e ? e.id : null;
    },
    fromQuiz(R, m) {
      const name = ((R && R.view && R.view.plan && R.view.plan.theorems[(m.thm || 0) - 1]) || {}).name;
      return this.add({ src: "quiz", q: m.q, names: [m.topic, name].filter(Boolean), mine: m.options[m.chosen], wrong: m.why, note: m.why, right: m.options[m.correct] });
    },
    // Grade my work: the worst two errors, each with the student's own lines
    fromGrade(R, G) {
      if (!R || R.demo || !G || !G.result) return;
      const lines = String(G.transcript || "").split("\n");
      const own = (where) => {
        const n = (String(where || "").match(/\d+/g) || []).map(Number);
        return n.length ? lines.filter((l) => { const m = l.match(/^\s*L?(\d+)\s*[:.)]/); return m && +m[1] >= n[0] && +m[1] <= (n[1] || n[0]); }).join("\n") : "";
      };
      (G.result.errors || []).filter((x) => x && x.what).sort((a, b) => (b.severity === "fatal") - (a.severity === "fatal")).slice(0, 2)
        .forEach((x) => this.add({ src: "grade", q: (R.ctx && R.ctx.problem) || "", mine: own(x.where), wrong: x.what, note: x.what, right: x.fix || "" }));
    },
    // Placement test: topics that should be known and were answered wrong
    fromPlacement(res, now) {
      const bank = this._bank();
      res.asked.filter((a) => a.r === "wrong" && bank.get(a.q) && res.weak.includes(bank.get(a.q).t)).slice(-5)
        .forEach((a) => { const t = bank.get(a.q).t; this.add({ src: "placement", topic: t, bank: { q: a.q, v: a.v }, mine: a.text }, now); });
    },

    // ---- one light call, only on the student's request ----
    explainPrompt(b, v, text, vi) {
      const t = this._map().byId.get(b.t);
      return [
        "A student answered a short mathematics question wrongly. Walk the student through THEIR mistake.",
        "",
        "TOPIC: " + (vi ? t.vi : t.en),
        "QUESTION:", Placement.textOf(b, v, vi),
        "CORRECT ANSWER (checked by an exact engine): " + Placement.answerOf(b, v) + (b.u || ""),
        "THE STUDENT'S ANSWER: " + (text || "(none)"),
        "",
        "Only the final answer is known, not the student's working: find the slip that gives exactly this answer and call it likely, never certain. If no natural slip gives it, say so plainly and name the step where this kind of question usually goes wrong.",
        "Then the correct way in 2 to 4 short steps, ending at the correct answer.",
        "Write in " + (vi ? "Vietnamese" : "English") + ", to the student, plainly. Math in $...$.",
        "OUTPUT only: <fix>{\"slip\": \"…\", \"steps\": [\"…\", \"…\"], \"answer\": \"the final value only\", \"tip\": \"one short thing to check next time\"}</fix>"
      ].join("\n");
    },
    async explain(e, a) {
      if (this.busy || !sample) return;
      const vi = uiVi(), b = this._bank().get(a.q);
      this.busy = true; this.msg = ""; this.refresh();
      try {
        const res = await sample(this.explainPrompt(b, a.v, a.text, vi), lightOpts({ effort: "low", cache: false, schema: SCHEMAS.fix }));
        const w = parseJsonTag(res.text, "fix");
        // An explanation that ends at another answer is not shown
        if (!w || !Array.isArray(w.steps) || !w.steps.length || Placement.check(b, a.v, w.answer).r !== "right") throw { code: "bad_output" };
        e.why = { k: a.q + "#" + a.v, slip: this._clip(w.slip, 500), steps: w.steps.slice(0, 5).map((s) => this._clip(s, 400)), tip: this._clip(w.tip, 300) };
        this.saveSoon();
      } catch (err) {
        this.msg = err && err.code === "bad_output" ? (vi ? "Lời giải thích không khớp đáp số đã kiểm tra nên không hiện. Bấm lại nhé." : "The explanation did not match the checked answer, so it is not shown. Press again.") : errorCopy(err).replace(" What finished is kept; press Build my path to try again.", "");
      }
      this.busy = false; this.refresh();
    },

    // ---- saving ----
    async init() {
      this.items = []; this.done = 0; this.openId = null; this.shown = "";
      if (typeof Store === "undefined" || Store.mode === "none") return;
      try {
        const res = await Store.readKV("fix-v1");
        const v = res && res.ok ? res.v : null;
        if (!v || v.version !== this.VERSION) return;
        this.done = Number(v.done) || 0;
        this.items = (Array.isArray(v.items) ? v.items : []).filter((e) => e && e.id && ["walk", "drill", "later"].includes(e.stage) && this.has(e.topic))
          .map((e) => Object.assign(e, { used: Array.isArray(e.used) ? e.used : [], cur: this._ok(e.cur), last: this._ok(e.last), bank: this._ok(e.bank) }));
      } catch (e) {}
    },
    _ok(c) { const b = c && this._bank().get(c.q); return b && Placement.ver(b, c.v) ? c : null; },   // a question removed from the bank
    saveTimer: null,
    saveSoon() {
      if (typeof Store === "undefined" || Store.mode === "none") return;
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        const p = { version: this.VERSION, done: this.done, items: this.items.slice() };
        while (p.items.length > 5 && byteSize(p) > this.MAX_BYTES) p.items.pop();
        Store.setKV("fix-v1", p);
      }, 400);
    },

    // ---- the Hub section ----
    refresh() { this.shown = ""; this.renderHubSection(); },
    open(id) {
      const e = this.get(id);
      if (!e) return;
      if (e.stage === "later") e.last = null;
      if (e.stage !== "walk" && !e.cur && !e.last && e.dueAt <= Date.now()) { this.next(e); this.saveSoon(); }
      this.openId = id; this.draft = ""; this.msg = ""; this.note = "";
      this.refresh();
    },
    // A button for the places where the mistake was made
    link(id, vi) {
      const e = this.get(id);
      if (!e || e.stage === "later") return null;
      return Placement._btn(vi ? "Sửa lỗi này: " + this.STREAK + " câu cùng dạng" : "Fix this mistake: " + this.STREAK + " of the same kind", "primary small", "fx-link", () => {
        showPage("hub"); this.open(id);
        const s = q("#hubFixSec"); if (s) s.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      });
    },
    renderHubSection() {
      const sec = q("#hubFixSec"), box = q("#fixBox");
      if (!sec || !box) return;
      const vi = uiVi(), now = Date.now(), today = this.today(now), later = this.later(now), e = this.get(this.openId);
      sec.hidden = !this.items.length && !this.note;
      const key = [vi, !!sample, this.openId, this.busy, this.msg, this.note, this.done, today.map((x) => x.id + x.at + x.stage + x.seen + x.used.length + !!x.cur + !!x.last + !!x.why), later.map((x) => x.id + x.dueAt)].join("|");
      if (this.shown === key && box.firstChild) return;
      this.shown = key;
      q("#fixTitle").textContent = (vi ? "Sửa lỗi đến khi vững" : "Fix your mistakes") + (today.length ? " (" + today.length + ")" : "");
      box.innerHTML = "";
      const P = Placement, n = (tag, cls, text) => P._node(tag, cls, text);
      if (this.note && !e) box.appendChild(this._noteNode(vi));
      if (e) { this._renderEntry(box, vi, e); return; }
      box.appendChild(n("p", "footnote", vi
        ? "Xem lại chỗ sai của mình, làm đúng " + this.STREAK + " câu cùng dạng liên tiếp, rồi vài ngày sau được hỏi lại. Đáp số đã được engine kiểm tra, không tốn lượt " + BRAND + "."
        : "Look at your own mistake, get " + this.STREAK + " of the same kind right in a row, then be asked again some days later. Answers are engine-checked; no " + BRAND + " calls."));
      const row = (x, host) => {
        const r = n("div", "coach-actions fx-row"); r.dataset.topic = x.topic;
        const t = n("span", "grow"); t.append(n("strong", "", P.nameOf(x.topic, vi)));
        t.append(n("span", "footnote", " · " + (x.stage === "walk" ? (vi ? "lỗi mới" : "new mistake") : x.stage === "drill" ? (vi ? "đúng liên tiếp " : "in a row: ") + x.streak + "/" + this.STREAK : (vi ? "đến lúc hỏi lại" : "time to be asked again"))));
        r.append(t, P._btn(x.stage === "walk" ? (vi ? "Xem và sửa" : "Look and fix") : x.stage === "drill" ? (vi ? "Làm tiếp" : "Go on") : (vi ? "Trả lời 1 câu" : "Answer 1 question"), "primary small", "fx-open", () => this.open(x.id)));
        host.appendChild(r);
      };
      today.slice(0, 4).forEach((x) => row(x, box));
      if (today.length > 4) { const d = n("details"); d.appendChild(n("summary", "footnote", (vi ? "Thêm " : "") + (today.length - 4) + (vi ? " lỗi" : " more"))); today.slice(4).forEach((x) => row(x, d)); box.appendChild(d); }
      if (later.length) box.appendChild(n("p", "footnote", (vi ? "Sẽ hỏi lại: " : "Coming back: ") + later.slice(0, 6).map((x) => P.nameOf(x.topic, vi) + " (" + new Date(x.dueAt).toLocaleDateString(vi ? "vi-VN" : "en-GB", { day: "numeric", month: "numeric" }) + ")").join("; ") + (later.length > 6 ? "; …" : "") + "."));
      if (this.done) box.appendChild(n("p", "footnote", (vi ? "Đã qua hết các lần hỏi lại: " : "Passed every later check: ") + this.done + "."));
    },
    _noteNode(vi) {
      const p = Placement._node("p", "banner", this.note === "done" ? (vi ? "Đúng. Phần này đã qua hết các lần hỏi lại." : "Right. This one has passed every later check.")
        : (vi ? "Đúng. Phần này sẽ được hỏi lại sau vài ngày để xem còn nhớ không." : "Right. This will come back in some days to see if it stuck."));
      p.id = "fixNote"; p.setAttribute("role", "status");
      return p;
    },
    _renderEntry(box, vi, e) {
      const P = Placement, n = (tag, cls, text) => P._node(tag, cls, text), map = this._map(), bank = this._bank();
      const block = (label, text, md, id) => { if (!text) return; const d = n("div", "block"); if (id) d.id = id; d.appendChild(n("div", "label", label)); const c = n("div", md ? "md" : "fx-mine"); if (md) setMD(c, text); else c.textContent = text; d.appendChild(c); box.appendChild(d); };
      const top = n("div", "coach-actions");
      top.append(n("strong", "grow", P.nameOf(e.topic, vi)), P._btn(vi ? "Đóng" : "Close", "ghost small", "fx-close", () => { this.openId = null; this.note = ""; this.refresh(); }));
      box.appendChild(top);
      const foot = (...b) => { const r = n("div", "coach-actions"); r.append(...b.filter(Boolean)); box.appendChild(r); };
      const drop = () => P._btn(vi ? "Bỏ qua lỗi này" : "Skip this one", "textbtn", "fx-drop", () => { this.remove(e.id); this.refresh(); });
      const go = (label) => P._btn(label, "primary small", "fx-next", () => { if (e.stage === "walk") e.stage = "drill"; this.next(e); this.draft = ""; this.msg = ""; this.saveSoon(); this.refresh(); this._focus(); });
      const why = (a) => {
        if (e.why && e.why.k === a.q + "#" + a.v) {
          block(vi ? "Có thể bạn sai ở đây" : "Where it likely went wrong", e.why.slip, true, "fixWhy");
          block(vi ? "Cách đúng" : "The right way", e.why.steps.map((s, i) => (i + 1) + ". " + s).join("\n"), true);
          block(vi ? "Lần sau nhớ kiểm tra" : "Check next time", e.why.tip, true);
          box.appendChild(n("p", "footnote", vi ? BRAND + " viết phần giải thích này; chỉ đáp số được engine kiểm tra." : BRAND + " wrote this explanation; only the final answer is engine-checked."));
          return null;
        }
        block(vi ? "Lỗi hay gặp ở phần này" : "Common mistakes here", (map.byId.get(e.topic).mistakes || []).map((m) => "- " + (vi ? m.vi : m.en)).join("\n"), true);
        if (!sample) return null;
        const b = P._btn(this.busy ? (vi ? "Đang giải thích…" : "Explaining…") : (vi ? "Giải thích chỗ sai của em (1 lượt " : "Explain my mistake (1 ") + BRAND + (vi ? ")" : " call)"), "ghost small", "fx-why", () => this.explain(e, a));
        b.disabled = this.busy;
        return b;
      };
      const status = (t) => { const s = n("p", "footnote", t); s.id = "fixStatus"; s.setAttribute("role", "status"); s.setAttribute("aria-live", "polite"); box.appendChild(s); };

      if (e.stage === "walk") {
        const b = e.bank && bank.get(e.bank.q);
        block(vi ? "Câu hỏi" : "The question", b ? P.textOf(b, e.bank.v, vi) : e.q, true);
        block(vi ? "Bạn đã viết" : "You wrote", e.mine, false, "fixMine");
        if (!e.seen) {
          // Looking for the mistake first is part of the exercise
          box.appendChild(n("p", "", vi ? "Trước khi xem, thử tự tìm chỗ sai." : "Before looking, try to find the mistake yourself."));
          foot(P._btn(vi ? "Xem chỗ sai" : "Show the mistake", "primary small", "fx-see", () => { e.seen = true; this.saveSoon(); this.refresh(); }), n("span", "grow"), drop());
          return;
        }
        let w = null;
        if (b) { block(vi ? "Đáp số đúng" : "Correct answer", P.answerOf(b, e.bank.v) + (b.u || ""), false, "fixRight"); w = why({ q: e.bank.q, v: e.bank.v, text: e.mine }); }
        else { block(vi ? "Chỗ sai" : "What went wrong", e.note, true, "fixRight"); block(vi ? "Cách đúng" : "The right way", e.right, true); }
        if (this.msg) status(this.msg);
        foot(go(vi ? "Làm " + this.STREAK + " câu cùng dạng" : "Do " + this.STREAK + " of the same kind"), w, n("span", "grow"), drop());
        return;
      }
      if (this.note) box.appendChild(this._noteNode(vi));
      if (e.stage === "drill") {
        const s = n("p", "fx-streak", (vi ? "Đúng liên tiếp: " : "Right in a row: ") + "●".repeat(e.streak) + "○".repeat(Math.max(0, this.STREAK - e.streak)));
        s.id = "fixStreak"; s.setAttribute("aria-label", (vi ? "Đúng liên tiếp " : "Right in a row ") + e.streak + "/" + this.STREAK);
        box.appendChild(s);
      }
      // After an answer: what was right, then the next one
      if (e.last) {
        const a = e.last, b = bank.get(a.q);
        block(vi ? "Câu vừa làm" : "The question you just did", P.textOf(b, a.v, vi), true);
        box.appendChild(n("p", "", a.r === "right" ? (vi ? "Đúng." : "Right.") : (vi ? "Chưa đúng. Bạn trả lời: " : "Not right. You answered: ") + a.text + " · " + (vi ? "Đáp số: " : "Answer: ") + P.answerOf(b, a.v) + (b.u || "")));
        box.lastChild.id = "fixLast";
        const w = a.r === "wrong" ? why(a) : null;
        if (this.msg) status(this.msg);
        if (e.stage === "later") return;
        if (this.stuck(e)) this._renderBasics(box, vi, e);
        foot(go(vi ? "Câu tiếp theo" : "Next question"), w);
        return;
      }
      if (e.stage === "later" && e.dueAt > Date.now()) return;
      if (!e.cur && !this.next(e)) { this.remove(e.id); this.refresh(); return; }
      const b = bank.get(e.cur.q);
      const qd = n("div", "md pl-q"); qd.id = "fixQ"; setMD(qd, P.textOf(b, e.cur.v, vi)); box.appendChild(qd);
      const inp = n("input", "grow"); inp.type = "text"; inp.id = "fixInput"; inp.autocomplete = "off"; inp.spellcheck = false;
      inp.setAttribute("autocapitalize", "off"); inp.setAttribute("aria-label", vi ? "Đáp số" : "Answer"); inp.placeholder = vi ? "Đáp số" : "Answer"; inp.value = this.draft;
      inp.addEventListener("input", () => { this.draft = inp.value; });
      inp.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); this._submit(e); } });
      const keys = n("div", "chips");
      ["√", "/", "-", ";"].forEach((ch) => keys.appendChild(P._btn(ch, "chip", "fx-key", () => {
        const at = inp.selectionStart == null ? inp.value.length : inp.selectionStart, to = inp.selectionEnd == null ? at : inp.selectionEnd;
        inp.value = inp.value.slice(0, at) + ch + inp.value.slice(to); this.draft = inp.value; inp.focus(); inp.setSelectionRange(at + 1, at + 1);
      })));
      const row = n("div", "coach-actions pl-row");
      row.append(inp, P._btn(vi ? "Trả lời" : "Answer", "primary small", "fx-answer", () => this._submit(e)));
      box.append(row, keys);
      status(this.msg || P._hint(b, vi));
      foot(P._btn(vi ? "Em chưa học phần này" : "I haven't learnt this", "ghost small", "fx-new", () => { e.tries = Math.max(e.tries, this.STUCK); e.stage = "drill"; e.basics = true; this.refresh(); }), n("span", "grow"), drop());
      if (e.basics || this.stuck(e)) this._renderBasics(box, vi, e);
    },
    _renderBasics(box, vi, e) {
      const P = Placement, d = P._node("div", "block"); d.id = "fixBasics";
      const ids = this.basics(e);
      d.appendChild(P._node("p", "", ids.length ? (vi ? "Phần này chưa chắc thì nên ôn phần nền trước:" : "If this is still shaky, go over what it rests on first:")
        : (vi ? "Phần này chưa chắc thì nên học lại từ đầu: bấm “Dạy em một phương pháp mới” ở trang này." : "If this is still shaky, learn it again from the start: press “Teach me a new method” on this page.")));
      const r = P._node("div", "coach-actions");
      ids.forEach((id) => r.appendChild(P._btn(P.nameOf(id, vi), "ghost small", "fx-base", () => {
        e.dueAt = Date.now() + this.DAY_MS; e.tries = 0; e.basics = false;
        const x = this.items.find((y) => y.topic === id) || this.add({ src: "basics", topic: id, stage: "drill" });
        x.dueAt = Math.min(x.dueAt, Date.now());
        this.open(x.id); this._focus();
      })));
      r.appendChild(P._btn(vi ? "Để mai làm tiếp" : "Go on tomorrow", "textbtn", "fx-rest", () => { e.dueAt = Date.now() + this.DAY_MS; e.tries = 0; e.basics = false; this.openId = null; this.saveSoon(); this.refresh(); }));
      d.appendChild(r); box.appendChild(d);
    },
    _focus() { const i = q("#fixInput"); if (i) { try { i.focus({ preventScroll: true }); } catch (e) {} } },
    _submit(e) {
      if (!e.cur) return;
      const vi = uiVi(), b = this._bank().get(e.cur.q), g = Placement.check(b, e.cur.v, this.draft);
      if (g.r === "right" || g.r === "wrong") { this.note = ""; this.msg = ""; const t = this.draft; this.draft = ""; this.answer(e, g.r, t); this.refresh(); renderHubSoon(); return; }
      this.msg = Placement._unread(g, b, vi);
      this.refresh(); this._focus();
    }
  };
