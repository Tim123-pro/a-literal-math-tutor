  // ---------- topic map (T1): grade 6 -> chuyên grade-10 entrance -> olympiad basics (src/data/topic-map.json, 0 Claude calls) ----------
  // One topic: { id, vi, en, grade, strand, uses (direct prerequisites), exam, examSo, examPtnk, kb (kb-prereqs ids), alt, mistakes }
  var TopicMap = {
    LEVEL: { chuyen: 10, thpt: 11, olympiad: 12 },
    WEIGHT: { high: 3, medium: 2, low: 1 },
    list: null,
    byId: null,
    byKb: null,
    names: null,          // [" normalised name ", topic id], longest first
    memo: null,
    use(list, norm) {
      this.list = Array.isArray(list) ? list : [];
      this.byId = new Map();
      this.byKb = new Map();
      this.memo = new Map();
      const names = new Map();
      this.list.forEach((t) => {
        this.byId.set(t.id, t);
        (t.kb || []).forEach((k) => this.byKb.set(k, t.id));
        [t.vi, t.en].concat(t.alt || []).forEach((nm) => { const n = norm(nm); if (n.length >= 3 && !names.has(n)) names.set(n, t.id); });
      });
      this.names = [...names].map(([n, id]) => [" " + n + " ", id]).sort((a, b) => b[0].length - a[0].length);
      return this;
    },
    load(norm) {
      if (this.list) return this;
      let list = [];
      try {
        const node = q("#topic-map");
        if (node && node.textContent) list = JSON.parse(node.textContent);
      } catch (e) { list = []; }
      return this.use(list, norm);
    },
    level(t) { return typeof t.grade === "number" ? t.grade : (this.LEVEL[t.grade] || 12); },
    // Topics named in a normalised text, whole words only; a longer name hides the shorter names inside it
    find(normText) {
      let s = " " + normText + " ";
      const out = [];
      for (const [n, id] of this.names) {
        if (n.length > s.length || !s.includes(n)) continue;
        s = s.split(n).join(" | ");
        if (!out.includes(id)) out.push(id);
      }
      return out;
    },
    // The one topic a mechanic / lesson name is about (its longest match), or null
    resolve(normName) {
      if (!normName) return null;
      if (!this.memo.has(normName)) this.memo.set(normName, this.find(normName)[0] || null);
      return this.memo.get(normName);
    },
    // Every topic under the given ones
    below(ids) {
      const seen = new Set();
      const stack = [...ids];
      while (stack.length) {
        const t = this.byId.get(stack.pop());
        (t && t.uses || []).forEach((u) => { if (!seen.has(u)) { seen.add(u); stack.push(u); } });
      }
      return seen;
    }
  };

  // ---------- learner model (Job 11): mastery (BKT/Elo) + SM-2 spaced repetition + frontier (0 Claude calls) ----------
  var Learner = {
    VERSION: 1,
    KNOWN_THRESHOLD: 0.75,
    WEAK_THRESHOLD: 0.60,
    MAX_MECHS: 500,
    MAX_MISTAKES: 120,
    MAX_BYTES: 180000,
    DAY_MS: 86400000,
    LEVEL_WEIGHT: {
      know: 0.7,
      quiz: 0.85,
      understand: 1.0,
      coach: 1.1,
      apply: 1.3,
      grade: 1.4,
      explain: 1.5,
      hard: 1.6
    },
    mechs: new Map(),       // Hub mechanic id -> state
    mistakes: new Map(),    // mistake tag -> { tag, count, lastAt, recent, examples }
    confirmedKnown: new Set(), // method ids/norms confirmed by student after completing a lesson
    placement: null,        // newest placement test (22b): { at, grade, goal, asked, known: { topic id: p }, weak: { topic id: p } }
    // Right work on an advanced topic is also a partial review of the topics it directly uses, and half of that one level lower
    REVIEW_CREDIT: [0.5, 0.25],
    REVIEW_CREDIT_MAX: 2,      // never more than this many intervals after the last direct answer: then a real review is due
    REVIEW_CREDIT_LEVELS: ["understand", "apply", "grade", "explain", "hard"],
    PLACEMENT_WEIGHT: 2,    // it counts like this many practised answers, so later work overrules it
    ready: false,
    saveTimer: null,

    _clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); },
    _norm(s) {
      if (typeof Hub !== "undefined" && Hub.norm) return Hub.norm(s);
      return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
        .replace(/\$[^$]*\$/g, " ").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    },

    defaultState(id, name) {
      const kbId = typeof KBPrereqs !== "undefined" && name ? KBPrereqs.resolveId(name) : null;
      return {
        id,
        name: name || id,
        kbId: kbId || null,
        mastery: 0.45,
        attempts: 0,
        right: 0,
        wrong: 0,
        intervalDays: 1,
        ease: 2.3,
        reps: 0,
        dueAt: 0,
        lastAt: 0,
        completedLesson: false
      };
    },

    stateFor(id, name) {
      if (!id) return null;
      let s = this.mechs.get(id);
      if (!s) {
        s = this.defaultState(id, name);
        this.mechs.set(id, s);
      } else if (name && (!s.name || s.name === s.id)) {
        s.name = name;
        if (!s.kbId && typeof KBPrereqs !== "undefined") s.kbId = KBPrereqs.resolveId(name);
      }
      return s;
    },

    async init() {
      this.mechs.clear();
      this.mistakes.clear();
      this.confirmedKnown.clear();
      this.placement = null;
      this.ready = true;
      if (typeof Store !== "undefined" && Store.mode !== "none") {
        try {
          const res = await Store.readKV("learner-v1");
          const v = res && res.ok ? res.v : null;
          if (v && v.version === this.VERSION) {
            (v.mechs || []).slice(-this.MAX_MECHS).forEach((s) => {
              if (s && s.id) this.mechs.set(s.id, Object.assign(this.defaultState(s.id, s.name), s));
            });
            (v.mistakes || []).slice(-this.MAX_MISTAKES).forEach((m) => {
              if (m && m.tag) this.mistakes.set(m.tag, m);
            });
            (v.confirmedKnown || []).forEach((k) => { if (k) this.confirmedKnown.add(String(k)); });
            const pl = v.placement;
            if (pl && pl.at && pl.known && pl.weak) this.placement = pl;
          }
        } catch (e) {}
      }
      this.migrateFromHub(Date.now());
    },

    // Non-destructive migration: seed Learner states from pre-existing Hub records without altering Hub schema
    migrateFromHub(now) {
      if (typeof Hub === "undefined" || !Hub.mechs) return 0;
      const t = now || Date.now();
      let added = 0;
      for (const m of Hub.mechs.values()) {
        if (!m || !m.id || this.mechs.has(m.id)) continue;
        const s = this.defaultState(m.id, m.name);
        const r = Number((m.quiz && m.quiz.right) || 0);
        const w = Number((m.quiz && m.quiz.wrong) || 0);
        const pr = Number(m.practiced || 0);
        const tot = r + w;
        if (tot > 0) {
          // Beta-smoothed mastery prior from historical quiz record
          s.mastery = this._clamp((r + 1.5) / (tot + 3.0), 0.1, 0.95);
          s.attempts = tot + Math.min(pr, 4);
          s.right = r;
          s.wrong = w;
          s.lastAt = m.lastSeen || t;
          s.intervalDays = s.mastery >= this.KNOWN_THRESHOLD ? 7 : s.mastery >= this.WEAK_THRESHOLD ? 3 : 1;
          s.reps = s.mastery >= this.KNOWN_THRESHOLD ? 2 : s.mastery >= this.WEAK_THRESHOLD ? 1 : 0;
          s.dueAt = s.lastAt + s.intervalDays * this.DAY_MS;
        } else if (pr > 0) {
          s.mastery = this._clamp(0.45 + Math.min(0.25, pr * 0.05), 0.1, 0.75);
          s.attempts = pr;
          s.lastAt = m.lastSeen || t;
          s.intervalDays = 3;
          s.dueAt = s.lastAt + s.intervalDays * this.DAY_MS;
        }
        this.mechs.set(m.id, s);
        added++;
      }
      if (added) this.saveSoon();
      return added;
    },

    // Core BKT/Elo + SM-2 update. opts: { score: 0..1, level, hints, now, name }
    recordSignal(id, opts) {
      if (!id) return null;
      const o = opts || {};
      const now = o.now || Date.now();
      const s = this.stateFor(id, o.name);
      const rawScore = this._clamp(Number(o.score != null ? o.score : (o.ok ? 1 : 0)), 0, 1);
      const hints = Math.max(0, Number(o.hints || 0));
      const lv = String(o.level || "understand").toLowerCase();
      const weight = this.LEVEL_WEIGHT[lv] || 1.0;

      // Hints reduce mastery credit on correct work; they never soften a wrong answer
      const hintFactor = rawScore >= 0.5 ? Math.max(0.25, 1 - 0.25 * hints) : 1.0;
      const effective = rawScore * hintFactor;

      const k = 0.24 * weight / Math.sqrt(1 + 0.12 * s.attempts);
      let nextM = s.mastery + k * (effective - s.mastery);
      // Small boost for independent high-difficulty mastery
      if (rawScore >= 0.85 && hints === 0 && weight >= 1.3 && nextM < 0.85) nextM += 0.03;
      s.mastery = Math.round(this._clamp(nextM, 0.05, 0.99) * 1000) / 1000;

      s.attempts += 1;
      if (rawScore >= 0.7) s.right += 1;
      else s.wrong += 1;
      s.lastAt = now;

      // SM-2 / FSRS-lite spaced repetition interval update
      const q = Math.round(5 * effective);
      if (q >= 3) {
        s.reps += 1;
        if (s.reps === 1) s.intervalDays = 1;
        else if (s.reps === 2) s.intervalDays = 3;
        else s.intervalDays = Math.min(120, Math.max(1, Math.round(s.intervalDays * s.ease * (hints > 0 ? 0.8 : 1))));
        s.ease = Math.round(this._clamp(s.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)), 1.3, 2.8) * 100) / 100;
      } else {
        s.reps = 0;
        s.intervalDays = rawScore < 0.25 ? 0.5 : 1;
        s.ease = Math.round(this._clamp(s.ease - 0.2, 1.3, 2.8) * 100) / 100;
      }
      s.dueAt = now + Math.round(s.intervalDays * this.DAY_MS);
      if (rawScore >= 0.7 && q >= 3 && this.REVIEW_CREDIT_LEVELS.includes(lv)) { try { this._creditBelow(s, now); } catch (e) {} }

      this.saveSoon();
      if (typeof renderHubSoon === "function") renderHubSoon();
      return s;
    },

    _map() { return TopicMap.load((x) => this._norm(x)); },
    // { id: the topic a practised method belongs to (or null), kid: its theorem when that is certain }
    _topicOf(s, map, kbGraph) {
      const n = this._norm(s.name);
      const info = s.kbId && kbGraph[s.kbId];
      // kbId may be a loose name match: trust it only for lessons and exact names
      const kid = info && (s.completedLesson || n === this._norm(info.en) || n === this._norm(info.vi)) ? s.kbId : null;
      return { kid, id: map.byId.has(s.kbId) ? s.kbId : (kid && map.byKb.get(kid)) || map.resolve(n) };
    },
    // Partial review credit for the topics under a method just used correctly: their next review moves later, nothing else
    // changes (mastery, interval). Weak topics and topics last answered wrong get none: they need their own practice.
    _creditBelow(s, now) {
      const map = this._map();
      if (!map.list.length) return 0;
      const kbGraph = typeof KBPrereqs !== "undefined" ? KBPrereqs.load() : {};
      const top = this._topicOf(s, map, kbGraph).id;
      if (!top) return 0;
      const credit = new Map();
      let level = [top];
      this.REVIEW_CREDIT.forEach((f) => {
        level = level.flatMap((id) => map.byId.get(id).uses).filter((id) => id !== top && !credit.has(id));
        level.forEach((id) => credit.set(id, f));
      });
      if (!credit.size) return 0;
      let n = 0;
      for (const x of this.mechs.values()) {
        if (x === s || !x.dueAt || !x.reps || !(x.attempts > 0) || x.mastery < this.WEAK_THRESHOLD) continue;
        const f = credit.get(this._topicOf(x, map, kbGraph).id);
        if (!f) continue;
        const due = Math.round(Math.min(now + f * x.intervalDays * this.DAY_MS, x.lastAt + this.REVIEW_CREDIT_MAX * x.intervalDays * this.DAY_MS));
        if (due > x.dueAt) { x.dueAt = due; n++; }
      }
      return n;
    },

    // Record a completed lesson (Rule 5: only enters confirmedKnown when student explicitly confirms)
    markLessonCompleted(name, kbId, confirmKnown, now) {
      const id = typeof Hub !== "undefined" ? Hub.idFor(name) : ("m-" + this._norm(name).replace(/ /g, "-"));
      const s = this.stateFor(id, name);
      if (kbId) s.kbId = kbId;
      s.completedLesson = true;
      if (s.attempts === 0) s.mastery = Math.max(s.mastery, 0.55);
      s.lastAt = now || Date.now();
      s.intervalDays = 1;
      s.dueAt = s.lastAt + this.DAY_MS;
      if (confirmKnown) {
        const n = this._norm(name);
        if (n) this.confirmedKnown.add(n);
        if (s.kbId) this.confirmedKnown.add(s.kbId);
      }
      this.saveSoon();
      if (typeof renderHubSoon === "function") renderHubSoon();
      return s;
    },

    // Result of a placement test. Kept apart from the practised methods: nothing recorded before is changed.
    setPlacement(p) {
      this.placement = p || null;
      this.saveSoon();
      if (typeof renderHubSoon === "function") renderHubSoon();
    },

    recordMistake(tag, sampleText, source, now) {
      if (!tag) return null;
      const t = now || Date.now();
      let m = this.mistakes.get(tag);
      if (!m) {
        m = { tag, count: 0, lastAt: 0, recent: [], examples: [] };
        this.mistakes.set(tag, m);
      }
      m.count += 1;
      m.lastAt = t;
      m.recent = m.recent.concat([t]).slice(-30);
      if (sampleText) {
        const clean = String(sampleText).trim().slice(0, 220);
        if (clean && !m.examples.some((e) => e.text === clean)) {
          m.examples = [{ text: clean, source: source || "", at: t }].concat(m.examples).slice(0, 6);
        }
      }
      this.saveSoon();
      return m;
    },

    // Map free text / mechanic names to Hub mechanic ids via Hub.findByName & Hub.norm
    matchMechanicIds(text, fallbackIds) {
      const out = [];
      const seen = new Set();
      const add = (id) => { if (id && !seen.has(id)) { seen.add(id); out.push(id); } };
      const nt = this._norm(text);
      if (nt && typeof Hub !== "undefined" && Hub.mechs) {
        const exact = Hub.findByName(text);
        if (exact) add(exact.id);
        for (const m of Hub.mechs.values()) {
          const nm = this._norm(m.name);
          if (nm.length >= 4 && nt.includes(nm)) add(m.id);
        }
      }
      if (!out.length && Array.isArray(fallbackIds)) fallbackIds.forEach(add);
      return out;
    },

    recordPracticeResult(R, item, level, score, hints) {
      const ids = this.matchMechanicIds((item && item.q) || "", (R && R.mechMap) || []);
      ids.slice(0, 3).forEach((id) => {
        const m = typeof Hub !== "undefined" && Hub.mechs.get(id);
        this.recordSignal(id, { score, level: level || "apply", hints: hints || 0, name: m && m.name });
      });
    },

    recordGradeResult(R, result) {
      if (!result || !Array.isArray(result.parts)) return;
      result.parts.forEach((p) => {
        const max = Number(p.max || 0);
        if (max <= 0) return;
        const sc = this._clamp(Number(p.score != null ? p.score : p.awarded || 0) / max, 0, 1);
        const text = (p.items || []).map((i) => i.idea || "").join(" ") + " " + (p.route || "");
        const ids = this.matchMechanicIds(text, (R && R.mechMap) || []);
        ids.slice(0, 3).forEach((id) => {
          const m = typeof Hub !== "undefined" && Hub.mechs.get(id);
          this.recordSignal(id, { score: sc, level: "grade", name: m && m.name });
        });
      });
    },

    recordGwResult(test, st) {
      if (!st || !st.result || !Array.isArray(st.result.questions)) return;
      st.result.questions.forEach((Q) => (Q.parts || []).forEach((P) => {
        const max = Number(P.max || 0);
        if (max <= 0) return;
        const sc = this._clamp(Number(P.awarded || 0) / max, 0, 1);
        const text = (P.items || []).map((i) => i.idea || "").join(" ") + " " + (P.route || "");
        const ids = this.matchMechanicIds(text, []);
        ids.slice(0, 2).forEach((id) => {
          const m = typeof Hub !== "undefined" && Hub.mechs.get(id);
          this.recordSignal(id, { score: sc, level: "grade", name: m && m.name });
        });
      }));
    },

    recordCoachVerdict(R, verdict, hints) {
      const map = { right: 1, other_route: 1, partly: 0.5, wrong: 0, stuck: 0 };
      if (!(verdict in map)) return;
      const ids = (R && Array.isArray(R.mechMap)) ? R.mechMap.slice(0, 2) : [];
      ids.forEach((id) => {
        const m = typeof Hub !== "undefined" && Hub.mechs.get(id);
        this.recordSignal(id, { score: map[verdict], level: "coach", hints: hints || 0, name: m && m.name });
      });
    },

    isDue(id, now) {
      const s = this.mechs.get(id);
      if (!s || !s.dueAt) return false;
      return s.dueAt <= (now || Date.now());
    },

    masteryOf(id) {
      const s = this.mechs.get(id);
      return s ? s.mastery : null;
    },

    // Compute known, weak, due, and frontier sets (0 Claude calls)
    sets(opts) {
      const o = opts || {};
      const now = o.now || Date.now();
      const bgText = o.bgText != null ? String(o.bgText) : (typeof el !== "undefined" && el.background ? String(el.background.value || "") : "");
      const known = new Set([...this.confirmedKnown]);
      const knownKbIds = new Set();
      const kbGraph = (o.kbGraph) || (typeof KBPrereqs !== "undefined" ? KBPrereqs.load() : {});

      // 1. Parse "What I've learnt" against KB theorem names
      const bgNorm = this._norm(bgText);
      if (bgNorm) {
        Object.entries(kbGraph).forEach(([kid, info]) => {
          if (!info) return;
          const en = this._norm(info.en);
          const vi = this._norm(info.vi);
          if ((en.length >= 5 && bgNorm.includes(en)) || (vi.length >= 5 && bgNorm.includes(vi))) {
            known.add(kid); knownKbIds.add(kid);
            if (en) known.add(en);
            if (vi) known.add(vi);
          }
        });
        // Also split comma/semicolon tokens in bgText
        bgText.split(/[,;\n·•]+/).forEach((tok) => {
          const nt = this._norm(tok);
          if (nt.length >= 3) {
            known.add(nt);
            if (typeof KBPrereqs !== "undefined") {
              const kid = KBPrereqs.resolveId(tok);
              if (kid) { known.add(kid); knownKbIds.add(kid); }
            }
          }
        });
      }

      // 2. Completed lessons + high-mastery mechanics
      const weak = [];
      const due = [];
      for (const s of this.mechs.values()) {
        const nm = this._norm(s.name);
        if (s.completedLesson || (s.attempts > 0 && s.mastery >= this.KNOWN_THRESHOLD)) {
          known.add(s.id);
          if (nm) known.add(nm);
          if (s.kbId) { known.add(s.kbId); knownKbIds.add(s.kbId); }
        }
        if (s.attempts > 0 && s.mastery < this.WEAK_THRESHOLD) {
          weak.push(s);
        }
        if (s.dueAt > 0 && s.dueAt <= now) {
          due.push(s);
        }
      }
      weak.sort((a, b) => a.mastery - b.mastery || b.wrong - a.wrong);
      due.sort((a, b) => a.dueAt - b.dueAt || a.mastery - b.mastery);

      // 3. Frontier: methods NOT known whose prerequisites ARE all known
      const isKnownId = (kid) => {
        if (known.has(kid) || knownKbIds.has(kid)) return true;
        const info = kbGraph[kid];
        if (!info) return false;
        return known.has(this._norm(info.en)) || known.has(this._norm(info.vi));
      };
      const frontier = [];
      const theoremReady = (kid, info) => info && !isKnownId(kid) && (info.uses || []).length > 0 && info.uses.every((d) => isKnownId(d));
      const pushTheorem = (kid, info) => frontier.push({ id: kid, en: info.en, vi: info.vi, uses: info.uses, tags: info.tags || [] });
      const map = o.topicMap ? Object.assign(Object.create(TopicMap), { list: null }).use(o.topicMap, (x) => this._norm(x)) : TopicMap.load((x) => this._norm(x));
      let topics = null;
      if (map.list.length) {
        topics = this._topicSets(map, kbGraph, bgText, o.noPlacement ? null : this.placement);
        // Topics the student named, learnt or mastered count with their theorems
        topics.named.forEach((id) => { known.add(id); map.byId.get(id).kb.forEach((k) => known.add(k)); });
        topics.known.forEach((id) => known.add(id));
        topics.placed.forEach((id) => map.byId.get(id).kb.forEach((k) => known.add(k)));
        this._topicFrontier(map, topics, !o.noPlacement && this.placement ? this.placement.goal : null).forEach((t) => {
          // A topic that is one KB theorem keeps the theorem's id and name (saved lessons are found by them)
          const kid = t.kb.length === 1 && kbGraph[t.kb[0]] ? t.kb[0] : null;
          if (kid && known.has(kid) && !topics.weak.has(t.id)) return;
          const nm = kid ? kbGraph[kid] : t;
          frontier.push({ id: kid || t.id, en: nm.en, vi: nm.vi, uses: t.uses, tags: kid ? nm.tags || [] : [t.strand], topic: t.id, grade: t.grade, exam: t.exam });
        });
        // Then the theorems still missing inside topics the student already knows
        Object.entries(kbGraph).forEach(([kid, info]) => {
          const tid = map.byKb.get(kid);
          if ((!tid || topics.known.has(tid)) && theoremReady(kid, info)) pushTheorem(kid, info);
        });
      } else {
        Object.entries(kbGraph).forEach(([kid, info]) => { if (theoremReady(kid, info)) pushTheorem(kid, info); });
      }
      // Also check any custom lessons with their own prerequisite lists
      (o.lessons || []).forEach((ls) => {
        if (!ls || !ls.name) return;
        const ln = this._norm(ls.name);
        if (known.has(ln) || (ls.kbId && isKnownId(ls.kbId))) return;
        const deps = ls.prereqs || [];
        if (deps.length > 0 && deps.every((d) => known.has(this._norm(d)) || isKnownId(d))) {
          frontier.push({ id: ls.kbId || ln, en: ls.name, vi: ls.name, uses: deps, tags: ["lesson"] });
        }
      });
      return { known, weak, due, frontier, topics };
    },

    // Topic-map view of the student. named: said, learnt or mastered; known: named + topics seen through their theorems;
    // implied: every topic under a known one; weak: practised with low mastery (never counted as known).
    // placed: known only through the placement test (also in known).
    _topicSets(map, kbGraph, bgText, placement) {
      const named = new Set(), known = new Set(), weak = new Set(), kbSure = new Set(), placed = new Set();
      const denied = new Set(), work = new Map();   // work: topic -> practised answers and their mastery
      // "chưa học X", "weak at Y": what follows is not known
      const said = " " + this._norm(String(bgText || "").toLowerCase().normalize("NFC")
        .replace(/(chưa|không (biết|nhớ|hiểu|rành)|(?<!chủ )yếu|\bnot\b|n't\b|n’t\b|\bnever\b|\bweak\b)[^.;\n]*?(?=đã |nhưng|\bbut\b|[.;\n]|$)/g, (no) => { if (placement) map.find(this._norm(no)).forEach((id) => denied.add(id)); return " . "; })) + " ";
      if (said.trim()) {
        map.find(said.trim()).forEach((id) => named.add(id));
        Object.entries(kbGraph).forEach(([kid, info]) => {
          if (info && [info.en, info.vi].some((nm) => { const n = this._norm(nm); return n.length >= 5 && said.includes(" " + n + " "); })) kbSure.add(kid);
        });
      }
      this.confirmedKnown.forEach((k) => {
        if (map.byId.has(k)) named.add(k);
        else if (kbGraph[k]) kbSure.add(k);
        else { const id = map.resolve(this._norm(k)); if (id) named.add(id); }
      });
      for (const s of this.mechs.values()) {
        const good = s.completedLesson || (s.attempts > 0 && s.mastery >= this.KNOWN_THRESHOLD);
        const bad = s.attempts > 0 && s.mastery < this.WEAK_THRESHOLD;
        if (!good && !bad && !(placement && s.attempts > 0)) continue;
        const { kid, id } = this._topicOf(s, map, kbGraph);
        if (id && s.attempts > 0) {
          const o = work.get(id) || { n: 0, sum: 0 };
          o.n += s.attempts; o.sum += s.attempts * s.mastery;
          work.set(id, o);
        }
        if (!good && !bad) continue;
        if (bad) { if (id) weak.add(id); }
        else if (kid) kbSure.add(kid);
        else if (id) named.add(id);
      }
      weak.forEach((id) => named.delete(id));
      named.forEach((id) => known.add(id));
      // Knowing at least half of a topic's theorems counts as knowing the topic
      map.list.forEach((t) => {
        if (t.kb.length && !weak.has(t.id) && 2 * t.kb.filter((k) => kbSure.has(k)).length >= t.kb.length) known.add(t.id);
      });
      // The placement test fills in what the student's words and work leave open, weighed against the work on the same topic
      if (placement) {
        const est = (id, p) => { const o = work.get(id) || { n: 0, sum: 0 }; return (this.PLACEMENT_WEIGHT * p + o.sum) / (this.PLACEMENT_WEIGHT + o.n); };
        Object.entries(placement.weak || {}).forEach(([id, p]) => { if (map.byId.has(id) && !known.has(id) && est(id, p) < this.WEAK_THRESHOLD) weak.add(id); });
        Object.entries(placement.known || {}).forEach(([id, p]) => {
          if (map.byId.has(id) && !known.has(id) && !weak.has(id) && !denied.has(id) && est(id, p) >= this.KNOWN_THRESHOLD) { known.add(id); placed.add(id); }
        });
      }
      const implied = map.below(known);
      known.forEach((id) => implied.delete(id));
      weak.forEach((id) => implied.delete(id));
      return { named, known, implied, weak, placed };
    },

    // Topics not known whose direct prerequisites are all known: often examined and near the student's level first.
    // goal (from the placement test): the weight for that exam
    _topicFrontier(map, sets, goal) {
      const exam = (t) => (goal === "so" ? t.examSo : goal === "ptnk" ? t.examPtnk : t.exam);
      const has = (id) => sets.known.has(id) || sets.implied.has(id);
      let level = 0;
      sets.known.forEach((id) => { level = Math.max(level, map.level(map.byId.get(id))); });
      const score = (t) => map.WEIGHT[exam(t)] - 0.5 * Math.abs(map.level(t) - level);
      return map.list.map((t, i) => ({ t, i, s: score(t) }))
        .filter(({ t }) => !has(t.id) && t.uses.length > 0 && t.uses.every(has))
        .sort((a, b) => b.s - a.s || a.i - b.i)
        .map(({ t }) => t);
    },

    exportData() {
      const data = {
        version: this.VERSION,
        mechs: [...this.mechs.values()].slice(-this.MAX_MECHS),
        mistakes: [...this.mistakes.values()].slice(-this.MAX_MISTAKES),
        confirmedKnown: [...this.confirmedKnown]
      };
      if (this.placement) data.placement = this.placement;
      return data;
    },

    saveSoon() {
      if (typeof Store === "undefined" || Store.mode === "none") return;
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        const payload = this.exportData();
        while (payload.mechs.length > 20 && byteSize(payload) > this.MAX_BYTES) payload.mechs.shift();
        Store.setKV("learner-v1", payload);
      }, 400);
    }
  };
