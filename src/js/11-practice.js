  // ---------- practice set by level (Knowing → Understanding → Applying: similar → Applying: harder) ----------
  // Made on request (one call). MCQ only for recognising theorems and facts; everything else is free response,
  // typed or photographed, graded against a short marking guide; answers the engine can compute are checked
  // when the set is made (wrong ones are dropped) and again on every submission (the engine overrides the grader).
  const PR_LEVELS = [
    { id: "know", vi: "Nhận biết", en: "Knowing", viD: "Nhận ra định lý, định nghĩa, công thức đã dùng.", enD: "Recognise the theorems, definitions and formulas used." },
    { id: "understand", vi: "Thông hiểu", en: "Understanding", viD: "Giải thích vì sao một bước đúng, áp dụng trực tiếp.", enD: "Explain why a step works; apply it directly." },
    { id: "apply", vi: "Vận dụng", en: "Applying: similar", viD: "Bài tương tự, cùng ý tưởng, viết lời giải đầy đủ.", enD: "Similar problems with the same ideas; write a full solution." },
    { id: "hard", vi: "Vận dụng cao", en: "Applying: harder", viD: "Bài khó hơn, phải kết hợp và biến đổi các ý tưởng.", enD: "Harder problems that combine and stretch the ideas." }
  ];
  function practicePrompt(ctx) {
    return [
      "Make a PRACTICE SET for a student who has just studied this problem and its checked solution. It trains exactly the ideas the solution uses, from recognising them to applying them in harder settings.",
      "",
      "PROBLEM:", ctx.problem,
      "",
      "CHECKED SOLUTION (and its key ideas):", String(ctx.solution || "").slice(0, 10000),
      ctx.profileText ? "\nSTUDENT PROFILE (match their level, curriculum and words):\n" + ctx.profileText.slice(0, 1200) : "",
      "",
      "LEVELS (Vietnamese exam levels):",
      "- know (Nhận biết): 3 multiple-choice questions ONLY about recognising the theorems, definitions, formulas and standard facts the solution uses (which theorem gives this, what is the statement, which condition is needed). 4 choices, one correct, plausible distractors.",
      "- understand (Thông hiểu): 2 short FREE-RESPONSE questions: justify one step of the solution, find the missing reason, or apply one idea directly in one or two lines.",
      "- apply (Vận dụng): 3 FREE-RESPONSE problems similar to the original (same ideas, new numbers or configuration), each needing a full short solution.",
      "- hard (Vận dụng cao): 2 FREE-RESPONSE problems that are clearly harder: combine the ideas with one more step, a generalisation, a parameter, or a less obvious configuration. Exam-worthy, solvable by this student.",
      "Every free-response item has: 2 progressive hints (the first only points the direction), the final answer in a short form (or 'proof' for proofs), a concise model solution, and a marking guide of 2–4 points with marks summing to the item's marks (understand: 1, apply: 2, hard: 3).",
      "When an item's final answer can be computed by an algebra engine, add \"engine\": a task {\"kind\": \"equation\" | \"system\" | \"evaluate\" | \"extremum\" | \"parameter\" | \"prove\" | \"integer\", \"vars\": [...], \"goal\": \"...\" (SymPy syntax, * for products, ** for powers), \"given\": [...], \"want\": \"min\"|\"max\" for extremum}. Otherwise \"engine\": null.",
      "Write everything in " + ctx.lang + ". Math in $...$.",
      "",
      "OUTPUT only: <practice>{\"levels\": [",
      " {\"level\": \"know\", \"items\": [{\"type\": \"mcq\", \"q\": \"…\", \"choices\": [\"…\", \"…\", \"…\", \"…\"], \"answer\": 0, \"why\": \"…\"}]},",
      " {\"level\": \"understand\", \"items\": [{\"type\": \"free\", \"q\": \"…\", \"marks\": 1, \"hints\": [\"…\", \"…\"], \"answer\": \"…\", \"solution\": \"…\", \"guide\": [{\"point\": \"…\", \"marks\": 0.5}], \"engine\": null}]},",
      " {\"level\": \"apply\", \"items\": [ … ]}, {\"level\": \"hard\", \"items\": [ … ]}",
      "]}</practice>"
    ].join("\n");
  }
  function practiceGradePrompt(ctx, item, text) {
    return [
      "Grade a student's answer to a practice question, fairly and briefly. Correctness first: a right final answer with a wrong or missing reason does not earn the reasoning marks.",
      "",
      "QUESTION:", item.q,
      "",
      "MODEL SOLUTION:", item.solution || "",
      "FINAL ANSWER: " + (item.answer || ""),
      "MARKING GUIDE (" + item.marks + " marks): " + JSON.stringify(item.guide || []),
      "",
      text ? "STUDENT'S ANSWER:\n" + text : "STUDENT'S ANSWER: in the attached photo(s); read it exactly as written.",
      "",
      "A different valid method earns full marks. Marks in multiples of 0.25.",
      "Write in " + ctx.lang + ", to the student, in 1–3 short sentences: what is right, what is missing or wrong, the one thing to do next.",
      "OUTPUT only: <result>{\"score\": 1.5, \"verdict\": \"correct\" | \"partial\" | \"wrong\", \"final_answer\": \"the student's final answer, or '' if none\", \"feedback\": \"…\", \"missing\": [\"…\"]}</result>"
    ].join("\n");
  }
  function practiceOf(R) { return (R.practice = R.practice || { set: null, answers: {}, busy: "", error: "" }); }
  function claimFor(task, answer) {
    if (!task || !answer) return null;
    if (["equation", "system", "integer", "evaluate"].includes(task.kind)) return String(answer).replace(/\$/g, "");
    return null;
  }
  async function buildPractice(R) {
    const P = practiceOf(R);
    if (P.busy || !R.solutionFinal) return;
    P.busy = "make"; P.error = ""; renderPractice(R);
    try {
      const res = await sample(practicePrompt(R.ctx), modelOptsFor(R, { effort: "medium", cache: false, schema: SCHEMAS.practice }));
      const set = parseJsonTag(res.text, "practice");
      if (!set || !Array.isArray(set.levels)) throw { code: "bad_output" };
      // check every computable answer key (free-response AND computational MCQ) with the engine;
      // regenerate any wrong items once, re-check, and drop items that are still wrong (Job 9)
      P.busy = "check"; renderPractice(R);
      async function verifyPracticeItems(items) {
        const checks = [];
        items.forEach((it) => {
          if (it && it.engine && typeof it.engine === "object") {
            const ans = it.type === "mcq" && Array.isArray(it.choices) ? it.choices[Number(it.answer)] : it.answer;
            checks.push({ it, ans });
          }
        });
        if (!checks.length) return;
        const out = await ALG.run({ mode: "solve", tasks: checks.map(({ it, ans }, i) => Object.assign({ id: "p" + i }, it.engine, claimFor(it.engine, ans) ? { claim: claimFor(it.engine, ans) } : {})), seconds: Math.min(40, 5 + 4 * checks.length) }, 90000);
        checks.forEach(({ it }, i) => {
          const r = out && out.results && out.results[i];
          if (!r) { it.keyCheck = "unchecked"; return; }
          const cc = r.claim_check;
          const ev = extremumVerdict(it.engine, it.type === "mcq" && Array.isArray(it.choices) ? it.choices[Number(it.answer)] : it.answer, r);
          const bad = (r.status === "false" && it.engine.kind === "prove") || (cc && ((cc.invalid && cc.invalid.length) || cc.matches === false || cc.count_matches === false)) || ev === "mismatch";
          it.keyCheck = bad ? "wrong" : (["solved_exact", "proven", "value_exact", "value_proven", "value_recognised", "solved_recognised", "proven_none", "solved_search", "computed"].includes(r.status) && (it.engine.kind !== "extremum" || ev === "match")) ? "checked" : "unchecked";
          if (bad) it.engineAnswer = r.answer_latex || "";
        });
      }
      const allItems = [];
      set.levels.forEach((L) => (L.items || []).forEach((it) => {
        it.marks = Number(it.marks) || ({ understand: 1, apply: 2, hard: 3 }[L.level] || 1);
        allItems.push(it);
      }));
      await verifyPracticeItems(allItems);
      const wrongList = [];
      set.levels.forEach((L) => (L.items || []).forEach((it, idx) => {
        if (it.keyCheck === "wrong") wrongList.push({ level: L.level, L, idx, it });
      }));
      if (wrongList.length) {
        try {
          const fixPrompt = [
            "The algebra engine rejected the answer key on the practice item(s) below. Rewrite EACH item cleanly with a verified correct answer (and matching engine task).",
            "",
            wrongList.map((w, i) => (i + 1) + ". [" + w.level + "] " + w.it.q + " | claimed answer: " + (w.it.answer ?? "") + (w.it.engineAnswer ? " | engine found: " + w.it.engineAnswer : "")).join("\n"),
            "",
            "Write in " + R.ctx.lang + ". OUTPUT only: <practice>{\"items\": [ ... same item JSON schema, one per rejected item in order ... ]}</practice>"
          ].join("\n");
          const fixRes = await sample(fixPrompt, lightOptsFor(R, { effort: "medium", cache: false, schema: SCHEMAS.practice_repair }));
          const fixed = parseJsonTag(fixRes.text, "practice");
          if (fixed && Array.isArray(fixed.items)) {
            const repls = fixed.items.slice(0, wrongList.length).filter((x) => x && typeof x === "object");
            repls.forEach((it, i) => { it.marks = wrongList[i].it.marks; });
            await verifyPracticeItems(repls);
            repls.forEach((it, i) => {
              if (it.keyCheck !== "wrong") wrongList[i].L.items[wrongList[i].idx] = it;
            });
          }
        } catch (e) {}
      }
      let dropped = 0;
      set.levels.forEach((L) => {
        const beforeLen = (L.items || []).length;
        L.items = (L.items || []).filter((it) => it.keyCheck !== "wrong").slice(0, 4);
        dropped += Math.max(0, beforeLen - L.items.length);
      });
      P.set = set; P.answers = {};
      P.dropped = dropped;
    } catch (e) {
      P.error = e && e.code === "bad_output" ? T(R, "Bộ luyện tập trả về không đọc được. Bấm lại nhé.", "The practice set came back unreadable. Press the button again.") : errorCopy(e).replace(" What finished is kept; press Build my path to try again.", "");
    }
    P.busy = ""; saveRunSoon(R); renderPractice(R);
  }
  const prFiles = new WeakMap();      // item -> [Blob]
  async function gradePracticeItem(R, key, item) {
    const P = practiceOf(R);
    const A = (P.answers[key] = P.answers[key] || {});
    const files = prFiles.get(item) || [];
    if (A.busy || (!String(A.text || "").trim() && !files.length)) return;
    A.busy = true; renderPractice(R);
    try {
      const opts = files.length ? modelOptsFor(R, { effort: "low", images: files, cache: false, schema: SCHEMAS.result }) : lightOptsFor(R, { effort: "medium", cache: false, schema: SCHEMAS.result });
      const res = await sample(practiceGradePrompt(R.ctx, item, String(A.text || "").trim()), opts);
      const g = parseJsonTag(res.text, "result");
      if (!g) throw { code: "bad_output" };
      g.score = Math.min(item.marks, Math.round(Math.max(0, Number(g.score) || 0) * 4) / 4);
      // the engine has the last word on a computable final answer
      const claim = claimFor(item.engine, g.final_answer);
      if (claim && item.keyCheck === "checked") {
        const out = await ALG.run({ mode: "solve", tasks: [Object.assign({ id: "a" }, item.engine, { claim })], seconds: 12 }, 40000);
        const r = out && out.results && out.results[0];
        const cc = r && r.claim_check;
        if (cc) {
          const bad = (cc.invalid && cc.invalid.length) || cc.matches === false || cc.count_matches === false;
          g.engine = bad ? "wrong" : "right";
          if (bad && g.verdict === "correct") { g.verdict = "partial"; g.score = Math.min(g.score, Math.round(item.marks * 0.5 * 4) / 4); }
          if (bad) g.feedback = (isVi(R) ? "Engine kiểm tra: đáp số cuối của em chưa đúng. " : "Engine check: your final answer is not right. ") + (g.feedback || "");
        }
      }
      A.result = g; A.attempts = (A.attempts || 0) + 1;
      try {
        if (typeof Learner !== "undefined" && Learner) {
          const li = parseInt(String(key).split(":")[0], 10);
          const lv = (P.set && P.set.levels && P.set.levels[li] && P.set.levels[li].level) || "apply";
          Learner.recordPracticeResult(R, item, lv, item.marks ? g.score / item.marks : 0, A.hints || 0);
        }
        if (typeof Mistakes !== "undefined" && Mistakes) Mistakes.ingestPractice(R, item, g);
      } catch (e) {}
      try { if (typeof FixLoop !== "undefined") FixLoop.fromPractice(R, item, A); } catch (e) {}
    } catch (e) {
      A.error = e && e.code === "bad_output" ? T(R, "Chưa chấm được, bấm Nộp lại nhé.", "Couldn't grade it; press Submit again.") : errorCopy(e).replace(" What finished is kept; press Build my path to try again.", "");
    }
    A.busy = false; saveRunSoon(R); renderPractice(R);
  }
  function renderPractice(R) {
    const sec = q("#sec-practice");
    if (!sec || !R) return;
    const vi = isVi(R), P = practiceOf(R);
    q("#practiceIntro").textContent = vi
      ? "Bộ luyện tập theo 4 mức: Nhận biết (trắc nghiệm, nhận ra định lý) → Thông hiểu → Vận dụng (bài tương tự) → Vận dụng cao (bài khó hơn). Các mức sau đều là tự luận: viết lời giải rồi nộp để chấm (gõ hoặc chụp ảnh). Đáp số tính được đã được engine kiểm tra trước."
      : "Four levels: Knowing (multiple choice: recognise the theorems) → Understanding → Applying: similar → Applying: harder. All but the first are free response: write your solution and submit it (typed or a photo). Computable answers were checked by the engine first.";
    const btn = q("#practiceBtn");
    btn.hidden = !!P.set;
    btn.disabled = !!P.busy || !R.solutionFinal;
    btn.textContent = P.busy === "make" ? (vi ? "Đang soạn bài tập…" : "Writing the exercises…") : P.busy === "check" ? (vi ? "Engine đang kiểm đáp án…" : "The engine is checking the answers…") : (vi ? "Tạo bộ luyện tập" : "Create the practice set");
    q("#practiceStatus").textContent = !R.solutionFinal ? (vi ? "Giải xong bài này trước nhé." : "Solve this problem first.") : P.error || (P.dropped ? (vi ? P.dropped + " câu có đáp án sai đã bị engine loại." : P.dropped + " item(s) with a wrong answer key were removed by the engine.") : "");
    const box = q("#practiceBox");
    box.innerHTML = "";
    if (!P.set) return;
    // overall progress
    let got = 0, max = 0;
    P.set.levels.forEach((L, li) => (L.items || []).forEach((it, ii) => { const a = P.answers[li + ":" + ii]; max += it.type === "mcq" ? 1 : it.marks; if (a && a.result) got += it.type === "mcq" ? (a.result.correct ? 1 : 0) : a.result.score; }));
    const prog = document.createElement("p"); prog.className = "footnote";
    prog.textContent = (vi ? "Điểm luyện tập: " : "Practice score: ") + fmtMark(got, vi) + " / " + fmtMark(max, vi);
    box.appendChild(prog);
    P.set.levels.forEach((L, li) => {
      const meta = PR_LEVELS.find((x) => x.id === L.level) || { vi: L.level, en: L.level, viD: "", enD: "" };
      const sec2 = document.createElement("section"); sec2.className = "card pr-level";
      const h = document.createElement("h3"); h.textContent = (li + 1) + ". " + (vi ? meta.vi : meta.en);
      const d = document.createElement("p"); d.className = "footnote"; d.textContent = vi ? meta.viD : meta.enD;
      sec2.appendChild(h); sec2.appendChild(d);
      (L.items || []).forEach((it, ii) => {
        const key = li + ":" + ii, A = (P.answers[key] = P.answers[key] || {});
        const card = document.createElement("div"); card.className = "pr-item";
        const qd = document.createElement("div"); qd.className = "md"; setMD(qd, "**" + (vi ? "Câu " : "Q") + (ii + 1) + (it.type === "free" ? " (" + fmtMark(it.marks, vi) + (vi ? " điểm" : " mark" + (it.marks === 1 ? "" : "s")) + ")" : "") + ".** " + it.q);
        card.appendChild(qd);
        if (it.type === "mcq") {
          const ol = document.createElement("div"); ol.className = "pr-choices";
          (it.choices || []).forEach((c, ci) => {
            const b = document.createElement("button"); b.type = "button"; b.className = "pr-choice";
            setMD(b, String.fromCharCode(65 + ci) + ". " + c, true);
            if (A.result) { b.disabled = true; if (ci === it.answer) b.classList.add("right"); else if (ci === A.pick) b.classList.add("wrong"); }
            b.addEventListener("click", () => {
              A.pick = ci; A.result = { correct: ci === Number(it.answer) };
              try { if (typeof Learner !== "undefined") Learner.recordPracticeResult(R, it, L.level || "know", A.result.correct ? 1 : 0, 0); } catch (e) {}
              try { if (typeof FixLoop !== "undefined") FixLoop.fromPractice(R, it, A); } catch (e) {}
              saveRunSoon(R); renderPractice(R);
            });
            ol.appendChild(b);
          });
          card.appendChild(ol);
          if (A.result) { const w = document.createElement("div"); w.className = "md coach-note"; setMD(w, (A.result.correct ? (vi ? "**Đúng.** " : "**Right.** ") : (vi ? "**Chưa đúng.** " : "**Not quite.** ")) + (it.why || "")); card.appendChild(w); }
        } else {
          const shown = A.hints || 0;
          (it.hints || []).slice(0, shown).forEach((hh, hi) => { const x = document.createElement("div"); x.className = "md walk-ask"; setMD(x, "**" + (vi ? "Gợi ý " : "Hint ") + (hi + 1) + ":** " + hh); card.appendChild(x); });
          const ta = document.createElement("textarea"); ta.rows = 4; ta.value = A.text || ""; ta.placeholder = vi ? "Viết lời giải của em (dùng $…$ cho công thức nếu muốn)…" : "Write your solution (use $…$ for formulas if you like)…";
          ta.addEventListener("input", () => { A.text = ta.value; saveRunSoon(R); });
          card.appendChild(ta);
          const row = document.createElement("div"); row.className = "coach-actions";
          const ph = document.createElement("label"); ph.className = "ghost small filebtn"; ph.textContent = (prFiles.get(it) || []).length ? (vi ? "Đã chọn " + prFiles.get(it).length + " ảnh" : prFiles.get(it).length + " photo(s)") : (vi ? "Chụp / chọn ảnh" : "Photo");
          const fi = document.createElement("input"); fi.type = "file"; fi.accept = "image/*"; fi.multiple = true; fi.hidden = true;
          fi.addEventListener("change", async () => { const list = [...(fi.files || [])].slice(0, 4); const blobs = []; for (const f of list) blobs.push(await shrinkImage(f, 1600)); prFiles.set(it, blobs); renderPractice(R); });
          ph.appendChild(fi);
          row.appendChild(ph);
          if (shown < (it.hints || []).length) { const hb = document.createElement("button"); hb.type = "button"; hb.className = "ghost small"; hb.textContent = vi ? "Gợi ý" : "Hint"; hb.addEventListener("click", () => { A.hints = shown + 1; saveRunSoon(R); renderPractice(R); }); row.appendChild(hb); }
          const sp2 = document.createElement("span"); sp2.className = "grow"; row.appendChild(sp2);
          if (A.result || shown >= (it.hints || []).length) {
            const sb = document.createElement("button"); sb.type = "button"; sb.className = "ghost small"; sb.textContent = A.showSol ? (vi ? "Ẩn lời giải mẫu" : "Hide model solution") : (vi ? "Xem lời giải mẫu" : "Model solution");
            sb.addEventListener("click", () => { A.showSol = !A.showSol; saveRunSoon(R); renderPractice(R); }); row.appendChild(sb);
          }
          const go = document.createElement("button"); go.type = "button"; go.className = "primary"; go.disabled = !!A.busy;
          go.textContent = A.busy ? (vi ? "Đang chấm…" : "Grading…") : A.result ? (vi ? "Nộp lại" : "Submit again") : (vi ? "Nộp bài" : "Submit");
          go.addEventListener("click", () => gradePracticeItem(R, key, it));
          row.appendChild(go);
          card.appendChild(row);
          if (A.error && !A.busy) { const er = document.createElement("p"); er.className = "footnote coach-err"; er.textContent = A.error; card.appendChild(er); }
          if (A.result) {
            const g = A.result;
            const rr = document.createElement("div"); rr.className = "pr-result " + (g.verdict || "");
            const badge = document.createElement("span"); badge.className = "badge " + (g.verdict === "correct" ? "ok" : g.verdict === "partial" ? "fixed" : "bad");
            badge.textContent = fmtMark(g.score, vi) + "/" + fmtMark(it.marks, vi) + " · " + (vi ? { correct: "Đúng", partial: "Đúng một phần", wrong: "Chưa đúng" } : { correct: "Correct", partial: "Partly right", wrong: "Not yet" })[g.verdict || "wrong"];
            rr.appendChild(badge);
            if (g.engine) { const eb = document.createElement("span"); eb.className = "badge " + (g.engine === "right" ? "ok" : "bad"); eb.textContent = g.engine === "right" ? (vi ? "Đáp số: engine xác nhận" : "Answer confirmed by the engine") : (vi ? "Đáp số: engine bác" : "Answer refuted by the engine"); rr.appendChild(eb); }
            const fb = document.createElement("div"); fb.className = "md"; setMD(fb, (g.feedback || "") + ((g.missing || []).length ? "  \n_" + (vi ? "Còn thiếu: " : "Missing: ") + g.missing.join("; ") + "_" : "")); rr.appendChild(fb);
            card.appendChild(rr);
          }
          if (A.showSol) { const ms = document.createElement("div"); ms.className = "md pr-model"; setMD(ms, "**" + (vi ? "Đáp số: " : "Answer: ") + "**" + (it.answer || "") + "\n\n" + (it.solution || "")); card.appendChild(ms); }
          if (it.keyCheck === "checked") { const kc = document.createElement("p"); kc.className = "footnote"; kc.textContent = vi ? "Đáp án của câu này đã được engine kiểm tra." : "This answer key was checked by the engine."; card.appendChild(kc); }
        }
        const fix = A.fix && typeof FixLoop !== "undefined" && FixLoop.link(A.fix, vi);
        if (fix) card.appendChild(fix);
        sec2.appendChild(card);
      });
      box.appendChild(sec2);
    });
    const again = document.createElement("button"); again.type = "button"; again.className = "ghost small"; again.textContent = vi ? "Tạo bộ mới" : "New set";
    again.addEventListener("click", () => { P.set = null; buildPractice(R); });
    box.appendChild(again);
  }
  // ---------- how to study this problem (shown above the tabs) ----------
  function renderGuide(R) {
    let g = q("#studyGuide");
    if (!g) return;
    g.hidden = !(R && R.solutionFinal);
    if (g.hidden) return;
    const vi = isVi(R);
    g.querySelector("summary").textContent = vi ? "Cách học bài này hiệu quả (7 bước)" : "How to learn this problem well (7 steps)";
    const steps = vi ? [
      "**Tự làm trước, 15–20 phút.** Mở tab **Your steps**, bật chế độ học, viết các bước em làm được. Máy chỉ hỏi gợi ý ngược từ điều cần chứng minh, không đưa lời giải.",
      "**Khi bí:** trả lời câu hỏi gợi ý; vẫn bí thì đọc dòng **Hướng suy nghĩ** đầu lời giải rồi quay lại tự làm tiếp.",
      "**Đọc lời giải (tab Solution):** bấm **Giải thích từng bước**, trả lời câu hỏi của mỗi bước *trước khi* bấm **Xem lý do**; bật **Thử sức** để tự làm các bước cuối. Đọc cả **Cách 2** và so sánh hai hướng.",
      "**Lấp lỗ hổng:** bấm **Build the learning path**, mở tab **Steps** học từng định lý em chưa vững, rồi làm tab **Quiz** để kiểm tra.",
      "**Luyện tập (tab Practice):** bấm **Tạo bộ luyện tập**, làm theo thứ tự Nhận biết → Thông hiểu → Vận dụng → Vận dụng cao. Viết lời giải đầy đủ rồi **Nộp bài**; chỉ xem gợi ý khi đã nghĩ trên 5 phút; xem lời giải mẫu sau khi nộp.",
      "**Trình bày bài thi:** viết lại bài gốc hoàn chỉnh ra giấy, chụp gửi tab **Grade my work** để chấm theo biểu điểm; sửa các lỗi và đoạn dài dòng được chỉ ra.",
      "**Ôn lại sau 1–2 ngày:** làm lại các câu Vận dụng cao chưa đạt mà không xem gợi ý; mở lại bài trong **History**."
    ] : [
      "**Try it yourself first, 15–20 minutes.** Open **Your steps**, turn on study mode, write the steps you can do. It only asks guiding questions back from the goal; it never hands you the solution.",
      "**When stuck:** answer the guiding question; if still stuck, read the **Idea** line at the top of the solution, then go back to your own work.",
      "**Read the solution (Solution tab):** press **Walk me through it** and answer each step's question *before* **Show the reason**; turn on **Challenge** to do the last steps yourself. Read **Method 2** too and compare the routes.",
      "**Fill the gaps:** press **Build the learning path**, study each theorem you're unsure of in **Steps**, then take the **Quiz**.",
      "**Practise (Practice tab):** press **Create the practice set** and go in order Knowing → Understanding → Applying: similar → Applying: harder. Write full solutions and **Submit**; use a hint only after 5 minutes of thinking; read the model solution after submitting.",
      "**Exam write-up:** write the original problem out fully on paper, photograph it into **Grade my work** for a mark-scheme score; fix the errors and wordy parts it points out.",
      "**Review after 1–2 days:** redo the harder items you missed, without hints; reopen the problem from **History**."
    ];
    const ol = g.querySelector("ol");
    ol.innerHTML = "";
    steps.forEach((t) => { const li = document.createElement("li"); setMD(li, t, true); ol.appendChild(li); });
  }

