  // ---------- learner model (Job 11): mastery (BKT/Elo) + SM-2 spaced repetition + frontier (0 Claude calls) ----------
  const Learner = {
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

      this.saveSoon();
      if (typeof renderHubSoon === "function") renderHubSoon();
      return s;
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
      Object.entries(kbGraph).forEach(([kid, info]) => {
        if (!info || isKnownId(kid)) return;
        const deps = info.uses || [];
        if (deps.length > 0 && deps.every((d) => isKnownId(d))) {
          frontier.push({ id: kid, en: info.en, vi: info.vi, uses: deps, tags: info.tags || [] });
        }
      });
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
      return { known, weak, due, frontier };
    },

    exportData() {
      return {
        version: this.VERSION,
        mechs: [...this.mechs.values()].slice(-this.MAX_MECHS),
        mistakes: [...this.mistakes.values()].slice(-this.MAX_MISTAKES),
        confirmedKnown: [...this.confirmedKnown]
      };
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
