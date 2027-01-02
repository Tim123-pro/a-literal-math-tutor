  // ---------- personalized homework builder (Job 15): "Bài tập về nhà / Today's homework" ----------
  var Homework = {
    VERSION: 1,
    MAX_SETS: 20,
    MAX_BYTES: 200000,
    sets: [],
    activeId: null,
    minutes: 20,
    dueDate: "",
    busy: false,
    statusMsg: "",
    saveTimer: null,

    _defaultDue() {
      const d = new Date(Date.now() + 86400000);
      return d.toISOString().slice(0, 10);
    },

    _norm(s) {
      if (typeof Hub !== "undefined" && Hub && Hub.norm) return Hub.norm(s);
      return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
        .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    },

    _qNorm(s) {
      return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
        .replace(/\$/g, "").toLowerCase().replace(/[^a-z0-9=+\-*/^()]+/g, " ").trim();
    },

    _engineKey(eng) {
      if (!eng || typeof eng !== "object") return "";
      const k = String(eng.kind || "").toLowerCase();
      const g = String(eng.goal || "").replace(/\s+/g, "").toLowerCase();
      const v = Array.isArray(eng.vars) ? eng.vars.join(",") : "";
      const gv = Array.isArray(eng.given) ? eng.given.join(";").replace(/\s+/g, "") : "";
      return k && g ? (k + "|" + v + "|" + g + "|" + gv) : "";
    },

    async init() {
      this.sets = [];
      if (!this.dueDate) this.dueDate = this._defaultDue();
      if (typeof Store === "undefined" || !Store || Store.mode === "none") return;
      try {
        const res = await Store.readKV("homework-v1");
        const v = res && res.ok ? res.v : null;
        if (v && v.version === this.VERSION && Array.isArray(v.sets)) {
          this.sets = v.sets.slice(0, this.MAX_SETS).filter((x) => x && x.id && Array.isArray(x.items));
        }
      } catch (e) {}
    },

    saveSoon() {
      if (typeof Store === "undefined" || !Store || Store.mode === "none") return;
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        const arr = this.sets.slice(0, this.MAX_SETS);
        while (arr.length > 2 && typeof byteSize === "function" && byteSize({ version: this.VERSION, sets: arr }) > this.MAX_BYTES) {
          arr.pop();
        }
        Store.setKV("homework-v1", { version: this.VERSION, sets: arr });
      }, 400);
    },

    // Recent success rate from saved homework sets + Learner to target 70-85% difficulty
    recentSuccessRate() {
      let got = 0, total = 0;
      this.sets.slice(0, 5).forEach((s) => {
        (s.items || []).forEach((it, i) => {
          const a = s.answers && s.answers[i];
          if (a && a.result) {
            total += Number(it.marks) || 1;
            got += Number(a.result.score || 0);
          }
        });
      });
      if (total >= 3) return got / total;
      const L = typeof Learner !== "undefined" ? Learner : null;
      if (L && L.mechs && L.mechs.size) {
        let sum = 0, n = 0;
        for (const m of L.mechs.values()) { if (m.attempts > 0) { sum += m.mastery; n++; } }
        if (n) return sum / n;
      }
      return 0.78;
    },

    // Adaptive target difficulty band (keep student in 70-85% sweet spot)
    targetBand() {
      const r = this.recentSuccessRate();
      if (r < 0.70) return { base: "know", mid: "understand", rate: r, shift: "easier" };
      if (r > 0.85) return { base: "apply", mid: "apply", rate: r, shift: "harder" };
      return { base: "understand", mid: "apply", rate: r, shift: "steady" };
    },

    // Build interleaved composition plan from Learner + Lessons + Mistakes
    planComposition(minutes, opts) {
      const o = opts || {};
      const mins = Number(minutes) || 20;
      const total = mins <= 10 ? 4 : (mins <= 20 ? 7 : 12);
      const bgText = o.bgText != null ? o.bgText : ((typeof el !== "undefined" && el && el.background) ? el.background.value : "");
      const L = typeof Learner !== "undefined" ? Learner : null;
      const sets = L ? L.sets({ bgText }) : { known: new Set(), weak: [], due: [], frontier: [] };
      const band = this.targetBand();

      // Newest lesson (if completed or active)
      const lsList = (o.lessons) || (typeof Lessons !== "undefined" && Lessons && Lessons.list) || [];
      const newestLesson = lsList.find((x) => x && x.completed) || lsList[0] || null;

      // Due / weak mechanics
      const reviewPool = [];
      const seenRev = new Set();
      (sets.due || []).concat(sets.weak || []).forEach((m) => {
        if (m && m.id && !seenRev.has(m.id)) { seenRev.add(m.id); reviewPool.push(m); }
      });

      // Repeating or top mistake tags
      const repTags = (typeof Mistakes !== "undefined" && Mistakes && Mistakes.repeatingTags)
        ? Mistakes.repeatingTags(14, 2)
        : [];
      const mistakePool = repTags.length ? repTags : (L && L.mistakes ? [...L.mistakes.values()].sort((a, b) => b.count - a.count) : []);

      // Slot counts: 1 challenge, remaining split ~50% newest lesson, ~30% due/weak, ~20% mistake drill
      const rem = Math.max(1, total - 1);
      let nDrill = mistakePool.length ? Math.max(1, Math.round(rem * 0.2)) : 0;
      let nLesson = newestLesson ? Math.max(1, Math.round(rem * 0.5)) : 0;
      let nReview = Math.max(0, rem - nLesson - nDrill);
      if (!reviewPool.length && nReview > 0) {
        if (newestLesson) { nLesson += nReview; nReview = 0; }
      }
      while (nLesson + nReview + nDrill > rem) {
        if (nLesson > 1) nLesson--;
        else if (nReview > 0) nReview--;
        else if (nDrill > 0) nDrill--;
        else break;
      }
      while (nLesson + nReview + nDrill < rem) {
        if (reviewPool.length) nReview++;
        else if (newestLesson) nLesson++;
        else nReview++;
      }

      const lessonSlots = [];
      for (let i = 0; i < nLesson; i++) {
        lessonSlots.push({
          bucket: "lesson",
          topic: newestLesson ? newestLesson.method : "Core review",
          kbId: newestLesson ? newestLesson.kbId : null,
          lesson: newestLesson,
          level: i === 0 ? band.base : band.mid
        });
      }
      const reviewSlots = [];
      for (let i = 0; i < nReview; i++) {
        const m = reviewPool.length ? reviewPool[i % reviewPool.length] : null;
        reviewSlots.push({
          bucket: "review",
          topic: m ? m.name : "Core known skills",
          mechId: m ? m.id : null,
          kbId: m ? m.kbId : null,
          level: i % 2 === 0 ? band.base : band.mid
        });
      }
      const drillSlots = [];
      for (let i = 0; i < nDrill; i++) {
        const mk = mistakePool[i % mistakePool.length];
        drillSlots.push({
          bucket: "drill",
          topic: mk ? mk.tag : "arithmetic",
          tag: mk ? mk.tag : "arithmetic",
          level: "understand"
        });
      }

      // Interleave (round-robin across buckets, NEVER grouped by topic!)
      const interleaved = [];
      const queues = [lessonSlots, reviewSlots, drillSlots].filter((q) => q.length);
      while (queues.some((q) => q.length)) {
        for (let qi = 0; qi < queues.length; qi++) {
          if (queues[qi].length) interleaved.push(queues[qi].shift());
        }
      }

      // Add 1 challenge item (hard) near the end
      const chalTopic = (newestLesson && newestLesson.method) || (reviewPool[0] && reviewPool[0].name) || "Synthesis challenge";
      interleaved.push({
        bucket: "challenge",
        topic: chalTopic,
        mechId: reviewPool[0] ? reviewPool[0].id : null,
        level: "hard"
      });

      return {
        total: interleaved.length,
        counts: { lesson: nLesson, review: nReview, drill: nDrill, challenge: 1 },
        band,
        slots: interleaved
      };
    },

    // Check knowledge bound for a single homework item against known ∪ completedLessons (Rule 5)
    isInsideKnowledgeBound(item, bgText) {
      if (!String(bgText || "").trim() || typeof KBPrereqs === "undefined") return true;
      const L = typeof Learner !== "undefined" ? Learner : null;
      const sets = L ? L.sets({ bgText }) : { known: new Set() };
      const allowed = new Set(sets.known);
      const lsList = (typeof Lessons !== "undefined" && Lessons && Lessons.list) || [];
      lsList.forEach((ls) => {
        if (ls && ls.completed) {
          allowed.add(this._norm(ls.method));
          if (ls.kbId) allowed.add(ls.kbId);
        }
      });
      const graph = KBPrereqs.load();
      const stack = [...allowed];
      while (stack.length) {
        const u = stack.pop();
        (graph[u] && graph[u].uses || []).forEach((d) => { if (!allowed.has(d)) { allowed.add(d); stack.push(d); } });
      }
      const corpus = this._norm((item.q || "") + " " + (item.solution || ""));
      for (const [id, info] of Object.entries(graph)) {
        if (!info || allowed.has(id)) continue;
        const en = this._norm(info.en), vi = this._norm(info.vi);
        if (allowed.has(en) || allowed.has(vi)) continue;
        if ((en.length >= 10 && corpus.includes(en)) || (vi.length >= 10 && corpus.includes(vi))) {
          return false;
        }
      }
      return true;
    },

    // Collect already-seen normalized question texts & engine keys from prior homework sets
    _seenKeys() {
      const qSet = new Set(), eSet = new Set();
      this.sets.forEach((s) => {
        (s.items || []).forEach((it) => {
          const nq = this._qNorm(it.q);
          if (nq) qSet.add(nq);
          const ek = this._engineKey(it.engine);
          if (ek) eSet.add(ek);
        });
      });
      return { qSet, eSet };
    },

    // Cheapest-first fill: (1) Job 13 Variants (0 calls), (2) stored unseen items (0 calls), (3) 1 batched Claude call
    async buildToday(opts) {
      const o = opts || {};
      if (this.busy) return null;
      const vi = o.vi !== undefined ? o.vi : (typeof uiVi === "function" ? uiVi() : false);
      const lang = o.lang || (typeof LANGS !== "undefined" && el && el.lang ? LANGS[el.lang.value] : null) || (vi ? "Vietnamese" : "English");
      const bgText = o.bgText != null ? o.bgText : ((typeof el !== "undefined" && el && el.background) ? el.background.value : "");
      const mins = Number(o.minutes || this.minutes) || 20;
      const due = o.dueDate || this.dueDate || this._defaultDue();
      const plan = this.planComposition(mins, { bgText, lessons: o.lessons });

      this.busy = true;
      this.statusMsg = vi
        ? "Đang soạn bài tập hôm nay (ưu tiên biến thể engine & kho bài đã lưu)…"
        : "Building today's homework (preferring engine variants & stored items)…";
      this.renderHubSection();

      const t0 = Date.now();
      const { qSet, eSet } = this._seenKeys();
      const acceptItem = (it) => {
        if (!it || !it.q) return false;
        const nq = this._qNorm(it.q);
        const ek = this._engineKey(it.engine);
        if (nq && qSet.has(nq)) return false;
        if (ek && eSet.has(ek)) return false;
        if (!this.isInsideKnowledgeBound(it, bgText)) return false;
        if (nq) qSet.add(nq);
        if (ek) eSet.add(ek);
        return true;
      };

      const filled = new Array(plan.slots.length).fill(null);

      try {
        // --- PASS 1: Job 13 Engine Variants (0 Claude calls, 100% engine-verified) ---
        if (typeof Variants !== "undefined" && Variants && Variants.fromTemplate && typeof ALG !== "undefined" && ALG.state !== "failed") {
          for (let i = 0; i < plan.slots.length; i++) {
            const sl = plan.slots[i];
            let tpl = null;
            if (sl.bucket === "drill" && typeof Mistakes !== "undefined" && Mistakes) {
              const meta = Mistakes.tagMeta(sl.tag);
              if (meta && meta.variantTemplate) tpl = meta.variantTemplate;
            } else if (Variants.findTemplate) {
              tpl = Variants.findTemplate({ mechId: sl.mechId, topic: sl.topic });   // stored templates only: no Claude call
            }
            if (tpl) {
              try {
                const res = await Variants.fromTemplate(tpl, 2, (Date.now() + i * 97) % 100000);
                const cand = Array.isArray(res) ? res.find((v) => v && v.q && !v.answer_only) : null;
                if (cand) {
                  const item = {
                    bucket: sl.bucket, topic: sl.topic, mechId: sl.mechId || null, tag: sl.tag || null,
                    level: sl.level, marks: sl.level === "hard" ? 2 : 1, source: "variant",
                    q: cand.q, answer: cand.answer || "", solution: cand.solution || "",
                    hints: [], engine: cand.engine || null, keyCheck: "checked"
                  };
                  if (acceptItem(item)) filled[i] = item;
                }
              } catch (e) {}
            }
          }
        }

        // --- PASS 2: Stored unseen items (0 Claude calls) ---
        // Gather stored pools: (a) Lesson mini-check/examples, (b) Hub mech.extra, (c) Mistakes curated drills
        const storedByTopic = [];
        if (typeof Hub !== "undefined" && Hub && Hub.mechs) {
          for (const m of Hub.mechs.values()) {
            (m.extra || []).forEach((ex) => {
              if (ex && ex.q) storedByTopic.push({
                mechId: m.id, topic: m.name, q: ex.q, answer: ex.answer || "", solution: ex.sol || ex.solution || "",
                hints: ex.hint ? [ex.hint] : (ex.hints || []), engine: ex.engine || null, source: "stored"
              });
            });
          }
        }
        const lsList = (o.lessons) || (typeof Lessons !== "undefined" && Lessons && Lessons.list) || [];
        lsList.forEach((ls) => {
          (ls.mini_check || []).forEach((mc) => {
            if (mc && mc.q && mc.type !== "mcq") {
              storedByTopic.push({
                topic: ls.method, q: mc.q, answer: mc.answer || "", solution: mc.solution || "",
                hints: mc.hints || [], engine: mc.engine || null, keyCheck: mc.keyCheck || "unchecked", source: "stored"
              });
            }
          });
        });

        for (let i = 0; i < plan.slots.length; i++) {
          if (filled[i]) continue;
          const sl = plan.slots[i];
          if (sl.bucket === "drill" && typeof Mistakes !== "undefined" && Mistakes) {
            const meta = Mistakes.tagMeta(sl.tag);
            const pool = meta && meta.drills ? meta.drills : [];
            for (const d of pool) {
              const item = {
                bucket: "drill", topic: vi ? meta.vi : meta.en, tag: sl.tag, rule: vi ? meta.ruleVi : meta.ruleEn,
                level: sl.level, marks: 1, source: "drill_seed",
                q: vi ? d.qVi : d.qEn, answer: d.answer, solution: vi ? d.solutionVi : d.solutionEn,
                hints: [vi ? meta.ruleVi : meta.ruleEn], engine: d.engine || null, keyCheck: d.engine ? "unchecked" : "n/a"
              };
              if (acceptItem(item)) { filled[i] = item; break; }
            }
          }
          if (!filled[i] && storedByTopic.length) {
            const tNorm = this._norm(sl.topic);
            const matchIdx = storedByTopic.findIndex((st) =>
              (sl.mechId && st.mechId === sl.mechId) || (tNorm && this._norm(st.topic).includes(tNorm.split(" ")[0]))
            );
            if (matchIdx >= 0) {
              const st = storedByTopic[matchIdx];
              const item = Object.assign({
                bucket: sl.bucket, mechId: sl.mechId || st.mechId || null, tag: sl.tag || null,
                level: sl.level, marks: sl.level === "hard" ? 2 : 1, keyCheck: st.keyCheck || "unchecked"
              }, st);
              if (acceptItem(item)) { filled[i] = item; storedByTopic.splice(matchIdx, 1); }
            }
          }
        }

        // Verify any stored/seed items with `.engine` via ALG.run before showing (Rule 3)
        const preItems = filled.filter((it) => it && it.engine && it.keyCheck !== "checked");
        if (preItems.length && typeof ALG !== "undefined" && ALG && ALG.state !== "failed" && typeof claimFor === "function") {
          const preTasks = preItems.map((it, idx) => {
            const cl = claimFor(it.engine, it.answer);
            return Object.assign({ id: "hp" + idx }, it.engine, cl ? { claim: cl } : {});
          });
          try {
            const out = await ALG.run({ mode: "solve", tasks: preTasks, seconds: Math.min(25, 5 + 3 * preTasks.length) }, 60000);
            preItems.forEach((it, idx) => {
              const r = out && out.results && out.results[idx];
              if (!r) return;
              const cc = r.claim_check;
              const bad = (r.status === "false") || (cc && ((cc.invalid && cc.invalid.length) || cc.matches === false || cc.count_matches === false));
              const good = ["solved_exact", "proven", "value_exact", "value_proven", "value_recognised", "solved_recognised", "proven_none", "solved_search", "computed"].includes(r.status);
              const ev = extremumVerdict(it.engine, it.answer, r);
              it.keyCheck = (bad || ev === "mismatch") ? "wrong" : (good && (it.engine.kind !== "extremum" || ev === "match")) ? "checked" : "unchecked";
            });
          } catch (e) {}
          // Drop any refuted stored item so Pass 3 can replace it cleanly
          for (let i = 0; i < filled.length; i++) {
            if (filled[i] && filled[i].keyCheck === "wrong") filled[i] = null;
          }
        }

        // --- PASS 3: ONE batched Claude call ONLY for remaining missing slots ---
        const missingIdx = [];
        filled.forEach((it, i) => { if (!it) missingIdx.push(i); });
        const caller = o.askFn || (typeof sample !== "undefined" ? sample : null);
        if (missingIdx.length && caller) {
          const slotDesc = missingIdx.map((si, k) => {
            const sl = plan.slots[si];
            return (k + 1) + ". bucket=" + sl.bucket + ", topic=\"" + sl.topic + "\", level=" + sl.level + ", marks=" + (sl.level === "hard" ? 2 : 1);
          }).join("\n");
          const prompt = [
            "Generate EXACTLY " + missingIdx.length + " personalized math homework items in ONE JSON response.",
            "STUDENT BACKGROUND (KNOWLEDGE BOUND — use ONLY these methods plus completed lessons, never unlearned advanced theorems): " + (bgText || "standard high-school algebra & geometry"),
            "LANGUAGE: Write questions, hints, and solutions in " + lang + ". Math in $...$.",
            "SLOTS TO FILL:",
            slotDesc,
            "",
            "For each item with an engine task, also give \"template\": the same item with 1-3 numbers replaced by {a}, {b}, {c} (q_template, solution_template, task) and their ranges, so new variants can be made later without you; else \"template\": null.",
            'OUTPUT only JSON inside <homework>...</homework>:',
            '<homework>{"items": [{"slot": 1, "level": "understand|apply|hard|know", "marks": 1, "q": "...", "hints": ["Direction hint", "Key step hint", "Nearly done hint"], "answer": "exact final answer", "solution": "complete solution using only known methods", "engine": {"kind": "equation|evaluate|extremum|prove|system|integer", "vars": [...], "goal": "SymPy expression", "given": []} or null, "template": {"q_template": "...", "solution_template": "...", "params": {"a": {"range": [1, 12], "type": "int"}}, "task": {...}} or null}]}</homework>'
          ].join("\n");
          try {
            const optsC = typeof lightOpts === "function" ? lightOpts({ effort: "medium", cache: false, schema: typeof SCHEMAS !== "undefined" ? SCHEMAS.homework : undefined }) : {};
            const res = await caller(prompt, optsC);
            const parsed = typeof parseJsonTag === "function" ? parseJsonTag(res.text, "homework") : null;
            const genItems = parsed && Array.isArray(parsed.items) ? parsed.items : [];

            // Engine-verify generated items (Rule 3: drop any wrong answer!)
            const engTasks = [], engMap = [];
            genItems.forEach((it, gi) => {
              if (it && it.engine && typeof it.engine === "object" && it.engine.kind && typeof claimFor === "function") {
                const cl = claimFor(it.engine, it.answer);
                engTasks.push(Object.assign({ id: "hg" + gi }, it.engine, cl ? { claim: cl } : {}));
                engMap.push(gi);
              }
            });
            if (engTasks.length && typeof ALG !== "undefined" && ALG && ALG.state !== "failed") {
              try {
                const out = await ALG.run({ mode: "solve", tasks: engTasks, seconds: Math.min(30, 6 + 3 * engTasks.length) }, 70000);
                engMap.forEach((gi, j) => {
                  const r = out && out.results && out.results[j];
                  if (!r) return;
                  const cc = r.claim_check;
                  const bad = (r.status === "false") || (cc && ((cc.invalid && cc.invalid.length) || cc.matches === false || cc.count_matches === false));
                  const good = ["solved_exact", "proven", "value_exact", "value_proven", "value_recognised", "solved_recognised", "proven_none", "solved_search", "computed"].includes(r.status);
                  const ev = extremumVerdict(genItems[gi].engine, genItems[gi].answer, r);
                  genItems[gi].keyCheck = (bad || ev === "mismatch") ? "wrong" : (good && (genItems[gi].engine.kind !== "extremum" || ev === "match")) ? "checked" : "unchecked";
                });
              } catch (e) {}
            }

            missingIdx.forEach((si, k) => {
              const g = genItems[k];
              const sl = plan.slots[si];
              if (!g || g.keyCheck === "wrong") return;
              const item = {
                bucket: sl.bucket, topic: sl.topic, mechId: sl.mechId || null, tag: sl.tag || null,
                level: g.level || sl.level, marks: Number(g.marks) || (sl.level === "hard" ? 2 : 1),
                source: "claude",
                q: g.q, answer: g.answer || "", solution: g.solution || "",
                hints: Array.isArray(g.hints) ? g.hints : [],
                engine: g.engine || null, keyCheck: g.keyCheck || (g.engine ? "unchecked" : "n/a")
              };
              if (acceptItem(item)) {
                filled[si] = item;
                // its template: later sets make variants of it with 0 Claude calls
                try { if (g.template && item.engine && typeof Variants !== "undefined" && Variants && Variants.remember) Variants.remember(item, g.template, { topic: sl.topic, mechId: sl.mechId || null }); } catch (e) {}
              }
            });
          } catch (e) {}
        }

        const finalItems = filled.filter((it) => it && it.keyCheck !== "wrong");
        const set = {
          id: "hw-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
          title: (vi ? "Bài tập ngày " : "Homework ") + new Date().toISOString().slice(0, 10),
          minutes: mins,
          dueDate: due,
          lang,
          createdAt: Date.now(),
          composition: plan.counts,
          band: plan.band,
          items: finalItems,
          answers: {},
          seconds: Math.round((Date.now() - t0) / 100) / 10
        };
        this.sets = [set].concat(this.sets).slice(0, this.MAX_SETS);
        this.activeId = set.id;
        this.statusMsg = "";
        this.saveSoon();
        return set;
      } finally {
        this.busy = false;
        this.renderHubSection();
      }
    },

    // Photo transcription for a homework item (reuses Claude image reading like Grade my work)
    async readItemPhoto(set, idx, file) {
      if (!set || !file || typeof sample === "undefined" || !sample) return;
      const A = (set.answers[idx] = set.answers[idx] || {});
      A.readingPhoto = true;
      this.renderHubSection();
      try {
        const dataUrl = await new Promise((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(fr.result);
          fr.onerror = rej;
          fr.readAsDataURL(file);
        });
        const img = { data: String(dataUrl).split(",")[1] || "", mediaType: file.type || "image/png" };
        const prompt = "Transcribe the student's handwritten math solution in this image verbatim using LaTeX ($...$). Output only the transcribed text.";
        const res = await sample(prompt, lightOpts({ effort: "low", images: [img], cache: false }));
        if (res && res.text) A.text = res.text.trim();
      } catch (e) {}
      A.readingPhoto = false;
      this.saveSoon();
      this.renderHubSection();
    },

    // Grade one homework item (exact match OR practiceGradePrompt + ALG.run engine override) -> updates Learner + Mistakes
    async gradeItem(set, idx, opts) {
      const it = set && set.items && set.items[idx];
      if (!it) return null;
      const A = (set.answers[idx] = set.answers[idx] || {});
      const text = String(A.text || "").trim();
      if (!text) return null;
      const vi = /vietnamese/i.test(String(set.lang || "")) || (typeof uiVi === "function" && uiVi());
      A.busy = true;
      this.renderHubSection();

      try {
        const exact = String(it.answer || "").replace(/\$/g, "").replace(/\s+/g, "").toLowerCase();
        const gotClean = text.replace(/\$/g, "").replace(/\s+/g, "").toLowerCase();
        let g = null;

        if (exact && exact !== "proof" && (gotClean === exact || gotClean.replace(",", ".") === exact)) {
          g = {
            score: Number(it.marks) || 1,
            verdict: "correct",
            feedback: vi ? "Chính xác!" : "Correct!",
            wrong_line: "",
            fix: "",
            next_step: vi ? "Tốt lắm — chuyển sang câu tiếp theo." : "Great work — move on to the next item.",
            missing: ""
          };
        } else {
          const caller = (opts && opts.askFn) || (typeof sample !== "undefined" ? sample : null);
          if (caller && typeof practiceGradePrompt === "function") {
            const res = await caller(practiceGradePrompt({ lang: set.lang || (vi ? "Vietnamese" : "English") }, it, text), lightOpts({ effort: "low", cache: false, schema: typeof SCHEMAS !== "undefined" ? SCHEMAS.result : undefined }));
            g = typeof parseJsonTag === "function" ? parseJsonTag(res.text, "result") : null;
          }
          if (!g) {
            g = {
              score: 0,
              verdict: "wrong",
              feedback: vi ? ("Đáp số đúng là $" + it.answer + "$.") : ("The correct answer is $" + it.answer + "$."),
              wrong_line: text.slice(0, 120),
              fix: it.solution || ("$" + it.answer + "$"),
              next_step: it.rule || (vi ? "Xem lại lời giải mẫu và thử bài tương tự." : "Review the worked solution and retry a similar item."),
              missing: it.rule || (vi ? "Sai đáp số cuối." : "Wrong final answer.")
            };
          }
          // Engine override on computable final answers (Rule 3)
          if (it.engine && typeof claimFor === "function" && typeof ALG !== "undefined" && ALG && ALG.state !== "failed") {
            const cl = claimFor(it.engine, g.final_answer || text);
            if (cl) {
              try {
                const out = await ALG.run({ mode: "solve", tasks: [Object.assign({ id: "hg" }, it.engine, { claim: cl })], seconds: 10 }, 30000);
                const r = out && out.results && out.results[0];
                const cc = r && r.claim_check;
                if (cc) {
                  const bad = (cc.invalid && cc.invalid.length) || cc.matches === false || cc.count_matches === false;
                  g.engine = bad ? "wrong" : "right";
                  if (bad && g.verdict === "correct") {
                    g.verdict = "partial";
                    g.score = Math.min(Number(g.score) || 0, Math.round((Number(it.marks) || 1) * 0.5 * 4) / 4);
                    g.wrong_line = g.wrong_line || text.slice(0, 120);
                  }
                }
              } catch (e) {}
            }
          }
        }

        g.score = Math.min(Number(it.marks) || 1, Math.max(0, Number(g.score) || 0));
        A.result = g;
        A.attempts = (A.attempts || 0) + 1;

        // Feed result back into Learner model (Job 11) and Mistake log (Job 14)
        const normScore = (Number(it.marks) || 1) ? (g.score / (Number(it.marks) || 1)) : 0;
        const L = typeof Learner !== "undefined" ? Learner : null;
        if (L && L.recordSignal) {
          const mechId = it.mechId || (typeof Hub !== "undefined" && Hub && Hub.idFor ? Hub.idFor(it.topic || "homework") : ("m-" + this._norm(it.topic || "homework")));
          L.recordSignal(mechId, { score: normScore, level: it.level || "apply", hints: A.hintsUsed || 0, name: it.topic || "Homework" });
        }
        if (normScore < 0.8 && typeof Mistakes !== "undefined" && Mistakes) {
          if (it.tag && L && L.recordMistake) {
            L.recordMistake(it.tag, g.wrong_line || g.missing || text.slice(0, 120), "homework");
          } else if (g.missing || g.wrong_line) {
            Mistakes.ingest([{ text: g.missing || g.wrong_line, kind: "" }], "homework", set.lang);
          }
        }
        if (normScore < 0.8) try { if (typeof FixLoop !== "undefined") FixLoop.fromHomework(it, A, g); } catch (e) {}

        this.saveSoon();
        return g;
      } finally {
        A.busy = false;
        this.renderHubSection();
      }
    },

    // Printable Worksheet PDF (questions only) and separate Answer-Key PDF (reusing 08-pdf.js)
    async _exportPdf(set, withKey, btn) {
      if (!set) return;
      const vi = /vietnamese/i.test(String(set.lang || "")) || (typeof uiVi === "function" && uiVi());
      const prev = btn ? btn.textContent : "";
      if (btn) { btn.disabled = true; btn.textContent = vi ? "Đang tạo PDF…" : "Making PDF…"; }
      const sheet = document.createElement("div");
      sheet.className = "pdfsheet";
      try {
        await Promise.all(PDF_LIBS.map(loadScript));
        const addEl = (cls, text) => { const d = document.createElement("div"); d.className = cls; d.textContent = text; sheet.appendChild(d); };
        const addMd = (md) => { const d = document.createElement("div"); d.className = "md"; d.innerHTML = mdToHtml(md, false, { noBreak: true }); sheet.appendChild(d); };
        addEl("pdf-title", withKey ? (vi ? "ĐÁP ÁN & HƯỚNG DẪN CHẤM" : "HOMEWORK ANSWER KEY") : (vi ? "PHIẾU BÀI TẬP VỀ NHÀ" : "HOMEWORK WORKSHEET"));
        addEl("pdf-sub", set.title + (set.dueDate ? (" · " + (vi ? "Hạn nộp: " : "Due: ") + set.dueDate) : "") + " · " + set.minutes + " min");
        const lines = [];
        (set.items || []).forEach((it, idx) => {
          lines.push("### " + (vi ? "Câu " : "Problem ") + (idx + 1) + " (" + (it.marks || 1) + (vi ? " điểm" : " pt") + " · " + (it.topic || "") + ")");
          lines.push(it.q || "", "");
          if (withKey) {
            lines.push("**" + (vi ? "Đáp số:" : "Answer:") + "** " + (it.answer || "—"), "");
            lines.push("**" + (vi ? "Lời giải:" : "Solution:") + "** " + (it.solution || ""), "");
          }
        });
        addMd(lines.join("\n"));
        document.body.appendChild(sheet);
        await pdfPrepareSheet(sheet);
        const pdf = pdfNew();
        const done = await pdfAddSheet(pdf, sheet);
        const n = pdf.getNumberOfPages();
        pdfNumberPages(pdf);
        const fname = (withKey ? (vi ? "dap-an-" : "answer-key-") : (vi ? "bai-tap-" : "worksheet-")) + pdfSlug(set.title, "homework") + ".pdf";
        window[withKey ? "__lastHwKeyPdf" : "__lastHwSheetPdf"] = { pages: n, blocks: done.blocks, name: fname };
        await pdfSave(pdf, fname, vi);
      } catch (e) {
        window.__lastHwPdfError = String((e && e.message) || e);
      } finally {
        sheet.remove();
        if (btn) { btn.disabled = false; btn.textContent = prev; }
      }
    },

    downloadWorksheetPdf(set, btn) { return this._exportPdf(set, false, btn); },
    downloadKeyPdf(set, btn) { return this._exportPdf(set, true, btn); },

    progressOf(set) {
      const items = (set && set.items) || [];
      let done = 0, got = 0, max = 0;
      items.forEach((it, i) => {
        max += Number(it.marks) || 1;
        const a = set.answers && set.answers[i];
        if (a && a.result) { done++; got += Number(a.result.score || 0); }
      });
      return { done, left: items.length - done, total: items.length, got, max };
    },

    renderHubSection() {
      const sec = typeof q === "function" ? q("#hubHomeworkSec") : null;
      if (!sec) return;
      const vi = typeof uiVi === "function" ? uiVi() : false;
      const lvlLabel = (lv) => vi
        ? ({ know: "Nhận biết", understand: "Thông hiểu", apply: "Vận dụng", hard: "Vận dụng cao" }[lv] || lv)
        : ({ know: "Know", understand: "Understand", apply: "Apply", hard: "Challenge" }[lv] || lv);

      const h = q("#hubHwTitle");
      if (h) h.textContent = vi ? "Bài tập về nhà" : "Homework";
      const btn = q("#hwBuildBtn");
      if (btn) {
        btn.textContent = vi ? "Giao bài tập hôm nay" : "Today's homework";
        btn.disabled = this.busy;
      }
      const cost = q("#hwCostNote");
      if (cost) cost.textContent = vi
        ? "Chi phí dự kiến: 0–1 lượt " + BRAND + " (ưu tiên biến thể engine & bài đã lưu, bám sát Những gì bạn đã học)."
        : "Estimated cost: 0–1 " + BRAND + " calls (prefers engine variants & stored items, strictly within What I've learnt).";
      const st = q("#hwStatus");
      if (st) st.textContent = this.statusMsg || "";
      const dueIn = q("#hwDueDate");
      if (dueIn && !dueIn.value) dueIn.value = this.dueDate || this._defaultDue();
      const minsSel = q("#hwMinutes");
      if (minsSel) minsSel.value = String(this.minutes || 20);

      const listEl = q("#hwList");
      if (!listEl) return;
      listEl.innerHTML = "";
      if (!this.sets.length) {
        const p = document.createElement("p");
        p.className = "footnote";
        p.textContent = vi
          ? "Chưa có phiếu bài tập nào. Chọn thời lượng (10 / 20 / 40 phút) và bấm Giao bài tập hôm nay."
          : "No homework sets yet. Choose 10 / 20 / 40 minutes and click Today's homework.";
        listEl.appendChild(p);
        return;
      }

      this.sets.forEach((set) => {
        const prog = this.progressOf(set);
        const card = document.createElement("article");
        card.className = "card hw-card";
        card.dataset.hwId = set.id;

        const top = document.createElement("div");
        top.className = "coach-actions";
        const ttl = document.createElement("strong");
        ttl.className = "grow";
        ttl.textContent = set.title + " (" + set.minutes + " min)";
        const dueB = document.createElement("span");
        dueB.className = "badge";
        dueB.textContent = (vi ? "Hạn: " : "Due: ") + (set.dueDate || "—");
        const progB = document.createElement("span");
        progB.className = prog.left === 0 ? "badge ok" : "badge";
        progB.textContent = vi
          ? ("Đã làm " + prog.done + "/" + prog.total + " · còn lại " + prog.left)
          : ("Done " + prog.done + "/" + prog.total + " · " + prog.left + " left");
        const isOpen = this.activeId === set.id;
        const tog = document.createElement("button");
        tog.type = "button"; tog.className = "ghost small";
        tog.textContent = isOpen ? (vi ? "Thu gọn" : "Hide") : (vi ? "Mở phiếu" : "Open");
        tog.addEventListener("click", () => { this.activeId = isOpen ? null : set.id; this.renderHubSection(); });
        top.append(ttl, dueB, progB, tog);
        card.appendChild(top);

        if (isOpen) {
          // Printable PDFs & optional Teacher/Class assignment hook (Job 17)
          const bar = document.createElement("div");
          bar.className = "coach-actions";
          const wsBtn = document.createElement("button");
          wsBtn.type = "button"; wsBtn.className = "ghost small"; wsBtn.dataset.act = "hw-worksheet-pdf";
          wsBtn.textContent = vi ? "In phiếu bài tập (PDF)" : "Worksheet PDF";
          wsBtn.addEventListener("click", () => this.downloadWorksheetPdf(set, wsBtn));
          const keyBtn = document.createElement("button");
          keyBtn.type = "button"; keyBtn.className = "ghost small"; keyBtn.dataset.act = "hw-key-pdf";
          keyBtn.textContent = vi ? "Tải đáp án riêng (PDF)" : "Answer-key PDF";
          keyBtn.addEventListener("click", () => this.downloadKeyPdf(set, keyBtn));
          bar.append(wsBtn, keyBtn);
          if (typeof gwAssignHomework === "function") {
            const clsBtn = document.createElement("button");
            clsBtn.type = "button"; clsBtn.className = "ghost small"; clsBtn.dataset.act = "hw-assign-class";
            clsBtn.textContent = vi ? "Giao bài tập cho lớp" : "Assign to class";
            clsBtn.addEventListener("click", () => gwAssignHomework(set));
            bar.appendChild(clsBtn);
          }
          card.appendChild(bar);

          // Items list (interleaved!)
          set.answers = set.answers || {};
          (set.items || []).forEach((it, idx) => {
            const box = document.createElement("div");
            box.className = "pr-item hw-item";
            box.dataset.bucket = it.bucket || "";
            box.dataset.level = it.level || "";

            const metaRow = document.createElement("div");
            metaRow.className = "coach-actions";
            const lbl = document.createElement("span");
            lbl.className = "badge";
            lbl.textContent = lvlLabel(it.level) + " · " + (it.marks || 1) + (vi ? "đ" : "pt");
            const topTag = document.createElement("span");
            topTag.className = "footnote grow";
            topTag.textContent = it.topic || "";
            const srcB = document.createElement("span");
            srcB.className = "badge" + (it.keyCheck === "checked" ? " ok" : "");
            srcB.textContent = it.keyCheck === "checked"
              ? (vi ? "Đã kiểm engine" : "Engine checked")
              : (it.source || "");
            metaRow.append(lbl, topTag, srcB);
            box.appendChild(metaRow);

            const qd = document.createElement("div");
            qd.className = "md";
            if (typeof setMD === "function") setMD(qd, "**" + (idx + 1) + ".** " + it.q);
            else qd.textContent = (idx + 1) + ". " + it.q;
            box.appendChild(qd);

            const A = (set.answers[idx] = set.answers[idx] || {});
            const ta = document.createElement("textarea");
            ta.rows = 2; ta.value = A.text || "";
            ta.placeholder = vi ? "Gõ lời giải / đáp số hoặc chụp ảnh bài làm…" : "Type your answer/solution or upload a photo…";
            ta.addEventListener("input", () => { A.text = ta.value; });

            const actRow = document.createElement("div");
            actRow.className = "coach-actions";
            const sub = document.createElement("button");
            sub.type = "button"; sub.className = "primary small"; sub.dataset.act = "hw-grade";
            sub.disabled = !!A.busy;
            sub.textContent = A.busy ? (vi ? "Đang chấm…" : "Grading…") : (vi ? "Nộp & chấm" : "Submit & grade");
            sub.addEventListener("click", () => this.gradeItem(set, idx));

            const phLbl = document.createElement("label");
            phLbl.className = "ghost small";
            phLbl.textContent = A.readingPhoto ? (vi ? "Đang đọc ảnh…" : "Reading photo…") : (vi ? "Chụp ảnh" : "Photo");
            const phIn = document.createElement("input");
            phIn.type = "file"; phIn.accept = "image/*"; phIn.hidden = true;
            phIn.addEventListener("change", () => {
              const f = phIn.files && phIn.files[0];
              if (f) this.readItemPhoto(set, idx, f);
            });
            phLbl.appendChild(phIn);
            actRow.append(sub, phLbl);

            // Hook for Job 16 (hint ladder, stuck coach, attempt-gated solution, explain-back)
            if (typeof HomeworkHints !== "undefined" && HomeworkHints && HomeworkHints.attachControls) {
              HomeworkHints.attachControls(box, actRow, set, it, idx, A, vi);
            }
            box.append(ta, actRow);

            // Review panel after grading: right/wrong, exact wrong line, fix, next step
            if (A.result) {
              const rev = document.createElement("div");
              rev.className = "card hw-review";
              const r = A.result;
              const isOk = r.verdict === "correct" || (it.marks && r.score >= it.marks);
              const lines = [
                (isOk ? (vi ? "**Đúng** " : "**Correct** ") : (vi ? "**Chưa đúng** " : "**Needs work** ")) +
                  "(" + r.score + "/" + (it.marks || 1) + "): " + (r.feedback || "")
              ];
              if (!isOk && (r.wrong_line || r.missing)) {
                lines.push((vi ? "- **Dòng sai / thiếu:** " : "- **Wrong / missing line:** ") + (r.wrong_line || r.missing));
              }
              if (!isOk && (r.fix || it.solution)) {
                lines.push((vi ? "- **Cách sửa:** " : "- **Fix:** ") + (r.fix || it.solution));
              }
              if (r.next_step) {
                lines.push((vi ? "- **Bước tiếp theo:** " : "- **Next step:** ") + r.next_step);
              }
              if (typeof setMD === "function") setMD(rev, lines.join("\n"));
              else rev.textContent = lines.join("\n");
              const fix = A.fix && typeof FixLoop !== "undefined" && FixLoop.link(A.fix, vi);
              if (fix) rev.appendChild(fix);
              box.appendChild(rev);
            }
            if (typeof HomeworkHints !== "undefined" && HomeworkHints && HomeworkHints.attachPanels) {
              HomeworkHints.attachPanels(box, set, it, idx, A, vi);
            }
            card.appendChild(box);
          });
        }
        listEl.appendChild(card);
      });
    }
  };
