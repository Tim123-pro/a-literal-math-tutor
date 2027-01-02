  // ---------- personalized lessons (Job 12): "Bài học mới / Teach me a new method" ----------
  var Lessons = {
    VERSION: 1,
    MAX: 25,
    MAX_BYTES: 220000,
    list: [],
    activeId: null,
    pickerOpen: false,
    busy: false,
    statusMsg: "",
    saveTimer: null,

    _langKey(lang) { return /vietnamese/i.test(String(lang || "")) || (lang === "vi") ? "vi" : "en"; },
    _keyFor(method, lang, level) {
      const kbId = typeof KBPrereqs !== "undefined" ? KBPrereqs.resolveId(method) : null;
      const base = kbId || Hub.norm(method);
      return base ? (base + "|" + this._langKey(lang) + "|" + String(level || "general")) : "";
    },

    async init() {
      this.list = [];
      if (typeof Store === "undefined" || Store.mode === "none") return;
      try {
        const res = await Store.readKV("lessons-v1");
        const v = res && res.ok ? res.v : null;
        if (!v || v.version !== this.VERSION || !Array.isArray(v.lessons)) return;
        this.list = v.lessons.slice(-this.MAX).filter((x) => x && x.id && x.method);
      } catch (e) {}
    },

    saveSoon() {
      if (typeof Store === "undefined" || Store.mode === "none") return;
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        const arr = this.list.slice(-this.MAX);
        while (arr.length > 3 && byteSize({ version: this.VERSION, lessons: arr }) > this.MAX_BYTES) arr.shift();
        Store.setKV("lessons-v1", { version: this.VERSION, lessons: arr });
      }, 400);
    },

    findCached(method, lang, level) {
      const k = this._keyFor(method, lang, level);
      if (!k) return null;
      return this.list.find((x) => x.cacheKey === k) || null;
    },

    // Gap finder: rank top 3 methods useful to THIS student from (a) current problem, (b) Learner frontier, (c) curriculum/materials
    pickCandidates(R) {
      const vi = uiVi();
      let bgText = (R && R.ctx && R.ctx.bg) || (el.background && el.background.value) || "";
      // After a placement test, the example the page opens with no longer stands in for the student
      if (typeof Placement !== "undefined" && Learner.placement && (!R || R.demo)) { bgText = Placement._bg(); R = null; }
      const sets = typeof Learner !== "undefined" ? Learner.sets({ bgText }) : { known: new Set(), frontier: [] };
      const isKnown = (name, kbId) => (kbId && sets.known.has(kbId)) || sets.known.has(Hub.norm(name));
      const cands = [];
      const seen = new Set();
      const add = (name, kbId, why, priority) => {
        const s = String(name || "").trim();
        const k = kbId || Hub.norm(s);
        if (!k || seen.has(k) || isKnown(s, kbId)) return;
        seen.add(k);
        cands.push({ name: s, kbId: kbId || (typeof KBPrereqs !== "undefined" ? KBPrereqs.resolveId(s) : null), why, priority });
      };

      // (a) From current solved / hard problem (solver certificates, theorem_chain, Deep approaches, AG theorems)
      if (R) {
        if (R.solver && Array.isArray(R.solver.results)) {
          R.solver.results.forEach((r) => {
            if (!r) return;
            if (r.theorem_chain && r.theorem_chain.theorem_name) {
              const nm = vi ? (r.theorem_chain.theorem_name_vi || r.theorem_chain.theorem_name) : r.theorem_chain.theorem_name;
              add(nm, r.theorem_chain.theorem_id, vi ? "Giải trực tiếp bài toán bạn vừa làm." : "Directly solves the problem you just worked on.", 100);
            }
            if (r.certificate === "sos_radical" || r.certificate === "sos") {
              add(vi ? "Phương pháp SOS (tổng bình phương)" : "SOS (Sum of Squares) method", null, vi ? "Rút gọn cách chứng minh bất đẳng thức trong bài này." : "Certifies the inequality in your current problem.", 95);
            }
            if (r.certificate === "termwise" || r.certificate === "power_weights") {
              add(vi ? "Phương pháp tiếp tuyến và chặn từng hạng tử" : "Tangent-line & termwise bounding", "ineq_tangent_sqrt", vi ? "Xử lý gọn bất đẳng thức chứa căn như bài hiện tại." : "Cleanly handles radical inequalities like your current problem.", 94);
            }
          });
        }
        if (R.ag && Array.isArray(R.ag.theorems)) {
          R.ag.theorems.forEach((th) => {
            if (th && th.name) add(th.name, null, vi ? "Định lý hình học giúp giải ngắn bài hiện tại." : "Geometry theorem that shortens your current problem.", 92);
          });
        }
        if (R.deep && Array.isArray(R.deep.approaches)) {
          R.deep.approaches.forEach((ap) => {
            if (ap && ap.family) add(ap.family, null, vi ? "Một hướng giải ngắn khác cho bài này." : "An alternative shorter approach for this problem.", 88);
          });
        }
      }

      // (b) Frontier methods from Job 11 Learner model (prerequisites all known!)
      (sets.frontier || []).slice(0, 6).forEach((f, idx) => {
        const nm = vi ? (f.vi || f.en) : (f.en || f.vi);
        add(nm, f.id, vi ? "Bạn đã nắm đủ kiến thức nền để học ngay phần này." : "You already know everything this topic needs.", 80 - idx);
      });

      // (c) Curriculum / next classical methods fallback
      const defaults = [
        ["ineq_cs_2", vi ? "Bất đẳng thức Cauchy–Schwarz (Bunyakovsky)" : "Cauchy–Schwarz inequality", vi ? "Kỹ thuật bất đẳng thức cốt lõi tiếp theo." : "Core next inequality technique."],
        ["ineq_tangent_exp", vi ? "Phương pháp tiếp tuyến" : "The tangent-line method", vi ? "Đánh giá nhanh các bất đẳng thức hàm lồi / chứa căn." : "Fast bounding for convex and radical inequalities."],
        ["geom_power_of_point", vi ? "Phương tích của một điểm đối với đường tròn" : "Power of a point", vi ? "Công cụ hình học đường tròn mạnh và gọn." : "Powerful circle-geometry tool."],
        ["ineq_schur_3", vi ? "Bất đẳng thức Schur bậc 3" : "Schur's inequality (degree 3)", vi ? "Mở khóa nhiều bất đẳng thức đối xứng nâng cao." : "Unlocks symmetric olympiad inequalities."]
      ];
      defaults.forEach(([id, nm, why], idx) => add(nm, id, why, 50 - idx));

      cands.sort((a, b) => b.priority - a.priority);
      return cands.slice(0, 3);
    },

    lessonPrompt(methodName, R, lang) {
      const vi = this._langKey(lang) === "vi";
      const bg = (R && R.ctx && R.ctx.bg) || (el.background && el.background.value) || "";
      const mats = R && R.ctx && R.ctx.matsDigest ? ("\nUPLOADED MATERIALS TERMINOLOGY (follow these terms):\n" + String(R.ctx.matsDigest).slice(0, 1200)) : "";
      const prob = R && R.ctx && (R.ctx.problemRaw || R.ctx.problem) ? String(R.ctx.problemRaw || R.ctx.problem).slice(0, 800) : "";
      const exam = R && R.ctx && R.ctx.keyStyle;
      const topMistakes = typeof Learner !== "undefined"
        ? [...Learner.mistakes.values()].sort((a, b) => b.count - a.count).slice(0, 4).map((m) => m.tag + (m.examples[0] ? ": " + m.examples[0].text : "")).join("; ")
        : "";
      return [
        "Write a personalized, self-contained math LESSON FILE teaching a NEW method.",
        "METHOD TO TEACH: " + methodName,
        "STUDENT BACKGROUND (What I've learnt): " + (bg || "(not given — assume a strong high-school student)"),
        mats,
        prob ? "STUDENT'S RECENT PROBLEM (connect Section 1 directly to this):\n" + prob : "",
        topMistakes ? "STUDENT'S REPEATED MISTAKES (address these in Section 6): " + topMistakes : "",
        "PRESENTATION STYLE: " + (exam ? "Vietnamese exam answer-key style (terse lines with reasons in brackets, equality cases stated)." : "Clear step-by-step explanations with motivation."),
        "KNOWLEDGE BOUND: In the proof and every worked example, use ONLY what the student already knows plus THIS new method. Never cite unlearned advanced theorems.",
        "LANGUAGE: Write everything in " + lang + ". Math in $...$ and $$...$$.",
        "",
        "INCLUDE ALL 7 FIXED SECTIONS in one JSON object inside <lesson>...</lesson>:",
        '{"method": "' + methodName + '", "prereqs": ["..."],',
        ' "why": "1. Why you need it (connected to their problem)",',
        ' "statement": "2. Exact statement with EVERY condition and equality case",',
        ' "statement_engine": {"kind": "prove", "vars": ["..."], "goal": "SymPy expression", "given": []} or null,',
        ' "proof": "3. Proof or sketch at their level using only known methods",',
        ' "recognise": "4. How to recognise when to use it (cues, and when NOT to use it)",',
        ' "examples": [',
        '   {"level": "understand", "q": "Easy worked example", "answer": "exact final answer or proof", "solution": "complete, one step per line", "engine": {"kind": "equation|evaluate|extremum|prove|system|inequality_solve|integer", "vars": [...], "goal": "...", "given": []} or null},',
        '   {"level": "apply", "q": "Standard worked example", "answer": "...", "solution": "...", "engine": {...}},',
        '   {"level": "hard", "q": "Exam-level worked example", "answer": "...", "solution": "...", "engine": {...}}',
        ' ],',
        ' "mistakes": "6. Common mistakes (including the student\'s own repeated mistakes if listed above)",',
        ' "mini_check": [',
        '   {"type": "mcq", "level": "know", "q": "...", "choices": ["...", "...", "...", "..."], "answer": 0, "why": "...", "engine": null},',
        '   {"type": "free", "level": "understand", "q": "...", "marks": 1, "hints": ["...", "..."], "answer": "...", "solution": "...", "guide": [{"point": "...", "marks": 1}], "engine": {...}},',
        '   {"type": "free", "level": "apply", "q": "...", "marks": 2, "hints": ["...", "..."], "answer": "...", "solution": "...", "guide": [{"point": "...", "marks": 2}], "engine": {...}}',
        ' ]}',
        "OUTPUT only: <lesson>{ ... valid JSON ... }</lesson>"
      ].join("\n");
    },

    // Check knowledge-bound violations against known ∪ {method} using KBPrereqs
    checkKnowledgeBound(lesson, bgText) {
      if (!String(bgText || "").trim() || typeof KBPrereqs === "undefined") return [];
      const sets = typeof Learner !== "undefined" ? Learner.sets({ bgText }) : { known: new Set() };
      const allowed = new Set(sets.known);
      const mKb = KBPrereqs.resolveId(lesson.method);
      if (mKb) allowed.add(mKb);
      allowed.add(Hub.norm(lesson.method));
      // A lesson on a topic of the map may use that topic's own theorems
      const topic = typeof TopicMap !== "undefined" && TopicMap.byId ? TopicMap.byId.get(lesson.kbId) : null;
      ((topic && topic.kb) || []).forEach((k) => allowed.add(k));
      const graph = KBPrereqs.load();
      // Add prerequisites of allowed KB theorems
      const stack = [...allowed];
      while (stack.length) {
        const u = stack.pop();
        (graph[u] && graph[u].uses || []).forEach((d) => { if (!allowed.has(d)) { allowed.add(d); stack.push(d); } });
      }
      const corpus = Hub.norm([lesson.proof || ""].concat((lesson.examples || []).map((e) => e.solution || "")).join(" "));
      const viols = [];
      Object.entries(graph).forEach(([id, info]) => {
        if (!info || allowed.has(id)) return;
        const en = Hub.norm(info.en), vi = Hub.norm(info.vi);
        if (allowed.has(en) || allowed.has(vi)) return;
        if ((en.length >= 10 && corpus.includes(en)) || (vi.length >= 10 && corpus.includes(vi))) {
          viols.push(info.en);
        }
      });
      return viols;
    },

    // Engine check of the answers of worked examples / mini-check items (and the statement); sets keyCheck on each.
    async checkAnswers(lesson, withStatement, verify) {
      const tasks = [];
      const map = [];
      if (withStatement && lesson.statement_engine && typeof lesson.statement_engine === "object" && lesson.statement_engine.kind) {
        tasks.push(Object.assign({ id: "st0" }, lesson.statement_engine));
        map.push({ kind: "statement", item: lesson });
      }
      (lesson.examples || []).forEach((ex, i) => {
        if (ex && ex.engine && typeof ex.engine === "object" && ex.engine.kind) {
          const cl = claimFor(ex.engine, ex.answer);
          tasks.push(Object.assign({ id: "ex" + i }, ex.engine, cl ? { claim: cl } : {}));
          map.push({ kind: "example", item: ex });
        } else if (ex) ex.keyCheck = "unchecked";
      });
      (lesson.mini_check || []).forEach((mc, i) => {
        if (mc && mc.engine && typeof mc.engine === "object" && mc.engine.kind) {
          const ans = mc.type === "mcq" && Array.isArray(mc.choices) ? mc.choices[Number(mc.answer)] : mc.answer;
          const cl = claimFor(mc.engine, ans);
          tasks.push(Object.assign({ id: "mc" + i }, mc.engine, cl ? { claim: cl } : {}));
          map.push({ kind: "mini_check", item: mc });
        }
      });
      if (!tasks.length || ALG.state === "failed") return;
      const out = await ALG.run({ mode: "solve", tasks, seconds: Math.min(35, 6 + 4 * tasks.length) }, 80000);
      map.forEach((m, i) => {
        const r = out && out.results && out.results[i];
        if (!r) return;
        const cc = r.claim_check;
        const bad = (r.status === "false") || (cc && ((cc.invalid && cc.invalid.length) || cc.matches === false || cc.count_matches === false));
        const good = ["solved_exact", "proven", "value_exact", "value_proven", "value_recognised", "solved_recognised", "proven_none", "solved_search", "computed"].includes(r.status);
        if (m.kind === "statement") {
          verify.statementOk = !bad && (good || r.status === "holds_numerically");
          verify.statementRefuted = r.status === "false";
        } else {
          const ans = m.kind === "mini_check" && m.item.type === "mcq" && Array.isArray(m.item.choices) ? m.item.choices[Number(m.item.answer)] : m.item.answer;
          const ev = extremumVerdict(m.item.engine, ans, r);
          m.item.keyCheck = (bad || ev === "mismatch") ? "wrong" : (good && (m.item.engine.kind !== "extremum" || ev === "match")) ? "checked" : "unchecked";
        }
      });
    },

    // What the engines really established, for the badge (never "checked" when something was not)
    trustOf(ls) {
      const v = ls.verify || {};
      const vi = /vietnamese/i.test(String(ls.lang || "")) || (typeof uiVi === "function" && uiVi());
      const why = [];
      if (v.statementOk !== true) why.push(vi ? "phát biểu chưa kiểm được bằng engine" : "the statement couldn't be checked by the engine");
      if (!v.stepCheckRan) why.push(vi ? "chưa kiểm được từng bước của chứng minh và ví dụ" : "the proof and examples weren't checked step by step");
      if (v.stepsFalse) why.push(vi ? "còn " + v.stepsFalse + " bước engine thấy sai" : v.stepsFalse + " step(s) the engine found false remain");
      const unchecked = (ls.examples || []).filter((ex) => ex && ex.keyCheck !== "checked").length;
      if (unchecked) why.push(vi ? unchecked + " ví dụ có đáp số chưa kiểm được" : unchecked + " example answer(s) not checkable");
      if ((v.kbViolations || []).length) why.push((vi ? "dùng kiến thức ngoài những gì em đã học: " : "uses methods outside what you've learnt: ") + v.kbViolations.slice(0, 3).join(", "));
      return { full: !why.length, why };
    },

    async verifyLesson(lesson, R, signal) {
      const verify = { statementOk: null, statementRefuted: false, examplesChecked: 0, examplesDropped: 0, stepsFalse: 0, stepCheckRan: false, repaired: false, kbViolations: [] };
      const bgText = (R && R.ctx && R.ctx.bg) || (el.background && el.background.value) || "";

      // 1. Numerically / symbolically check statement + every worked example & mini_check with engine tasks
      try { await this.checkAnswers(lesson, true, verify); } catch (e) {}
      if (verify.statementRefuted) { lesson.verify = verify; return lesson; }
      verify.examplesChecked = (lesson.examples || []).filter((ex) => ex && ex.keyCheck === "checked").length;

      // Drop any worked example or mini_check item whose answer was refuted by the engine (Rule 3)
      const beforeEx = (lesson.examples || []).length;
      lesson.examples = (lesson.examples || []).filter((ex) => ex && ex.keyCheck !== "wrong");
      verify.examplesDropped = beforeEx - lesson.examples.length;
      lesson.mini_check = (lesson.mini_check || []).filter((mc) => mc && mc.keyCheck !== "wrong");

      // 2. Step-check proof + worked examples via stepCheckCore; if FALSE step found, 1 repair call else drop affected example
      if (typeof stepCheckCore === "function" && sample && ALG.state !== "failed") {
        const sig = signal || { aborted: false };
        const fakeR = (R && R.ctx) ? R : { id: "lesson-check", ctx: { problem: lesson.method, lang: lesson.lang, bg: bgText }, solver: null };
        const bundle = "## Proof\n" + (lesson.proof || "") + "\n\n" + (lesson.examples || []).map((ex, i) => "## Example " + (i + 1) + "\n" + ex.q + "\n" + ex.solution).join("\n\n");
        try {
          const steps = await stepCheckCore(fakeR, bundle, sig, bundle, false);
          verify.stepCheckRan = Array.isArray(steps);
          const badSteps = (steps || []).filter((st) => st && st.status === "false");
          verify.stepsFalse = badSteps.length;
          if (badSteps.length && sample) {
            // One targeted repair call
            const repPrompt = [
              "An exact math engine found FALSE step(s) in this lesson's proof/examples. Fix ONLY the flawed lines while keeping all 7 sections and valid examples.",
              "FALSE STEPS:\n" + badSteps.map((s) => "- " + (s.say || "") + " (" + (s.note || "false") + ")").join("\n"),
              "CURRENT LESSON JSON:\n" + JSON.stringify({ proof: lesson.proof, examples: lesson.examples }),
              'OUTPUT only: <repair>{"proof": "...", "examples": [...]}</repair>'
            ].join("\n");
            const rep = await sample(repPrompt, lightOpts({ effort: "medium", signal: sig, cache: false }));
            const fixed = parseJsonTag(rep.text, "repair");
            if (fixed && typeof fixed === "object") {
              if (fixed.proof) lesson.proof = fixed.proof;
              if (Array.isArray(fixed.examples)) {
                lesson.examples = fixed.examples;
                // the repair may change answers: check them again and drop refuted ones (Rule 3)
                try { await this.checkAnswers({ examples: lesson.examples }, false, verify); } catch (e) {}
                const nb = lesson.examples.length;
                lesson.examples = lesson.examples.filter((ex) => ex && ex.keyCheck !== "wrong");
                verify.examplesDropped += nb - lesson.examples.length;
                verify.examplesChecked = lesson.examples.filter((ex) => ex.keyCheck === "checked").length;
              }
              verify.repaired = true;
              // Re-check repaired bundle; if still false, drop examples that fail
              const bundle2 = "## Proof\n" + (lesson.proof || "") + "\n\n" + (lesson.examples || []).map((ex, i) => "## Example " + (i + 1) + "\n" + ex.q + "\n" + ex.solution).join("\n\n");
              const steps2 = await stepCheckCore(fakeR, bundle2, sig, bundle2, false);
              const stillBad = (steps2 || []).filter((st) => st && st.status === "false");
              if (stillBad.length) {
                const badText = stillBad.map((s) => Hub.norm(s.say || "")).filter(Boolean);
                let dropped = 0;
                lesson.examples = (lesson.examples || []).filter((ex) => {
                  const exNorm = Hub.norm((ex.q || "") + " " + (ex.solution || ""));
                  const hit = badText.some((b) => b.length >= 6 && exNorm.includes(b));
                  if (hit) { verify.examplesDropped++; dropped++; }
                  return !hit;
                });
                // false steps not inside a dropped example are in the proof: they stay counted (badge says so)
                verify.stepsFalse = Math.max(0, stillBad.length - dropped);
              } else {
                verify.stepsFalse = 0;
              }
            }
          }
        } catch (e) {}
      }

      // 3. Knowledge-bound check (Job 10)
      verify.kbViolations = this.checkKnowledgeBound(lesson, bgText);
      lesson.verify = verify;
      return lesson;
    },

    async createOrReuse(methodName, kbId, R) {
      const name = String(methodName || "").trim();
      if (!name || this.busy) return null;
      const lang = (R && R.ctx && R.ctx.lang) || (LANGS[el.lang && el.lang.value]) || (uiVi() ? "Vietnamese" : "English");
      const level = typeof trackLevelKey === "function" ? trackLevelKey(R ? R.ctx : { bg: (el.background && el.background.value) || "" }) : "general";
      const cached = this.findCached(name, lang, level);
      if (cached) {
        cached.reused = true;
        this.activeId = cached.id;
        this.pickerOpen = false;
        this.statusMsg = uiL("Mở từ bài học trước (0 lượt " + BRAND + ").", "Reused from your earlier lesson (0 " + BRAND + " calls).");
        this.renderHubSection();
        return cached;
      }
      if (!sample) return null;
      this.busy = true;
      this.statusMsg = uiL("Đang viết bài học cá nhân hóa và kiểm chứng bằng engine…", "Writing your personalized lesson and checking it with the engine…");
      this.renderHubSection();
      const t0 = Date.now();
      try {
        const opts = R ? modelOptsFor(R, { effort: "medium", cache: false, schema: SCHEMAS.lesson }) : lightOpts({ effort: "medium", cache: false, schema: SCHEMAS.lesson });
        const res = await sample(this.lessonPrompt(name, R, lang), opts);
        const parsed = parseJsonTag(res.text, "lesson");
        if (!parsed || !parsed.statement) throw { code: "bad_output" };
        const lesson = Object.assign({
          id: "ls-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
          cacheKey: this._keyFor(name, lang, level),
          method: parsed.method || name,
          kbId: kbId || (typeof KBPrereqs !== "undefined" ? KBPrereqs.resolveId(name) : null),
          lang, level, createdAt: Date.now(), reused: false, completed: false, confirmedKnown: false,
          answers: {},
          seconds: Math.round((Date.now() - t0) / 100) / 10
        }, parsed);
        this.statusMsg = uiL("Engine đang kiểm chứng định lý, ví dụ và từng bước giải…", "Engine is checking the statement, worked examples, and steps…");
        this.renderHubSection();
        await this.verifyLesson(lesson, R, null);
        if (lesson.verify && lesson.verify.statementRefuted) {
          this.statusMsg = uiL("Engine thấy phát biểu của phương pháp này SAI nên bài học đã bị huỷ. Bấm thử lại nhé.", "The engine found this method's statement FALSE, so the lesson was discarded. Please try again.");
          return null;
        }
        lesson.seconds = Math.round((Date.now() - t0) / 100) / 10;
        this.list = [lesson].concat(this.list.filter((x) => x.cacheKey !== lesson.cacheKey)).slice(0, this.MAX);
        this.activeId = lesson.id;
        this.pickerOpen = false;
        this.statusMsg = "";
        this.saveSoon();
        return lesson;
      } catch (e) {
        this.statusMsg = uiL("Chưa tạo được bài học, bấm thử lại nhé.", "Couldn't write the lesson; please try again.");
        return null;
      } finally {
        this.busy = false;
        this.renderHubSection();
      }
    },

    toMarkdown(lesson) {
      const vi = this._langKey(lesson.lang) === "vi";
      const lines = [
        "# " + lesson.method,
        "",
        "## 1. " + (vi ? "Vì sao em cần phương pháp này" : "Why you need it"),
        lesson.why || "",
        "",
        "## 2. " + (vi ? "Phát biểu định lý / phương pháp" : "The statement"),
        lesson.statement || "",
        "",
        "## 3. " + (vi ? "Vì sao đúng (chứng minh)" : "Why it is true"),
        lesson.proof || "",
        "",
        "## 4. " + (vi ? "Cách nhận biết khi nào dùng" : "How to recognise when to use it"),
        lesson.recognise || "",
        "",
        "## 5. " + (vi ? "Ví dụ minh họa" : "Worked examples")
      ];
      (lesson.examples || []).forEach((ex, i) => {
        lines.push("### " + (vi ? "Ví dụ " : "Example ") + (i + 1) + (ex.level ? " (" + ex.level + ")" : ""));
        lines.push(ex.q || "", "", "**" + (vi ? "Lời giải:" : "Solution:") + "**", ex.solution || "", "");
      });
      lines.push("## 6. " + (vi ? "Lỗi thường gặp" : "Common mistakes"), lesson.mistakes || "", "");
      lines.push("## 7. " + (vi ? "Kiểm tra nhanh" : "Mini check"));
      (lesson.mini_check || []).forEach((mc, i) => {
        lines.push((i + 1) + ". " + (mc.q || ""));
      });
      return lines.join("\n");
    },

    // ---- help that fades (T4): example 1 in full, example 2 without its last steps, the others alone. Code only, 0 Claude calls;
    // it works on the solutions as written, so lessons saved earlier get it too. Downloads keep every full solution. ----
    // Where each step of a solution ends (positions in the text): its lines, or its sentences when it is one line
    stepEnds(sol) {
      const s = String(sol || "");
      const mask = s.replace(/```[\s\S]*?(```|$)|\$\$[\s\S]*?(\$\$|$)|\$[^$\n]*\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\\begin\{(\w+)\}[\s\S]*?\\end\{\3\}/g, (m) => "$".repeat(m.length));
      const cut = (re) => {
        const ends = [];
        let from = 0;
        const add = (to) => {
          const t = s.slice(from, to).trim();
          if (!t) return;
          // a formula on its own line belongs to the line before it; a title or "… :" to what follows
          if (ends.length && /^(\$\$|\\\[)/.test(t)) ends[ends.length - 1] = to;
          else ends.push(to);
          from = to;
        };
        for (const m of mask.matchAll(re)) {
          const t = s.slice(from, m.index).trim();
          if (/^#|[:：]\**$/.test(t) && !/^(\$\$|\\\[)/.test(t)) continue;
          add(m.index);
        }
        add(s.length);
        return ends;
      };
      const lines = cut(/\n+/g);
      return lines.length > 1 ? lines : cut(/(?<=[^\s\d][.;!?])\s+(?=[\p{Lu}$(])/gu);
    },
    // The values of a short answer: [{ name, x }], or null when it is not just one or a few numbers
    valuesOf(text) {
      const s = Placement._tidy(text).replace(/[.\s]+$/, "");
      if (!s || s.length > 120 || /\([^()]*[;,][^()]*\)/.test(s) || /[≠≥≤<>∈]|\\(ne|ge|le|in|neq|geq|leq|geqslant|leqslant)(?![a-z])|không|vô nghiệm|(^|\s)(not?|t|k)(\s|$)/.test(s)) return null;
      const read = (sep) => {
        const out = [];
        for (const raw of s.replace(sep, ";").replace(/\s(và|and|or|hoặc|hay)\s/g, ";").split(/[;\n]/)) {
          const p = raw.trim();
          if (!p) continue;
          const m = p.match(/^(.*(?:=|:|\sis|\slà|\sbằng))\s*([^=:]+)$/);
          const num = (m ? m[2] : p).replace(/^(is|là|bằng)\s/, "").trim();
          const n = Placement._num(num.replace(/^±\s*/, ""), true);
          if (!n) return null;
          const name = m ? m[1].replace(/(=|:|\sis|\slà|\sbằng)$/, "").trim() : "";
          out.push({ name, x: n.x });
          if (/^±/.test(num)) out.push({ name, x: -n.x });
        }
        return out.length ? out : null;
      };
      return [read(/,(?!\d)|(?<!\d),/g), /\d,\d/.test(s) ? read(/,/g) : null].filter(Boolean);
    },
    // The student's answer against the lesson's: "right" | "differs" | "unread" (not comparable: nothing is claimed)
    compareAnswer(it, text) {
      const want = this.valuesOf(it && it.answer), got = this.valuesOf(text);
      if (!want || !got || !want.length || !got.length) return "unread";
      const vars = ((it.engine && it.engine.vars) || []).map((v) => String(v).toLowerCase());
      const flat = (t) => Placement._tidy(t).replace(/[\s{}]/g, "");
      const q0 = "|" + flat(String(it.q || "").replace(/\$+/g, "|")) + "|", short = (n) => n.replace(/[\s_{}]/g, "");
      const unknown = (n) => (/^[a-zα-ω](\d{1,2}|')?$/.test(short(n)) ? short(n).replace(/\d+$/, "") : "");
      const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
      // A value of the quantity asked for: "8", "x = 8" for an equation, "min A = 8"; not "x = 8" when a minimum is asked
      const fits = (v) => {
        if (!v.name) return true;
        const u = unknown(v.name);
        if (u) return !(vars.includes(u) && ["extremum", "evaluate", "prove"].includes(it.engine.kind));
        const nm = flat(v.name), at = nm ? q0.indexOf(nm) : -1;   // the whole expression in the question, not a piece of it
        return (at > 0 && !/[-+*/^=(\\√]/.test(q0[at - 1]) && !/[-+*/^(\d]/.test(q0[at + nm.length])) || /^((the |its )?(answer|min(imum)?|max(imum)?|gtnn|gtln|giá trị (lớn|nhỏ) nhất|đáp số|kết quả)( value)?( of| của)?( [a-z])?)$/.test(v.name);
      };
      const same = (w, g) => {
        const names = (l) => new Set(l.map((v) => unknown(v.name)).filter(Boolean));
        const nw = names(w), ng = names(g);
        if (nw.size > 1 || ng.size > 1) {
          // several unknowns: every value must carry its name on both sides
          if (w.concat(g).some((v) => !unknown(v.name))) return null;
          const has = (a, b) => a.every((v) => b.some((u) => unknown(u.name) === unknown(v.name) && near(u.x, v.x)));
          return has(w, g) && has(g, w);
        }
        if (nw.size && ng.size && [...nw][0] !== [...ng][0]) return null;
        const has = (a, b) => a.every((v) => b.some((u) => near(u.x, v.x)));
        return has(w, g) && has(g, w);
      };
      let seen = false;
      for (const w of want) for (const g of got) {
        if (!g.every(fits)) continue;
        const r = same(w, g);
        if (r) return "right";
        if (r === false) seen = true;
      }
      return seen ? "differs" : "unread";
    },
    // Does this part of the solution already state the final answer?
    _tells(text, answer) {
      const flat = (t) => String(t || "").replace(/\$|\\left|\\right|\\[,;! ]|\\displaystyle|[\s{}]/g, "").replace(/\\[dt]frac/g, "\\frac").toLowerCase();
      const parts = String(answer || "").split(/;|,(?!\d)|\s(?:và|and|or|hoặc|hay)\s/).map((p) => flat(p.replace(/\.\s*$/, "").split("=").pop())).filter(Boolean);
      if (!parts.length || /^(proof|chứngminh|đpcm)/.test(flat(answer))) return false;
      // "|" = the end of a formula, or a word: "$x = 2$ or", "= 2 khi" state the value 2; "= 2x" does not
      const t = flat(String(text || "").replace(/\$+/g, "|").replace(/\s(?=\p{L}{2,}(\s|$))/gu, "|"));
      return parts.every((p) => {
        for (let i = t.indexOf(p); i >= 0; i = t.indexOf(p, i + 1)) {
          if (p.length > 6 || (/(=|≥|≤|\\geq?|\\leq?|\\geqslant|\\leqslant|là|is|bằng|:|\\in)\|?$/.test(t.slice(0, i)) && !/^(\d|[.,]\d|[\^/*+√a-z\\(-])/.test(t.slice(i + p.length)))) return true;
        }
        return false;
      });
    },
    // How example i is shown: { kind: "full" | "fade" | "alone", ends, shown }
    stageOf(ls, i) {
      const ex = ls.examples[i], ends = this.stepEnds(ex.solution), n = ends.length;
      if (i === 0 || !n) return { kind: "full", ends, shown: n };
      let keep = i === 1 ? n - Math.ceil(n / 3) : 0;
      while (keep > 0 && this._tells(ex.solution.slice(0, ends[keep - 1]), ex.answer)) keep--;
      const st = (ls.fade || {})[i] || {};
      return { kind: keep ? "fade" : "alone", ends, shown: Math.min(n, Math.max(keep, Number(st.shown) || 0)) };
    },
    renderExample(ls, i, vi) {
      const ex = ls.examples[i], S = this.stageOf(ls, i), n = S.ends.length;
      ls.fade = ls.fade || {};
      const st = (ls.fade[i] = ls.fade[i] || {});
      const box = document.createElement("div");
      box.className = "lesson-ex"; box.dataset.stage = S.kind; box.dataset.ex = i;
      const md = (text, cls) => { const d = document.createElement("div"); d.className = "md" + (cls ? " " + cls : ""); setMD(d, text); box.appendChild(d); return d; };
      const note = (text, cls) => { const p = document.createElement("p"); p.className = "footnote" + (cls ? " " + cls : ""); p.textContent = text; box.appendChild(p); return p; };
      const btn = (label, act, fn, cls) => { const b = document.createElement("button"); b.type = "button"; b.className = cls || "ghost small"; b.dataset.act = act; b.textContent = label; b.addEventListener("click", fn); return b; };
      const redo = () => { this.saveSoon(); this.renderHubSection(); };
      const kind = { full: vi ? "lời giải đầy đủ" : "full solution", fade: vi ? "em làm tiếp các bước cuối" : "you finish the last steps", alone: vi ? "em tự làm" : "on your own" }[S.kind];
      md("### " + (vi ? "Ví dụ " : "Example ") + (i + 1) + " (" + kind + ")\n" + (ex.q || ""));
      if (S.kind === "alone") { const idea = IdeaCards.node({ text: ex.q, key: "ls:" + ls.id + ":" + i, vi }); if (idea) box.appendChild(idea); }
      if (S.shown) md("**" + (vi ? "Lời giải:" : "Solution:") + "**\n\n" + String(ex.solution || "").slice(0, S.ends[S.shown - 1]), "lesson-steps");
      if (S.kind === "full") return box;
      if (S.shown < n) {
        const ta = document.createElement("textarea");
        ta.rows = 2; ta.value = st.text || "";
        ta.placeholder = vi ? "Viết các bước còn lại ra giấy, rồi nhập đáp số ở đây…" : "Work out the remaining steps on paper, then type your final answer here…";
        ta.setAttribute("aria-label", vi ? "Đáp số của em" : "Your final answer");
        ta.addEventListener("input", () => { st.text = ta.value; });
        const row = document.createElement("div");
        row.className = "coach-actions";
        row.append(
          btn(vi ? "So đáp số" : "Compare my answer", "lesson-compare", () => { if (!ta.value.trim()) return; st.r = this.compareAnswer(ex, ta.value); redo(); }, "primary small"),
          btn(vi ? "Mở thêm một bước (" + S.shown + "/" + n + ")" : "Show one more step (" + S.shown + "/" + n + ")", "lesson-step", () => { st.shown = S.shown + 1; redo(); }),
          btn(vi ? "Xem hết lời giải" : "Show the whole solution", "lesson-all", () => { st.shown = n; redo(); }));
        box.append(ta, row);
      }
      if (st.r) {
        const unsure = ex.keyCheck === "checked" ? "" : (vi ? " (Engine chưa kiểm được đáp số này.)" : " (The engine couldn't check that answer.)");
        note({
          right: (vi ? "Khớp với đáp số của bài học. Mở lời giải để so cách làm." : "Same as the lesson's answer. Open the solution to compare the working.") + unsure,
          differs: (vi ? "Khác đáp số của bài học. Xem lại các bước của em, hoặc mở thêm một bước." : "Different from the lesson's answer. Go over your steps, or show one more.") + unsure,
          unread: vi ? "Không so tự động được câu trả lời này. Mở từng bước rồi tự đối chiếu." : "This answer can't be compared automatically. Show the steps one at a time and check it yourself."
        }[st.r] || "", "lesson-said").dataset.r = st.r;
      }
      return box;
    },
    // One "why?" question after the full example; the student compares with sections 2 and 4, nobody grades it
    renderWhy(ls, vi) {
      ls.fade = ls.fade || {};
      const st = (ls.fade.why = ls.fade.why || {});
      const box = document.createElement("div");
      box.className = "lesson-why";
      const p = document.createElement("div");
      p.className = "md";
      setMD(p, "**" + (vi ? "Vì sao?" : "Why?") + "** " + (vi ? "Điều gì trong đề của Ví dụ 1 cho phép dùng phương pháp này? Trả lời bằng một câu, rồi so với bài học." : "What in Example 1 allows you to use this method? Answer in one sentence, then compare with the lesson."));
      const inp = document.createElement("textarea");
      inp.rows = 2; inp.value = st.text || "";
      inp.setAttribute("aria-label", vi ? "Câu trả lời của em" : "Your answer");
      inp.addEventListener("input", () => { st.text = inp.value; });
      const b = document.createElement("button");
      b.type = "button"; b.className = "ghost small"; b.dataset.act = "lesson-why";
      b.textContent = st.open ? (vi ? "Ẩn phần so sánh" : "Hide the comparison") : (vi ? "So với bài học" : "Compare with the lesson");
      b.addEventListener("click", () => { st.open = !st.open; this.saveSoon(); this.renderHubSection(); });
      box.append(p, inp, b);
      if (st.open) {
        const d = document.createElement("div");
        d.className = "md lesson-why-open";
        setMD(d, "**" + (vi ? "Điều kiện cần có:" : "What must hold:") + "** " + (ls.statement || "") + "\n\n**" + (vi ? "Dấu hiệu nhận biết:" : "How to recognise it:") + "** " + (ls.recognise || ""));
        box.appendChild(d);
      }
      return box;
    },

    async downloadMd(lesson) {
      if (!lesson) return;
      const vi = this._langKey(lesson.lang) === "vi";
      const md = this.toMarkdown(lesson);
      const fname = (vi ? "bai-hoc-" : "lesson-") + pdfSlug(lesson.method, "lesson") + ".md";
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      window.__lastLessonMd = { name: fname, bytes: blob.size };
      if (downloads) {
        try { await downloads.save({ filename: fname, data: blob }); return; } catch (e) {}
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = fname; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },

    async downloadPdf(lesson, btn) {
      if (!lesson) return;
      const vi = this._langKey(lesson.lang) === "vi";
      const prev = btn ? btn.textContent : "";
      if (btn) { btn.disabled = true; btn.textContent = vi ? "Đang tạo PDF…" : "Making PDF…"; }
      const sheet = document.createElement("div");
      sheet.className = "pdfsheet";
      try {
        await Promise.all(PDF_LIBS.map(loadScript));
        const addEl = (cls, text) => { const d = document.createElement("div"); d.className = cls; d.textContent = text; sheet.appendChild(d); };
        const addMd = (md) => { const d = document.createElement("div"); d.className = "md"; d.innerHTML = mdToHtml(md, false, { noBreak: true }); sheet.appendChild(d); };
        addEl("pdf-title", vi ? "BÀI HỌC MỚI" : "PERSONALIZED LESSON");
        addEl("pdf-sub", lesson.method);
        addMd(this.toMarkdown(lesson).replace(/^# .*\n+/, ""));
        document.body.appendChild(sheet);
        await pdfPrepareSheet(sheet);
        const pdf = pdfNew();
        const done = await pdfAddSheet(pdf, sheet);
        const n = pdf.getNumberOfPages();
        pdfNumberPages(pdf);
        const fname = (vi ? "bai-hoc-" : "lesson-") + pdfSlug(lesson.method, "lesson") + ".pdf";
        window.__lastPdf = { pages: n, blocks: done.blocks, name: fname };
        await pdfSave(pdf, fname, vi);
      } catch (e) {
        window.__lastPdfError = String((e && e.message) || e);
      } finally {
        sheet.remove();
        if (btn) { btn.disabled = false; btn.textContent = prev; }
      }
    },

    confirmAddToBackground(lesson) {
      if (!lesson) return;
      lesson.confirmedKnown = true;
      if (el.background) {
        const cur = String(el.background.value || "").trim();
        if (!Hub.norm(cur).includes(Hub.norm(lesson.method))) {
          el.background.value = cur ? (cur + ", " + lesson.method) : lesson.method;
          try { el.background.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) {}
        }
      }
      if (typeof Learner !== "undefined") Learner.markLessonCompleted(lesson.method, lesson.kbId, true);
      this.saveSoon();
      this.renderHubSection();
    },

    checkCompletion(lesson) {
      const items = lesson.mini_check || [];
      if (!items.length) return false;
      let answered = 0, got = 0, max = 0;
      items.forEach((it, i) => {
        const a = lesson.answers && lesson.answers[i];
        const m = it.type === "mcq" ? 1 : (Number(it.marks) || 1);
        max += m;
        if (a && a.result) {
          answered++;
          got += it.type === "mcq" ? (a.result.correct ? 1 : 0) : Number(a.result.score || 0);
        }
      });
      if (answered === items.length && max > 0 && got / max >= 0.6) {
        lesson.completed = true;
        if (typeof Learner !== "undefined") Learner.markLessonCompleted(lesson.method, lesson.kbId, !!lesson.confirmedKnown);
        this.saveSoon();
        return true;
      }
      return false;
    },

    openPicker(R) {
      this._sourceRun = R || selRun || null;
      this.pickerOpen = true;
      showPage("hub");
      this.renderHubSection();
      const box = q("#lessonBox");
      if (box) box.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    },

    renderHubSection() {
      const sec = q("#hubLessonsSec");
      if (!sec) return;
      const vi = uiVi();
      const head = q("#hubLessonsTitle");
      if (head) head.textContent = vi ? "Bài học mới" : "Lessons";
      const newBtn = q("#hubNewLessonBtn");
      if (newBtn) {
        newBtn.textContent = vi ? "Dạy em một phương pháp mới" : "Teach me a new method";
        newBtn.disabled = this.busy;
      }
      const costHint = q("#hubLessonCost");
      if (costHint) costHint.textContent = vi ? "Khoảng 1–2 lượt " + BRAND + " (0 lượt nếu đã có bài học trước)" : "About 1–2 " + BRAND + " calls (0 if reused from an earlier lesson)";
      const stEl = q("#hubLessonStatus");
      if (stEl) stEl.textContent = this.statusMsg || "";

      // Gap-finder picker card
      const picker = q("#lessonBox");
      if (picker) {
        picker.hidden = !this.pickerOpen;
        if (this.pickerOpen) {
          const cands = this.pickCandidates(this._sourceRun || selRun);
          picker.innerHTML = "";
          const h = document.createElement("h3");
          h.textContent = vi ? "Chọn phương pháp muốn học" : "Choose a method to learn";
          const note = document.createElement("p");
          note.className = "footnote";
          note.textContent = vi ? "Gợi ý theo bài bạn vừa làm và kiến thức bạn đã nắm (tốn khoảng 1–2 lượt " + BRAND + "):" : "Suggested from your current problem and what you already know (about 1–2 " + BRAND + " calls):";
          picker.append(h, note);
          const list = document.createElement("div");
          list.className = "grade-items";
          cands.forEach((c) => {
            const row = document.createElement("div");
            row.className = "coach-actions";
            const info = document.createElement("div");
            info.className = "grow";
            info.innerHTML = "<strong></strong><div class='footnote'></div>";
            info.querySelector("strong").textContent = c.name;
            info.querySelector(".footnote").textContent = c.why;
            const b = document.createElement("button");
            b.type = "button"; b.className = "primary small"; b.disabled = this.busy;
            b.textContent = vi ? "Học phương pháp này" : "Learn this";
            b.addEventListener("click", () => this.createOrReuse(c.name, c.kbId, this._sourceRun || selRun));
            row.append(info, b);
            list.appendChild(row);
          });
          picker.appendChild(list);
          const customRow = document.createElement("div");
          customRow.className = "coach-actions";
          const inp = document.createElement("input");
          inp.type = "text"; inp.id = "lessonCustomInput"; inp.className = "grow";
          inp.placeholder = vi ? "Hoặc gõ tên phương pháp bất kỳ (vd: Vieta jumping, Phương tích…)" : "Or type any method name (e.g. Vieta jumping, Tangent-line…)";
          const go = document.createElement("button");
          go.type = "button"; go.className = "ghost small"; go.id = "lessonCustomGo"; go.disabled = this.busy;
          go.textContent = vi ? "Tạo bài học" : "Write lesson";
          go.addEventListener("click", () => { if (inp.value.trim()) this.createOrReuse(inp.value.trim(), null, this._sourceRun || selRun); });
          customRow.append(inp, go);
          picker.appendChild(customRow);
        }
      }

      // Saved lessons list + active lesson viewer
      const listEl = q("#lessonList");
      if (!listEl) return;
      listEl.innerHTML = "";
      if (!this.list.length) {
        const p = document.createElement("p");
        p.className = "footnote";
        p.textContent = vi ? "Chưa có bài học nào. Bấm “Dạy em một phương pháp mới” để tạo bài học đầu tiên." : "No lessons yet. Press “Teach me a new method” to create your first lesson.";
        listEl.appendChild(p);
        return;
      }
      this.list.forEach((ls) => {
        const card = document.createElement("article");
        card.className = "card lesson-card";
        card.dataset.lessonId = ls.id;
        const headRow = document.createElement("div");
        headRow.className = "coach-actions";
        const ttl = document.createElement("strong");
        ttl.className = "grow";
        ttl.textContent = ls.method;
        headRow.appendChild(ttl);
        if (ls.reused) {
          const rb = document.createElement("span");
          rb.className = "badge";
          rb.textContent = vi ? "từ bài học trước" : "from your earlier lesson";
          headRow.appendChild(rb);
        }
        const vb = document.createElement("span");
        const trust = this.trustOf(ls);
        vb.className = trust.full ? "badge ok" : "badge";
        const dropped = (ls.verify && ls.verify.examplesDropped) || 0;
        vb.textContent = (trust.full ? (vi ? "Đã kiểm tra bằng engine" : "Checked by the engine") : (vi ? "Kiểm tra một phần" : "Partly checked")) +
          (dropped ? (vi ? " · đã loại " + dropped + " ví dụ sai" : " · dropped " + dropped + " bad example(s)") : "");
        if (!trust.full) vb.title = trust.why.join("\n");
        headRow.appendChild(vb);
        const openBtn = document.createElement("button");
        openBtn.type = "button"; openBtn.className = "ghost small";
        const isOpen = this.activeId === ls.id;
        openBtn.textContent = isOpen ? (vi ? "Thu gọn" : "Hide") : (vi ? "Mở bài học" : "Open");
        openBtn.addEventListener("click", () => { this.activeId = isOpen ? null : ls.id; this.renderHubSection(); });
        headRow.appendChild(openBtn);
        card.appendChild(headRow);

        if (isOpen) {
          if (!trust.full) {
            const w = document.createElement("p");
            w.className = "footnote";
            w.textContent = (vi ? "Lưu ý: " : "Note: ") + trust.why.join("; ") + ".";
            card.appendChild(w);
          }
          const actions = document.createElement("div");
          actions.className = "coach-actions";
          const pdfB = document.createElement("button");
          pdfB.type = "button"; pdfB.className = "ghost small"; pdfB.dataset.act = "lesson-pdf";
          pdfB.textContent = vi ? "Tải PDF" : "Download PDF";
          pdfB.addEventListener("click", () => this.downloadPdf(ls, pdfB));
          const mdB = document.createElement("button");
          mdB.type = "button"; mdB.className = "ghost small"; mdB.dataset.act = "lesson-md";
          mdB.textContent = vi ? "Tải Markdown" : "Download Markdown";
          mdB.addEventListener("click", () => this.downloadMd(ls));
          actions.append(pdfB, mdB);
          card.appendChild(actions);

          const body = document.createElement("div");
          body.className = "lesson-body";
          const part = (text) => { const d = document.createElement("div"); d.className = "md"; setMD(d, text); body.appendChild(d); };
          const exs = (ls.examples || []).filter(Boolean);
          const md = this.toMarkdown(Object.assign({}, ls, { examples: [] })).replace(/^# .*\n+/, "").replace(/\n## 7\. [\s\S]*$/, "");
          const at = md.lastIndexOf("\n## 6. ");
          part(md.slice(0, at));
          if (exs.length) {
            const view = ls.examples.length === exs.length ? ls : Object.assign(ls, { examples: exs });
            exs.forEach((ex, i) => {
              body.appendChild(this.renderExample(view, i, vi));
              if (i === 0 && ex.solution) body.appendChild(this.renderWhy(view, vi));
            });
          }
          part(md.slice(at + 1));
          card.appendChild(body);

          // Section 7 interactive Mini Check
          const mcSec = document.createElement("div");
          mcSec.className = "lesson-check";
          const mch = document.createElement("h4");
          mch.textContent = "7. " + (vi ? "Kiểm tra nhanh" : "Mini check");
          mcSec.appendChild(mch);
          ls.answers = ls.answers || {};
          (ls.mini_check || []).forEach((it, idx) => {
            const box = document.createElement("div");
            box.className = "pr-item";
            const qd = document.createElement("div");
            qd.className = "md";
            setMD(qd, "**" + (idx + 1) + ".** " + (it.q || ""));
            box.appendChild(qd);
            const A = (ls.answers[idx] = ls.answers[idx] || {});
            if (it.type === "mcq") {
              const ol = document.createElement("div"); ol.className = "pr-choices";
              (it.choices || []).forEach((ch, ci) => {
                const b = document.createElement("button"); b.type = "button"; b.className = "pr-choice";
                setMD(b, String.fromCharCode(65 + ci) + ". " + ch, true);
                if (A.result) { b.disabled = true; if (ci === Number(it.answer)) b.classList.add("right"); else if (ci === A.pick) b.classList.add("wrong"); }
                b.addEventListener("click", () => {
                  A.pick = ci; A.result = { correct: ci === Number(it.answer) };
                  this.checkCompletion(ls); this.saveSoon(); this.renderHubSection();
                });
                ol.appendChild(b);
              });
              box.appendChild(ol);
            } else {
              const ta = document.createElement("textarea");
              ta.rows = 2; ta.value = A.text || "";
              ta.placeholder = vi ? "Nhập lời giải hoặc đáp số của em…" : "Write your answer or short solution…";
              ta.addEventListener("input", () => { A.text = ta.value; });
              const go = document.createElement("button");
              go.type = "button"; go.className = "primary small";
              go.textContent = vi ? "Kiểm tra" : "Check";
              go.addEventListener("click", async () => {
                if (!ta.value.trim()) return;
                const exact = String(it.answer || "").replace(/\$/g, "").trim().toLowerCase();
                const gotTxt = ta.value.replace(/\$/g, "").trim().toLowerCase();
                // the same text or the same number(s); "12" or "x ≠ 2" is not "2"
                if (exact && exact !== "proof" && (gotTxt === exact || this.compareAnswer(it, ta.value) === "right")) {
                  A.result = { score: Number(it.marks) || 1, verdict: "correct", feedback: vi ? "Chính xác!" : "Correct!" };
                } else if (sample) {
                  go.disabled = true;
                  try {
                    const res = await sample(practiceGradePrompt({ lang: ls.lang }, it, ta.value.trim()), lightOpts({ effort: "low", cache: false, schema: SCHEMAS.result }));
                    const g = parseJsonTag(res.text, "result");
                    A.result = g || { score: 0, verdict: "wrong", feedback: "" };
                  } catch (e) { A.result = { score: 0, verdict: "wrong", feedback: "" }; }
                  go.disabled = false;
                } else {
                  A.result = { score: 0, verdict: "wrong", feedback: "" };
                }
                this.checkCompletion(ls); this.saveSoon(); this.renderHubSection();
              });
              box.append(ta, go);
              if (A.result) {
                const fb = document.createElement("p");
                fb.className = "footnote";
                fb.textContent = (A.result.verdict === "correct" ? (vi ? "Đúng! " : "Correct! ") : (vi ? "Xem lại nhé. " : "Try again. ")) + (A.result.feedback || "");
                box.appendChild(fb);
              }
            }
            mcSec.appendChild(box);
          });
          card.appendChild(mcSec);

          // Rule 5 confirmation banner after completing mini check
          if (ls.completed && !ls.confirmedKnown) {
            const bar = document.createElement("div");
            bar.className = "banner lesson-confirm";
            const sp = document.createElement("span");
            sp.textContent = vi ? ("Hoàn thành! Thêm \"" + ls.method + "\" vào Những gì tôi đã học?") : ("Completed! Add \"" + ls.method + "\" to What I've learnt?");
            const yes = document.createElement("button");
            yes.type = "button"; yes.className = "primary small"; yes.dataset.act = "lesson-confirm-known";
            yes.textContent = vi ? "Thêm vào" : "Add to What I've learnt";
            yes.addEventListener("click", () => this.confirmAddToBackground(ls));
            bar.append(sp, yes);
            card.appendChild(bar);
          } else if (ls.confirmedKnown) {
            const okp = document.createElement("p");
            okp.className = "footnote";
            okp.textContent = vi ? ("Đã thêm \"" + ls.method + "\" vào Những gì bạn đã học.") : ("Added \"" + ls.method + "\" to What I've learnt.");
            card.appendChild(okp);
          }
        }
        listEl.appendChild(card);
      });
    }
  };
