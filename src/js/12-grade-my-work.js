  // ---------- grading the student's own write-up (after the problem is solved) ----------
  // 1. read the pages (photos or a PDF; PDF pages are rendered to images here) — Claude's vision transcribes the
  //    handwriting line by line, errors included; the student can correct the transcript;
  // 2. a mark scheme per part, from the problem's marks and the checked solution (made once, reused);
  // 3. the step engine checks every claim of the student's work (random figures, the algebra solver);
  // 4. Claude grades against the scheme with the engine's verdicts: ideas reached, errors, the direction and
  //    quality of the method, wordy passages rewritten concisely, and the score of every part.
  const PDFJS = ["https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js", "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js"];
  const gradeFiles = new WeakMap();            // run -> [Blob] (pages as images; not saved)
  function gradeOf(R) { return (R.grade = R.grade || { transcript: "", rubric: null, steps: null, result: null, max: null, status: "" }); }
  async function shrinkImage(blob, maxSide) {
    try {
      const bmp = await createImageBitmap(blob);
      const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
      return await new Promise((res) => c.toBlob((b) => res(b || blob), "image/jpeg", 0.9));
    } catch (e) { return blob; }
  }
  async function pdfPages(file, maxPages) {
    await loadScript(PDFJS[0]);
    await loadScript(PDFJS[1]);                       // the worker code runs in the page (no cross-origin worker)
    const lib = window.pdfjsLib;
    if (!lib) throw new Error("the PDF reader didn't load");
    lib.GlobalWorkerOptions.workerSrc = PDFJS[1];
    const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const out = [];
    for (let i = 1; i <= Math.min(pdf.numPages, maxPages); i++) {
      const page = await pdf.getPage(i);
      const vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(3, 1800 / Math.max(vp0.width, vp0.height)) });
      const c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      out.push(await new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", 0.9)));
    }
    out.total = pdf.numPages;                         // pages in the file, also those past maxPages
    return out;
  }
  function problemMarks(text) {
    // "(1,5 điểm)", "(2 points)", "[3đ]" next to parts; the total is their sum
    const re = /[(\[]\s*(\d+(?:[.,]\d+)?)\s*(?:điểm|đ|points?|pts?|marks?)\s*[)\]]/gi;
    const xs = [...String(text || "").matchAll(re)].map((m) => parseFloat(m[1].replace(",", ".")));
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100 : null;
  }
  function ocrPrompt(ctx, pages) {
    return [
      "These " + pages + " image(s) are a student's handwritten (or typed) solution of the problem below. Transcribe it EXACTLY: every line in order, the student's own words, symbols and mistakes (do not correct, complete, reorder or improve anything). Math in $…$ LaTeX. Number the lines: 'L1: …', 'L2: …'. Cross-outs are left out; an unreadable word becomes [?]; a figure becomes one line 'L…: [figure: what it shows]'. Part labels (a), b), Câu 1…) stay as written.",
      "",
      "PROBLEM (for context only; never copy from it):", ctx.problem,
      "",
      "OUTPUT only: <transcript>…</transcript> then <unclear>words or lines you were unsure about, or 'none'</unclear>"
    ].join("\n");
  }
  function rubricPrompt(ctx, max) {
    const vi = /Vietnamese/.test(ctx.lang);
    return [
      "Write the official-style MARK SCHEME (" + (vi ? "hướng dẫn chấm, biểu điểm" : "marking guide") + ") for this problem, like a Vietnamese exam board's answer key.",
      "",
      "PROBLEM:", ctx.problem,
      "",
      "A CHECKED SOLUTION (one valid route; other valid routes must earn equal credit):", String(ctx.solution || "").slice(0, 12000),
      "",
      "TOTAL MARKS: " + max + (problemMarks(ctx.problem) ? " (taken from the problem's own marks per part; keep them)" : " (split between the parts by difficulty)") + ".",
      "Split every part into the key ideas a grader looks for, in multiples of 0.25, summing exactly to the part's marks. Each item: what must be stated AND justified to earn it, and the main alternative ways to earn it (other methods, equivalent intermediate results). The decisive idea of a part carries the most marks; routine computation and the conclusion carry little.",
      "Write in " + ctx.lang + ".",
      "OUTPUT only: <rubric>{\"total\": " + max + ", \"parts\": [{\"part\": \"a\", \"marks\": 1.5, \"items\": [{\"id\": \"a1\", \"idea\": \"…\", \"marks\": 0.5, \"alternatives\": \"…\"}]}]}</rubric>"
    ].join("\n");
  }
  function gradePrompt(ctx, G) {
    const vi = /Vietnamese/.test(ctx.lang);
    return [
      "You are a strict, fair examiner grading a student's own solution with the official mark scheme. Correctness first.",
      "",
      "PROBLEM:", ctx.problem,
      "",
      "MARK SCHEME (JSON):", JSON.stringify(G.rubric),
      "",
      "REFERENCE SOLUTION (checked; one valid route only):", String(ctx.solution || "").slice(0, 9000),
      "",
      "THE STUDENT'S WORK (transcribed, numbered lines):", G.transcript,
      "",
      G.steps && G.steps.length ? "ENGINE CHECK OF EVERY CLAIM IN THE STUDENT'S WORK (exact solver, random figures; a FALSE claim is wrong for certain, a figure claim true only by coincidence is wrong):\n" + G.steps.filter((st) => st.status !== "skip").map((st) => "- " + (st.line ? "L" + st.line + " " : "") + (st.say || "") + ": " + (STEP_WORDS[st.status] || st.status) + (st.note ? " — " + st.note : "")).join("\n") : "",
      "",
      "GRADE, item by item:",
      "- Award an item only when the work states it AND justifies it. A claim the engine marks FALSE earns nothing, and neither does anything that depends on it, unless the student also reaches it another valid way.",
      "- A different valid method earns the marks of the items it reaches, judged by how much each idea contributes to solving the part (its share of the decisive step), never more than the part's marks. Partial progress is credited in proportion to that contribution.",
      "- Unjustified leaps, circular reasoning, a missing case, proving a weaker or different statement, or a figure-only argument lose the corresponding item.",
      "- Marks in multiples of 0.25.",
      "Also judge the METHOD of each part: is it the right direction, is it a good (short, natural, elegant) route, and how does it compare with the shortest route? And find WORDY passages (lines that restate, go around, or compute more than needed) and rewrite each concisely, keeping the student's idea.",
      "",
      "Write every comment in " + ctx.lang + ", addressed to the student, plainly and briefly. Math in $…$.",
      "OUTPUT only: <grade>{",
      "\"parts\": [{\"part\": \"a\", \"max\": 1.5, \"score\": 1.0, \"items\": [{\"id\": \"a1\", \"max\": 0.5, \"awarded\": 0.5, \"where\": \"L3–L5\", \"comment\": \"…\"}], \"direction\": \"right\" | \"partly\" | \"wrong\", \"method\": \"one or two sentences on the route\"}],",
      "\"errors\": [{\"where\": \"L7\", \"severity\": \"fatal\" | \"minor\", \"what\": \"…\", \"fix\": \"…\"}],",
      "\"wordy\": [{\"where\": \"L2–L6\", \"original\": \"…\", \"concise\": \"…\"}],",
      "\"summary\": \"two or three sentences: what is right, what to fix first\"",
      "}</grade>"
    ].join("\n");
  }
  function parseJsonTag(text, name) {
    const raw = tag(text, name) || "";
    if (!raw) return null;
    const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    try { return JSON.parse(cleaned); } catch (e) {}
    // Accept surrounding prose inside the tag without inventing or altering JSON fields
    const iObj = cleaned.indexOf("{"), jObj = cleaned.lastIndexOf("}");
    const iArr = cleaned.indexOf("["), jArr = cleaned.lastIndexOf("]");
    const trySlice = (i, j) => { if (i >= 0 && j > i) { try { return JSON.parse(cleaned.slice(i, j + 1)); } catch (e) {} } return null; };
    if (iArr >= 0 && (iObj < 0 || iArr < iObj)) return trySlice(iArr, jArr) || trySlice(iObj, jObj);
    return trySlice(iObj, jObj) || trySlice(iArr, jArr);
  }
  // Marks as the grader wrote them: 0.75, "0.75", "0,75" (Vietnamese decimal comma), "0,75đ". "0,75" used to read
  // as 0, so a part written that way lost its marks.
  const markNum = (x) => { if (typeof x === "number") return isFinite(x) ? x : 0; const m = String(x == null ? "" : x).replace(",", ".").match(/-?\d+(?:\.\d+)?/); return m ? Number(m[0]) : 0; };
  const q4 = (x) => Math.round(Math.max(0, markNum(x)) * 4) / 4;
  function normaliseGrade(g, rubric) {
    // the arithmetic is redone here: items capped at their marks, parts at theirs, all in quarters
    const byPart = {};
    (rubric.parts || []).forEach((p) => { byPart[String(p.part)] = p; });
    (g.parts || []).forEach((p) => {
      const rp = byPart[String(p.part)];
      const max = rp ? markNum(rp.marks) : markNum(p.max);
      p.max = max;
      (p.items || []).forEach((it) => {
        const ri = rp && (rp.items || []).find((x) => x.id === it.id);
        it.max = ri ? markNum(ri.marks) : markNum(it.max);
        it.awarded = Math.min(q4(it.awarded), it.max || max);
        if (ri) it.idea = ri.idea;
      });
      const itemSum = (p.items || []).reduce((a, it) => a + it.awarded, 0);
      p.score = Math.min(max, p.items && p.items.length ? q4(itemSum) : q4(p.score));
    });
    (rubric.parts || []).forEach((rp) => { if (!(g.parts || []).some((p) => String(p.part) === String(rp.part))) (g.parts = g.parts || []).push({ part: rp.part, max: Number(rp.marks), score: 0, items: [], direction: "wrong", method: "" }); });
    g.total = q4((g.parts || []).reduce((a, p) => a + p.score, 0));
    g.max = markNum(rubric.total) || (g.parts || []).reduce((a, p) => a + p.max, 0);
    return g;
  }
  // ---------- "a teacher should look at this" (grading audit finding 2); no Claude call, used by both screens ----------
  // A part is flagged only on a hard signal, so the flag stays rare: an item kept full marks although the engines found
  // a claim FALSE in its lines; marks were lost on a line the reader was unsure of ([?] or [a|b]); full marks were given
  // to work that doesn't reach the goal; a judged mark differs from the sum of its own items; or two
  // gradings disagree and nobody has decided. parts: [{label, awarded, max, judged, reaches, items, mistakes,
  // undecided, unsureWhy}] (the screen's own shape mapped onto this); numbered: the transcript as "L1: …" lines.
  const UNSURE_READING = /\[\?\]|\[[^\[\]|\n]+\|[^\[\]\n]+\]/;
  function refLines(where) {
    const out = [];
    String(where || "").replace(/\bL(\d{1,4})(?:\s*[–—-]\s*L?(\d{1,4}))?/g, (m, a, b) => {
      const x = Number(a), y = b ? Number(b) : x, lo = Math.min(x, y), hi = Math.min(Math.max(x, y), lo + 40);
      for (let i = lo; i <= hi; i++) out.push(i);
      return m;
    });
    return out;
  }
  function reviewFlags(parts, steps, numbered, vi) {
    const L = (a, b) => (vi ? a : b);
    const falseAt = new Set((steps || []).filter((s) => s && s.status === "false" && s.line).map((s) => Number(s.line)));
    const unsureAt = new Set();
    String(numbered || "").split("\n").forEach((l) => { const m = l.match(/^L(\d+):\s?(.*)$/); if (m && UNSURE_READING.test(m[2])) unsureAt.add(Number(m[1])); });
    const short = (t) => { const s = String(t || "").replace(/\s+/g, " ").trim(); return s.length > 60 ? s.slice(0, 57) + "…" : s; };
    const mk = (x) => fmtMark(x, vi);
    const out = [];
    (parts || []).forEach((P) => {
      const items = P.items || [], mistakes = P.mistakes || [];
      const hit = (where, set) => refLines(where).find((n) => set.has(n));
      for (const it of items) {
        const n = it.max > 0 && it.awarded >= it.max - 1e-9 ? hit(it.where, falseAt) : undefined;
        if (n) { out.push({ label: P.label, key: P.key, kind: "engine", where: "L" + n, text: L("Engine thấy L" + n + " sai, nhưng ý “" + short(it.idea) + "” vẫn được đủ điểm.", "The engines found L" + n + " false, but the item “" + short(it.idea) + "” still got full marks.") }); break; }
      }
      let lost;
      for (const it of items) { if (it.awarded < it.max - 1e-9) { lost = hit(it.where, unsureAt); if (lost) break; } }
      if (!lost) for (const m of mistakes) { lost = hit(m.where, unsureAt); if (lost) break; }
      if (lost) out.push({ label: P.label, key: P.key, kind: "reading", where: "L" + lost, text: L("Bị trừ điểm ở L" + lost + ", dòng máy đọc chưa chắc: xem lại bản chép và ảnh bài làm.", "Marks were lost on L" + lost + ", a line the reader was unsure of: check the transcript against the page.") });
      if (P.reaches === false && P.max > 0 && P.awarded >= P.max - 1e-9) out.push({ label: P.label, key: P.key, kind: "goal", where: "", text: L("Được đủ điểm dù bài làm chưa tới đích.", "Full marks although the work doesn't reach the goal.") });
      if (P.judged && items.length) {
        const sum = q4(items.reduce((a, it) => a + (it.awarded || 0), 0));
        // 2.21.0: the mark is the items' sum and P.claimed keeps the grader's own total; older results: P.awarded
        const said = P.claimed != null ? P.claimed : P.awarded;
        if (Math.abs(sum - said) > 0.25 + 1e-9) out.push({ label: P.label, key: P.key, kind: "sum", where: "", text: P.claimed != null
          ? L("Máy chấm tự cho " + mk(said) + " nhưng tổng các ý là " + mk(sum) + "; điểm theo tổng các ý.", "The grader's own mark was " + mk(said) + " but its items add up to " + mk(sum) + "; the mark follows the items.")
          : L("Điểm theo đánh giá (" + mk(P.awarded) + ") khác tổng các ý (" + mk(sum) + ").", "The judged mark (" + mk(P.awarded) + ") differs from the sum of its items (" + mk(sum) + ").") });
      }
      if (P.undecided) out.push({ label: P.label, key: P.key, kind: "undecided", where: "", text: P.unsureWhy ? L("Hai lần chấm lệch nhau; trọng tài chưa chắc: ", "The two gradings differ; the adjudicator is unsure: ") + P.unsureWhy : L("Hai lần chấm lệch nhau, chưa ai quyết định.", "The two gradings differ and nobody has decided yet.") });
    });
    return out;
  }
  function gradeReview(G, vi) {
    // Grade my work: the parts have one score; errors belong to the whole work
    const r = G && G.result; if (!r) return [];
    const parts = (r.parts || []).map((p) => ({ label: p.part ? (vi ? "Câu " : "Part ") + p.part : "", awarded: p.score, max: p.max, judged: false, reaches: p.direction === "wrong" ? false : undefined, items: p.items, mistakes: [] }));
    parts.push({ label: "", awarded: 0, max: 0, items: [], mistakes: r.errors || [] });
    return reviewFlags(parts, G.steps, G.transcript, vi);
  }
  async function gradeRead(R) {
    const G = gradeOf(R);
    const files = gradeFiles.get(R) || [];
    if (!files.length || G.busy) return;
    G.busy = "read"; G.error = ""; renderGrade(R);
    try {
      const res = await sample(ocrPrompt(R.ctx, files.length), modelOptsFor(R, { effort: "low", images: files, cache: false }));
      const t = tag(res.text, "transcript");
      if (!t) throw { code: "bad_output" };
      G.transcript = t.trim();
      const un = (tag(res.text, "unclear") || "").trim();
      G.unclear = /^none\.?$/i.test(un) ? "" : un;
      G.result = null; G.steps = null;
    } catch (e) {
      G.error = e && e.code === "bad_output" ? T(R, "Không đọc được bài làm. Thử ảnh rõ hơn nhé.", "The pages couldn't be read. Try clearer photos.") : errorCopy(e).replace(" What finished is kept; press Build my path to try again.", "");
    }
    G.busy = ""; saveRunSoon(R); renderGrade(R);
  }
  async function gradeRun(R) {
    const G = gradeOf(R);
    const box = q("#gradeText");
    if (box) G.transcript = box.value.trim();
    if (!G.transcript || G.busy) return;
    const maxIn = Number(String((q("#gradeMax") || {}).value || "").replace(",", "."));
    const max = maxIn > 0 ? maxIn : problemMarks(R.ctx.problem) || 10;
    const ctl = new AbortController(); G.ctl = ctl;
    G.error = "";
    try {
      // The mark scheme and the engine check of the student's steps don't depend on each other: they run together
      // (they used to run one after the other), and the grading waits for both.
      const numbered = G.transcript.split("\n").map((l, i) => (/^L\d+:/.test(l) ? l : "L" + (i + 1) + ": " + l)).join("\n");
      G.transcript = numbered;
      const needRubric = !G.rubric || markNum(G.rubric.total) !== max;
      G.busy = needRubric ? "rubric" : "check"; renderGrade(R);
      const rubricJob = needRubric ? sample(rubricPrompt(R.ctx, max), modelOptsFor(R, { effort: "medium", signal: ctl.signal, cache: false, schema: SCHEMAS.rubric })).then((res) => {
        const rb = parseJsonTag(res.text, "rubric");
        if (!rb || !Array.isArray(rb.parts) || !rb.parts.length) throw { code: "bad_output" };
        rb.total = max;
        return rb;
      }) : Promise.resolve(G.rubric);
      const stepsJob = stepCheckStudent(R, numbered, ctl.signal, R.ctx.solution).then((s) => { if (G.busy === "check") renderGrade(R); return s; });
      rubricJob.then(() => { if (G.busy === "rubric") { G.busy = "check"; renderGrade(R); } }, () => {});
      const [rb, steps] = await Promise.all([rubricJob, stepsJob]);
      G.rubric = rb; G.max = max; G.steps = steps;
      G.busy = "grade"; renderGrade(R);
      const res2 = await sample(gradePrompt(R.ctx, G), modelOptsFor(R, { effort: "medium", signal: ctl.signal, cache: false, schema: SCHEMAS.student_grade }));
      const gr = parseJsonTag(res2.text, "grade");
      if (!gr || !Array.isArray(gr.parts)) throw { code: "bad_output" };
      G.result = normaliseGrade(gr, G.rubric);
      G.at = Date.now();
      try {
        if (typeof Learner !== "undefined" && Learner) Learner.recordGradeResult(R, G.result);
        if (typeof Mistakes !== "undefined" && Mistakes) Mistakes.ingestGradeWork(R, G);
      } catch (e) {}
      try { if (typeof FixLoop !== "undefined") FixLoop.fromGrade(R, G); } catch (e) {}
    } catch (e) {
      if (!(e && e.code === "cancelled")) G.error = e && e.code === "bad_output" ? T(R, "Kết quả chấm không đọc được. Bấm Chấm bài lại nhé.", "The grading came back unreadable. Press Grade again.") : errorCopy(e).replace(" What finished is kept; press Build my path to try again.", "");
    }
    G.busy = ""; G.ctl = null; saveRunSoon(R); renderGrade(R);
  }
  function fmtMark(x, vi) { const s = (Math.round(x * 100) / 100).toString(); return vi ? s.replace(".", ",") : s; }
  function renderGrade(R) {
    const sec = q("#sec-grade");
    if (!sec || !R) return;
    const vi = isVi(R), G = gradeOf(R);
    const ready = !!R.solutionFinal;
    q("#gradeIntro").textContent = vi
      ? "Gửi ảnh hoặc PDF bài làm của em. Bài được đọc nguyên văn (em sửa được bản chép), mọi khẳng định được engine kiểm tra, rồi chấm theo biểu điểm từng ý như đáp án chính thức: đúng sai, hướng làm, đoạn dài dòng và điểm cuối cùng."
      : "Send photos or a PDF of your write-up. It is transcribed word for word (you can correct the transcript), every claim is checked by the engines, then it is graded item by item like an official mark scheme: correctness, the method, wordy passages and the final score.";
    q("#gradeFilesLbl").textContent = vi ? "Chọn ảnh / PDF bài làm" : "Choose photos / PDF";
    q("#gradeMaxLbl").textContent = vi ? "Thang điểm" : "Out of";
    const mx = q("#gradeMax");
    if (!mx.value) mx.value = String(G.max || problemMarks(R.ctx.problem) || 10).replace(".", vi ? "," : ".");
    const files = gradeFiles.get(R) || [];
    q("#gradeFilesName").textContent = files.length ? (vi ? files.length + " trang" : files.length + " page" + (files.length > 1 ? "s" : "")) : "";
    const readBtn = q("#gradeReadBtn"), runBtn = q("#gradeRunBtn"), ta = q("#gradeText");
    readBtn.textContent = G.busy === "read" ? (vi ? "Đang đọc bài…" : "Reading…") : (vi ? "Đọc bài làm" : "Read my work");
    readBtn.disabled = !files.length || !!G.busy || !ready;
    runBtn.textContent = G.busy === "rubric" ? (vi ? "Đang lập biểu điểm, engine kiểm từng bước…" : "Writing the mark scheme, checking every step…") : G.busy === "check" ? (vi ? "Engine đang kiểm từng bước…" : "Checking every step…") : G.busy === "grade" ? (vi ? "Đang chấm…" : "Grading…") : (G.result ? (vi ? "Chấm lại" : "Grade again") : (vi ? "Chấm bài" : "Grade"));
    runBtn.disabled = !!G.busy || !ready;
    if (document.activeElement !== ta) ta.value = G.transcript || "";
    ta.placeholder = vi ? "Bản chép bài làm hiện ở đây (em có thể gõ thẳng bài làm vào đây)…" : "The transcript appears here (or type your write-up directly)…";
    const st = q("#gradeStatus");
    st.textContent = !ready ? (vi ? "Giải xong bài này trước, rồi chấm bài làm của em." : "Solve this problem first, then grade your work.") : G.error || (G.unclear && !G.result ? (vi ? "Chỗ chưa chắc khi đọc: " : "Unsure while reading: ") + G.unclear : "");
    const box = q("#gradeBox");
    box.innerHTML = "";
    const r = G.result;
    if (!r) return;
    // score card
    const card = document.createElement("div"); card.className = "card grade-card";
    const big = document.createElement("div"); big.className = "grade-total";
    big.innerHTML = "<span class=\"gt-num\"></span><span class=\"gt-of\"></span>";
    big.querySelector(".gt-num").textContent = fmtMark(r.total, vi);
    big.querySelector(".gt-of").textContent = " / " + fmtMark(r.max, vi);
    card.appendChild(big);
    const parts = document.createElement("div"); parts.className = "grade-parts";
    r.parts.forEach((p) => {
      const d = document.createElement("span"); d.className = "badge " + (p.score >= p.max ? "ok" : p.score > 0 ? "fixed" : "bad");
      d.textContent = (p.part ? (vi ? "Câu " : "Part ") + p.part + ": " : "") + fmtMark(p.score, vi) + "/" + fmtMark(p.max, vi);
      parts.appendChild(d);
    });
    card.appendChild(parts);
    if (r.summary) { const s = document.createElement("div"); s.className = "md"; setMD(s, r.summary); card.appendChild(s); }
    const rv = gradeReview(G, vi);
    if (rv.length) {
      const w = document.createElement("div"); w.className = "gw-flag grade-review";
      const h = document.createElement("strong"); h.textContent = "⚠ " + (vi ? "Nên nhờ thầy cô xem lại điểm này" : "Worth asking a teacher to check this mark"); w.appendChild(h);
      const ul = document.createElement("ul");
      rv.forEach((x) => { const li = document.createElement("li"); setMD(li, (x.label ? "**" + x.label + ":** " : "") + x.text, true); ul.appendChild(li); });
      w.appendChild(ul); card.appendChild(w);
    }
    box.appendChild(card);
    const DIR = vi ? { right: "Đúng hướng", partly: "Đúng một phần", wrong: "Sai hướng" } : { right: "Right direction", partly: "Partly right", wrong: "Wrong direction" };
    r.parts.forEach((p) => {
      const sec2 = document.createElement("section"); sec2.className = "card grade-part";
      const h = document.createElement("div"); h.className = "geo-head";
      h.innerHTML = "<h3></h3><span class=\"badge\"></span>";
      h.querySelector("h3").textContent = (p.part ? (vi ? "Câu " : "Part ") + p.part : (vi ? "Bài làm" : "Your work")) + " — " + fmtMark(p.score, vi) + "/" + fmtMark(p.max, vi);
      const db = h.querySelector(".badge"); db.textContent = DIR[p.direction] || p.direction || ""; db.className = "badge " + ({ right: "ok", partly: "fixed", wrong: "bad" }[p.direction] || "");
      sec2.appendChild(h);
      if (p.method) { const m = document.createElement("div"); m.className = "md"; setMD(m, "**" + (vi ? "Hướng làm:" : "Method:") + "** " + p.method); sec2.appendChild(m); }
      const tb = document.createElement("table"); tb.className = "grade-items";
      (p.items || []).forEach((it) => {
        const tr = document.createElement("tr");
        const c1 = document.createElement("td"); c1.className = "gi-mark " + (it.awarded >= it.max ? "full" : it.awarded > 0 ? "part" : "none"); c1.textContent = fmtMark(it.awarded, vi) + "/" + fmtMark(it.max, vi);
        const c2 = document.createElement("td"); setMD(c2, (it.idea ? "**" + it.idea + "**" : "") + (it.where ? " _(" + it.where + ")_" : "") + (it.comment ? "  \n" + it.comment : ""));
        tr.appendChild(c1); tr.appendChild(c2); tb.appendChild(tr);
      });
      sec2.appendChild(tb);
      box.appendChild(sec2);
    });
    if ((r.errors || []).length) {
      const e = document.createElement("section"); e.className = "card grade-part";
      e.innerHTML = "<h3></h3>"; e.querySelector("h3").textContent = vi ? "Lỗi cần sửa" : "Errors to fix";
      const ul = document.createElement("ul"); ul.className = "geo-claims";
      r.errors.forEach((x) => {
        const li = document.createElement("li");
        const b = document.createElement("span"); b.className = "badge " + (x.severity === "fatal" ? "bad" : "fixed"); b.textContent = x.severity === "fatal" ? (vi ? "Nghiêm trọng" : "Fatal") : (vi ? "Nhỏ" : "Minor");
        li.appendChild(b);
        const d = document.createElement("div"); d.className = "md"; setMD(d, (x.where ? "**" + x.where + ":** " : "") + (x.what || "") + (x.fix ? "  \n_" + (vi ? "Sửa: " : "Fix: ") + x.fix + "_" : ""));
        li.appendChild(d); ul.appendChild(li);
      });
      e.appendChild(ul); box.appendChild(e);
    }
    if ((r.wordy || []).length) {
      const w = document.createElement("section"); w.className = "card grade-part";
      w.innerHTML = "<h3></h3>"; w.querySelector("h3").textContent = vi ? "Đoạn dài dòng → viết gọn" : "Wordy passages → concise";
      r.wordy.forEach((x) => {
        const row = document.createElement("div"); row.className = "grade-wordy";
        const a = document.createElement("div"); a.className = "md was"; setMD(a, "**" + (x.where || "") + "** " + (x.original || ""));
        const b = document.createElement("div"); b.className = "md now"; setMD(b, x.concise || "");
        row.appendChild(a); row.appendChild(b); w.appendChild(row);
      });
      box.appendChild(w);
    }
    if (G.steps && G.steps.some((s) => s.status !== "skip")) {
      const det = document.createElement("details"); det.className = "card grade-part fold";
      det.innerHTML = "<summary></summary><ul class=\"geo-claims\"></ul>";
      det.querySelector("summary").textContent = vi ? "Engine kiểm từng khẳng định trong bài làm" : "Engine check of every claim in your work";
      const W = vi ? { config: "Phụ thuộc cấu hình", proven: "Chứng minh", general: "Đúng tổng quát", numeric: "Đúng (số)", figure: "Đúng trên hình", false: "Sai", unchecked: "Chưa kiểm" } : { config: "Depends on configuration", proven: "Proved", general: "True in general", numeric: "True (numeric)", figure: "True in figure", false: "False", unchecked: "Not checked" };
      G.steps.filter((s) => s.status !== "skip").forEach((s) => {
        const li = document.createElement("li");
        const b = document.createElement("span"); b.className = "badge " + ({ proven: "ok", general: "ok", numeric: "fixed", figure: "fixed", config: "fixed", false: "bad" }[s.status] || ""); b.textContent = W[s.status] || s.status;
        const d = document.createElement("div"); d.className = "md"; setMD(d, (s.line ? "**L" + s.line + "** " : "") + (s.say || "") + (s.note ? "  \n_" + (vi ? viNote(s.note) : s.note) + "_" : ""));
        li.appendChild(b); li.appendChild(d); det.querySelector("ul").appendChild(li);
      });
      box.appendChild(det);
    }
  }

