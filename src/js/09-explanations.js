  // ---------- explanation engine: a guided walkthrough of the verified solution ----------
  // Built on research on learning from worked examples: one step at a time with a subgoal label,
  // the figure highlighted where the step happens, a question about the principle behind each step,
  // a backward "phân tích đi lên" chain for proofs, and optional fading of the last steps.
  function walkPrompt(ctx, solution) {
    const vi = /Vietnamese/.test(ctx.lang);
    return [
      "Turn this VERIFIED solution into a guided walkthrough for the student. Follow it exactly: add no new mathematics and change no step.",
      "",
      "PROBLEM:", ctx.problem,
      "",
      "SOLUTION:", solution.slice(0, 16000),
      ctx.profileText ? "\nSTUDENT PROFILE (match their level and words):\n" + ctx.profileText.slice(0, 1500) : "",
      "",
      "1. First the backward analysis" + (vi ? " (phân tích đi lên)" : "") + ": start from what must be shown and go back, link by link, to the givens; each link says what suffices and which theorem or fact gives it. For a computation, the links are the quantities needed. 3 to 7 links.",
      "2. Then 4 to 12 steps, in the solution's order. Each step:",
      "   - label: what this step achieves, in at most 8 words (a subgoal, e.g. '" + (vi ? "Chứng minh tứ giác BFEC nội tiếp" : "Show BFEC is cyclic") + "').",
      "   - say: the step in 1 to 3 short, friendly sentences, with its reason. One idea per step.",
      "   - why: the theorem, definition or rule that justifies it, named exactly.",
      "   - ask: a question about that principle the student should answer before reading on (e.g. '" + (vi ? "Định lí nào cho ta hai góc này bằng nhau?" : "Which theorem makes these two angles equal?") + "'), never 'explain your reasoning'.",
      "   - figure: the objects this step talks about, so they can be highlighted on the figure: 'seg A B; angle A F E; point H; circle O A; tri A B C', using the solution's point names. Leave empty for steps with no figure objects.",
      NO_FILLER,
      "",
      "OUTPUT only:",
      "<chain><link><claim>…</claim><by>…</by></link> … </chain>   (first link = the goal)",
      "<step><label>…</label><say>…</say><why>…</why><ask>…</ask><figure>…</figure></step>   (one per step)",
      "Math in $...$. Write in " + ctx.lang + "."
    ].join("\n");
  }
  function parseWalk(text) {
    const ch = tag(text, "chain");
    return {
      chain: [...(ch || "").matchAll(/<link>([\s\S]*?)<\/link>/gi)].map((m) => ({ claim: tag(m[1], "claim"), by: tag(m[1], "by") })).filter((x) => x.claim),
      steps: [...text.matchAll(/<step>([\s\S]*?)<\/step>/gi)].map((m) => ({
        label: tag(m[1], "label"), say: tag(m[1], "say"), why: tag(m[1], "why"), ask: tag(m[1], "ask"),
        figure: (tag(m[1], "figure") || "").split(/[;\n]+/).map((x) => x.trim()).filter(Boolean)
      })).filter((x) => x.say || x.label).slice(0, 14)
    };
  }
  const walkFigs = new WeakMap();
  async function openWalk(R) {
    if (!R || !R.solutionFinal) return;
    R.walkOpen = !R.walkOpen;
    if (R.walkOpen && !R.walk && !R.walkBusy) {
      R.walkBusy = true; renderWalk(R);
      try {
        const opts = isBig(R.model || MODEL) ? Object.assign({}, LIGHT, { effort: "medium" }) : modelOptsFor(R, { effort: "medium" });
        const res = await sample(walkPrompt(R.ctx, R.ctx.solution), opts);
        const w = parseWalk(res.text);
        if (!w.steps.length) throw { code: "bad_output" };
        R.walk = Object.assign(w, { at: 0, fade: false, open: {} });
      } catch (e) {
        R.walkError = e && e.code === "bad_output" ? T(R, "Không tạo được phần hướng dẫn. Bấm lại nhé.", "The walkthrough came back unreadable. Press the button again.") : errorCopy(e).replace(" What finished is kept; press Build my path to try again.", "");
        R.walkOpen = false;
      }
      R.walkBusy = false;
      saveRunSoon(R);
    }
    if (isSel(R)) renderWalk(R);
  }
  function renderWalk(R) {
    let box = q("#walkBox");
    if (!box) { box = document.createElement("div"); box.id = "walkBox"; el.solution.parentNode.insertBefore(box, el.solution); }
    box.innerHTML = "";
    if (!R || !R.solutionFinal) { if (el.walkBtn) el.walkBtn.hidden = true; return; }
    if (el.walkBtn) {
      el.walkBtn.hidden = false;
      el.walkBtn.disabled = !!R.walkBusy;
      el.walkBtn.textContent = R.walkBusy ? T(R, "Đang soạn hướng dẫn…", "Preparing the walkthrough…") : R.walkOpen ? T(R, "Đóng phần hướng dẫn", "Close the walkthrough") : T(R, "Giải thích từng bước", "Walk me through it");
    }
    if (R.walkError && !R.walkOpen) { const p = document.createElement("p"); p.className = "footnote coach-err"; p.textContent = R.walkError; box.appendChild(p); }
    const w = R.walk;
    if (!R.walkOpen || !w) return;
    const card = document.createElement("div");
    card.className = "card walk";
    // figure, kept between renders; highlights follow the current step
    let fig = walkFigs.get(R);
    if (fig === undefined) {
      fig = null;
      const m = String(R.ctx.solution || "").match(/```\s*(?:figure|hinhve)[^\n]*\n([\s\S]*?)```/i);
      if (m) { const f = parseFigureSpec(m[1]); if (Object.keys(f.coords).length >= 2) fig = drawFigure({ coords: f.coords, defs: f.errors.length ? null : f.defs, form: { draw: f.draw }, aux: [], keepCase: true }, ""); }
      if (!fig && R.ag && R.ag.coords) fig = drawFigure(R.ag, "");
      walkFigs.set(R, fig);
    }
    // backward chain
    if (w.chain.length) {
      const ch = document.createElement("div");
      ch.className = "walk-chain";
      const h = document.createElement("p"); h.className = "label"; h.textContent = T(R, "Sơ đồ phân tích đi lên", "Working backwards from the goal"); ch.appendChild(h);
      w.chain.forEach((l, i) => {
        const d = document.createElement("div"); d.className = "walk-link";
        setMD(d, (i === 0 ? T(R, "**Cần chứng minh:** ", "**To show:** ") : "⇐ ") + l.claim + (l.by ? " _(" + l.by + ")_" : ""), true);
        ch.appendChild(d);
      });
      card.appendChild(ch);
    }
    const top = document.createElement("div");
    top.className = "walk-top";
    if (fig) top.appendChild(fig);
    card.appendChild(top);
    // fading control
    const ctl = document.createElement("label");
    ctl.className = "toggle compact walk-fade";
    ctl.innerHTML = '<input type="checkbox"><span></span>';
    ctl.querySelector("input").checked = !!w.fade;
    ctl.querySelector("span").textContent = T(R, "Thử sức: ẩn các bước cuối để em tự làm trước", "Challenge: hide the last steps so I try them first");
    ctl.querySelector("input").addEventListener("change", (e) => { w.fade = e.target.checked; w.open = {}; saveRunSoon(R); renderWalk(R); });
    card.appendChild(ctl);
    const hideFrom = w.fade ? Math.ceil(w.steps.length / 2) : w.steps.length;
    const list = document.createElement("ol");
    list.className = "walk-steps";
    w.steps.forEach((st, i) => {
      const li = document.createElement("li");
      li.className = "walk-step" + (i === w.at ? " on" : "");
      const head = document.createElement("button");
      head.type = "button"; head.className = "walk-label";
      head.textContent = (i + 1) + ". " + (st.label || "");
      head.addEventListener("click", () => { w.at = i; saveRunSoon(R); renderWalk(R); });
      li.appendChild(head);
      if (i === w.at) {
        const hidden = i >= hideFrom && !w.open[i];
        if (hidden) {
          if (st.ask) { const a = document.createElement("div"); a.className = "md walk-ask"; setMD(a, "**" + T(R, "Em thử nghĩ:", "Try it first:") + "** " + st.ask); li.appendChild(a); }
          const b = document.createElement("button"); b.type = "button"; b.className = "ghost small";
          b.textContent = T(R, "Em nghĩ xong rồi, cho xem bước này", "I've thought about it, show this step");
          b.addEventListener("click", () => { w.open[i] = true; saveRunSoon(R); renderWalk(R); });
          li.appendChild(b);
        } else {
          const d = document.createElement("div"); d.className = "md"; setMD(d, st.say || ""); li.appendChild(d);
          if (st.ask) {
            const a = document.createElement("div"); a.className = "md walk-ask"; setMD(a, "**" + T(R, "Câu hỏi:", "Question:") + "** " + st.ask); li.appendChild(a);
            const det = document.createElement("details"); det.className = "walk-why";
            det.innerHTML = "<summary></summary><div class=\"md\"></div>";
            det.querySelector("summary").textContent = T(R, "Xem lý do", "Show the reason");
            setMD(det.querySelector(".md"), st.why || "", true);
            li.appendChild(det);
          } else if (st.why) { const d2 = document.createElement("div"); d2.className = "md coach-note"; setMD(d2, "_" + st.why + "_"); li.appendChild(d2); }
        }
        const nav = document.createElement("div"); nav.className = "coach-actions";
        if (i > 0) { const p = document.createElement("button"); p.type = "button"; p.className = "ghost small"; p.textContent = T(R, "← Bước trước", "← Previous"); p.addEventListener("click", () => { w.at = i - 1; renderWalk(R); }); nav.appendChild(p); }
        if (i < w.steps.length - 1) { const n = document.createElement("button"); n.type = "button"; n.className = "primary"; n.textContent = T(R, "Bước tiếp →", "Next step →"); n.addEventListener("click", () => { w.at = i + 1; saveRunSoon(R); renderWalk(R); }); nav.appendChild(n); }
        li.appendChild(nav);
      }
      list.appendChild(li);
    });
    card.appendChild(list);
    box.appendChild(card);
    if (fig && fig.highlight) fig.highlight((w.steps[w.at] || {}).figure || []);
  }

