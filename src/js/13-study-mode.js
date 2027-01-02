  // ---------- study mode: the student's own steps, checked and continued with guiding questions ----------
  const COACH_ASK_STYLE = "Guide only with QUESTIONS, the way a good teacher does, usually reasoning backwards from what we want: 'Ta muốn chứng minh $AS \\\\perp EF$. Vậy góc giữa $AS$ và $EF$ phải bằng bao nhiêu, và góc nào trong hình giúp tính được nó?' or 'Để tứ giác $BFEC$ nội tiếp thì hai đỉnh $E$, $F$ cần nhìn cạnh nào dưới hai góc bằng nhau?'. A question is one or two sentences, ends with '?', and never states the result it is asking for.";
  function coachCheckPrompt(ctx, studentText, hasImage, engineText) {
    return [
      "You are a patient mathematics teacher coaching ONE student who is solving the problem below by themselves (study mode). The student shows the steps they have done so far. You know a verified reference solution, but the student must NOT be given it: they should find the way with your questions.",
      "",
      "PROBLEM:", ctx.problem,
      "",
      "REFERENCE SOLUTION (for you only; never quote it or reveal its steps):", (ctx.solution || "").slice(0, 20000),
      ctx.agText ? "\n" + ctx.agText : "",
      ctx.algText ? "\n" + ctx.algText : "",
      ctx.solverText ? "\n" + ctx.solverText : "",
      ctx.profileText ? "\nSTUDENT PROFILE (use their toolkit and words):\n" + ctx.profileText.slice(0, 2500) : "",
      "",
      "THE STUDENT'S STEPS SO FAR:", studentText.trim() ? studentText.trim() : (hasImage ? "(in the attached photo)" : "(none yet: the student hasn't started)"),
      hasImage ? "The attached photo is the student's handwritten work; read every step from it." : "",
      engineText ? "\n" + engineText : "",
      "",
      RULES,
      "",
      "TASK:",
      "1. Split the student's work into steps in their order (keep their numbering). For each step: verdict correct (true and properly justified) | unjustified (true, but the reason is missing or wrong) | wrong (false, or it does not follow, e.g. multiplying an inequality by an expression of unknown sign) | unclear. Treat the engine check as hard evidence: 'FALSE in the figure' means wrong; 'follows' means the statement is true (still judge their reason).",
      "2. Route: on_track (every step so far is correct AND this approach can be completed to the goal; make sure you could finish it yourself from there, even if it differs from the reference) | dead_end (correct steps, but this direction does not reach the goal in a reasonable way) | wrong (a mistake must be fixed first) | start (no steps yet).",
      "3. Plan the rest as 2 to 8 next steps, from the student's last correct step to the goal:",
      "   - on_track: continue THEIR approach, with their notation and method; switch to the reference only if their route needs it.",
      "   - dead_end: start from their last useful step and bridge into the reference solution's route.",
      "   - wrong: the first next step is repairing the mistake, then continue from their last correct step.",
      "   - start: follow the reference solution's route.",
      "",
      "STUDY MODE, THE MOST IMPORTANT RULE: <summary>, <note>, <ask>, <q1> and <q2> must never contain the solution or the result of a step. " + COACH_ASK_STYLE,
      "- q1: a broad backward-reasoning question: what do we need, what would make it true?",
      "- q2: a narrower question pointing at the key object, angle, triangle, quantity or theorem. Still a question, still without the result.",
      "- show: the full step written out, as it would appear in the solution" + (ctx.examStyle ? " (exam style: one statement per line with its reason in brackets)" : "") + ". It is revealed only if the student is truly stuck.",
      "- expect: what a correct answer to this step must contain (used to grade the student's reply).",
      "For a step that is wrong, unjustified or unclear: <note> says WHERE the problem is and what kind it is (e.g. 'thiếu lý do', 'nhân chéo bất đẳng thức khi chưa biết dấu'), without the corrected statement; <ask> is a question that leads them to repair it; <fix> is the corrected step (hidden unless they ask).",
      "<summary>: one or two honest sentences on where they stand, with no solution content.",
      NO_FILLER,
      "",
      "OUTPUT only these tags:",
      "<summary>…</summary><route>on_track|dead_end|wrong|start</route>",
      "<step><n>their step number</n><quote>the step, briefly, in their words</quote><verdict>correct|unjustified|wrong|unclear</verdict><note>…</note><ask>…</ask><fix>…</fix></step>   (one per student step; <note>, <ask>, <fix> only when not correct)",
      "<next><q1>…</q1><q2>…</q2><show>…</show><expect>…</expect></next>   (one per remaining step, in order)",
      "Math in LaTeX with $...$. Write everything in " + ctx.lang + "."
    ].join("\n");
  }
  function coachReplyPrompt(ctx, coach, item, answer) {
    const dlg = (coach.dialog || []).map((d) => (d.who === "me" ? "Student: " : "Teacher: ") + d.text).join("\n");
    return [
      "You are coaching a student in study mode through ONE step of a problem. Never reveal the step; lead with questions.",
      "",
      "PROBLEM:", ctx.problem,
      "",
      "THE STUDENT'S WORK SO FAR:", (coach.text || "").trim() || "(nothing yet)",
      "",
      "THE STEP THEY ARE WORKING ON (for you only):", item.show,
      "What a correct answer must contain: " + (item.expect || "the key fact of this step with a valid reason"),
      "",
      "CONVERSATION ON THIS STEP:", dlg,
      "Student's new answer: " + answer,
      "",
      RULES,
      "",
      "Judge the new answer:",
      "- right: it achieves this step (the key fact, with a valid reason or a reason that is easy to add).",
      "- other_route: it is logically valid and moves toward the goal, but it is a different step from the planned one.",
      "- partly: part of it is right.",
      "- wrong: it is false or does not follow.",
      "- stuck: the student says they don't know, or asks for help.",
      "Then <say>: right → one short sentence confirming what is correct (no new content). other_route → one sentence confirming it is valid. partly → name what is right, then a narrower question. wrong → point at the issue with a question, never the correct statement. stuck → a new, more concrete question, still not the answer.",
      COACH_ASK_STYLE,
      NO_FILLER,
      "OUTPUT only: <verdict>right|other_route|partly|wrong|stuck</verdict><say>…</say>. Write in " + ctx.lang + ", math in $...$."
    ].join("\n");
  }
  function parseCoach(text) {
    const route = (tag(text, "route") || "").trim().toLowerCase();
    return {
      summary: tag(text, "summary"),
      route: ["on_track", "dead_end", "wrong", "start"].includes(route) ? route : "on_track",
      steps: [...text.matchAll(/<step>([\s\S]*?)<\/step>/gi)].map((m) => ({
        n: tag(m[1], "n"), quote: tag(m[1], "quote"), verdict: (tag(m[1], "verdict") || "unclear").trim().toLowerCase(),
        note: tag(m[1], "note"), ask: tag(m[1], "ask"), fix: tag(m[1], "fix")
      })),
      next: [...text.matchAll(/<next>([\s\S]*?)<\/next>/gi)].map((m) => ({ q1: tag(m[1], "q1"), q2: tag(m[1], "q2"), show: tag(m[1], "show"), expect: tag(m[1], "expect") })).filter((x) => x.q1 || x.show).slice(0, 8)
    };
  }
  function coachOf(R) {
    if (!R.coach) R.coach = { text: "", result: null, k: 0, level: 0, dialog: [], history: [], study: null, fixShown: {} };
    return R.coach;
  }
  const T = (R, viText, enText) => (isVi(R) ? viText : enText);
  let attemptImage = null;
  const coachFigs = new WeakMap();

  // the engine checks the student's geometric claims in the figure
  async function engineCheckStudent(R, text, signal) {
    const ag = R.ag;
    if (!text.trim() || !ag || !ag.form || !["proven", "not_proven", "partial"].includes(ag.status) || AG.state === "failed") return { text: "", claims: [] };
    try {
      const res = await sample(claimsPrompt(R.ctx, ag, text), lightOptsFor(R, { effort: "medium", signal, cache: false }));
      const parsed = parseClaims(res.text);
      if (!parsed.claims.length) return { text: "", claims: [] };
      const base = { construction: ag.form.construction, points: ag.form.points, facts: ag.form.facts, goal: ag.form.goal, mode: "claims", claims: parsed.claims.map((c) => c.pred) };
      let r = await AG.run(Object.assign({}, base, { aux: (ag.aux || []).concat(parsed.newpoints ? [parsed.newpoints] : []) }), 120000);
      if (r.status !== "checked" && parsed.newpoints) r = await AG.run(Object.assign({}, base, { aux: ag.aux || [] }), 120000);
      if (r.status !== "checked") return { text: "", claims: [] };
      const claims = parsed.claims.map((c, i) => Object.assign({}, c, { result: r.results[i] || "bad" }));
      return { text: claimsSummaryForPrompts(claims).replace("ENGINE CHECK OF THE SOLUTION'S KEY STEPS", "ENGINE CHECK OF THE STUDENT'S STEPS"), claims };
    } catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      return { text: "", claims: [] };
    }
  }

  async function checkAttempt(R) {
    const c = coachOf(R);
    if (c.busy || !R.solutionFinal) return;
    c.text = el.attemptText.value;
    const hasImage = !!(attemptImage && canImages);
    if (!c.text.trim() && !hasImage && c.result) return;
    c.busy = true;
    c.error = "";
    renderCoach(R);
    const ctl = new AbortController();
    try {
      el.attemptStatus.textContent = R.ag && R.ag.form ? T(R, "AlphaGeometry 2 đang kiểm tra các bước của em trong hình…", "AlphaGeometry 2 is checking your steps in the figure…") : T(R, "Đang đọc các bước của em…", "Reading your steps…");
      const eng = await engineCheckStudent(R, c.text, ctl.signal);
      el.attemptStatus.textContent = T(R, "Đang kiểm tra từng bước và xem hướng đi của em có đến được đích không…", "Checking each step and whether your route reaches the goal…");
      const opts = modelOptsFor(R, { effort: "high", signal: ctl.signal, cache: false });
      if (hasImage) opts.images = [attemptImage];
      const res = await sample(coachCheckPrompt(R.ctx, c.text, hasImage, eng.text), opts);
      const out = parseCoach(res.text);
      if (!out.next.length && !out.steps.length) throw { code: "bad_output" };
      out.engine = eng.claims;
      if (c.result) c.history.push({ at: Date.now(), route: c.result.route, steps: c.result.steps.length });
      c.result = out; c.k = 0; c.level = 0; c.fixShown = {}; c.done = [];
      c.dialog = out.next[0] ? [{ who: "tutor", text: out.next[0].q1 || out.next[0].show }] : [];
      el.attemptStatus.textContent = "";
    } catch (e) {
      c.error = e && e.code === "bad_output" ? T(R, "Không đọc được kết quả kiểm tra. Bấm kiểm tra lại nhé.", "The check came back unreadable. Please press Check again.") : errorCopy(e).replace(" What finished is kept; press Build my path to try again.", "");
      el.attemptStatus.textContent = "";
    }
    c.busy = false;
    saveRunSoon(R);
    if (isSel(R)) renderCoach(R);
  }

  async function coachReply(R, answer) {
    const c = coachOf(R), item = c.result && c.result.next[c.k];
    if (!item || c.busy || !answer.trim()) return;
    c.dialog.push({ who: "me", text: answer.trim() });
    c.busy = true;
    renderCoach(R);
    try {
      const res = await sample(coachReplyPrompt(R.ctx, c, item, answer.trim()), modelOptsFor(R, { effort: "medium", cache: false }));
      const verdict = (tag(res.text, "verdict") || "partly").trim().toLowerCase();
      const say = tag(res.text, "say") || "";
      try { if (typeof Learner !== "undefined") Learner.recordCoachVerdict(R, verdict, c.level || 0); } catch (e) {}
      if (verdict === "right" || verdict === "other_route") {
        c.text = (c.text.trim() ? c.text.trim() + "\n" : "") + answer.trim();
        el.attemptText.value = c.text;
        item.done = "self";
        c.dialog.push({ who: "tutor", text: say, ok: true });
        if (verdict === "other_route") {
          c.busy = false;
          c.dialog.push({ who: "tutor", text: T(R, "Hướng này khác dự định, mình lập lại kế hoạch từ bước của em…", "That's a different route; re-planning from your step…") });
          renderCoach(R);
          await checkAttempt(R);
          return;
        }
        c.done = (c.done || []).concat([{ q: item.q1, how: "self", said: answer.trim() }]);
        c.k++; c.level = 0;
        const nx = c.result.next[c.k];
        c.dialog = nx ? [{ who: "tutor", text: say, ok: true }, { who: "tutor", text: nx.q1 || nx.show }] : [{ who: "tutor", text: say, ok: true }];
      } else {
        c.dialog.push({ who: "tutor", text: say || T(R, "Em xem lại câu hỏi ở trên nhé?", "Have another look at the question above?") });
      }
    } catch (e) {
      c.dialog.push({ who: "tutor", text: errorCopy(e).replace(" What finished is kept; press Build my path to try again.", ""), err: true });
    }
    c.busy = false;
    saveRunSoon(R);
    if (isSel(R)) renderCoach(R);
  }

  function applyStudyVeil(R) {
    const c = R && R.coach;
    const on = !!(R && c && c.study && R.solutionFinal);
    let veil = q("#solVeil");
    if (!veil) {
      veil = document.createElement("div");
      veil.id = "solVeil"; veil.className = "card veil";
      veil.innerHTML = '<p></p><button type="button" class="ghost small"></button>';
      el.solution.parentNode.insertBefore(veil, el.solution);
      veil.querySelector("button").addEventListener("click", () => { if (selRun && selRun.coach) { selRun.coach.study = false; el.studyMode.checked = false; saveRunSoon(selRun); applyStudyVeil(selRun); } });
    }
    veil.hidden = !on;
    veil.querySelector("p").textContent = T(R, "Chế độ tự học đang bật: lời giải được ẩn để em tự tìm hướng đi trong thẻ “Your steps”.", "Study mode is on: the solution is hidden so you can find the way yourself in “Your steps”.");
    veil.querySelector("button").textContent = T(R, "Vẫn xem lời giải", "Show the solution anyway");
    [el.solution, el.solTools, q("#walkBox"), q("#checkPanel"), el.geoPanel, el.algPanel, q("#solverPanel"), q("#stepsPanel"), q("#sec-solution .below")].forEach((n) => { if (n) n.classList.toggle("veiled", on); });
  }

  function renderCoach(R) {
    const c = coachOf(R), box = el.coachBox;
    el.studyMode.checked = c.study !== false;
    el.attemptPhotoLbl.hidden = !canImages;
    el.attemptText.placeholder = T(R, "1) Xét tứ giác BFEC có …\n2) …\n(Để trống nếu em chưa làm được bước nào: thầy sẽ gợi ý từ đầu.)", "1) In quadrilateral BFEC …\n2) …\n(Leave it empty if you haven't started: you'll be guided from the beginning.)");
    if (document.activeElement !== el.attemptText && el.attemptText.value !== c.text) el.attemptText.value = c.text || "";
    el.attemptBtn.disabled = !!c.busy || !R.solutionFinal;
    el.attemptBtn.textContent = c.busy ? T(R, "Đang kiểm tra…", "Checking…") : c.result ? T(R, "Kiểm tra lại các bước", "Check my steps again") : T(R, "Kiểm tra các bước của em", "Check my steps");
    box.innerHTML = "";
    const ideaBox = q("#attemptIdea");
    if (ideaBox) {
      const ctx = R.ctx || {}, idea = IdeaCards.node({ text: ctx.problemRaw || ctx.problem, geo: looksGeometric(ctx), key: "run:" + R.id, vi: isVi(R) });
      ideaBox.replaceChildren(...(idea ? [idea] : []));
    }
    const say = (parent, md, cls) => { const d = document.createElement("div"); d.className = "md " + (cls || ""); setMD(d, md); parent.appendChild(d); return d; };
    if (!R.solutionFinal) { say(box, T(R, "_Phần này mở khi lời giải đã được kiểm tra xong._", "_This opens once the solution has been checked._")); return; }
    if (c.error) say(box, c.error, "coach-err");
    // the figure, so the student can work on it (zoom, drag, marks); kept between renders
    let fig = coachFigs.get(R);
    if (fig === undefined) {
      fig = null;
      if (R.ag && R.ag.coords) fig = drawFigure(R.ag, T(R, "Hình vẽ", "Figure"));
      else {
        const m = String(R.ctx.solution || "").match(/```\s*(?:figure|hinhve)[^\n]*\n([\s\S]*?)```/i);
        if (m) { fig = document.createElement("div"); fig.className = "md solution"; fig.innerHTML = '<div class="figspec" data-spec="' + escapeHtml(encodeURIComponent(m[1])) + '"></div>'; hydrateFigures(fig, T(R, "Hình vẽ", "Figure")); }
      }
      coachFigs.set(R, fig);
    }
    if (fig) box.appendChild(fig);
    const r = c.result;
    if (!r) return;
    // where the student stands
    const head = document.createElement("div");
    head.className = "card coach-sum";
    const rw = {
      on_track: ["ok", T(R, "Đúng hướng", "On the right track")], dead_end: ["", T(R, "Đúng nhưng chưa tới đích", "Correct, but this route won't reach the goal")],
      wrong: ["bad", T(R, "Có chỗ cần sửa", "Something to fix")], start: ["", T(R, "Bắt đầu", "Getting started")]
    }[r.route] || ["", r.route];
    head.innerHTML = '<span class="badge"></span>';
    head.querySelector(".badge").className = "badge " + rw[0];
    head.querySelector(".badge").textContent = rw[1];
    say(head, r.summary || "");
    box.appendChild(head);
    // their steps, one by one
    if (r.steps.length) {
      const ul = document.createElement("ol");
      ul.className = "coach-steps";
      const vw = { correct: ["ok", T(R, "Đúng", "Correct")], unjustified: ["", T(R, "Thiếu lý do", "Reason missing")], wrong: ["bad", T(R, "Chưa đúng", "Not right")], unclear: ["", T(R, "Chưa rõ", "Unclear")] };
      r.steps.forEach((st, i) => {
        const li = document.createElement("li");
        const v = vw[st.verdict] || vw.unclear;
        li.innerHTML = '<span class="badge"></span> <span class="md q"></span>';
        li.querySelector(".badge").className = "badge " + v[0];
        li.querySelector(".badge").textContent = v[1];
        setMD(li.querySelector(".q"), (st.n ? "**" + st.n + ")** " : "") + (st.quote || ""), true);
        if (st.verdict !== "correct") {
          if (st.note) say(li, st.note, "coach-note");
          if (st.ask) say(li, "**" + T(R, "Câu hỏi", "Question") + ":** " + st.ask, "coach-ask");
          if (st.fix) {
            if (c.fixShown[i]) say(li, "**" + T(R, "Cách sửa", "Correction") + ":** " + st.fix, "coach-fix");
            else {
              const b = document.createElement("button"); b.type = "button"; b.className = "linkish";
              b.textContent = T(R, "Em không nghĩ ra, cho em xem cách sửa", "I can't see it, show me the correction");
              b.addEventListener("click", () => { c.fixShown[i] = true; saveRunSoon(R); renderCoach(R); });
              li.appendChild(b);
            }
          }
        }
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    if (r.engine && r.engine.length) {
      const det = document.createElement("details");
      det.className = "fold";
      det.innerHTML = "<summary></summary><ul class=\"coach-eng\"></ul>";
      det.querySelector("summary").textContent = T(R, "AlphaGeometry 2 kiểm tra các khẳng định của em trong hình", "AlphaGeometry 2 checked your claims in the figure");
      const words = { follows: T(R, "suy ra được từ giả thiết", "follows from the givens"), unconfirmed: T(R, "đúng trong hình, cần lý do", "true in the figure; needs a reason"), false: T(R, "SAI trong hình", "FALSE in the figure") };
      r.engine.forEach((e) => { const li = document.createElement("li"); setMD(li, (e.say || e.pred) + " — " + (words[e.result] || e.result), true); det.querySelector("ul").appendChild(li); });
      box.appendChild(det);
    }
    // finished steps
    (c.done || []).forEach((d, i) => {
      const p = document.createElement("p");
      p.className = "coach-done";
      p.textContent = "✓ " + T(R, "Bước tiếp " + (i + 1) + ": ", "Next step " + (i + 1) + ": ") + (d.how === "self" ? T(R, "em tự làm được", "you did it yourself") : T(R, "đã xem lời giải bước này", "you looked at this step"));
      box.appendChild(p);
    });
    // the step being worked on now
    const item = r.next[c.k];
    if (!item) {
      const fin = document.createElement("div");
      fin.className = "card coach-fin";
      say(fin, T(R, "**Em đã đi tới đích.** Viết lại toàn bộ bài làm cho gọn, rồi so với lời giải đầy đủ.", "**You've reached the goal.** Write the whole proof out neatly, then compare it with the full solution."));
      const b = document.createElement("button"); b.type = "button"; b.className = "primary";
      b.textContent = T(R, "So với lời giải đầy đủ", "Compare with the full solution");
      b.addEventListener("click", () => { c.study = false; saveRunSoon(R); applyStudyVeil(R); selectTab("solution"); scrollToTabs(); });
      fin.appendChild(b);
      box.appendChild(fin);
      return;
    }
    const card = document.createElement("div");
    card.className = "card coach-now";
    const h = document.createElement("p");
    h.className = "label";
    h.textContent = T(R, "Bước tiếp theo " + (c.k + 1) + " / " + r.next.length, "Next step " + (c.k + 1) + " of " + r.next.length);
    card.appendChild(h);
    const log = document.createElement("div");
    log.className = "coach-log";
    c.dialog.forEach((d) => say(log, d.text, "bubble " + (d.who === "me" ? "me" : "tutor") + (d.ok ? " ok" : "") + (d.shown ? " shown" : "")));
    if (c.busy) say(log, "…", "bubble tutor typing");
    card.appendChild(log);
    if (c.level < 2) {
      const ta = document.createElement("textarea");
      ta.rows = 2; ta.className = "coach-input";
      ta.placeholder = T(R, "Trả lời câu hỏi, hoặc viết bước tiếp theo của em…", "Answer the question, or write your next step…");
      const row = document.createElement("div");
      row.className = "coach-actions";
      const send = document.createElement("button"); send.type = "button"; send.className = "primary"; send.textContent = T(R, "Gửi", "Send"); send.disabled = !!c.busy;
      send.addEventListener("click", () => coachReply(R, ta.value));
      ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); coachReply(R, ta.value); } });
      row.appendChild(send);
      if (c.level === 0 && item.q2) {
        const more = document.createElement("button"); more.type = "button"; more.className = "ghost small"; more.textContent = T(R, "Gợi ý thêm", "Another hint"); more.disabled = !!c.busy;
        more.addEventListener("click", () => { c.level = 1; c.dialog.push({ who: "tutor", text: item.q2 }); saveRunSoon(R); renderCoach(R); });
        row.appendChild(more);
      }
      if (c.level >= 1 || !item.q2) {
        const give = document.createElement("button"); give.type = "button"; give.className = "linkish"; give.disabled = !!c.busy;
        give.textContent = T(R, "Em thật sự không biết, cho em xem bước này", "I really don't know, show me this step");
        give.addEventListener("click", () => { c.level = 2; c.dialog.push({ who: "tutor", text: item.show, shown: true }); item.done = "shown"; saveRunSoon(R); renderCoach(R); });
        row.appendChild(give);
      }
      card.appendChild(ta);
      card.appendChild(row);
    } else {
      const nxt = document.createElement("button"); nxt.type = "button"; nxt.className = "primary";
      nxt.textContent = T(R, "Hiểu rồi, sang bước tiếp →", "Got it, next step →");
      nxt.addEventListener("click", () => {
        c.done = (c.done || []).concat([{ q: item.q1, how: "shown" }]);
        c.text = (c.text.trim() ? c.text.trim() + "\n" : "") + item.show.split("\n").filter((l) => l.trim() && !/^```/.test(l)).join(" ");
        c.k++; c.level = 0;
        const nx = r.next[c.k];
        c.dialog = nx ? [{ who: "tutor", text: nx.q1 || nx.show }] : [];
        saveRunSoon(R); renderCoach(R);
      });
      const row = document.createElement("div"); row.className = "coach-actions"; row.appendChild(nxt);
      card.appendChild(row);
    }
    box.appendChild(card);
  }

