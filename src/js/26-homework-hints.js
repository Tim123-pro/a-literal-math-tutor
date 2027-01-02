  // ---------- homework help that teaches, not tells (Job 16) ----------
  var HomeworkHints = {
    // Ensure 3-step hint ladder [direction, key step, nearly done] (0 calls if already 3 hints, else 1 light call)
    async ensureLadder(set, it, idx, askFn) {
      if (Array.isArray(it.hints) && it.hints.length >= 3) return it.hints.slice(0, 3);
      const vi = /vietnamese/i.test(String((set && set.lang) || "")) || (typeof uiVi === "function" && uiVi());
      const caller = askFn || (typeof sample !== "undefined" ? sample : null);
      if (caller) {
        const prompt = [
          "Write a 3-step progressive hint ladder for this math homework problem WITHOUT revealing the final answer.",
          "Step 1 (direction): what concept or first move to look at.",
          "Step 2 (key step): the core setup, identity, or transformation.",
          "Step 3 (nearly done): everything except the final arithmetic / conclusion.",
          "LANGUAGE: " + (vi ? "Vietnamese" : "English") + ". Math in $...$.",
          "PROBLEM: " + (it.q || ""),
          it.solution ? "REFERENCE SOLUTION (do NOT reveal the final answer in hints): " + it.solution : "",
          'OUTPUT only JSON inside <hints>...</hints>: <hints>["step 1", "step 2", "step 3"]</hints>'
        ].join("\n");
        try {
          const opts = typeof lightOpts === "function" ? lightOpts({ effort: "low", cache: false, schema: typeof SCHEMAS !== "undefined" ? SCHEMAS.hints : undefined }) : {};
          const res = await caller(prompt, opts);
          const raw = (res && res.text) || String(res || "");
          const arr = typeof parseJsonTag === "function" ? parseJsonTag(raw, "hints") : (() => {
            const m = raw.match(/<hints>([\s\S]*?)<\/hints>/i);
            try { return m ? JSON.parse(m[1]) : null; } catch (e) { return null; }
          })();
          if (Array.isArray(arr) && arr.length >= 3) {
            it.hints = arr.slice(0, 3).map((x) => String(x || "").trim());
            if (typeof Homework !== "undefined" && Homework) Homework.saveSoon();
            return it.hints;
          }
        } catch (e) {}
      }
      // Deterministic 3-step fallback if offline/no Claude
      const base = Array.isArray(it.hints) ? it.hints.slice() : [];
      const h1 = base[0] || (vi ? ("Hướng đi: xác định dạng bài và kiến thức liên quan (" + (it.topic || "kiến thức nền") + ").") : ("Direction: identify the key structure and method (" + (it.topic || "known tools") + ")."));
      const h2 = base[1] || (vi ? "Bước chính: viết biểu thức/điều kiện trung gian trước khi biến đổi tiếp." : "Key step: set up the core equation, condition, or inequality cleanly.");
      const h3 = base[2] || (vi ? "Gần xong: rút gọn vế vừa lập và đối chiếu điều kiện để tìm đáp số cuối." : "Nearly done: simplify your equation/bound and check the domain/equality condition.");
      it.hints = [h1, h2, h3];
      return it.hints;
    },

    // Reveal next rung (1 -> 2 -> 3) of the hint ladder and update A.hintsUsed (reduces mastery credit in Job 11)
    async revealNextHint(set, it, idx, askFn) {
      const A = (set.answers[idx] = set.answers[idx] || {});
      const cur = Number(A.hintStep || 0);
      if (cur >= 3) return cur;
      A.hintBusy = true;
      if (typeof Homework !== "undefined" && Homework && Homework.renderHubSection) Homework.renderHubSection();
      try {
        await this.ensureLadder(set, it, idx, askFn);
        A.hintStep = Math.min(3, cur + 1);
        A.hintsUsed = Math.max(Number(A.hintsUsed || 0), A.hintStep);
        if (typeof Homework !== "undefined" && Homework) Homework.saveSoon();
      } finally {
        A.hintBusy = false;
        if (typeof Homework !== "undefined" && Homework && Homework.renderHubSection) Homework.renderHubSection();
      }
      return A.hintStep;
    },

    // "Em bị kẹt ở đây / I'm stuck here" coach nudge (reuses 13-study-mode Socratic philosophy, NEVER gives the answer)
    async askStuckCoach(set, it, idx, stuckMsg, askFn) {
      const A = (set.answers[idx] = set.answers[idx] || {});
      const vi = /vietnamese/i.test(String((set && set.lang) || "")) || (typeof uiVi === "function" && uiVi());
      const work = String(stuckMsg || A.text || "").trim();
      A.coachBusy = true;
      if (typeof Homework !== "undefined" && Homework && Homework.renderHubSection) Homework.renderHubSection();
      try {
        const caller = askFn || (typeof sample !== "undefined" ? sample : null);
        let reply = "";
        if (caller) {
          const prompt = [
            "You are a Socratic math coach helping a student who is STUCK on a homework item.",
            "STRICT RULE: NEVER give the final answer or solve the problem for them. Give ONE short guiding question or next-step nudge (<= 60 words) from where they got stuck.",
            "LANGUAGE: " + (vi ? "Vietnamese" : "English") + ". Math in $...$.",
            "PROBLEM: " + (it.q || ""),
            "STUDENT'S CURRENT WORK / WHERE THEY ARE STUCK: " + (work || "(haven't started yet)"),
            "Write only the short coaching reply."
          ].join("\n");
          const opts = typeof lightOpts === "function" ? lightOpts({ effort: "low", cache: false }) : {};
          const res = await caller(prompt, opts);
          reply = String((res && res.text) || "").trim();
        }
        if (!reply) {
          reply = vi
            ? "Hãy kiểm tra lại giả thiết đã cho và thử viết bước biến đổi đầu tiên nhé — bạn đang vướng ở phép biến đổi nào?"
            : "Check the givens first and try writing down one intermediate expression — which exact step feels unclear?";
        }
        A.coachReply = reply;
        A.hintsUsed = Number(A.hintsUsed || 0) + 1;
        if (typeof Homework !== "undefined" && Homework) Homework.saveSoon();
        return reply;
      } finally {
        A.coachBusy = false;
        if (typeof Homework !== "undefined" && Homework && Homework.renderHubSection) Homework.renderHubSection();
      }
    },

    // Attempt gate for "Xem lời giải / Show solution": ONLY allowed after at least 1 submitted attempt
    canShowSolution(A) {
      return !!(A && Number(A.attempts || 0) >= 1);
    },

    toggleSolution(set, idx) {
      const A = (set.answers[idx] = set.answers[idx] || {});
      if (!this.canShowSolution(A)) return false;
      A.showSolution = !A.showSolution;
      if (typeof Homework !== "undefined" && Homework) {
        Homework.saveSoon();
        Homework.renderHubSection();
      }
      return A.showSolution;
    },

    // Explain-back after a correct answer: 1-sentence justification -> graded lightly -> stronger mastery evidence (level: "explain")
    async gradeExplainBack(set, it, idx, explanation, askFn) {
      const A = (set.answers[idx] = set.answers[idx] || {});
      const txt = String(explanation != null ? explanation : (A.explainText || "")).trim();
      if (!txt) return null;
      const vi = /vietnamese/i.test(String((set && set.lang) || "")) || (typeof uiVi === "function" && uiVi());
      A.explainText = txt;
      A.explainBusy = true;
      if (typeof Homework !== "undefined" && Homework && Homework.renderHubSection) Homework.renderHubSection();
      try {
        let g = null;
        const caller = askFn || (typeof sample !== "undefined" ? sample : null);
        if (caller) {
          const prompt = [
            "Grade a student's ONE-SENTENCE explanation of WHY their correct math step works.",
            "PROBLEM: " + (it.q || ""),
            "REFERENCE SOLUTION: " + (it.solution || ""),
            "STUDENT EXPLANATION: " + txt,
            "LANGUAGE for feedback: " + (vi ? "Vietnamese" : "English") + ".",
            'OUTPUT only JSON inside <explain>...</explain>: <explain>{"good": true|false, "feedback": "one short sentence"}</explain>'
          ].join("\n");
          try {
            const opts = typeof lightOpts === "function" ? lightOpts({ effort: "low", cache: false, schema: typeof SCHEMAS !== "undefined" ? SCHEMAS.explain : undefined }) : {};
            const res = await caller(prompt, opts);
            const raw = (res && res.text) || String(res || "");
            g = typeof parseJsonTag === "function" ? parseJsonTag(raw, "explain") : (() => {
              const m = raw.match(/<explain>([\s\S]*?)<\/explain>/i);
              try { return m ? JSON.parse(m[1]) : null; } catch (e) { return null; }
            })();
          } catch (e) {}
        }
        if (!g || typeof g.good !== "boolean") {
          // not graded (no reply / unreadable): no mastery credit; the student can try again
          g = {
            good: false, ungraded: true,
            feedback: vi ? "Chưa chấm được lời giải thích (lỗi kết nối hoặc trả lời không đọc được). Bấm gửi lại nhé." : "Couldn't grade the explanation (connection or unreadable reply). Please send it again."
          };
        }
        A.explainResult = g;

        // Stronger evidence of mastery in Learner (level: "explain" has weight 1.5 in Job 11!)
        if (g.good && !A.explainCredited) {
          A.explainCredited = true;
          const L = typeof Learner !== "undefined" ? Learner : null;
          if (L && L.recordSignal) {
            const mechId = it.mechId || (typeof Hub !== "undefined" && Hub && Hub.idFor ? Hub.idFor(it.topic || "homework") : ("m-" + String(it.topic || "homework").toLowerCase().replace(/[^a-z0-9]+/g, "-")));
            L.recordSignal(mechId, { score: 1, level: "explain", hints: 0, name: it.topic || "Homework" });
          }
        }
        if (typeof Homework !== "undefined" && Homework) Homework.saveSoon();
        return g;
      } finally {
        A.explainBusy = false;
        if (typeof Homework !== "undefined" && Homework && Homework.renderHubSection) Homework.renderHubSection();
      }
    },

    // Attach inline action buttons to a homework item's action row
    attachControls(box, actRow, set, it, idx, A, vi) {
      const step = Number(A.hintStep || 0);
      const hintBtn = document.createElement("button");
      hintBtn.type = "button"; hintBtn.className = "ghost small"; hintBtn.dataset.act = "hw-hint";
      hintBtn.disabled = !!A.hintBusy || step >= 3;
      hintBtn.textContent = A.hintBusy
        ? (vi ? "Đang tạo gợi ý…" : "Loading hint…")
        : step >= 3
          ? (vi ? "Đã mở đủ 3 gợi ý" : "All 3 hints shown")
          : (vi ? ("Gợi ý " + (step + 1) + "/3") : ("Hint " + (step + 1) + "/3"));
      hintBtn.addEventListener("click", () => this.revealNextHint(set, it, idx));

      const stuckBtn = document.createElement("button");
      stuckBtn.type = "button"; stuckBtn.className = "ghost small"; stuckBtn.dataset.act = "hw-stuck";
      stuckBtn.disabled = !!A.coachBusy;
      stuckBtn.textContent = A.coachBusy ? (vi ? "Đang hỏi gia sư…" : "Asking coach…") : (vi ? "Em bị kẹt ở đây" : "I'm stuck here");
      stuckBtn.addEventListener("click", () => this.askStuckCoach(set, it, idx, A.text || ""));

      const solBtn = document.createElement("button");
      solBtn.type = "button"; solBtn.className = "ghost small"; solBtn.dataset.act = "hw-solution";
      const unlocked = this.canShowSolution(A);
      solBtn.disabled = !unlocked;
      solBtn.title = unlocked ? "" : (vi ? "Hãy nộp bài làm trước khi xem lời giải." : "Submit at least one attempt before viewing the solution.");
      solBtn.textContent = !unlocked
        ? (vi ? "Xem lời giải (nộp bài trước)" : "Show solution (try first)")
        : (A.showSolution ? (vi ? "Ẩn lời giải" : "Hide solution") : (vi ? "Xem lời giải" : "Show solution"));
      solBtn.addEventListener("click", () => this.toggleSolution(set, idx));

      actRow.append(hintBtn, stuckBtn, solBtn);
    },

    // Attach revealed hints, coach nudge, unlocked solution, and post-correct explain-back box
    attachPanels(box, set, it, idx, A, vi) {
      const step = Number(A.hintStep || 0);
      // Hard items: what to try first (not a hint about this item, so it does not count as one)
      if (typeof IdeaCards !== "undefined" && !A.result && (it.bucket === "challenge" || it.level === "hard")) {
        const idea = IdeaCards.node({ text: it.q, key: "hw:" + set.id + ":" + idx, vi });
        if (idea) box.appendChild(idea);
      }
      const rungNames = vi ? ["Hướng đi", "Bước chính", "Gần xong"] : ["Direction", "Key step", "Nearly done"];
      if (step > 0 && Array.isArray(it.hints)) {
        const hBox = document.createElement("div");
        hBox.className = "card hw-hints-box";
        const lines = [];
        for (let k = 0; k < Math.min(step, it.hints.length); k++) {
          lines.push("- **" + rungNames[k] + " (" + (k + 1) + "/3):** " + it.hints[k]);
        }
        if (typeof setMD === "function") setMD(hBox, lines.join("\n"));
        else hBox.textContent = lines.join("\n");
        box.appendChild(hBox);
      }

      if (A.coachReply) {
        const cBox = document.createElement("div");
        cBox.className = "card hw-coach-box";
        const msg = (vi ? "**Gợi mở từ gia sư:** " : "**Coach nudge:** ") + A.coachReply;
        if (typeof setMD === "function") setMD(cBox, msg);
        else cBox.textContent = msg;
        box.appendChild(cBox);
      }

      if (A.showSolution && this.canShowSolution(A)) {
        const sBox = document.createElement("div");
        sBox.className = "card hw-sol-box";
        const msg = (vi ? "**Lời giải:** " : "**Solution:** ") + (it.solution || ("$" + (it.answer || "") + "$"));
        if (typeof setMD === "function") setMD(sBox, msg);
        else sBox.textContent = msg;
        box.appendChild(sBox);
      }

      // Optional explain-back after a correct answer
      const isOk = !!(A.result && (A.result.verdict === "correct" || ((it.marks || 1) && A.result.score >= (it.marks || 1))));
      if (isOk) {
        const eBox = document.createElement("div");
        eBox.className = "card hw-explain-box";
        const lbl = document.createElement("div");
        lbl.className = "footnote";
        lbl.textContent = vi ? "Tùy chọn: Giải thích vì sao bước này đúng (1 câu để tăng mức nắm vững):" : "Optional: Explain in one sentence why this step works (boosts mastery credit):";
        const inp = document.createElement("input");
        inp.type = "text"; inp.className = "grow"; inp.value = A.explainText || "";
        inp.placeholder = vi ? "Ví dụ: Vì mẫu dương nên nhân hai vế giữ nguyên chiều bất đẳng thức…" : "e.g. Because the denominator is positive, multiplying preserves the inequality…";
        inp.addEventListener("input", () => { A.explainText = inp.value; });
        const go = document.createElement("button");
        go.type = "button"; go.className = "primary small"; go.dataset.act = "hw-explain-submit";
        go.disabled = !!A.explainBusy;
        go.textContent = A.explainBusy ? (vi ? "Đang chấm…" : "Checking…") : (vi ? "Gửi giải thích" : "Check explanation");
        go.addEventListener("click", () => this.gradeExplainBack(set, it, idx, inp.value));
        const row = document.createElement("div");
        row.className = "coach-actions";
        row.append(inp, go);
        eBox.append(lbl, row);
        if (A.explainResult) {
          const fb = document.createElement("p");
          fb.className = "footnote";
          fb.textContent = (A.explainResult.good ? (vi ? "Tuyệt! " : "Nice! ") : (vi ? "Gợi ý: " : "Tip: ")) + (A.explainResult.feedback || "");
          eBox.appendChild(fb);
        }
        box.appendChild(eBox);
      }
    }
  };
