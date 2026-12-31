  // ---------- more prompts: formatting, mechanic mapping, focused practice ----------
  function formatPrompt(raw, hasImage) {
    return [
      "You prepare math problems for a tutoring tool. Do not solve anything.",
      "",
      "INPUT (typed or photographed by a student; it may hold one problem or several, numbered or not, in any language, with math typed as plain text):",
      raw || "(see the attached photo)",
      hasImage ? "A photo is attached: read every problem in it." : "",
      "",
      "TASK: Split the input into separate problems and format each one properly.",
      "- Keep each problem's wording and meaning exactly. Do not solve, simplify or add anything.",
      "- Write all math in LaTeX: $...$ inline and $$...$$ for display. Repair obvious plain-text notation: x^2 → $x^2$, sqrt(x) → $\\sqrt{x}$, 1/(x-1) → $\\frac{1}{x-1}$, >= → $\\ge$, <= → $\\le$, != → $\\ne$.",
      "- Sub-parts of one problem (a), b), c)…) stay together as ONE problem.",
      "- If one instruction covers several problems (for example \"Solve the inequalities:\" followed by a list), copy that instruction into each problem so it stands alone.",
      "- Each title is 3–6 plain words (no LaTeX) that tell the problems apart.",
      "",
      "OUTPUT only, in order:",
      "<problem><title>short title</title><kind>geometry or other</kind><level>easy, medium or hard</level><text>the formatted problem in Markdown + LaTeX</text></problem>",
      "(level: easy = a routine textbook exercise solved by one standard method in a few steps; hard = olympiad, specialised-school (chuyên) or any multi-idea proof; otherwise medium)",
      "(kind is geometry for any plane-geometry problem about points, lines, circles, angles, lengths, areas, ratios, loci or geometric inequalities; otherwise other)",
      "(one block per problem)"
    ].join("\n");
  }
  function parseProblems(text) {
    return [...text.matchAll(/<problem>([\s\S]*?)<\/problem>/gi)]
      .map((m) => ({ title: tag(m[1], "title"), text: tag(m[1], "text"), kind: /geometry/i.test(tag(m[1], "kind")) ? "geometry" : "other", level: (/(easy|medium|hard)/i.exec(tag(m[1], "level") || "") || [, ""])[1].toLowerCase() }))
      .filter((p) => p.text);
  }
  function shortTitle(s) {
    const t = String(s || "").replace(/\$+[^$]*\$+/g, "…").replace(/\s+/g, " ").trim();
    return t.length > 42 ? t.slice(0, 40) + "…" : t || "Problem";
  }
  function mapPrompt(existing, theorems, lang) {
    return [
      "A student's mechanics hub lists theorems and techniques they have met before. Match new ones to it.",
      "",
      "EXISTING MECHANICS:",
      existing.slice(0, 200).map((m) => "- " + m.name + (m.summary ? " — " + m.summary : "")).join("\n"),
      "",
      "NEW THEOREMS FROM TODAY'S PROBLEM:",
      theorems.map((th, i) => (i + 1) + ". " + th.name + " — " + th.statement).join("\n"),
      "",
      "For each new theorem: if it is the same mechanic as an existing one (same idea, possibly a different name or language), give that existing name EXACTLY. Otherwise answer NEW and give a short canonical name.",
      "OUTPUT only, one block per new theorem:",
      "<map><i>number</i><existing>exact existing name, or NEW</existing><name>canonical name</name><summary>one plain sentence: what this mechanic does</summary></map>",
      "Write names and summaries in " + lang + "."
    ].join("\n");
  }
  function sectionPracticePrompt(ctx, sectionText, where, hubNames) {
    return [
      "A student is reading one part of an explanation and wants to practise exactly the mechanic it uses.",
      "",
      profileBlock(ctx),
      "THE PROBLEM THEY ARE STUDYING (context):", (ctx.problem || "").slice(0, 3000),
      "",
      "THE PART THEY ARE READING (" + where + "):", sectionText.slice(0, 4000),
      "",
      hubNames.length ? "MECHANICS ALREADY IN THEIR HUB (if this part uses one of these, give its name EXACTLY):\n" + hubNames.slice(0, 200).map((n) => "- " + n).join("\n") + "\n" : "",
      RULES,
      "",
      EXPLAIN,
      "",
      "TASK: Name the single mechanic (theorem, technique or idea) this part relies on. Then write 2 new practice problems that focus on that mechanic only: a warm-up, then a slightly harder one. They must be solvable with the student's background plus this mechanic, and must not repeat the original problem. Each solution shows every step and ends with the answer.",
      "",
      "OUTPUT only:",
      "<mechanic>short name, in the student's terms</mechanic>",
      "<summary>one plain sentence: what this mechanic does</summary>",
      "<practice><q>problem</q><hint>one-line hint</hint><sol>full solution</sol></practice>",
      "<practice><q>problem</q><hint>one-line hint</hint><sol>full solution</sol></practice>",
      "",
      "Markdown with LaTeX ($...$). Write in " + ctx.lang + "."
    ].join("\n");
  }
  function hubPracticePrompt(m, bg, lang) {
    return [
      "Write 2 new practice problems on one mechanic for a student.",
      "",
      "STUDENT BACKGROUND:", bg || "Not given; no limit on level: use whatever level suits the mechanic.",
      "",
      "MECHANIC: " + m.name,
      m.statement ? "Statement: " + m.statement : "",
      m.summary ? "What it does: " + m.summary : "",
      (m.chain || []).length ? "How the student learned it: " + m.chain.join(" → ") : "",
      "",
      "PROBLEMS THEY ALREADY HAVE (do not repeat them):",
      (m.extra || []).map((p, i) => (i + 1) + ". " + p.q).join("\n") || "(none)",
      "",
      RULES,
      "",
      "Write a warm-up, then a harder one, both focused on this mechanic only. Each solution shows every step and ends with the answer.",
      "OUTPUT only:",
      "<practice><q>problem</q><hint>one-line hint</hint><sol>full solution</sol></practice>",
      "<practice><q>problem</q><hint>one-line hint</hint><sol>full solution</sol></practice>",
      "Markdown with LaTeX ($...$). Write in " + lang + "."
    ].join("\n");
  }

  // ---------- "Practice this ×2" on a section ----------
  function nodeToText(node) {
    const r = document.createRange();
    r.selectNodeContents(node);
    return selectionToText(r);
  }
  function addSectionPractice(node, key, where) {
    if (!node || node.dataset.sect) return;
    node.dataset.sect = key;
    node.classList.add("sect");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sect-btn";
    btn.textContent = "Practice this ×2";
    btn.title = "Make 2 practice problems on the mechanic used here";
    const panel = document.createElement("div");
    panel.className = "sect-practice";
    panel.hidden = true;
    node.after(panel);
    node.appendChild(btn);
    const R = selRun;
    const saved = R && R.view.sectionPractice[key];
    if (saved) { renderSectionPractice(panel, saved); btn.textContent = "2 more like this"; }
    btn.addEventListener("click", () => sectionPractice(R, node, key, where, panel, btn));
  }
  function renderSectionPractice(panel, data) {
    panel.hidden = false;
    panel.innerHTML = '<div class="label">Practice · <span class="md sp-name"></span></div><div class="md footnote sp-sum"></div><ol class="plist"></ol>';
    setMD(panel.querySelector(".sp-name"), data.mechanic || "this idea", true);
    setMD(panel.querySelector(".sp-sum"), data.summary || "");
    panel.querySelector(".sp-sum").hidden = !data.summary;
    const list = panel.querySelector(".plist");
    data.items.forEach((p, i) => list.appendChild(practiceItem(p, i)));
  }
  async function sectionPractice(R, node, key, where, panel, btn) {
    if (!sample || !R) return;
    btn.disabled = true;
    const was = btn.textContent;
    btn.textContent = "Writing 2 problems…";
    if (panel.hidden) { panel.hidden = false; panel.innerHTML = '<div class="placeholder"><span class="spinner" aria-hidden="true"></span><span>Finding the mechanic and writing 2 problems…</span></div>'; }
    try {
      const text = nodeToText(node).replace(/Practice this ×2|2 more like this|Writing 2 problems…/g, "").trim();
      const ctx = Object.assign({}, R.ctx, { lang: R.ctx.lang || LANGS[el.lang.value] || "English" });
      const res = await sample(sectionPracticePrompt(ctx, text, where, [...Hub.mechs.values()].map((m) => m.name)), lightOptsFor(R, { effort: "medium", cache: false }));
      const items = parsePractices(res.text).slice(0, 2);
      if (!items.length) throw { code: "format" };
      const mechanic = tag(res.text, "mechanic") || "this idea";
      const summary = tag(res.text, "summary");
      const prev = R.view.sectionPractice[key];
      const data = { mechanic, summary, items: (prev ? prev.items : []).concat(items) };
      R.view.sectionPractice[key] = data;
      renderSectionPractice(panel, data);
      Hub.recordPractice(mechanic, summary, items, R);
      saveRunSoon(R);
      btn.textContent = "2 more like this";
    } catch (e) {
      if (!R.view.sectionPractice[key]) panel.hidden = true;
      btn.textContent = was;
      const msg = e && e.code === "format" ? "That didn't come back in the right format. Try again." : errorCopy(e).replace(" What finished is kept; press Build my path to try again.", " Try again.");
      const note = document.createElement("p"); note.className = "footnote sp-err"; note.textContent = msg;
      panel.before(note);
      setTimeout(() => note.remove(), 6000);
    } finally { btn.disabled = false; }
  }
  // Each numbered step (or paragraph) of the "## Solution" section gets the button.
  function attachSolutionPractice(R) {
    if (!R || !R.solutionFinal) return;
    const heads = [...el.solution.querySelectorAll("h2")];
    const h = heads.find((x) => /solution|lời giải|bài giải|cách giải/i.test(x.textContent)) || null;
    if (!h) return;
    let i = 0;
    for (let n = h.nextElementSibling; n && n.tagName !== "H2"; n = n.nextElementSibling) {
      if (n.tagName === "OL" || n.tagName === "UL") {
        [...n.children].forEach((li) => addSectionPractice(li, "sol-" + (i++), "the solution, step " + i));
      } else if (n.tagName === "P") addSectionPractice(n, "sol-" + (i++), "the solution");
    }
  }

  // ---------- intake: split and format the typed problems ----------
  let pending = [];
  async function onBuild() {
    if (!sample) return;
    const raw = el.problem.value.trim();
    const hasImage = !!(imageFile && canImages);
    if (!raw && !hasImage) { setStatus("Type a problem or attach a photo of it first.", true); el.problem.focus(); return; }
    // a routine problem the engine can read as it was typed needs no formatting call (03c-routine.js)
    const ready = hasImage || solveMode() === "deep" ? null : routineIntake(raw);
    if (ready) { queueProblems([{ title: shortTitle(ready), text: ready }]); return; }
    el.runBtn.disabled = true;
    el.runBtn.textContent = "Reading…";
    setStatus(hasImage ? "Reading the photo and formatting the problems…" : "Formatting the problems…");
    let problems = [];
    try {
      // Fast mode splits and formats on the quick tier: the default tier thinks first, which can take longer than Fast's whole budget
      const opts = solveMode() === "fast" ? Object.assign({}, FAST.intake) : { modelTier: "default" };
      if (hasImage) opts.images = [imageFile];
      const res = await sample(formatPrompt(raw, hasImage), opts);
      problems = parseProblems(res.text);
    } catch (e) {
      if (e && isPermanent(e.code)) { setStatus(errorCopy(e), true); el.runBtn.textContent = "Build my path"; return; }
      problems = [];
    } finally {
      el.runBtn.disabled = !sample;
      el.runBtn.textContent = "Build my path";
    }
    if (!problems.length) {
      if (!raw) { setStatus("I couldn't read a problem in the photo. Try typing it.", true); return; }
      problems = [{ title: shortTitle(raw), text: raw }];
    }
    problems.forEach((p) => { if (!p.title) p.title = shortTitle(p.text); });
    if (problems.length === 1) { queueProblems(problems); return; }
    pending = problems;
    renderPreview();
    setStatus("");
  }
  function renderPreview() {
    el.preview.hidden = !pending.length;
    if (!pending.length) return;
    el.previewHead.textContent = "I found " + pending.length + " problems. Check them, then solve them all:";
    el.previewGo.textContent = "Solve all " + pending.length;
    el.previewList.innerHTML = "";
    pending.forEach((p, i) => {
      const li = document.createElement("li");
      li.className = "pv";
      li.innerHTML =
        '<div class="pvhead"><strong class="pvtitle"></strong><span class="linkrow"><button type="button" class="textbtn" data-act="edit">Edit</button><button type="button" class="textbtn danger" data-act="rm">Remove</button></span></div>' +
        '<div class="md pvtext"></div><textarea class="pvedit" rows="3" hidden aria-label="Edit problem ' + (i + 1) + '"></textarea>';
      li.querySelector(".pvtitle").textContent = (i + 1) + ". " + p.title + (p.kind === "geometry" ? "  · geometry" : "");
      setMD(li.querySelector(".pvtext"), p.text);
      const ta = li.querySelector(".pvedit");
      const editBtn = li.querySelector('[data-act="edit"]');
      editBtn.addEventListener("click", () => {
        const editing = ta.hidden;
        if (editing) { ta.value = p.text; ta.hidden = false; li.querySelector(".pvtext").hidden = true; editBtn.textContent = "Done"; ta.focus(); }
        else { p.text = ta.value.trim() || p.text; ta.hidden = true; li.querySelector(".pvtext").hidden = false; setMD(li.querySelector(".pvtext"), p.text); editBtn.textContent = "Edit"; }
      });
      li.querySelector('[data-act="rm"]').addEventListener("click", () => { pending.splice(i, 1); renderPreview(); });
      el.previewList.appendChild(li);
    });
  }
  el.previewGo.addEventListener("click", () => {
    el.previewList.querySelectorAll(".pv").forEach((li, i) => { const ta = li.querySelector(".pvedit"); if (!ta.hidden && pending[i]) pending[i].text = ta.value.trim() || pending[i].text; });
    const list = pending; pending = []; renderPreview();
    queueProblems(list);
  });
  el.previewCancel.addEventListener("click", () => { pending = []; renderPreview(); setStatus(""); });

  function queueProblems(problems, opts) {
    opts = opts || {};
    const bg = opts.bg != null ? opts.bg : el.background.value.trim();
    const stuck = opts.stuck != null ? opts.stuck : (el.stuckField.hidden ? "" : el.stuck.value.trim());
    const lang = opts.lang || LANGS[el.lang.value] || "English";
    const t0 = Date.now();
    const reused = [];
    const mode = opts.mode || solveMode();
    const fast = mode === "fast";
    const created = problems.map((p, i) => {
      // Fast mode keeps Quick mode's short engine limits (R.quick) and runs its own pipeline (runFast)
      const R = newRun({ title: p.title || shortTitle(p.text), model: MODEL, mode, useWeb: el.useWeb.checked && !fast, useAG: el.useAG.checked, quick: fast, saveUsage: el.saveUsage.checked, examStyle: el.examStyle.checked, examPoints: el.examPoints.checked, present: el.presentSel.value === "key" ? "key" : "detail", pure: !!(el.pureGeo && el.pureGeo.checked), alt: el.altSolution.checked && !fast && mode !== "deep", askClaude: !!opts.askClaude, createdAt: t0 + i });
      Object.assign(R.ctx, { problem: p.text, problemRaw: p.text, bg, stuck, lang, kind: p.kind || "", level: p.level || "", mats: "mats" in opts ? opts.mats : matsSnapshot() });
      // token saver: the same problem with the same settings was already solved and checked → reuse it
      if (!opts.fresh) {
        const key = problemKey(R);
        const hit = History.list.find((h) => h.key === key && h.status === "done" && !runs.some((r) => r.id === h.id && r.status !== "done"));
        if (hit) { reused.push(hit); return null; }
      }
      if (R.useAG && looksGeometric(R.ctx)) AG.start();
      else if (R.useAG && (fast || mode === "deep" || looksIneqProof(R.ctx))) ALG.start();
      runs.push(R);
      saveRunSoon(R, true);
      return R;
    }).filter(Boolean);
    if (!opts.keepInput) { el.problem.value = ""; setImage(null); }
    if (reused.length) {
      (async () => {
        for (const h of reused) {
          await openHistory(h.id);
          const R = runs.find((r) => r.id === h.id);
          if (R) { R.reused = true; renderUsage(R); }
        }
        if (!created.length) setStatus("You solved " + (reused.length > 1 ? "these problems" : "this problem") + " before with the same settings, so the checked solution was reused (no " + BRAND + " usage). To solve again, use “Solve again” in History.");
      })();
      if (!created.length) return;
    }
    setStatus(created.length > 1 ? created.length + " problems added. Two are solved at a time; the rest wait their turn." : "Problem added.");
    selectRun(created[0], "solution");
    pump();
    renderQueue();
    q("#results").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }

