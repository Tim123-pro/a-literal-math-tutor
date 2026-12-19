  // ---------- prompts ----------
  // Phrases the student finds odd in a write-up; official answer keys (PTNK, Sở GD TP.HCM) don't use them.
  const NO_FILLER = "WORDING: never use filler or rhetorical phrases such as 'Thật vậy', 'Dễ thấy', 'Rõ ràng', 'Hiển nhiên', 'Ta thấy rằng', 'Điều này có nghĩa là', 'Như vậy thì', 'Ta sẽ chứng minh rằng', 'Chú ý rằng', 'Nhận xét rằng' (or their English equivalents 'Indeed', 'Clearly', 'Obviously', 'It is easy to see', 'Note that'). Every line states mathematics; a fact that needs support gets its reason, never 'dễ thấy'.";
  function cleanFiller(text) {
    // safety net: drop those openers if they slip through (meaning is unchanged); lemma scaffolding becomes plain lines
    return String(text || "")
      .replace(/^[ \t]*\*{0,2}\s*(Bổ đề|Lemma)\s*\d*\s*\*{0,2}\s*[:.]\s*\*{0,2}\s*/gmu, (m, w) => (w === "Lemma" ? "We show that " : "Ta chứng minh "))
      .replace(/^[ \t]*\*{0,2}_?\s*(Chứng minh|Proof)\s*[:.]?\s*_?\*{0,2}\s*[:.]?\s*$\n?/gmu, "")
      .replace(/^[ \t]*\*{0,2}_?\s*(Chứng minh|Proof)\s*:\s*_?\*{0,2}\s*/gmu, "")
      .replace(/^[ \t]*(Bổ đề được chứng minh|Bổ đề đã được chứng minh|This proves the lemma|The lemma is proved)\.?[ \t]*$\n?/gmu, "")
      .replace(/(^|\n|[.:]\s+)(?:Thật vậy|Dễ thấy(?: rằng)?|Rõ ràng(?: là| rằng)?|Hiển nhiên(?: là)?|Ta thấy rằng|Ta dễ thấy(?: rằng)?|Indeed|Clearly|Obviously)\s*[,:]?\s+(\S)(?=(\S?))/g,
        (m, pre, ch, nx) => pre + (/\p{L}/u.test(nx) ? ch.toUpperCase() : ch));
  }
  // ---------- "Cách trình bày lời giải": the grade-10 entrance-exam answer key, or a detailed explanation ----------
  // In every mode and both styles the solution is only the mathematics a student writes on the exam paper: what the
  // engines, the step checker, the numeric tests and the web search found is shown under "Kiểm chứng" (the checking
  // panel), never in the solution. The safety net below removes such remarks if one slips through.
  const NO_TOOL_TALK = "NEVER mention in the solution any engine, solver, tool, software, computer, numeric test or numeric check, web search or source (nothing like 'the engine confirms', 'checked numerically', 'đã kiểm tra bằng máy', 'thử bằng số'). How the solution was checked is reported separately; the solution holds only the mathematics a student writes on the exam paper. Substituting candidate roots back into the equation (Thử lại) when the method needs it is mathematics and stays.";
  const TOOL_TALK = /\bengines?\b|\bSymPy\b|AlphaGeometry|Pyodide|\bnumerically\b|\bnumeric(?:al)? (?:check|test)s?\b|\b(?:checked|verified|confirmed) by (?:the |an? )?(?:engine|solver|computer|software|tool)|\bthe solver\b|bằng máy|\bmáy (?:đã )?(?:kiểm|xác nhận|chứng minh|tính ra)|bộ giải|bộ kiểm|(?:kiểm tra|kiểm|thử(?: lại)?) bằng số|phép thử (?:bằng )?số|công cụ|phần mềm/i;
  function stripToolTalk(text) {
    // only inside the solution's own sections (answer, key idea, solution, other ways); a remark in brackets or its own sentence goes, the mathematics stays
    let inSol = false, fence = false;
    return String(text || "").split("\n").map((line) => {
      const h = line.match(/^##(?!#)\s*(.*)$/);
      if (h) { inSol = /solution|lời giải|bài làm|cách giải|another|other ways|answer|đáp số|đáp án|key idea|ý tưởng/i.test(h[1]); return line; }
      if (/^\s*```/.test(line)) { fence = !fence; return line; }
      if (!inSol || fence || !TOOL_TALK.test(line)) return line;
      let s = line.replace(/\s*\((?:[^()]|\([^()]*\))*\)/g, (m) => (TOOL_TALK.test(m) ? "" : m));
      if (TOOL_TALK.test(s)) s = s.split(/(?<=[.!?])\s+/).filter((x) => !TOOL_TALK.test(x)).join(" ");
      return s.trim() && !/^\s*(?:\d+[.)]|[-*•])?\s*$/.test(s) ? s : null;
    }).filter((l) => l !== null).join("\n");
  }
  // The style of this run: ctx.keyStyle (answer key) is set from R.present by setStyle in each pipeline.
  function setStyle(R, fast) {
    const ctx = R.ctx;
    ctx.keyStyle = R.present === "key";
    ctx.examGeo = looksGeometric(ctx) && (ctx.keyStyle || (!fast && R.examStyle !== false));
    ctx.examStyle = ctx.keyStyle || ctx.examGeo;
    ctx.alt = !ctx.keyStyle && !fast && R.mode !== "deep" && !!R.alt;   // the answer key has ONE solution
    ctx.examPoints = ctx.examStyle && R.examPoints !== false;
    ctx.pure = !!R.pure;
  }
  // "Lời giải: hình học thuần" (pure geometry, 2.1.0): the SOLUTION must be synthetic. The engines still use algebra,
  // coordinates and random exact checks internally to know what is true and to find the route; that is never shown.
  function pureRules(ctx) {
    if (!ctx || !ctx.pure) return "";
    return "PURE GEOMETRY (the student asked for it): the solution must be SYNTHETIC. FORBIDDEN in the solution: coordinates of any kind (Cartesian, barycentric, trilinear, 'choose a coordinate system'), vectors (\\vec, \\overrightarrow, dot products), complex numbers, and any algebraic or trigonometric computation that replaces the geometric argument. ALLOWED: angle chasing, congruent and similar triangles, cyclic quadrilaterals, power of a point, radical axes, Menelaus, Ceva, Ptolemy, metric relations of lengths and ratios, transformations (homothety, reflection, rotation, inversion, spiral similarity), classical named lemmas. A step that uses a forbidden method is a breach even when it is correct.";
  }
  const PURE_BREACH = [
    [/(?:hệ\s+(?:trục\s+)?tọa\s+độ|hệ\s+(?:trục\s+)?toạ\s+độ|tọa\s+độ|toạ\s+độ|\bOxy\b|coordinate|barycentric|tỉ\s+cự|trilinear)/i, ["toạ độ", "coordinates"]],
    [/(?:vectơ|véc[\s-]?tơ|\bvectors?\b|\\vec\s*\{|\\overrightarrow|tích\s+vô\s+hướng|dot\s+product)/i, ["vectơ", "vectors"]],
    [/(?:số\s+phức|complex\s+numbers?|\bcomplex\s+plane|mặt\s+phẳng\s+phức)/i, ["số phức", "complex numbers"]]
  ];
  // the forbidden method a solution uses, as a word in the run's language, or "" (a "không dùng toạ độ" line is not one)
  function pureBreach(text, vi) {
    const t = String(text || "").replace(/(?:không|chẳng|without|no|not|never)\s+(?:dùng|sử dụng|cần|use|using|any)?\s*/gi, "\u0000");
    for (const [re, w] of PURE_BREACH) {
      const m = t.match(new RegExp(re.source, "gi")) || [];
      const idx = []; let k = 0;
      for (const x of m) { const at = t.indexOf(x, k); k = at + 1; if (t[at - 1] !== "\u0000") idx.push(at); }
      if (idx.length) return vi ? w[0] : w[1];
    }
    return "";
  }
  function pureFallbackLine(R, method) {
    return /Vietnamese/.test((R.ctx && R.ctx.lang) || "") || (typeof uiVi === "function" && uiVi() && !R.ctx.lang)
      ? "> Chưa tìm được lời giải hình học thuần; dưới đây là lời giải đã kiểm chứng bằng " + method + "."
      : "> No pure-geometry solution was found yet; below is the verified solution, which uses " + method + ".";
  }
  // The answer-key style sets the PRESENTATION only, never the knowledge (owner's correction, 11 Dec 2026): the methods are
  // limited only by "What you already know" / the selected documents; with both empty there are NO LIMITS (up to IMO level).
  function keyPresentation() {
    return "the answer-key presentation: exactly ONE solution written like the official answer key of the grade-10 entrance exams (PTNK, Sở GD-ĐT TP.HCM), one statement per line with its reason in brackets, the answer-key phrases ('Ta có …', 'Áp dụng …', 'Suy ra …', 'Dấu “=” xảy ra khi …', each part ending with 'Vậy …'), no second method, no remarks or notes, no process notes (how the solution was found, approaches tried or abandoned, failed attempts, 'chưa có lời giải hoàn chỉnh' inside the solution; the one-sentence '> Hướng suy nghĩ' key-idea line is allowed), and no mention of an engine, a tool, a numeric test or a source. An unfinished part stated in ONE short note under its own heading '## Phần chưa giải được' / '## Not yet solved' after the solution is allowed. The style limits the PRESENTATION only, never the methods: a method is never a breach of this style";
  }
  // 2.13.1 (radical-inequality brief, fix 4): the answer key holds the finished mathematics only. The pr15 run mixed its
  // search into the key ("Hướng suy nghĩ" paragraphs, failed attempts) instead of one short note on what is unsolved.
  const NO_PROCESS = "NO PROCESS NOTES: the '> Hướng suy nghĩ' line (one sentence) states the key idea of the FINISHED solution; nowhere else write how you searched, approaches you tried or abandoned, failed attempts, guesses or 'chưa có lời giải hoàn chỉnh'. If a part is not finished, write what you did prove as answer-key text, then put ONE short note AFTER ## Solution, under its own heading '## Phần chưa giải được' (English: '## Not yet solved'): one or two sentences naming exactly the claim that is still unproved, and nothing about how you tried.";
  // safety net for the answer-key style: process notes out of the solution, an unsolved remark into one short note
  const PROCESS_HEAD = /^(?:hướng suy nghĩ|hướng tiếp cận|hướng giải khác|phân tích(?: bài toán)?|ý tưởng|nhận xét|ghi chú|lưu ý|các cách đã thử|cách (?:đã )?thử|quá trình|nháp|thought process|ideas?|approach(?:es)?|attempts?|analysis|remarks?|notes?|scratch(?: work)?)(?=$|[\s:.,;(—-])/i;
  const PROCESS_LINE = /(?:(?:^|[\s>*_])ta (?:cũng |đã |còn )?thử(?=\s)|\bthử (?:dùng|áp dụng|cách|hướng)(?=\s)|không thành công|thất bại|cách này không (?:được|hiệu quả|ra)|hướng này không|\bwe (?:also )?tried\b|\bi tried\b|this (?:approach|attempt) (?:fails|failed|does not work|did not work)|did not work|doesn't work)/i;
  const UNSOLVED_LINE = /(?:chưa có lời giải (?:hoàn chỉnh|đầy đủ)|chưa (?:chứng minh|giải) được|chưa hoàn thành|not (?:a )?complete (?:solution|proof)|incomplete (?:solution|proof)|could not (?:be )?(?:prove|proved|shown|finish|finished|complete|completed)|remains? (?:open|unproved)|not yet (?:proved|proven|solved)|is still (?:open|unproved))/i;
  const PROCESS_TOP = /^(?:hướng suy nghĩ|hướng tiếp cận|phân tích(?: bài toán)?|các cách đã thử|cách (?:đã )?thử|quá trình|nháp|thought process|approach(?:es)?|attempts?|scratch(?: work)?)(?=$|[\s:.,;(—-])/i;
  const UNSOLVED_HEAD = /^##(?!#)\s*(?:phần chưa giải được|not yet solved)\s*$/i;
  function stripProcessNotes(text, vi) {
    const lines = String(text || "").split("\n");
    const out = [], notes = [];
    let top = "", inSol = false, fence = false, math = false, skipTo = 0, ideaSeen = false, inNote = false, inQuote = false;
    const solHead = /solution|lời giải|bài làm|cách giải|answer|đáp số|đáp án/i;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*```/.test(line)) { fence = !fence; if (!skipTo && !inNote) out.push(line); continue; }
      if (fence) { if (!skipTo && !inNote) out.push(line); continue; }
      const h2 = line.match(/^##(?!#)\s*(.*)$/);
      if (h2) {
        skipTo = 0; inNote = false; inQuote = false;
        if (UNSOLVED_HEAD.test(line)) { inNote = true; continue; }
        if (PROCESS_TOP.test(h2[1].replace(/[*_:]/g, "").trim())) { skipTo = 2; continue; }   // a whole process section
        top = h2[1]; inSol = solHead.test(top); ideaSeen = false; out.push(line); continue;
      }
      if (inNote) { if (line.trim()) notes.push(line.trim()); continue; }
      const h3 = line.match(/^(#{3,6})\s*(.*)$/);
      const boldHead = line.match(/^\s*\*\*([^*]{2,60})\*\*\s*:?\s*$/);
      if (h3 || boldHead) {
        // a process heading inside the solution: it and its paragraph go (never more: the mathematics after it stays;
        // later process lines are caught one by one below)
        const title = (h3 ? h3[2] : boldHead[1]).replace(/[*_:]/g, "").trim();
        if (skipTo === 2) continue;
        skipTo = 0;
        if (inSol && PROCESS_HEAD.test(title)) { skipTo = 7; continue; }
        if (h3) { ideaSeen = false; inQuote = false; }
        out.push(line); continue;
      }
      if (skipTo === 7 && !line.trim()) { skipTo = 0; out.push(line); continue; }
      if (skipTo) { if (UNSOLVED_LINE.test(line)) notes.push(line.replace(/^[>\s*_-]+/, "").trim()); continue; }
      if (!inSol) { out.push(line); continue; }
      if (/\$\$/.test(line)) { const n = (line.match(/\$\$/g) || []).length; if (n % 2) math = !math; out.push(line); continue; }
      if (math) { out.push(line); continue; }
      // the key-idea line: one per part; a blockquote that goes on, or a second one, is process
      if (/^\s*>/.test(line)) {
        const idea = /^\s*>\s*\*\*\s*(?:Hướng suy nghĩ|Idea)\s*:?\s*\*\*/i.test(line);
        if (idea && !ideaSeen) { ideaSeen = true; inQuote = true; out.push(line); continue; }
        if (inQuote || idea) { if (UNSOLVED_LINE.test(line)) notes.push(line.replace(/^[>\s*_-]+/, "").trim()); continue; }
        out.push(line); continue;
      }
      inQuote = false;
      if (UNSOLVED_LINE.test(line)) { notes.push(line.replace(/^[\s*_-]+/, "").trim()); continue; }
      if (PROCESS_LINE.test(line)) continue;
      out.push(line);
    }
    let md = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (notes.length) {
      // one short note: the first one or two sentences of what was said about the unsolved part
      const sents = notes.join(" ").replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).filter((x) => x && !PROCESS_LINE.test(x) && !/cách thử|đã thử|các thử|\btried\b|\battempts?\b/i.test(x));
      const first = (sents.filter((x) => UNSOLVED_LINE.test(x)).concat(sents.filter((x) => !UNSOLVED_LINE.test(x)))).slice(0, 2).join(" ").slice(0, 400);
      const note = (vi ? "## Phần chưa giải được" : "## Not yet solved") + "\n" + first;
      const k = md.search(/^##(?!#)\s*(?:Key ideas used|Các ý chính|Ý tưởng chính|Kiến thức sử dụng)/im);
      md = k > 0 ? md.slice(0, k).trimEnd() + "\n\n" + note + "\n\n" + md.slice(k) : md + "\n\n" + note;
    }
    return md;
  }
  // what every solving call is told in the answer-key style (on top of the write-up rules of examStyleBlock)
  function keyRules(ctx) {
    if (!ctx.keyStyle) return "";
    return "ANSWER-KEY STYLE (Cách trình bày: Đáp án thi vào lớp 10) = PRESENTATION ONLY: exactly ONE solution, written like the official answer key (no second method, no 'Cách 2', no remarks or notes; terse lines 'Ta có …', 'Áp dụng …', 'Suy ra …', each with its reason; equality cases stated; 'Vậy …'); nothing about how the solution was checked. " + NO_PROCESS + " The style never limits the knowledge: " + (noLimits(ctx)
      ? "the student set NO LIMITS, so use the most effective method at any level, up to olympiad/IMO tools (coordinates, complex numbers, vectors, trigonometry, inversion, projective geometry, calculus …), and write it in this answer-key prose."
      : "the methods are limited only by what the student knows (above); when the problem truly needs more, use it and name it in <methods> / Key ideas used.");
  }

  const EXPLAIN = [
    "HOW TO EXPLAIN (this student must be able to follow it alone):",
    "- Use the language, words and notation of the student's own curriculum (see the profile's conventions). Define every new word the first time you use it.",
    "- Lead with the idea in one plain everyday sentence. Then show a concrete example with small numbers. Only then give the general rule.",
    "- Short sentences. At most 4 sentences per paragraph, one idea per paragraph.",
    "- Always say WHY, not only what. Show every algebra step.",
    "- " + NO_FILLER,
    "- Use only what the student already knows (profile: knows) or what an earlier step built. Anything else needs its own step.",
    "- Name the most common mistake and show with a number why it fails."
  ].join("\n");

  function stuckBlock(stuck) {
    return stuck ? "WHERE THE STUDENT SAYS THEY ARE STUCK (in their own words):\n" + stuck + "\n" : "";
  }
  // Nothing in "What you already know" and no documents selected: the student set no limits, so the solution
  // may use whatever method is most effective and suitable, at any level.
  function noBackground(ctx) { return !String((ctx && ctx.bg) || "").trim() && !(ctx && ctx.matsDigest && ctx.mats); }
  const NO_LIMITS = "NO LIMITS: the student gave no background and no documents, so nothing is off limits. Use the most effective and suitable method for this problem, at any level (the clearest correct method, and the shortest when it is just as clear), and explain each idea it needs so the student can follow.";

  // no limits: nothing in "What you already know" and no documents, in EVERY presentation style (the answer-key style
  // limits the presentation, not the knowledge)
  function noLimits(ctx) { return noBackground(ctx); }

  function profileBlock(ctx, withExcerpts) {
    if (noLimits(ctx)) return ["STUDENT BACKGROUND: Not given.", "", NO_LIMITS].join("\n");
    return [
      "STUDENT BACKGROUND (their own words):", ctx.bg || "Not given.",
      "",
      "STUDENT PROFILE (worked out from the background and their curriculum):", ctx.profileText || "Not available; assume a strong high-school student.",
      "",
      materialsBlock(ctx, withExcerpts)
    ].join("\n");
  }

  function queryPrompt(problem, bg, hasImage) {
    return [
      "Plan two web searches for a math tutoring tool.",
      "PROBLEM:", problem || "(see the attached image)",
      hasImage ? "A photo of the problem is attached; read it." : "",
      "STUDENT BACKGROUND:", bg || "(not given)",
      "",
      'Reply with only JSON: {"problem_objective": string, "problem_queries": string[], "curriculum_objective": string, "curriculum_queries": string[]}.',
      "problem_*: find worked solutions and the final answer for this exact problem. 3 or 4 keyword queries, 3–6 words each, no LaTeX, no quotes; write expressions in plain text (e.g. 1/(x-1) + 1/(x+1) >= 2/x). If the problem is in Vietnamese, include Vietnamese queries and at least one English query.",
      "curriculum_*: find what this student's curriculum covers in mathematics up to their level (topics, theorems, methods, and what comes later), using their country and grade. 2 or 3 queries, in the curriculum's own language plus English. If the background is empty, return an empty curriculum_queries list.",
      'Example: {"problem_objective":"Solution set of 1/(x-1)+1/(x+1) >= 2/x","problem_queries":["solve inequality 1/(x-1)+1/(x+1)>=2/x","giải bất phương trình 1/(x-1)+1/(x+1)>=2/x"],"curriculum_objective":"Topics in the Vietnamese grade 10 mathematics curriculum (GDPT 2018)","curriculum_queries":["chương trình toán lớp 10 GDPT 2018 nội dung","Vietnam grade 10 math curriculum topics"]}'
    ].join("\n");
  }

  function profilePrompt(problem, bg, lang, curriculum, materials) {
    return [
      "You are an experienced mathematics teacher who knows school curricula around the world (for example Vietnam's national programme, US Common Core and AP, the UK, IB, Singapore). The same grade number covers different topics in different countries, so be specific to this student's system.",
      "",
      "A student described their background:", bg || "(nothing given)",
      "",
      "They want to learn how to solve this problem (context only; do not solve it):", problem || "(given as a photo)",
      "",
      curriculum ? "CURRICULUM RESEARCH (web excerpts about their curriculum; may be incomplete):\n" + curriculum + "\n" : "",
      materials ? "THE STUDENT'S OWN MATERIALS (summaries of the documents they uploaded: their textbook, handouts, notes). These decide what they know: <knows> lists what the materials teach, in the materials' own names and notation, and <conventions> follows the materials.\n" + materials + "\n" : "",
      "TASK: Work out exactly what this student already knows and how they are used to seeing it. Name the actual topics, theorems, formulas and methods taught up to their level in their system, and what is not taught yet. If the background is vague, infer the most likely system from their wording and language, and say what you assumed.",
      "",
      "OUTPUT only these tags:",
      "<summary>One sentence: who this student is mathematically (system, grade or level).</summary>",
      "<knows>Markdown bullet list of 6–14 items they can use without explanation: topics, theorems, formulas, methods. Be concrete.</knows>",
      "<gaps>Markdown bullet list of topics relevant to this problem that they probably have NOT learned yet or are shaky on.</gaps>",
      "<conventions>Markdown bullet list: the names, notation and layouts they are used to (local names of theorems, symbols, how answers are written).</conventions>",
      "<assumed>One sentence on what you had to assume, or the word Nothing.</assumed>",
      "",
      "Math in LaTeX with $...$. Write in " + lang + "."
    ].join("\n");
  }
  function profileToText(p) {
    if (!p) return "";
    return [p.summary && "Summary: " + p.summary, p.knows && "Knows:\n" + p.knows, p.gaps && "Not yet learned / shaky:\n" + p.gaps, p.conventions && "Conventions:\n" + p.conventions].filter(Boolean).join("\n\n");
  }

  // Geometry write-up in the standard Vietnamese exam style (trình bày bài làm chuẩn).
  const FIGURE_FORMAT = [
    "FIGURE BLOCK (a fenced block with the language word figure). Point definitions first, one per line, as NAME = helper(args); args are earlier point names or numbers (numbers may use sqrt( ), pi, + − * / and sin/cos in degrees). Then a line with only ---, then what to draw, separated by ;",
    "Helpers: P(x, y) · mid(A, B) · onseg(A, B, t) point A + t·(B − A) · foot(P, A, B) foot of the perpendicular from P to line AB · inter(A, B, C, D) lines AB and CD · circumcenter(A, B, C) · orthocenter(A, B, C) · centroid(A, B, C) · incenter(A, B, C) · reflect(P, A, B) · reflect_pt(P, C) · rotdeg(P, O, deg) · polar(O, r, deg) point on the circle centre O radius r · other_lc(P, Q, O) second intersection of line PQ with the circle centre O through P · line_circle(P, Q, O, A, k) k-th intersection (k = 1 or 2) of line PQ with the circle centre O through A · other_cc(O1, O2, P) other common point of two circles through P · tangent_pt(P, O, A, k) touch point of the k-th tangent (k = 1 or 2) from P to the circle centre O through A.",
    "Draw: seg A B · dash A B (dashed) · circle O A (centre O through A) · circle3 A B C · right K B A (right-angle mark at K between KB and KA) · line P N K (points the solution shows or uses as collinear: one line through all of them, drawn highlighted) · tick A B 1 (equal-segment ticks: segments with the same number of ticks are equal) · angle B A C 1 (arc at A between AB and AC: angles with the same number of arcs are equal).",
    "Use the problem's own point names (capital letters, A1 or A' are fine). Choose free points so the figure is generic and matches the statement (acute triangle, AB < AC, … when stated) and fits in about 10 × 8 units.",
    "A clear figure: define only points the problem or the solution uses, and connect every one of them (each point is an end of a drawn segment or lies on a drawn circle, so the reader sees where it comes from; never a point floating on its own). Draw every segment the solution uses and no others. Mark the right angles, and mark equal segments and equal angles that are given or that the solution relies on. Example:",
    "```figure",
    "A = P(1.2, 4)",
    "B = P(-2, 0)",
    "C = P(4.5, 0)",
    "O = circumcenter(A, B, C)",
    "E = foot(B, A, C)",
    "F = foot(C, A, B)",
    "H = inter(B, E, C, F)",
    "K = foot(A, B, C)",
    "---",
    "seg A B; seg B C; seg C A; seg B E; seg C F; seg A K; seg E F; circle O A; right E B C; right F C A; right K A C; angle A F E 1; angle A C B 1",
    "```"
  ].join("\n");
  // the answer-key write-up for everything that isn't geometry (equations, inequalities, Vi-ét, systems, word problems, numbers)
  function keyStyleBlock(ctx) {
    const vi = /Vietnamese/.test(ctx.lang);
    return [
      "WRITE-UP STYLE FOR ## Solution: write it as the official answer key (đáp án, hướng dẫn chấm) of the Vietnamese grade-10 entrance exams, modelled on PTNK (Toán chung and Toán chuyên) and Sở GD-ĐT TP.HCM: terse, main claims with their reasons, no commentary. Rules:",
      "1. Exactly ONE solution: no second method, no 'Cách 2', no remarks or notes after it.",
      "2. One part per question: a heading '### a) <what is asked, briefly>'. A problem with a single question gets no part heading.",
      "3. Right after each part heading (for a single question: at the start), exactly one line: '> **" + (vi ? "Hướng suy nghĩ" : "Idea") + ":** <the key idea in one sentence>'. It helps the student learn and is left out of the PDF.",
      "4. Then the answer itself, ONE statement per line (a plain line break between lines; no bullets, no numbered steps, no paragraphs). A statement that isn't immediate ends with its reason in round brackets, e.g. (giả thiết), (hằng đẳng thức), (định lí Vi-ét), (bất đẳng thức Cô-si), (chứng minh trên).",
      "5. The answer-key phrases: " + (vi
        ? "'Điều kiện xác định: …', 'Ta có: …', 'Phương trình đã cho tương đương với: …' and $\\Leftrightarrow$ between equivalent forms, 'Đặt $t = …$ ($t \\ge 0$). Phương trình trở thành: …', '$\\Delta = … > 0$ nên phương trình có hai nghiệm phân biệt: …', 'Theo định lí Vi-ét: …' with a brace system, 'Áp dụng bất đẳng thức Cô-si cho hai số dương $a$, $b$: …', 'Dấu \"=\" xảy ra khi và chỉ khi …', 'So với điều kiện, …', 'Thử lại: …' only when the method needs it, 'Gọi $x$ (đơn vị) là … (điều kiện).' for a word problem, 'Theo đề bài ta có phương trình: …', 'Vậy …'."
        : "the same layout with the standard English exam phrases: 'Condition: …', 'We have: …', 'The equation is equivalent to: …' and $\\Leftrightarrow$, 'Let $t = …$ ($t \\ge 0$); the equation becomes: …', 'By Vieta's formulas: …', 'By AM–GM: …', 'Equality holds if and only if …', 'Let $x$ be … (unit, condition).', 'Therefore …'."),
      "6. One transformation per line; routine algebra in one line. Systems, Vi-ét and several conditions go in a brace in display math: $$\\left\\{\\begin{aligned}&x_1 + x_2 = 2\\\\&x_1x_2 = m\\end{aligned}\\right.$$",
      "7. A result used later gets a number with \\tag in display math, $$… \\tag{1}$$, and is quoted later as (1); an earlier part as 'Theo câu a)'.",
      "8. Each part ends with one line '" + (vi ? "Vậy …" : "Therefore …") + "': the solution set ('" + (vi ? "Vậy tập nghiệm của phương trình là $S = \\{…\\}$." : "Therefore the solution set is $S = \\{…\\}$.") + "'), the value with where it is attained, or what was proved followed by " + (vi ? "(đpcm)" : "(QED)") + ".",
      ctx.examPoints ? "9. MARK SCHEME (biểu điểm), as in the official keys: each part heading ends with its total, '### a) Giải phương trình … (1,0 điểm)'. Use the points printed in the problem; if none are given, each part is worth 1,0 điểm. Inside a part, the line that completes each graded step ends with its marks in quarter points, after any reason bracket: '… (0,25đ)'. The marks inside a part add up exactly to its total." : "",
      "10. Every step still needs its justification; never skip a reason or a case just to be brief."
    ].join("\n");
  }
  function examStyleBlock(ctx) {
    if (ctx.examGeo === false) return keyStyleBlock(ctx);
    const vi = /Vietnamese/.test(ctx.lang);
    return [
      "WRITE-UP STYLE FOR ## Solution: this is a geometry problem, so write it as a model answer in the standard Vietnamese style, modelled on the official answer keys (đáp án) of the PTNK entrance exams (Toán chuyên and Toán không chuyên) and the Sở GD-ĐT TP.HCM grade-10 exam: terse, main claims with their reasons, no commentary. Rules:",
      ctx.keyStyle ? "0. Exactly ONE solution: no second method, no 'Cách 2', no remarks or notes after it." : "",
      "1. Start ## Solution with the figure as a ```figure block (format below).",
      "2. One part per question: a heading '### a) <what is proved or found, briefly>' (for a single question use '### Bài làm' / '### Solution').",
      "3. Right after each part heading, exactly one line: '> **" + (vi ? "Hướng suy nghĩ" : "Idea") + ":** <one or two sentences with the key idea>'. It helps the student learn and is left out of the PDF.",
      "4. Then the answer itself, ONE statement per line (a plain line break between lines, no bullets, no numbering of lines). A statement that isn't immediate ends with its reason in round brackets, e.g. (giả thiết), (chứng minh trên), (kề bù), (đối đỉnh), (so le trong), (đồng vị), (góc chung), (cùng phụ với $\\widehat{ABC}$), (hai góc nội tiếp cùng chắn cung $AC$ của $(O)$), (góc nội tiếp chắn nửa đường tròn), (góc tạo bởi tia tiếp tuyến và dây cung), (tính chất hai tiếp tuyến cắt nhau), (định lí Py-ta-go), (hệ thức lượng trong tam giác vuông), (định lí Ta-lét), (tính chất đường phân giác), (tứ giác có hai đỉnh kề cùng nhìn cạnh … dưới một góc vuông).",
      "5. Link lines only with the answer-key connectives: Ta có:, Xét … có:, Do … nên …, Vì … nên …, Mà … nên …, lại có:, Suy ra, Khi đó:, Dẫn đến, Gọi … (to introduce a point), $\\Rightarrow$, Từ (1) và (2) suy ra:, Vậy … (đpcm). Similar triangles are followed by the ratio they give: '$\\triangle KAD \\backsim \\triangle KCA$ (g.g)' then 'Suy ra $\\dfrac{KA}{KC} = \\dfrac{KD}{KA}$ hay $KA^2 = KD \\cdot KC$.'",
      "6. Several facts that together give one conclusion go in a brace system in display math, then the conclusion on the next line with the criterion:",
      "Xét $\\triangle AEF$ và $\\triangle ABC$ có:",
      "$$\\left\\{\\begin{aligned}&\\widehat{AEF}=\\widehat{ABC}\\ \\text{(chứng minh trên)}\\\\&\\widehat{BAC}\\ \\text{chung}\\end{aligned}\\right.$$",
      "$\\Rightarrow \\triangle AEF \\backsim \\triangle ABC$ (g.g)",
      "Criteria: (g.g), (c.g.c), (c.c.c) for similar triangles; (c.g.c), (g.c.g), (c.c.c), (cạnh huyền – góc nhọn), (cạnh huyền – cạnh góc vuông) for congruent ones ($\\triangle ABC = \\triangle DEF$). Use the same brace for 'nên: { ΔBFC vuông tại F; ΔBEC vuông tại E'.",
      "7. Notation: angles $\\widehat{ABC}$, triangles $\\triangle ABC$, similarity $\\backsim$, arcs $\\overset\\frown{AC}$, products $AI \\cdot AK$, degrees $90^\\circ$, right triangle 'vuông tại F', circle '$(O)$' or 'đường tròn đường kính $BC$'.",
      "8. A result used later gets a number with \\tag in display math: $$AI \\cdot AK = AF \\cdot AB \\tag{1}$$ and is quoted later as 'Từ (1), (2) và (3) suy ra:'. Earlier parts are quoted as 'Theo câu a)'.",
      "9. Each part ends with 'Vậy …' stating what was shown, with (đpcm) after a proof.",
      "10. Use the synthetic methods of the student's curriculum (góc nội tiếp, tứ giác nội tiếp, tam giác đồng dạng, hệ thức lượng, …). No coordinates, vectors or trigonometry unless the problem asks for them. Every step still needs its justification; never skip a reason just to be brief.",
      ctx.examPoints ? "11. MARK SCHEME (biểu điểm), as in the official keys: each part heading ends with its total, '### a) Chứng minh tứ giác $BFEC$ nội tiếp (1,0 điểm)'. Use the points printed in the problem; if none are given, each part is worth 1,0 điểm. Inside a part, the line that completes each graded step ends with its marks in quarter points, after any reason bracket: '… (hai góc nội tiếp cùng chắn cung $AC$) (0,25đ)'. The marks inside a part add up exactly to its total; give marks to the key ideas (the cyclic quadrilateral, the similar triangles, the final relation), not to routine lines." : "",
      vi ? "" : "The output language is not Vietnamese: keep exactly this layout with that language's standard exam phrases (e.g. English: 'Consider triangles … and …:', '(given)', '(proved above)', '(AA)', '(SAS)', 'Hence …', '(QED)').",
      "",
      FIGURE_FORMAT
    ].join("\n");
  }

  // ---------- final exam-format pass (answer-key layout: PTNK chuyên / Sở GD TP.HCM) ----------
  const EXAM_EXAMPLE_VI = [
    "### a) Chứng minh tứ giác $BFEC$ nội tiếp và $\\widehat{AFE} = \\widehat{ACB}$",
    "> **Hướng suy nghĩ:** $E$, $F$ cùng nhìn $BC$ dưới góc vuông.",
    "$CF$, $BE$ là các đường cao của $\\triangle ABC$ (giả thiết)",
    "nên: $$\\left\\{\\begin{aligned}&\\triangle BFC \\text{ vuông tại } F\\\\&\\triangle BEC \\text{ vuông tại } E\\end{aligned}\\right.$$",
    "nên: $E$, $F$ cùng thuộc đường tròn đường kính $BC$",
    "nên: tứ giác $BFEC$ nội tiếp (tứ giác có hai đỉnh kề cùng nhìn cạnh $BC$ dưới góc vuông)",
    "$\\Rightarrow \\widehat{FBC} + \\widehat{FEC} = 180^\\circ$ (tổng hai góc đối của tứ giác nội tiếp)",
    "lại có: $\\widehat{AEF} + \\widehat{FEC} = 180^\\circ$ (kề bù)",
    "nên: $$\\widehat{AEF} = \\widehat{ABC} \\tag{1}$$",
    "Xét $\\triangle AEF$ và $\\triangle ABC$ có:",
    "$$\\left\\{\\begin{aligned}&\\widehat{AEF}=\\widehat{ABC}\\ \\text{(theo (1))}\\\\&\\widehat{BAC}\\ \\text{chung}\\end{aligned}\\right.$$",
    "$\\Rightarrow \\triangle AEF \\backsim \\triangle ABC$ (g.g)",
    "Suy ra $\\widehat{AFE} = \\widehat{ACB}$ (hai góc tương ứng)",
    "Vậy tứ giác $BFEC$ nội tiếp và $\\widehat{AFE} = \\widehat{ACB}$ (đpcm).",
    "",
    "### b) Chứng minh $AF \\cdot AB = AE \\cdot AC$",
    "> **Hướng suy nghĩ:** đẳng thức tích đến từ cặp tam giác đồng dạng ở câu a).",
    "Do $\\triangle AEF \\backsim \\triangle ABC$ (câu a) nên $\\dfrac{AE}{AB} = \\dfrac{AF}{AC}$",
    "Suy ra $AF \\cdot AB = AE \\cdot AC$",
    "Vậy $AF \\cdot AB = AE \\cdot AC$ (đpcm)."
  ].join("\n");
  const EXAM_EXAMPLE_ALG_VI = [
    "### a) Giải phương trình $x^2 - 5x + 6 = 0$",
    "> **Hướng suy nghĩ:** phương trình bậc hai, dùng biệt thức.",
    "$\\Delta = (-5)^2 - 4 \\cdot 1 \\cdot 6 = 1 > 0$ nên phương trình có hai nghiệm phân biệt:",
    "$x_1 = \\dfrac{5 + 1}{2} = 3$; $x_2 = \\dfrac{5 - 1}{2} = 2$",
    "Vậy tập nghiệm của phương trình là $S = \\{2; 3\\}$.",
    "",
    "### b) Tìm $m$ để phương trình $x^2 - 2x + m = 0$ có hai nghiệm $x_1$, $x_2$ thỏa $x_1^2 + x_2^2 = 10$",
    "> **Hướng suy nghĩ:** điều kiện có nghiệm, rồi đưa về tổng và tích của hai nghiệm.",
    "Phương trình có hai nghiệm khi $\\Delta' = 1 - m \\ge 0 \\Leftrightarrow m \\le 1$",
    "Theo định lí Vi-ét: $$\\left\\{\\begin{aligned}&x_1 + x_2 = 2\\\\&x_1x_2 = m\\end{aligned}\\right.$$",
    "Ta có: $x_1^2 + x_2^2 = (x_1 + x_2)^2 - 2x_1x_2 = 4 - 2m$",
    "nên: $4 - 2m = 10 \\Leftrightarrow m = -3$ (thỏa $m \\le 1$)",
    "Vậy $m = -3$."
  ].join("\n");
  function examFormatPrompt(ctx, body) {
    const vi = /Vietnamese/.test(ctx.lang);
    const geo = ctx.examGeo !== false;
    return [
      "Rewrite the solution below into the exact layout of an official Vietnamese answer key (đáp án PTNK, Sở GD-ĐT TP.HCM): a model exam answer written line by line. Change the LAYOUT and WORDING, and make it concise: keep every essential step, reason and case, but merge routine computations into one line and drop lines that only restate the givens or repeat earlier lines. Add no new mathematics.",
      ctx.keyStyle ? "Keep exactly ONE solution: if the text has a second method ('Cách 2', 'Another way', …) or remarks after the solution, leave them out." : "",
      "",
      "THE LAYOUT, exactly like this example" + (vi ? "" : " (the example is Vietnamese; write yours in " + ctx.lang + " with the same layout)") + ":",
      "```",
      geo ? EXAM_EXAMPLE_VI : EXAM_EXAMPLE_ALG_VI,
      "```",
      "",
      "RULES:",
      "1. If the solution has a ```figure block, put it first, unchanged.",
      "2. One heading per part: '### a) <what is proved or found>'. A problem with a single question gets no part heading: the lines start right after the figure.",
      "3. After each part heading, keep (or write) exactly one line '> **" + (vi ? "Hướng suy nghĩ" : "Idea") + ":** …' with the key idea in one sentence.",
      "4. Then ONE statement per line, plain line breaks, no blank lines inside a part. A statement that needs support ends with its reason in round brackets.",
      "5. Lines start with the answer-key connectives: " + (vi ? "Ta có:, Xét … có:, Do … nên …, Vì … nên …, Mà … nên …, nên:, lại có:, Suy ra, Khi đó:, Gọi …, $\\Rightarrow$, Từ (1) và (2) suy ra:, Vậy … (đpcm)." : "We have:, Consider … :, Since … , …, Hence, Moreover, Let … be …, $\\Rightarrow$, From (1) and (2):, Therefore … (QED).") + (geo ? "" : vi ? " For equations and inequalities also: Điều kiện xác định:, Phương trình đã cho tương đương với:, $\\Leftrightarrow$, Đặt … Phương trình trở thành:, Theo định lí Vi-ét:, Áp dụng bất đẳng thức Cô-si …:, Dấu \"=\" xảy ra khi và chỉ khi …, So với điều kiện, …, Vậy tập nghiệm của phương trình là $S = \\{…\\}$." : " For equations and inequalities also: Condition:, The equation is equivalent to:, $\\Leftrightarrow$, Let … ; the equation becomes:, By Vieta's formulas:, By AM–GM:, Equality holds if and only if …, Therefore the solution set is …."),
      "6. Facts that together give one conclusion go in a brace system in display math ($$\\left\\{\\begin{aligned}&…\\\\&…\\end{aligned}\\right.$$), followed by the conclusion line with its criterion: (g.g), (c.g.c), (c.c.c)" + (vi ? "" : " — in English (AA), (SAS), (SSS)") + ".",
      "7. A result quoted later is numbered with \\tag in display math, $$… \\tag{1}$$, and quoted as (1).",
      "8. FORBIDDEN: headings or run-in labels such as 'Step 1', 'Tool', 'Configuration', 'Setup', 'Claim', 'Lemma', 'Bổ đề', 'Bước 1' (use the connectives instead); bullet or numbered lists; paragraphs of several sentences; commentary about the method; filler such as 'Thật vậy', 'Dễ thấy', 'Rõ ràng', 'Indeed', 'Clearly'; any remark about how it was checked (an engine, a tool, a numeric test, a source): drop it.",
      "9. NO lemmas: never write '" + (vi ? "Bổ đề" : "Lemma") + "', '" + (vi ? "Chứng minh:" : "Proof:") + "' or '" + (vi ? "Bổ đề được chứng minh" : "This proves the lemma") + "'. An intermediate result is proved right where it is first needed, as ordinary answer-key lines (" + (vi ? "e.g. 'Ta có: …', 'Xét … có:', 'nên: …'" : "e.g. 'We have: …', 'Consider …', 'Hence …'") + "), and its conclusion is a numbered display $$…\\tag{1}$$ quoted later as (1). If it must be announced, one line '" + (vi ? "Ta chứng minh …" : "We show that …") + "' is enough. A case split is written as lines '*" + (vi ? "Trường hợp 1:" : "Case 1:") + "* condition', each followed by its lines.",
      "10. Each part ends with '" + (vi ? "Vậy … (đpcm)." : "Therefore … (QED).") + "' for a proof, or '" + (vi ? "Vậy …" : "Therefore …") + "' with the value for a computation.",
      "12. Concise: about 4–10 lines per part. No line may restate the givens or repeat an earlier line.",
      ctx.examPoints ? "11. Marks, as in the official keys: the part heading ends with its total, e.g. '(1,0 điểm)' (use the points printed in the problem; otherwise 1,0 điểm per part); the line completing each key step ends with its marks, e.g. '(0,25đ)', after any reason bracket. The marks of a part add up to its total." : "11. Do not write any marks or points.",
      "",
      "SOLUTION TO REWRITE (the body of its ## Solution section):",
      body,
      "",
      "OUTPUT only the rewritten body (no '## ' heading, no fences around it). Math in LaTeX with $...$ and $$...$$. Write in " + ctx.lang + "."
    ].join("\n");
  }
  function solutionSectionRange(md) {
    // the body of the ## Solution section: [start, end) offsets
    const re = /^##(?!#)\s*(.*)$/gm;
    const heads = [];
    let m;
    while ((m = re.exec(md))) heads.push({ at: m.index, bodyAt: m.index + m[0].length + 1, title: m[1] });
    if (!heads.length) return null;
    let i = heads.findIndex((h) => /solution|lời giải|bài làm|cách giải/i.test(h.title));
    if (i < 0) i = Math.min(2, heads.length - 1);
    return { start: heads[i].bodyAt, end: i + 1 < heads.length ? heads[i + 1].at : md.length };
  }
  // token saver: a solution already in answer-key shape skips the rewrite pass
  function examLooksRight(body) {
    const lines = body.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return false;
    if (!/^###\s/m.test(body) && lines.length > 14) return false;
    if (lines.some((l) => /^([-*•]\s|\d+[.)]\s)/.test(l))) return false;                       // bullets or numbered lists
    if (/\b(Bổ đề|Lemma|Bước \d|Step \d|Claim|Setup|Configuration)\b/i.test(body)) return false;
    if (lines.some((l) => !/^\$\$|^```|^>|^###|^\\/.test(l) && l.length > 260)) return false;   // paragraph-like lines
    return true;
  }
  async function examFormat(R, md, signal) {
    const rg = solutionSectionRange(md);
    if (!rg) return md;
    const body = md.slice(rg.start, rg.end).trim();
    if (body.length < 40) return md;
    if (examLooksRight(body)) return md;
    try {
      const opts = isBig(R.model || MODEL) ? Object.assign({}, LIGHT, { effort: "medium", signal, cache: false }) : modelOptsFor(R, { effort: "medium", signal, cache: false });
      const res = await sample(examFormatPrompt(R.ctx, body), opts);
      let out = String(res.text || "").trim().replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i, "$1").trim();
      // keep the checked original if the rewrite looks wrong
      const fig = body.match(/```\s*(?:figure|hinhve)[\s\S]*?```/i);
      if (!out || /^##(?!#)/m.test(out) || out.length < body.length * 0.3) return md;
      if (fig && !/```\s*(?:figure|hinhve)/i.test(out)) out = fig[0] + "\n\n" + out;
      return md.slice(0, rg.start) + "\n" + out + "\n\n" + md.slice(rg.end).replace(/^\s+/, "");
    } catch (e) {
      if (e && e.code === "cancelled") throw e;
      return md;
    }
  }
  // 2.2.1 (plan E2): the rewrite into the chosen layout starts as soon as the solution is written, while the engines and
  // the reviewers check it. Most solutions pass unchanged, so the rewrite is ready when the review ends (one call's wait
  // saved); if the review changes the text, the early rewrite is dropped and the checked text is rewritten as before.
  function examFormatEarly(R, md, signal) {
    if (!R.ctx.examStyle || NORMAL.earlyFormat === false) return null;
    const early = { md, p: examFormat(R, md, signal).then((out) => ({ out }), (err) => ({ err })) };
    R.earlyFormat = "started";
    return early;
  }
  async function examFormatFinal(R, early, md, signal) {
    if (early && early.md === md) {
      const r = await early.p;
      if (r.out) { R.earlyFormat = "used"; return r.out; }
      if (r.err && (r.err.code === "cancelled" || isPermanent(r.err.code))) throw r.err;
    }
    if (early) R.earlyFormat = "redone";
    return examFormat(R, md, signal);
  }

  function solvePrompt(ctx, hasImage, research) {
    return [
      "You are an outstanding, careful mathematics teacher. Correctness matters more than speed.",
      "",
      profileBlock(ctx, true),
      stuckBlock(ctx.stuck),
      "PROBLEM:",
      ctx.problemRaw || "(see the attached image)",
      hasImage ? "\nA photo of the problem is attached. Read the problem from it carefully." : "",
      "",
      research
        ? "WEB RESEARCH. Excerpts from pages found by a web search, numbered [1], [2], …. They can be incomplete or WRONG: use them as hints and to compare final answers, never as proof.\n" + research + "\n"
        : "",
      ctx.agText ? ctx.agText + "\n" : "",
      ctx.algText ? ctx.algText + "\n" : "",
      ctx.solverText ? ctx.solverText + "\n" : "",
      ctx.provenFacts ? ctx.provenFacts + "\n" : "",
      ctx.knownProof ? ctx.knownProof + "\n" : "",
      RULES,
      "",
      noLimits(ctx)
        ? "TASK: Solve the problem completely and rigorously, following the rigor rules. Use the most effective and suitable method for this problem, with no limit on level (see NO LIMITS). Re-check every step before writing the final answer."
        : "TASK: Solve the problem completely and rigorously, following the rigor rules. Build the solution from what the student knows (profile) and use their curriculum's methods, names and notation. If the problem truly needs a tool they have not learned, use it anyway and name it in bold; a learning path will build it from their background afterwards. Re-check every step before writing the final answer.",
      ctx.matsDigest ? "The student's own materials come first: follow MATERIALS FIRST above (cite them; mark anything beyond them)." : "",
      research ? "Compare your final answer with any answer in the web research. If they disagree, find out which is right." : "",
      "",
      "FORMAT: Markdown. Math in LaTeX with $...$ inline and $$...$$ for display. Never use \\( \\) or \\[ \\]. Sign charts as Markdown tables.",
      "## Problem",
      "Restate the problem precisely.",
      "## Answer",
      "The final answer in one or two lines.",
      "## Solution",
      ctx.examStyle
        ? "The exam-style write-up described below (" + (ctx.examGeo !== false ? "figure, then parts a), b), … " : "parts a), b), … ") + "line by line with reasons in brackets). The numeric check from rule 8 is not written here; do it yourself before answering."
        : "Numbered steps, each one or two short sentences. Whenever a step uses a theorem, identity, definition or technique, name it in **bold**. The last step states the final answer. The numeric check from rule 8 is not written here; do it yourself before answering.",
      ctx.alt ? "## Another solution\nA SECOND, genuinely different method (a different key idea — e.g. synthetic vs. transformation vs. trigonometric/algebraic, or substitution vs. SOS vs. a classical inequality — never a rewording of the first). Start with one line naming its idea in bold (" + (/Vietnamese/.test(ctx.lang) ? "'**Cách 2 (…):**'" : "'**Method 2 (…):**'") + "), then write it in the same style and with the same brevity as the Solution, only for the parts where such a method exists and is not much longer. If no worthwhile second method exists, omit this section." : "",
      ctx.stuck ? "## Your sticking point\nAddress exactly the difficulty the student described: name the missing idea or the trap, explain it in small steps, and point to the solution step that resolves it. If their worry rests on a misconception, say so kindly and show why." : "",
      "## Key ideas used",
      "A bulleted list naming every theorem, identity and technique the solution relies on.",
      "",
      ctx.examStyle ? "\n" + examStyleBlock(ctx) + "\n" : "",
      BREVITY,
      ...(ctx.keyStyle ? [keyRules(ctx)] : []),
      pureRules(ctx),
      NO_TOOL_TALK,
      NO_FILLER,
      "Write in " + ctx.lang + '. Begin directly with "## Problem".'
    ].join("\n");
  }

  function planPrompt(ctx) {
    const focused = !!ctx.stuck;
    const used = Array.isArray(ctx.usedTheorems) && ctx.usedTheorems.length ? ctx.usedTheorems : null;
    const covered = Array.isArray(ctx.coveredPrereqs) && ctx.coveredPrereqs.length ? ctx.coveredPrereqs : null;
    return [
      "You design learning paths that build every idea from what a student already knows.",
      "",
      profileBlock(ctx),
      stuckBlock(ctx.stuck),
      "PROBLEM AND ITS CHECKED SOLUTION:",
      ctx.solution,
      "",
      used ? "THEOREMS ACTUALLY USED BY THE VERIFIED SOLUTION (fixed list, already ordered prerequisites-first — use these exact theorems instead of guessing what the solution used):\n" + used.map((t, i) => (i + 1) + ". " + t.name + (t.isPrereq ? " (prerequisite)" : "")).join("\n") + "\n" : "",
      covered ? "PREREQUISITES ALREADY COVERED IN EARLIER PATHS (do not add them as separate theorems; the student already studied them): " + covered.join(", ") + "\n" : "",
      "TASK:",
      used
        ? "1. Use the FIXED LIST of theorems above in that exact order (you may keep their exact names in " + ctx.lang + "). Do not invent unrelated theorems."
        : focused
          ? "1. List the founding theorems involved in the student's difficulty: the 1–2 key theorems, identities or techniques they need to get past exactly that point."
          : "1. List the FOUNDING THEOREMS of the solution: the 2–4 key theorems, identities or techniques the solution stands on (what a student must know to have found it).",
      "2. For EACH founding theorem, plan a chain that builds it from the student's background: what they know → A → B → … → the theorem. Each step is one small new idea that follows from the step before. Use 1–4 steps: fewer when the theorem is close to what they know (1 refresher step if they already know it well), more when it is far. Never assume anything from the profile's gaps list without building it.",
      "3. Order the theorems so that a later chain may use an earlier theorem.",
      "",
      "OUTPUT only these tags, nothing before or after, no code fences:",
      "<start>1–2 plain sentences: what the student already knows and the plan.</start>",
      "<theorem>",
      "<name>short name, using the student's own terms</name>",
      "<statement>the precise statement with its conditions</statement>",
      "<used>one sentence: where the solution uses it</used>",
      "<chain>",
      "<s>step title: the one new idea, in a few words</s>",
      "(1–4 <s> lines; do not include the theorem itself, it is added at the end of the chain automatically)",
      "</chain>",
      "</theorem>",
      used ? "(write one <theorem> block for each of the " + used.length + " theorems listed above)" : (focused ? "(repeat for 1–2 theorems)" : "(repeat for 2–4 theorems)"),
      "<finish>3–5 plain sentences: how the theorems together give the solution, in the order the solution uses them.</finish>",
      "<mcq>",
      "<topic>name of the theorem being checked</topic>",
      "<theorem_ref>its number in the list above (1, 2, …)</theorem_ref>",
      "<q>a short question checking whether the student knows this theorem</q>",
      "<option_a>…</option_a>",
      "<option_b>…</option_b>",
      "<option_c>…</option_c>",
      "<option_d>…</option_d>",
      "<correct>A, B, C or D</correct>",
      "<why>1–2 sentences explaining the correct answer</why>",
      "</mcq>",
      "(1 or 2 <mcq> per theorem; exactly one correct option each; vary which letter is correct)",
      "",
      "Inside tags write Markdown with LaTeX ($...$, $$...$$). Write in " + ctx.lang + "."
    ].join("\n");
  }
  function planSummary(plan) {
    return plan.theorems.map((th, i) =>
      "Theorem " + (i + 1) + ": " + th.name + "\n  Statement: " + th.statement + "\n  Chain: " + th.chain.map((c, k) => letter(k) + ". " + c).join(" → ") + " → ★ the theorem"
    ).join("\n");
  }
  function trackPrompt(ctx, t) {
    const th = ctx.plan.theorems[t];
    return [
      "You are an outstanding teacher writing one part of a learning path.",
      "",
      profileBlock(ctx),
      stuckBlock(ctx.stuck),
      "PROBLEM AND ITS CHECKED SOLUTION (for context):",
      ctx.solution.slice(0, 12000),
      "",
      "THE WHOLE PLAN:",
      planSummary(ctx.plan),
      "",
      "YOUR PART: Theorem " + (t + 1) + ": " + th.name,
      "Statement: " + th.statement,
      "Used in the solution: " + th.used,
      "Planned chain: " + th.chain.map((c, k) => letter(k) + ". " + c).join(" → ") + " → ★ the theorem",
      t > 0 ? "Earlier theorems (1 to " + t + ") are already taught; you may use them and refer to them by number." : "",
      "",
      RULES,
      "",
      EXPLAIN,
      "",
      "TASK: Write every step of this chain in order, then the theorem itself as the LAST step.",
      "- Step A starts from something in the profile's knows list and says which. Every later step uses the step before it.",
      "- Each chain step has exactly 2 practice problems: a warm-up, then a slightly harder one. They need only this step's idea and earlier ones.",
      "- The last step (kind Theorem) gives the theorem with a proof that uses the steps above, referring to them by letter, then exactly 3 practice problems from easy to close to how the original problem uses it.",
      "- Practice solutions are complete, show every algebra step, end with the answer, and follow the rigor rules.",
      "",
      "OUTPUT only these tags, nothing before or after, no code fences:",
      "<step>",
      "<title>short title</title>",
      "<kind>Definition, Fact, Technique, Identity, Idea or Theorem</kind>",
      "<from>one sentence: what this step uses (\"From your background: …\" or \"From Step A: …\")</from>",
      "<idea>the key idea in one plain everyday sentence</idea>",
      "<statement>the precise statement or rule, with its conditions</statement>",
      "<explain>2–3 short paragraphs: a small numeric example first, then why it works</explain>",
      "<proof>only in the last (Theorem) step: the proof, built from the steps above</proof>",
      "<example>one fully worked example</example>",
      "<mistake>the most common mistake with this idea, and a number that shows why it fails</mistake>",
      "<practice><q>problem</q><hint>one-line hint</hint><sol>full solution ending with the answer</sol></practice>",
      "(2 practice blocks for a chain step, 3 for the theorem step)",
      "<role>one sentence: how this leads to the next step (for the theorem step: where the solution uses it)</role>",
      "</step>",
      "(one <step> per chain step, then one for the theorem)",
      "",
      "Inside tags write Markdown with LaTeX ($...$, $$...$$; never \\( \\) or \\[ \\]). Never write a closing tag such as </step> inside content. Write in " + ctx.lang + "."
    ].join("\n");
  }
  function morePrompt(ctx, step, t, s) {
    const existing = (step.practice || []).map((p, i) => (i + 1) + ". " + p.q).join("\n");
    return [
      "Write ONE more practice problem for a student.",
      "",
      profileBlock(ctx),
      "THE STEP THEY ARE PRACTISING (Theorem " + (t + 1) + ", " + (isTheoremNode(t, s) ? "the theorem" : "step " + letter(s)) + "):",
      "Title: " + step.title,
      "Idea: " + (step.idea || ""),
      "Statement: " + (step.statement || ""),
      "",
      "PROBLEMS THEY ALREADY HAVE (do not repeat them):",
      existing || "(none)",
      "",
      RULES,
      "",
      "Make it a little harder than the last one, but still solvable with this step and what comes before it. The solution shows every algebra step and ends with the answer.",
      "OUTPUT only: <practice><q>problem</q><hint>one-line hint</hint><sol>full solution</sol></practice>",
      "Markdown with LaTeX ($...$). Write in " + ctx.lang + "."
    ].join("\n");
  }
  function gradePrompt(p, answer, lang) {
    return [
      "You are checking a student's work on a practice problem. Be encouraging and precise.",
      "", "PRACTICE PROBLEM:", p.q,
      "", "REFERENCE SOLUTION (do not reveal it in full):", p.sol,
      "", "STUDENT'S ANSWER:", answer,
      "", RULES,
      "",
      "Reply in " + lang + ", in 2–5 short sentences of Markdown with LaTeX ($...$). Begin with exactly one of **Correct**, **Partly correct** or **Not yet**. Say what is right. If the student broke a rigor rule (for example cross-multiplied an inequality by an expression of unknown sign), the verdict is at best **Partly correct** even if the final answer matches; say which rule. If something is wrong, point to the first mistake and give a nudge without giving the full solution."
    ].join("\n");
  }

