  // ---------- placement test (T2): 10-15 short questions chosen from the topic map (0 Claude calls) ----------
  // The belief about the student is a weighted set of possible students ("states"): each knows some topics, and a topic is
  // rarely known without the topics under it. Every answer reweights them, so a right answer supports the topics under it
  // and a wrong one casts doubt on the topics above it. The next question is the one whose answer settles the most.
  // Questions: src/data/placement-bank.json; every answer is checked by dev-tests/placement/verify_bank.py.
  var Placement = {
    VERSION: 1,
    STATES: 2000,
    SLIP: 0.12,           // a student who knows the topic still answers wrong
    GUESS: 0.06,          // a student who doesn't know it answers right (short free answers)
    SKIP: [0.02, 0.5],    // "I haven't learnt this": when known, when not known
    SOLID: 0.8, SHAKY: 0.4,
    GRADES: [6, 7, 8, 9, 10],
    GOALS: ["school", "so", "ptnk", "olympiad"],
    LENGTHS: [10, 15],
    bank: null,
    cur: null,            // the running test: { seed, grade, goal, max, startedAt, ev, answers: [{ q, v, r, text }], next: { q, v } }
    results: [],          // newest first
    belief: null,         // { key, K, w } for `cur`
    setup: { grade: 0, goal: "so", max: 15 },
    draft: "", msg: "", shown: "", open: true,

    // ---- the bank ----
    load() {
      if (this.bank) return this.bank;
      let list = [];
      try { const n = q("#placement-bank"); if (n && n.textContent) list = JSON.parse(n.textContent); } catch (e) { list = []; }
      return this.useBank(list);
    },
    useBank(list) {
      this.bank = new Map((Array.isArray(list) ? list : []).map((b) => [b.id, b]));
      return this.bank;
    },
    // Versions: b.v (this test), then b.x (only the mistake loop, 24b)
    ver(b, v) { return v < b.v.length ? b.v[v] : (b.x || [])[v - b.v.length]; },
    textOf(b, v, vi) { const r = this.ver(b, v); return String(vi ? b.vi : b.en).replace(/@(\d)/g, (m, i) => r[+i]); },
    answerOf(b, v) { const r = this.ver(b, v); return r[r.length - 1]; },

    // ---- reading an answer: one number is ± a, a/b, a,b, "1 1/2", a√b, a√b/c (with or without π); never an unfinished calculation ----
    _tidy(s) {
      return String(s == null ? "" : s).normalize("NFC").toLowerCase()
        .replace(/\$|\\left|\\right|\\[,;!]|\\displaystyle/g, " ").replace(/\\d?t?frac\s*\{([^{}]*(?:\{[^{}]*\})?[^{}]*)\}\s*\{([^{}]*(?:\{[^{}]*\})?[^{}]*)\}/g, " $1/$2 ")
        .replace(/\\sqrt\s*\{([^{}]*)\}|\\sqrt\s*(\d)/g, (m, a, b) => "√" + (a || b)).replace(/sqrt|căn bậc hai( của)?|căn/g, "√")
        .replace(/\\pi|\bpi\b/g, "π").replace(/\\pm/g, "±").replace(/\\cdot|\\times|[×·⋅*]/g, "*").replace(/[−–—]/g, "-").replace(/÷/g, "/")
        .replace(/½/g, " 1/2").replace(/¼/g, " 1/4").replace(/¾/g, " 3/4").replace(/\^?\\circ|\^\{\\circ\}/g, "°")
        .replace(/\\%/g, "%").replace(/[{}[\]]/g, " ").replace(/\s+/g, " ").trim();
    },
    _num(raw, percent) {
      let s = String(raw).trim().replace(/[.,]$/, "");
      const hasPc = /%|phần trăm|percent/.test(s);
      s = s.replace(/%|phần trăm|percent/g, "")
        .replace(/(°|độ|degrees?|(cm|dm|mm|km|m)\s*(\^?\s*[23]|[²³])?|nghìn( đồng)?|đồng|thousand( dong)?|dong|giờ|hours?|ngày|days?)\s*$/, "").trim();
      if (/\)\s*\*?\s*√/.test(s) && /\//.test(s)) return null;                    // (1/2)√3: write √3/2
      if (/^(\d{1,3})( \d{3})+$/.test(s)) s = s.replace(/ /g, "");                // 12 000
      s = s.replace(/[()]/g, "").trim();
      const N = "\\d+(?:[.,]\\d+)?";
      let m = s.match(/^([+-]?) ?(\d+) (\d+) ?\/ ?(\d+)$/);
      if (m) return +m[4] ? { x: (m[1] === "-" ? -1 : 1) * (+m[2] + m[3] / m[4]), dec: -1 } : null;
      s = s.replace(/ /g, "");
      m = s.match(new RegExp("^([+-]?)(" + N + ")?\\*?(?:√(" + N + "))?\\*?(π)?(?:[/:]([+-]?)(?:(" + N + ")|√(" + N + ")))?$"));
      if (!m || !(m[2] || m[3] || m[4])) return null;
      const f = (t) => Number(String(t).replace(",", "."));
      const den = m[6] ? f(m[6]) : m[7] ? Math.sqrt(f(m[7])) : 1;
      if (!den) return null;
      let x = (m[1] === "-" ? -1 : 1) * (m[5] === "-" ? -1 : 1) * (m[2] ? f(m[2]) : 1) * (m[3] ? Math.sqrt(f(m[3])) : 1) * (m[4] ? Math.PI : 1) / den;
      if (hasPc && !percent) x /= 100;
      const d = [m[2], m[3], m[6], m[7]].filter(Boolean).map((t) => (t.split(/[.,]/)[1] || "").length);
      return { x, dec: Math.max(0, ...d) || -1 };
    },
    // -> { r: "right" | "wrong" | "exact" (a rounded value) | "unread", why }
    check(b, v, input) {
      const want = this.answerOf(b, v).split(";").map((t) => this._num(this._tidy(t), true).x);
      const s = this._tidy(input).replace(/^(s|t) ?=/, "").trim();
      if (!s) return { r: "unread", why: "empty" };
      if (b.k === "s" && /^(vô nghiệm|không có( giá trị nào| nghiệm)?|no (real )?solutions?|none|∅|\\varnothing|\\emptyset)$/.test(s)) return { r: "wrong" };
      const names = b.n || [];
      const eq = (a, c) => Math.abs(a - c) <= 1e-9 * Math.max(1, Math.abs(c));
      const near = (a, c) => a.dec > 0 && !eq(a.x, c) && Math.abs(a.x - c) <= 1.01 * Math.pow(10, -a.dec) && Math.abs(c * 1e4 - Math.round(c * 1e4)) > 1e-6;
      const read = (allCommas) => {
        const parts = s.replace(allCommas ? /,/g : /,(?!\d)|(?<!\d),/g, ";").replace(/ (và|and|or|hoặc|hay) /g, ";").split(/[;\n|]/).map((t) => t.trim()).filter(Boolean);
        const out = [];
        for (const p of parts) {
          const cut = p.replace(/^\(|\)$/g, (c, i) => (/\(.*\)/.test(p) && parts.length === 1 ? "" : (p.split("(").length === p.split(")").length ? c : ""))).split("=").map((t) => t.trim());
          const name = cut.length > 1 ? cut[0].replace(/[\s_{}]/g, "") : "";
          if (cut.length > 1 && !/^[a-zα-ω]{1,4}\d?$/.test(name) && !/^∠?[a-z]+$/.test(name)) return null;
          const vals = cut.slice(cut.length > 1 ? 1 : 0).map((t) => {
            const pm = /^±/.test(t), n = this._num(t.replace(/^±/, ""), b.u === "%");
            return n && { n, pm };
          });
          if (!vals.length || vals.some((t) => !t) || vals.some((t) => !eq(t.n.x, vals[0].n.x) && !near(t.n, vals[0].n.x))) return null;
          out.push({ name, x: vals[0].n.x, dec: vals[0].n.dec });
          if (vals[0].pm) out.push({ name, x: -vals[0].n.x, dec: vals[0].n.dec });
        }
        return out.length ? out : null;
      };
      const judge = (got) => {
        if (!got) return { r: "unread", why: "form" };
        if (b.k === "n") {
          if (got.length !== 1) return { r: "unread", why: "one" };
          return { r: eq(got[0].x, want[0]) ? "right" : near(got[0], want[0]) ? "exact" : "wrong" };
        }
        if (b.k === "l") {
          if (got.length !== want.length) return { r: "unread", why: "two" };
          let list = got;
          if (got.some((g) => g.name)) {
            list = names.map((nm) => got.find((g) => g.name === nm));
            if (list.some((g) => !g)) return { r: "unread", why: "form" };
          }
          return { r: list.every((g, i) => eq(g.x, want[i])) ? "right" : list.every((g, i) => eq(g.x, want[i]) || near(g, want[i])) ? "exact" : "wrong" };
        }
        const has = (test) => got.every((g) => want.some((c) => test(g, c))) && want.every((c) => got.some((g) => test(g, c)));
        return { r: has((g, c) => eq(g.x, c)) ? "right" : has((g, c) => eq(g.x, c) || near(g, c)) ? "exact" : "wrong" };
      };
      // "2,3" is 2.3 or the two numbers 2 and 3
      const a = judge(read(false));
      if (a.r === "right" || !/\d,\d/.test(s) || s.includes(";")) return a;
      const c = judge(read(true));
      return c.r === "right" || (a.r === "unread" && c.r !== "unread") ? c : a;
    },

    // ---- the model of the student ----
    _rng(seed) {
      let a = seed >>> 0;
      return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    },
    // The topics that matter for a grade and a goal (indices into map.list)
    scope(map, grade, goal) {
      return map.list.map((t, i) => i).filter((i) => {
        const t = map.list[i], lv = map.level(t);
        if (goal === "school") return lv <= Math.min(9, grade);
        if (lv <= 9) return true;
        if (goal === "so") return lv === 10 && t.examSo !== "low";
        return goal === "ptnk" ? lv === 10 : true;
      });
    },
    weightOf(map, t, goal) { return goal === "school" ? 2 : map.WEIGHT[goal === "so" ? t.examSo : goal === "ptnk" ? t.examPtnk : t.exam]; },
    GROUP: { number: 0, algebra: 0, function: 0, geometry: 1, solid: 1, nt: 2, comb: 3, inequality: 4, stats: 5 },
    // Possible students. A state = a level, six strand offsets, and one bit of luck per topic, all normal numbers (z);
    // K: one byte per topic and state (known or not), worked out from the bottom of the map up.
    states(map, grade, goal, seed, n) {
      const N = n || this.STATES, list = map.list, T = list.length;
      const idx = new Map(list.map((t, i) => [t.id, i]));
      const order = [], seen = new Set();
      const visit = (i) => { if (seen.has(i)) return; seen.add(i); list[i].uses.forEach((u) => visit(idx.get(u))); order.push(i); };
      list.forEach((t, i) => visit(i));
      // Place of a topic in the years of study: its level, plus its place inside that level and strand
      const count = {}, at = {};
      list.forEach((t) => { const k = t.grade + t.strand; count[k] = (count[k] || 0) + 1; });
      const place = list.map((t) => { const k = t.grade + t.strand; at[k] = (at[k] || 0) + 1; return map.level(t) + (at[k] - 0.5) / count[k]; });
      const B = {
        idx, order, place, N, seed, evidence: [],
        uses: list.map((t) => t.uses.map((u) => idx.get(u))), group: list.map((t) => this.GROUP[t.strand]),
        centre: grade + (grade >= 10 ? 0.2 : 0.5) + (goal === "ptnk" ? 0.4 : goal === "olympiad" ? 0.8 : 0),
        z: Array.from({ length: T + 7 }, () => new Float32Array(N)),        // topics, then the level, then the offsets
        leak: list.map(() => new Uint8Array(N)), K: null, w: new Float64Array(N).fill(1 / N)
      };
      const rnd = this._rng(seed);
      B.z.forEach((z) => this._normals(rnd, z));
      B.leak.forEach((l) => { for (let s = 0; s < N; s++) l[s] = rnd() < 0.15 ? 1 : 0; });
      B.K = this._known(B, B.z, B.leak);
      return B;
    },
    _normals(rnd, out) {
      for (let s = 0; s < out.length; s += 2) {
        const r = Math.sqrt(-2 * Math.log(1 - rnd())), a = 6.283185307179586 * rnd();
        out[s] = r * Math.cos(a);
        if (s + 1 < out.length) out[s + 1] = r * Math.sin(a);
      }
      return out;
    },
    _known(B, z, leak) {
      const T = B.place.length, N = B.N, K = new Array(T), level = z[T];
      for (const i of B.order) {
        const k = new Uint8Array(N), zi = z[i], off = z[T + 1 + B.group[i]], u = B.uses[i].map((j) => K[j]), lk = leak[i], x = B.place[i] - B.centre;
        for (let s = 0; s < N; s++) {
          if (x + 0.6 * zi[s] >= 1.2 * level[s] + 0.7 * off[s]) continue;
          let base = 1;
          for (let j = 0; j < u.length; j++) if (!u[j][s]) { base = lk[s]; break; }   // rarely known without its base
          k[s] = base;
        }
        K[i] = k;
      }
      return K;
    },
    _times(B, i, yes, no) {
      const k = B.K[i], w = B.w;
      let sum = 0, sq = 0;
      B.evidence.push([i, yes, no]);
      for (let s = 0; s < w.length; s++) { w[s] *= k[s] ? yes : no; sum += w[s]; }
      for (let s = 0; s < w.length; s++) { w[s] /= sum; sq += w[s] * w[s]; }
      if (1 / sq < B.N / 5) this._renew(B);
    },
    // Too few states still fit the answers: copy the likely ones, then move each copy a little. A move keeps the normal
    // distribution and is accepted by how well the new state fits all the answers so far (pCN Metropolis step).
    _renew(B) {
      const N = B.N, rnd = this._rng(B.seed + 104729 * B.evidence.length), pick = new Int32Array(N);
      for (let s = 0, a = -1, c = 0, u = rnd(); s < N; s++) { while (c < (s + u) / N && a < N - 1) c += B.w[++a]; pick[s] = Math.max(0, a); }
      const copy = (x) => { const y = x.slice(); for (let s = 0; s < N; s++) y[s] = x[pick[s]]; return y; };
      B.z = B.z.map(copy); B.leak = B.leak.map(copy); B.K = B.K.map(copy); B.w.fill(1 / N);
      const fit = (K) => { const f = new Float64Array(N).fill(1); B.evidence.forEach(([i, yes, no]) => { const k = K[i]; for (let s = 0; s < N; s++) f[s] *= k[s] ? yes : no; }); return f; };
      let f = fit(B.K);
      for (const keep of [0.8, 0.95]) {
        const move = Math.sqrt(1 - keep * keep), fresh = new Float32Array(N);
        const z = B.z.map((x) => { this._normals(rnd, fresh); const y = new Float32Array(N); for (let s = 0; s < N; s++) y[s] = keep * x[s] + move * fresh[s]; return y; });
        const leak = B.leak.map((x) => { const y = x.slice(); for (let s = 0; s < N; s++) { const r = rnd(); if (r < 0.2) y[s] = r < 0.03 ? 1 : 0; } return y; });
        const K = this._known(B, z, leak), g = fit(K);
        const yes = [];
        for (let s = 0; s < N; s++) if (rnd() * f[s] < g[s]) { yes.push(s); f[s] = g[s]; }
        [[B.z, z], [B.leak, leak], [B.K, K]].forEach(([old, neu]) => old.forEach((x, i) => { const y = neu[i]; for (const s of yes) x[s] = y[s]; }));
      }
    },
    learn(B, i, r) {
      if (r === "right") this._times(B, i, 1 - this.SLIP, this.GUESS);
      else if (r === "wrong") this._times(B, i, this.SLIP, 1 - this.GUESS);
      else this._times(B, i, this.SKIP[0], this.SKIP[1]);
    },
    probs(B) {
      return B.K.map((k) => { let p = 0; for (let s = 0; s < k.length; s++) if (k[s]) p += B.w[s]; return p; });
    },
    // The question topic whose answer is expected to remove the most doubt over the topics in scope (weighted by the exam)
    pickTopic(map, B, scope, open, goal) {
      const P = this.probs(B), W = scope.map((j) => this.weightOf(map, map.list[j], goal)), w = B.w;
      const near = open.slice().sort((a, b) => Math.abs(P[a] - 0.5) - Math.abs(P[b] - 0.5) || a - b).slice(0, 30);
      const on = new Int32Array(w.length), won = new Float64Array(w.length);
      let best = -1, top = -1;
      for (const i of near) {
        const k = B.K[i];
        let n = 0;
        for (let s = 0; s < w.length; s++) if (k[s] && w[s] > 1e-9) { on[n] = s; won[n++] = w[s]; }
        const pa = P[i] * (1 - this.SLIP) + (1 - P[i]) * this.GUESS;
        let gain = 0;
        for (let a = 0; a < scope.length; a++) {
          const kj = B.K[scope[a]];
          let both = 0;
          for (let c = 0; c < n; c++) if (kj[on[c]]) both += won[c];
          const cov = both - P[i] * P[scope[a]];
          gain += W[a] * cov * cov;
        }
        gain /= pa * (1 - pa);
        if (gain > top) { top = gain; best = i; }
      }
      return best;
    },

    // ---- one test ----
    // "What you already know", but not the text of the example the page opens with
    _bg() {
      const t = typeof el !== "undefined" && el.background ? String(el.background.value || "").trim() : "";
      const demo = q("#demo-background");
      return demo && t === demo.textContent.trim() ? "" : t;
    },
    _map() { return TopicMap.load((x) => Learner._norm(x)); },
    _belief() {
      const c = this.cur, map = this._map();
      const key = [c.seed, c.grade, c.goal].join("|");
      if (!this.belief || this.belief.key !== key || this.belief.done > c.answers.length) {
        this.belief = Object.assign(this.states(map, c.grade, c.goal, c.seed), { key, done: 0 });
        this.belief.before = this.probs(this.belief);
        // What the app already knows about the student counts a little
        (c.ev.known || []).forEach((id) => { if (this.belief.idx.has(id)) this._times(this.belief, this.belief.idx.get(id), 1, 0.35); });
        (c.ev.weak || []).forEach((id) => { if (this.belief.idx.has(id)) this._times(this.belief, this.belief.idx.get(id), 0.35, 1); });
      }
      const B = this.belief;
      while (B.done < c.answers.length) {
        const a = c.answers[B.done++], b = this.bank.get(a.q);
        if (b && B.idx.has(b.t)) this.learn(B, B.idx.get(b.t), a.r);
      }
      return B;
    },
    begin(opts) {
      this.load();
      const o = opts || {}, map = this._map();
      let ev = { known: [], weak: [] };
      try {
        const t = Learner.sets({ bgText: o.bgText != null ? o.bgText : this._bg(), noPlacement: true }).topics;
        const tops = [...t.named].filter((id) => ![...t.named].some((x) => x !== id && map.below([x]).has(id)));
        ev = { known: tops.slice(0, 12), weak: [...t.weak].slice(0, 12) };
      } catch (e) {}
      this.belief = null;
      this.cur = { seed: o.seed != null ? o.seed : Math.floor(Math.random() * 1e9), grade: o.grade, goal: o.goal, max: o.max, startedAt: o.now || Date.now(), ev, answers: [], next: null };
      // One question a topic: grade 6 has only 10 topics with questions
      const scope = new Set(this.scope(map, o.grade, o.goal).map((i) => map.list[i].id));
      this.cur.max = Math.min(o.max, new Set([...this.bank.values()].map((b) => b.t).filter((t) => scope.has(t))).size);
      this.advance();
      return this.cur;
    },
    // Chooses the next question, or null when the test is over
    advance() {
      const c = this.cur, map = this._map(), B = this._belief();
      c.next = null;
      if (c.answers.length >= c.max) return null;
      const scope = this.scope(map, c.grade, c.goal), inScope = new Set(scope);
      const asked = new Set(c.answers.map((a) => (this.bank.get(a.q) || {}).t));
      const byTopic = new Map();
      for (const b of this.bank.values()) {
        const i = B.idx.get(b.t);
        if (i == null || !inScope.has(i) || asked.has(b.t)) continue;
        if (!byTopic.has(i)) byTopic.set(i, []);
        byTopic.get(i).push(b);
      }
      if (!byTopic.size) return null;
      const i = this.pickTopic(map, B, scope, [...byTopic.keys()], c.goal);
      // A version not used in earlier tests when there is one
      const all = byTopic.get(i).flatMap((b) => b.v.map((x, v) => ({ q: b.id, v })));
      const used = new Set(this.results.flatMap((r) => r.asked || []).map((a) => a.q + "#" + a.v));
      const fresh = all.filter((x) => !used.has(x.q + "#" + x.v));
      const pool = fresh.length ? fresh : all;
      c.next = pool[Math.floor(this._rng(c.seed + 7919 * (c.answers.length + 1))() * pool.length)];
      return c.next;
    },
    answer(r, text) {
      const c = this.cur;
      if (!c || !c.next) return null;
      c.answers.push({ q: c.next.q, v: c.next.v, r, text: String(text || "").slice(0, 80) });
      return this.advance();
    },
    // known: found solid; review: should be known by this grade but isn't; new topics are left to the learner's "next" list
    outcome() {
      const c = this.cur, map = this._map(), B = this._belief(), P = this.probs(B);
      const told = new Map(c.answers.map((a) => [(this.bank.get(a.q) || {}).t, a.r]));
      const known = {}, weak = {}, r2 = (p) => Math.round(Math.max(0.1, Math.min(0.9, p)) * 100) / 100;
      this.scope(map, c.grade, c.goal).forEach((i) => {
        const t = map.list[i], r = told.get(t.id), lv = map.level(t);
        // A topic answered wrong or "not learnt" is never called solid, whatever the other answers say
        if (P[i] >= this.SOLID && r !== "wrong" && r !== "skip") known[t.id] = r2(P[i]);
        else if (P[i] <= this.SHAKY && r !== "skip" && r !== "right" && (r === "wrong" ? lv <= c.grade : lv < c.grade && B.before[i] - P[i] >= 0.25)) weak[t.id] = r2(P[i]);
      });
      return { known, weak, P };
    },
    finish(now) {
      const c = this.cur;
      if (!c) return null;
      const at = now || Date.now();
      let res = null;
      if (c.answers.length) {
        const o = this.outcome();
        res = { at, grade: c.grade, goal: c.goal, asked: c.answers, known: Object.keys(o.known), weak: Object.keys(o.weak) };
        Learner.setPlacement({ at, grade: c.grade, goal: c.goal, asked: c.answers.length, known: o.known, weak: o.weak });
        this.results = [res].concat(this.results).slice(0, 10);
        try { if (typeof FixLoop !== "undefined") FixLoop.fromPlacement(res, at); } catch (e) {}
      }
      this.cur = null; this.belief = null; this.draft = ""; this.msg = "";
      this.save();
      return res;
    },
    // What to show for a result: the most useful topics first
    lists(res, bgText) {
      const map = this._map(), inScope = new Set(this.scope(map, res.grade, res.goal).map((i) => map.list[i].id));
      const T = (id) => map.byId.get(id), w = (id) => this.weightOf(map, T(id), res.goal), lv = (id) => map.level(T(id));
      const known = res.known.filter(T), weak = res.weak.filter(T);
      // Solid: only the highest topics; everything under them is included
      const under = map.below(known);
      const solid = known.filter((id) => !under.has(id)).sort((a, b) => lv(b) - lv(a) || w(b) - w(a));
      const review = weak.sort((a, b) => w(b) - w(a) || lv(a) - lv(b));
      const sets = Learner.sets({ bgText }).topics;
      const next = Learner._topicFrontier(map, sets, res.goal).map((t) => t.id).filter((id) => inScope.has(id) && !weak.includes(id));
      return { solid, review, next, known };
    },

    // ---- saving ----
    async init() {
      this.cur = null; this.results = []; this.belief = null; this.shown = "";
      if (typeof Store === "undefined" || Store.mode === "none") return;
      try {
        const res = await Store.readKV("placement-v1");
        const v = res && res.ok ? res.v : null;
        if (!v || v.version !== this.VERSION) return;
        this.results = (Array.isArray(v.results) ? v.results : []).filter((r) => r && r.at && Array.isArray(r.asked) && Array.isArray(r.known) && Array.isArray(r.weak));
        const c = v.cur;
        if (c && this.GRADES.includes(c.grade) && this.GOALS.includes(c.goal) && Array.isArray(c.answers) && c.seed != null) this.cur = Object.assign({ max: 15, ev: {} }, c);
      } catch (e) {}
    },
    save() {
      if (typeof Store === "undefined" || Store.mode === "none") return;
      return Store.setKV("placement-v1", { version: this.VERSION, cur: this.cur, results: this.results });
    },

    // ---- the Hub section ----
    goalName(g, vi) {
      return ({ school: vi ? "Học tốt ở lớp" : "School work", so: vi ? "Thi vào 10 (đề Sở GD)" : "Grade-10 entrance exam (Sở GD)", ptnk: vi ? "Thi chuyên (PTNK)" : "Specialised school (PTNK)", olympiad: vi ? "Học sinh giỏi / olympiad" : "Olympiad" })[g] || g;
    },
    gradeName(g, vi) { return g >= 10 ? (vi ? "Đã học xong lớp 9" : "Finished grade 9") : (vi ? "Lớp " : "Grade ") + g; },
    nameOf(id, vi) { const t = this._map().byId.get(id); return t ? (vi ? t.vi : t.en) : id; },
    _node(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; },
    _btn(text, cls, act, fn) { const b = this._node("button", cls, text); b.type = "button"; b.dataset.act = act; b.addEventListener("click", fn); return b; },
    refresh() { this.shown = ""; this.renderHubSection(); },
    renderHubSection() {
      const box = q("#placementBox");
      if (!box) return;
      const vi = uiVi();
      // The Hub redraws often: leave the box alone (and the answer being typed) when nothing here changed
      const key = [vi, this.cur ? "t" + this.cur.seed + "/" + this.cur.answers.length : "r" + (this.results[0] ? this.results[0].at : 0), this.msg].join("|");
      if (this.shown === key && box.firstChild) return;
      this.shown = key;
      q("#placementTitle").textContent = vi ? "Kiểm tra đầu vào" : "Placement test";
      box.innerHTML = "";
      if (this.cur) this._renderQuestion(box, vi);
      else {
        if (this.results.length) this._renderResult(box, vi, this.results[0]);
        this._renderSetup(box, vi);
      }
    },
    _renderSetup(box, vi) {
      const S = this.setup, again = this.results.length > 0;
      if (!S.grade) {
        const m = this._bg().match(/(?:lớp|grade)\s*(\d{1,2})/i);
        S.grade = this.results[0] ? this.results[0].grade : m ? Math.max(6, Math.min(10, +m[1])) : 9;
        if (this.results[0]) S.goal = this.results[0].goal;
      }
      box.appendChild(this._node("p", "footnote", again
        ? (vi ? "Làm lại bất cứ lúc nào; kết quả mới thay kết quả cũ, còn bài bạn đã làm thì giữ nguyên." : "Take it again any time: the new result replaces the old one, and your work is kept.")
        : (vi ? "10–15 câu trả lời ngắn để biết bạn đã vững phần nào và nên học gì tiếp. Không bắt buộc, dừng lúc nào cũng được, không tốn lượt " + BRAND + "."
          : "10–15 short-answer questions to find what you know well and what to learn next. Optional, stop whenever you like, no " + BRAND + " calls.")));
      const row = this._node("div", "coach-actions");
      const pick = (id, label, opts, val, set) => {
        const s = this._node("select"); s.id = id; s.setAttribute("aria-label", label);
        opts.forEach(([v, t]) => { const o = this._node("option", "", t); o.value = String(v); s.appendChild(o); });
        s.value = String(val); s.addEventListener("change", () => set(s.value)); row.appendChild(s);
      };
      pick("plGrade", vi ? "Lớp" : "Grade", this.GRADES.map((g) => [g, this.gradeName(g, vi)]), S.grade, (v) => { S.grade = +v; });
      pick("plGoal", vi ? "Mục tiêu" : "Goal", this.GOALS.map((g) => [g, this.goalName(g, vi)]), S.goal, (v) => { S.goal = v; });
      pick("plMax", vi ? "Số câu" : "Number of questions", this.LENGTHS.map((n) => [n, n + (vi ? " câu" : " questions")]), S.max, (v) => { S.max = +v; });
      row.appendChild(this._btn(again ? (vi ? "Làm lại" : "Take it again") : (vi ? "Bắt đầu" : "Start"), again ? "ghost small" : "primary small", "pl-start", () => {
        this.begin({ grade: S.grade, goal: S.goal, max: S.max });
        this.draft = ""; this.msg = ""; this.save(); this.refresh(); this._focus();
      }));
      box.appendChild(row);
    },
    _focus() { const i = q("#plInput"); if (i) { try { i.focus({ preventScroll: true }); } catch (e) {} } },
    _hint(b, vi) {
      if (b.k === "s") return vi ? "Nếu có nhiều giá trị, ngăn cách bằng dấu chấm phẩy, ví dụ: 1; -2" : "If there are several values, separate them with semicolons, e.g. 1; -2";
      if (b.k === "l") return (vi ? "Viết theo thứ tự " : "In the order ") + b.n.join("; ") + (vi ? ", ví dụ: 1; -2" : ", e.g. 1; -2");
      return vi ? "Ví dụ: 12, -3/4, 0,5 hoặc 2√3" : "E.g. 12, -3/4, 0.5 or 2√3";
    },
    _renderQuestion(box, vi) {
      const c = this.cur;
      this.load();
      if (c.next && !(this.bank.get(c.next.q) && this.bank.get(c.next.q).v[c.next.v])) c.next = null;   // a question removed from the bank
      if (!c.next && !this.advance()) { this._end(); return; }
      const b = this.bank.get(c.next.q), k = c.answers.length;
      const bar = this._node("div", "mbar-row");
      bar.innerHTML = '<span class="mbar" aria-hidden="true"><span class="mbar-fill"></span></span>';
      bar.querySelector(".mbar-fill").style.width = Math.round(100 * k / c.max) + "%";
      const pos = this._node("span", "", (vi ? "Câu " : "Question ") + (k + 1) + "/" + c.max); pos.id = "plPos";
      bar.appendChild(pos);
      const qd = this._node("div", "md pl-q"); qd.id = "plQ";
      setMD(qd, this.textOf(b, c.next.v, vi));
      const inp = this._node("input", "grow"); inp.type = "text"; inp.id = "plInput"; inp.autocomplete = "off"; inp.spellcheck = false;
      inp.setAttribute("autocapitalize", "off"); inp.setAttribute("aria-label", vi ? "Đáp số" : "Answer"); inp.placeholder = vi ? "Đáp số" : "Answer";
      inp.value = this.draft;
      inp.addEventListener("input", () => { this.draft = inp.value; });
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); this._submit(); } });
      const keys = this._node("div", "chips");
      ["√", "/", "-", ";"].forEach((ch) => keys.appendChild(this._btn(ch, "chip", "pl-key", () => {
        const at = inp.selectionStart == null ? inp.value.length : inp.selectionStart, to = inp.selectionEnd == null ? at : inp.selectionEnd;
        inp.value = inp.value.slice(0, at) + ch + inp.value.slice(to); this.draft = inp.value;
        inp.focus(); inp.setSelectionRange(at + 1, at + 1);
      })));
      const row = this._node("div", "coach-actions pl-row");
      row.append(inp, this._btn(vi ? "Trả lời" : "Answer", "primary small", "pl-answer", () => this._submit()));
      const st = this._node("p", "footnote", this.msg || this._hint(b, vi)); st.id = "plStatus"; st.setAttribute("role", "status"); st.setAttribute("aria-live", "polite");
      const row2 = this._node("div", "coach-actions");
      row2.append(this._btn(vi ? "Em chưa học phần này" : "I haven't learnt this", "ghost small", "pl-skip", () => this._record("skip", "")),
        this._node("span", "grow"),
        this._btn(k ? (vi ? "Dừng và xem kết quả" : "Stop and see the result") : (vi ? "Thôi" : "Cancel"), "textbtn", "pl-stop", () => this._end()));
      box.append(bar, qd, row, keys, st, row2);
    },
    _submit() {
      const c = this.cur;
      if (!c || !c.next) return;
      const vi = uiVi(), b = this.bank.get(c.next.q), g = this.check(b, c.next.v, this.draft);
      if (g.r === "right" || g.r === "wrong") { this._record(g.r, this.draft); return; }
      // Not counted: the student writes it again
      this.msg = this._unread(g, b, vi);
      this.refresh(); this._focus();
    },
    _unread(g, b, vi) {
      return g.r === "exact" ? (vi ? "Hãy viết giá trị đúng (phân số hoặc căn), không làm tròn." : "Please write the exact value (a fraction or a root), not a rounded one.")
        : g.why === "empty" ? (vi ? "Hãy nhập đáp số, hoặc bấm “Em chưa học phần này”." : "Type your answer, or press “I haven't learnt this”.")
        : g.why === "one" ? (vi ? "Câu này chỉ có một đáp số." : "This question has a single answer.")
        : g.why === "two" ? (vi ? "Câu này cần đủ " : "This question needs all of ") + b.n.join("; ") + "."
        : (vi ? "Chưa đọc được đáp số, câu này chưa bị tính. Hãy viết kết quả cuối cùng. " : "That couldn't be read, and nothing was counted. Write the final value only. ") + this._hint(b, vi);
    },
    _record(r, text) {
      this.answer(r, text);
      this.draft = ""; this.msg = "";
      if (!this.cur.next) { this._end(); return; }
      this.save(); this.refresh(); this._focus();
    },
    _end() { this.finish(); this.refresh(); renderHubSoon(); },
    _renderResult(box, vi, res) {
      const L = this.lists(res, this._bg()), count = (r) => res.asked.filter((a) => a.r === r).length;
      const head = this._node("p", "", (vi ? "Kết quả ngày " : "Result of ") + new Date(res.at).toLocaleDateString(vi ? "vi-VN" : "en-GB") + " · " + this.gradeName(res.grade, vi) + " · " + this.goalName(res.goal, vi) + ". " +
        (vi ? "Đúng " + count("right") + "/" + res.asked.length + " câu" + (count("skip") ? ", chưa học " + count("skip") : "") + "." : count("right") + " of " + res.asked.length + " right" + (count("skip") ? ", " + count("skip") + " not learnt yet" : "") + "."));
      head.id = "plHead"; box.appendChild(head);
      const part = (id, title, ids, none, max) => {
        const d = this._node("div", "block"); d.id = id;
        d.appendChild(this._node("div", "label", title));
        if (!ids.length) d.appendChild(this._node("p", "footnote", none));
        const ul = this._node("ul", "pl-list");
        ids.slice(0, max).forEach((t) => ul.appendChild(this._node("li", "", this.nameOf(t, vi))));
        if (ids.length) d.appendChild(ul);
        if (ids.length > max) {
          const more = this._node("details"); more.appendChild(this._node("summary", "footnote", (vi ? "Thêm " : "") + (ids.length - max) + (vi ? " phần" : " more")));
          const u2 = this._node("ul", "pl-list"); ids.slice(max).forEach((t) => u2.appendChild(this._node("li", "", this.nameOf(t, vi))));
          more.appendChild(u2); d.appendChild(more);
        }
        box.appendChild(d);
      };
      part("plSolid", vi ? "Có vẻ đã vững" : "Looks solid", L.solid, vi ? "Chưa đủ câu đúng để kết luận." : "Not enough right answers to tell yet.", 8);
      if (L.solid.length) box.lastChild.appendChild(this._node("p", "footnote", vi ? "Gồm cả các phần nền tảng bên dưới (" + L.known.length + " chủ đề)." : "Including the basics under them (" + L.known.length + " topics)."));
      part("plReview", vi ? "Nên ôn lại" : "Worth reviewing", L.review, vi ? "Không thấy lỗ hổng rõ ràng." : "No clear gaps found.", 6);
      part("plNext", vi ? "Nên học tiếp" : "Learn next", L.next, vi ? "Chưa có gợi ý." : "No suggestion yet.", 6);
      box.appendChild(this._node("p", "footnote", vi
        ? "Đây là ước lượng từ ít câu hỏi nên có thể sai ở vài phần; bài bạn làm sau này sẽ điều chỉnh lại. “Dạy em một phương pháp mới” ở bên dưới bắt đầu từ danh sách “Nên học tiếp”."
        : "This is an estimate from a few questions and can be wrong in places; your later work corrects it. “Teach me a new method” below starts from the “Learn next” list."));
      // Never added without the student's yes
      const add = L.solid.filter((id) => !this._inBackground(id)).slice(0, 12);
      if (add.length && !res.added) {
        const d = this._node("details"); d.id = "plAddBox";
        d.appendChild(this._node("summary", "", vi ? "Thêm phần đã vững vào “Những gì bạn đã học”?" : "Add the solid topics to “What I've learnt”?"));
        add.forEach((id) => {
          const l = this._node("label", "toggle compact"), i = this._node("input"); i.type = "checkbox"; i.checked = true; i.value = id;
          l.append(i, this._node("span", "", this.nameOf(id, vi))); d.appendChild(l);
        });
        d.appendChild(this._btn(vi ? "Đúng, thêm các phần đã chọn" : "Yes, add the ticked ones", "primary small", "pl-add", () => {
          this.addToBackground([...d.querySelectorAll("input:checked")].map((i) => i.value), vi);
          res.added = true; this.save(); this.refresh();
        }));
        box.appendChild(d);
      } else if (res.added) box.appendChild(this._node("p", "footnote", vi ? "Đã thêm vào “Những gì bạn đã học”." : "Added to “What I've learnt”."));
      const det = this._node("details"); det.id = "plAnswers";
      det.appendChild(this._node("summary", "", vi ? "Xem lại các câu đã làm" : "See the questions and answers"));
      det.addEventListener("toggle", () => {
        if (!det.open || det.dataset.ready) return;
        det.dataset.ready = "1";
        const ol = this._node("ol");
        this.load();
        res.asked.forEach((a) => {
          const b = this.bank.get(a.q);
          if (!b || !b.v[a.v]) return;
          const li = this._node("li"), t = this._node("div", "md");
          setMD(t, this.textOf(b, a.v, vi));
          const mark = this._node("span", "badge " + (a.r === "right" ? "ok" : a.r === "wrong" ? "bad" : ""), a.r === "right" ? (vi ? "đúng" : "right") : a.r === "wrong" ? (vi ? "sai" : "wrong") : (vi ? "chưa học" : "not learnt"));
          const p = this._node("p", "footnote");
          p.append(mark, document.createTextNode((a.r === "skip" ? " " : " " + (vi ? "Bạn trả lời: " : "You answered: ") + a.text + " · ") + (vi ? "Đáp án: " : "Answer: ") + this.answerOf(b, a.v) + (b.u || "")));
          li.append(t, p); ol.appendChild(li);
        });
        det.appendChild(ol);
      });
      box.appendChild(det);
    },
    _inBackground(id) {
      const map = this._map(), bg = Learner._norm(this._bg());
      return map.find(bg).includes(id);
    },
    addToBackground(ids, vi) {
      if (!ids.length || !el.background) return;
      const cur = this._bg();
      // On its own line: a "chưa học …" before it must not swallow it
      el.background.value = (cur ? cur + "\n" : "") + (vi ? "Đã học: " : "Learnt: ") + ids.map((id) => this.nameOf(id, vi)).join("; ");
      try { el.background.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) {}
    }
  };
