
  // ---------- routine exam problems, solved and written by the engine: 0 Claude calls (step E4) ----------
  // readRoutine(text) reads the usual wording of school exam problems: equations, systems of two, simple inequalities,
  // Vi-ét expressions, "find m so that …" (also for a parabola and a line, and for a linear system with a parameter), sums of
  // square roots, with parts a), b), …. The rule that keeps it safe: the
  // WHOLE text must be one of the known sentences around its formulas. One word more (an extra condition, another
  // question) → null, and the problem goes to Claude as before. engine-src/routine.py then writes the lines of the
  // solution and checks every answer by a second route; if one part has no template or fails a check → Claude as before.
  const ROUTINE = { on: true, seconds: 15, waitMs: 20000 };
  if (window.__ROUTINE_TEST) Object.assign(ROUTINE, window.__ROUTINE_TEST);   // test pages only
  // Other wordings of the same sentences (short forms, English) → the wording readRoutine knows. A rule matches a WHOLE
  // sentence and may only drop words that don't change the question. English conditions count only when they say "real"
  // (or positive / negative / double root): otherwise complex roots could be meant, and the problem goes to Claude.
  const ROUTINE_EN = (() => {
    const M = "(⟦\\d+⟧)", RN = "(⟦\\d+⟧(?: (?:,|;|and) ⟦\\d+⟧)?)", EQ = "(?:the )?(?:quadratic )?(?:equation )?" + M, PAR = "(?: ,? \\(?(?:where|with) " + M + " is a (?:real )?parameter \\)?)?";
    const ROOTS = "(?:roots|solutions)", FIND = "(?:find|determine) (?:all )?(?:the )?(?:real )?(?:values? of )?(?:the )?(?:real )?(?:parameter )?" + M + " (?:such that|so that|for which) ", HOW = "for (?:what|which) (?:real )?values? of (?:the )?(?:parameter )?" + M + " does ";
    const REAL2 = "two (?:distinct real|real distinct|different real|real and distinct) " + ROOTS;
    const COND = [[REAL2, "có hai nghiệm phân biệt"], ["(?:a (?:real )?(?:double|repeated) root|two equal real roots)", "có nghiệm kép"], ["no real (?:roots?|solutions?)", "vô nghiệm"], ["(?:a real root|real roots|a real solution|real solutions|at least one real (?:root|solution))", "có nghiệm"],
      ["two (?:real )?roots (?:of|with) opposite signs?", "có hai nghiệm trái dấu"], ["two (?:distinct positive|positive distinct) (?:real )?" + ROOTS, "có hai nghiệm dương phân biệt"], ["two (?:distinct negative|negative distinct) (?:real )?" + ROOTS, "có hai nghiệm âm phân biệt"]];
    const SAT = " (?:satisfying|such that|that satisfy) ", dec = (p) => (p ? ", " + p + " là tham số" : ""), EVERY = " for (?:all|every|any) (?:real )?(?:values? of )?(?:the )?(?:parameter )?" + M;
    const L = [
      ["(?:let|given that|if|suppose(?: that)?) " + RN + " (?:be|are) the (?:two )?(?:distinct )?(?:real )?(?:distinct )?" + ROOTS + " of " + EQ + PAR, (a, e, p) => "gọi " + a + " là hai nghiệm của phương trình " + e + dec(p)],
      ["(?:given that |suppose that )?" + EQ + PAR + " has (?:two )?(?:distinct )?(?:real )?(?:distinct )?" + ROOTS + " " + RN, (e, p, a) => (p ? null : "cho phương trình " + e + " có hai nghiệm " + a)],
      ["(?:consider|given|let us consider) the (?:quadratic )?equation " + M + PAR, (e, p) => "cho phương trình " + e + dec(p)],
      ["(?:without solving (?:the|this) equation ,? )?(?:find|calculate|compute|evaluate|determine) (?:the )?(?:exact )?(?:value of )?(?:the )?(?:expression )?" + M, (e) => "tính " + e],
      ["(?:prove|show) that " + EQ + PAR + " (?:always )?has " + REAL2 + EVERY, (e, p, m) => (p && p !== m ? null : "chứng minh phương trình " + e + " luôn có hai nghiệm phân biệt với mọi " + m)],
      ["(?:prove|show) that (?:the|this) equation (?:always )?has " + REAL2 + EVERY, (m) => "chứng minh phương trình luôn có hai nghiệm phân biệt với mọi " + m],
      ["solve (?:the|this) equation (?:when|for|if) " + M, (v) => "giải phương trình khi " + v],
      [FIND + "(?:the|this) equation has two (distinct )?real (distinct )?" + ROOTS + " " + RN + SAT + M, (m, d, d2, a, r) => "tìm " + m + " để phương trình có hai nghiệm " + (d || d2 ? "phân biệt " : "") + a + " thỏa mãn " + r],
      [FIND + EQ + " has two (distinct )?real (distinct )?" + ROOTS + " " + RN + SAT + M, (m, e, d, d2, a, r) => "tìm " + m + " để phương trình " + e + " có hai nghiệm " + (d || d2 ? "phân biệt " : "") + a + " thỏa mãn " + r]
    ];
    for (const [en, vi] of COND) L.push(
      [FIND + "(?:the|this) equation has " + en, (m) => "tìm " + m + " để phương trình " + vi], [FIND + EQ + " has " + en, (m, e) => "tìm " + m + " để phương trình " + e + " " + vi],
      [HOW + "(?:the|this) equation have " + en + " \\??", (m) => "tìm " + m + " để phương trình " + vi], [HOW + EQ + " have " + en + " \\??", (m, e) => "tìm " + m + " để phương trình " + e + " " + vi]);
    return L.map(([s, f]) => [new RegExp("^" + s.replace(/ /g, "\\s*") + "$"), f]);
  })();
  function routineWords(s, tex) {
    const isR = (k) => /^\\(?:mathbb|Bbb)\s*\{?\s*R\s*\}?$/.test(tex[+k] || ""), one = (k) => /^[a-z]$/.test(tex[+k] || "");
    let t = s.replace(/(^|\s)pt(?=[\s:])/g, "$1phương trình").replace(/phương trình (?:trùng phương|bậc hai(?: một ẩn)?)(?=\s)/g, "phương trình");
    // "over the real numbers" says nothing new when solving; any other set (integers, complex numbers) stays and is refused
    t = t.replace(/^(.*phương trình(?: sau(?: đây)?)?\s*:?\s*⟦\d+⟧) (?:trên|trong) (?:tập (?:hợp )?)?(?:số thực|⟦(\d+)⟧)$/, (all, a, k) => (k === undefined || isR(k) ? a : all));
    t = t.replace(/^(solve|find) (.*?)\s*:?\s*(⟦(\d+)⟧)(?: over the (?:real numbers|reals))?$/, (all, verb, mid, f, k) => {
      const v = mid.match(/^for (?:real )?(?:⟦(\d+)⟧|([a-z]))$/), name = v && (v[2] || (one(v[1]) ? tex[+v[1]] : ""));
      if (!/=/.test(tex[+k])) return all;
      if (verb === "find") return /^(?:all )?(?:the )?real (?:solutions|roots) (?:of|to)(?: the)?(?: equation)?$/.test(mid) ? "solve the equation " + f : all;
      return (name && tex[+k].replace(/\\[a-zA-Z]+/g, "").includes(name)) || /^(?:the )?(?:quadratic|biquadratic) equation$/.test(mid) ? "solve the equation " + f : all;
    }).replace(/^solve\s*:?\s*(⟦(\d+)⟧)$/, (all, f, k) => (/=/.test(tex[+k]) && !/\\begin/.test(tex[+k]) ? "solve the equation " + f : all));
    t = t.replace(/^solve\s*(⟦(\d+)⟧)\s*for\s*⟦(\d+)⟧$/, (all, f, k, v) => (/=/.test(tex[+k]) && one(v) && tex[+k].replace(/\\[a-zA-Z]+/g, "").includes(tex[+v]) ? "solve the equation " + f : all));
    t = t.replace(/^(?:hãy )?(?:xác định|(?:xác định|tìm) giá trị của(?: tham số)?) (?=⟦\d+⟧ (?:để|sao cho) )/, "tìm ");
    for (const [rx, f] of ROUTINE_EN) { const r = t.match(rx), v = r && f(...r.slice(1)); if (v) return v; }
    return t;
  }
  function routineOn() { return ROUTINE.on && (!el.useRoutine || el.useRoutine.checked); }   // Settings: "Solve routine problems without Claude"
  function readRoutine(text) {
    const src = String(text || "").normalize("NFC").trim();
    if (!src || src.length > 1500) return null;
    // formulas → ⟦k⟧
    const tex = [];
    const marked = src.replace(/\$\$([\s\S]+?)\$\$|\$([^$]+?)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g, (m, a, b, c, d) => { tex.push((a || b || c || d).trim().replace(/(\\right\s*\.)?[.,;:]?\s*$/, "$1").trim()); return " ⟦" + (tex.length - 1) + "⟧ "; });
    if (/[$\\]/.test(marked) || !tex.length) return null;
    if (tex.some((t) => /\/\s*\d+\s*[a-zA-Z(\\]/.test(t))) return null;      // 1/2x: (1/2)x or 1/(2x)?
    const clean = (s) => s.toLowerCase().replace(/\s+/g, " ").replace(/\s+([.,;:)])/g, "$1").replace(/\(\s+/g, "(").trim().replace(/[.;:,]+$/, "").trim();
    let body = marked.trim().replace(/^\s*(?:\**)(?:câu|bài|problem|question|exercise)\s*\d+[a-z]?\s*(?:\(\s*\d+(?:[.,]\d+)?\s*(?:điểm|đ|points?|marks?)\s*\))?\s*[.:)]?\s*(?:\**)\s*/i, "");
    // parts: a) b) c) or 1) 2) 3), in order from the first
    const labels = [];
    const re = /(^|[\s.;:])([a-e]|[1-5])\s*[).]\s+(?=\S)/g;
    let m, next = null;
    while ((m = re.exec(body))) {
      const l = m[2];
      if (!labels.length ? l === "a" || l === "1" : l === next) { labels.push({ l, at: m.index + m[1].length, to: re.lastIndex }); next = String.fromCharCode(l.charCodeAt(0) + 1); }
    }
    let stem = body, parts = [];
    if (labels.length >= 2) {
      stem = body.slice(0, labels[0].at);
      parts = labels.map((p, i) => ({ l: p.l, s: clean(body.slice(p.to, i + 1 < labels.length ? labels[i + 1].at : body.length)) }));
    }
    stem = clean(stem);
    const M = "⟦(\\d+)⟧", at = (k) => tex[+k];
    const rx = (s) => new RegExp("^" + s.replace(/ /g, "\\s*").replace(/M/g, M).replace(/_/g, "\\s+") + "$");
    // ---- formulas
    const roots = (t) => t.replace(/x_(?:1|\{1\})/g, " p ").replace(/x_(?:2|\{2\})/g, " q ");
    const rel = (t) => { const r = scoutRelation(t); return r; };
    const isM = (t) => (/^[a-z]$/.test(t) && !/[xyei]/.test(t) ? t : null);
    const equationIn = (t, param) => {                       // one equation in x (and the parameter)
      const t0 = t.replace(/\\(?:tag)\{\d+\}|\s*\(\d\)\s*$/g, "").trim(), r = rel(t0);
      if (!r || r.rel !== "=") return null;
      const v = r.vars.filter((c) => c !== param);
      if (v.length !== 1 || /[eipqm]/.test(v[0]) || (param && !r.vars.includes(param))) return null;
      return { var: v[0], eq: r.text, tex: t0 };
    };
    const exprOf = (t) => {                                  // "A = x_1^2 + x_2^2" → {name, expr}
      const n = t.match(/^([A-Z])\s*=\s*([\s\S]+)$/), b = roots(n ? n[2] : t);
      if (/[=<>_]|\\(?:le|ge|ne)/.test(b) || /[pq]/.test((n ? n[2] : t).replace(/\\[a-zA-Z]+/g, ""))) return null;
      const bars = (b.match(/\|/g) || []).length;
      if (bars % 2) return null;
      const e = scoutTex(bars ? b.replace(/\\left\||\\right\|/g, "|").replace(/\|([^|]+)\|/g, "\\abs{$1}") : b);
      return e == null ? null : { name: n ? n[1] : "", expr: e, tex: n ? n[2].trim() : t };
    };
    const lettersOf = (e) => [...new Set(e.replace(/\b(sqrt|root|Abs|sin|cos|tan|cot|log|exp|pi)\b/g, "").match(/[a-zA-Z]/g) || [])];
    const solveJob = (t, what) => {                          // a formula to solve: equation, inequality or system
      const sc = /\\begin\{/.test(t) ? engineScout("Giải hệ phương trình $" + t + "$") : null;
      if (sc) return sc.kind === "system" && sc.task.vars.length === 2 && sc.task.equations.length === 2 && (!what || /hệ|system/.test(what)) ? { type: "system", vars: sc.task.vars, eqs: sc.task.equations, tex: t } : null;
      if (/\\begin/.test(t) || (/^hệ|^system/.test(what) && !/và|and/.test(what))) return null;
      const r = rel(t);
      if (!r || r.vars.length !== 1 || /[eipqm]/.test(r.vars[0])) return null;
      if (r.rel === "=") return /^bất|inequal/.test(what) ? null : { type: "equation", var: r.vars[0], eq: r.text, tex: t };
      return !what || /bất|inequal/.test(what) ? { type: "inequality", var: r.vars[0], eq: r.text, tex: t } : null;
    };
    const rootNames = (s) => {                               // "⟦1⟧", "⟦1⟧, ⟦2⟧", "⟦1⟧ và ⟦2⟧" name x1 and x2
      const t = [...String(s).matchAll(/⟦(\d+)⟧/g)].map((k) => at(k[1])).join(",").replace(/[\s{}]/g, "").replace(/;/g, ",");
      return t === "x_1,x_2";
    };
    const M0 = ":? M";
    const numberOf = (t) => { const v = t == null ? null : scoutTex(t); return v != null && !lettersOf(v).length ? v : null; };
    const flat = (t) => String(t).replace(/\\(?:left|right)(?![a-zA-Z])|\\[,;:! ]|[\s{}]/g, "");
    const relation = (t, e, mm, cond) => {                   // a condition on x1, x2 (an equation, ≤, ≥, <, >, or x1 < k < x2)
      const mid = String(t).match(/^\s*x_(?:1|\{1\})\s*<\s*([^<>=]+?)\s*<\s*x_(?:2|\{2\})\s*$/);
      const base = { type: "param", var: e.var, param: mm, eq: e.eq };
      if (mid) { const k = numberOf(mid[1]); return k ? Object.assign(base, { cond: "between", at: k }) : null; }
      if (/[pq]/.test(mm) || /[pq]/.test(t.replace(/\\[a-zA-Z]+/g, ""))) return null;      // p and q stand for the roots below
      const w = rel(roots(t)); if (!w || !w.vars.some((c) => c === "p" || c === "q") || w.vars.some((c) => c !== "p" && c !== "q" && c !== mm)) return null;
      return Object.assign(base, { cond, rel: w.text });
    };
    const systemIn = (t, letter) => {                        // a system in x, y and one parameter
      const k = String(t).match(/^(?:\\left\s*\\\{\s*)?\\begin\{(cases|array|aligned|matrix)\}(?:\{[lcr| ]*\})?([\s\S]*?)\\end\{\1\}(?:\s*\\right\s*\.)?$/); if (!k) return null;
      const rows = k[2].split(/\\\\/).map((r) => r.replace(/&/g, " ").trim().replace(/[,;.]$/, "")).filter(Boolean); if (rows.length !== 2) return null;
      const r = rows.map(rel); if (r.some((w) => !w || w.rel !== "=")) return null;
      const v = [...new Set(r.flatMap((w) => w.vars))], par = v.filter((c) => c !== "x" && c !== "y");
      return v.includes("x") && v.includes("y") && par.length === 1 && isM(par[0]) && (!letter || letter === par[0]) ? { sys: true, vars: ["x", "y"], param: par[0], eqs: r.map((w) => w.text) } : null;
    };
    // ---- sentences
    const RN = "(M(?: (?:,|;|và|and) M)?)", KIND = "(phương trình|bất phương trình|hệ phương trình|phương trình và hệ phương trình|hệ phương trình và phương trình|equations?|inequalit(?:y|ies)|systems?(?: of equations)?)";
    const NOCALC = "(?:không (?:sử dụng|dùng) máy tính(?: cầm tay| bỏ túi)? ,? )?";
    const SOLVE = "(?:" + NOCALC + "(?:bằng cách biến đổi ,? )?(?:hãy )?(?:giải|tìm(?: các| tất cả các)? nghiệm của) (?:các )?|solve (?:the )?(?:following )?)" + KIND + "(?: sau(?: đây)?)?";
    const DECL = "(?:,? \\(?(?: với)?(?: M là ẩn(?: số)? ,?)? M là tham số \\)?)?", TWO = "(?:hai|2)", NUM = "(?: \\(1\\))?";
    const find = (s, k) => { const r = s.match(rx(k)); return r; };
    const job = (s0, ctx) => {                               // one question; ctx = the equation given in the stem
      let r;
      const s = routineWords(s0, tex);
      if ((r = find(s, SOLVE + " :? M"))) return solveJob(at(r[2]), r[1]);
      if ((r = find(s, "tìm M ,? biết :? M"))) { const j = solveJob(at(r[2]), "phương trình"); return j && j.type === "equation" && j.var === at(r[1]) ? j : null; }
      if ((r = find(s, "" + NOCALC + "(?:hãy )?(?:tính|rút gọn|thực hiện phép tính|evaluate|compute|simplify)(?: giá trị)?(?: của)?(?: (?:các )?biểu thức)?(?: sau)? :? M")) && !ctx) {
        const e = exprOf(at(r[1])); return e && !lettersOf(e.expr).length ? { type: "evaluate", expr: e.expr, tex: e.tex, name: e.name } : null;
      }
      // the value of an expression in the roots
      if (ctx && !ctx.param && ctx.named && (r = find(s, "(?:không giải phương trình" + NUM + " ,? )?(?:hãy )?tính(?: giá trị)?(?: của)?(?: (?:các )?biểu thức)?(?: sau)? :? M"))) {
        const e = exprOf(at(r[1])); if (!e) return null;
        const L = lettersOf(e.expr); return L.length && L.every((c) => c === "p" || c === "q") ? { type: "vieta", var: ctx.var, eq: ctx.eq, target: e.expr, name: e.name } : null;
      }
      // "show that it always has two distinct roots"
      if (ctx && (r = find(s, "(?:chứng minh|chứng tỏ)(?: rằng)? :? phương trình(?: đã cho)?" + NUM + "( luôn(?: luôn)?)? có " + TWO + " nghiệm phân biệt(?: " + RN + ")?( (?:với|khi) mọi(?: giá trị(?: của)?)?(?: tham số)?(?: M)?)?"))) {
        const mm = r[6]; if (mm !== undefined && (!ctx.param || at(mm) !== ctx.param)) return null;
        if (r[2] && !rootNames(r[2])) return null;
        return ctx.param ? { type: "always_two", var: ctx.var, param: ctx.param, eq: ctx.eq } : r[1] || r[5] ? null : { type: "two_distinct", var: ctx.var, eq: ctx.eq };
      }
      if (!ctx && (r = find(s, "(?:chứng minh|chứng tỏ)(?: rằng)? :? phương trình M luôn(?: luôn)? có " + TWO + " nghiệm phân biệt (?:với|khi) mọi(?: giá trị(?: của)?)?(?: tham số)? M"))) {
        const p = isM(at(r[2])), e = p && equationIn(at(r[1]), p); return e ? { type: "always_two", var: e.var, param: p, eq: e.eq } : null;
      }
      if (ctx && ctx.param && (r = find(s, "(?:chứng minh|chứng tỏ)(?: rằng)? :? phương trình(?: đã cho)?" + NUM + " luôn(?: luôn)? có nghiệm(?: (?:với|khi) mọi(?: giá trị(?: của)?)?(?: tham số)?(?: M)?)?"))) return r[1] === undefined || at(r[1]) === ctx.param ? { type: "always_real", var: ctx.var, param: ctx.param, eq: ctx.eq } : null;
      // the equation at one value of m
      if (ctx && ctx.param && (r = find(s, "giải phương trình(?: đã cho)?" + NUM + " (?:khi|với) M"))) {
        const v = at(r[1]).match(/^([a-z])\s*=\s*([\s\S]+)$/), e = v && v[1] === ctx.param ? scoutTex(v[2]) : null;
        return e && !lettersOf(e).length ? { type: "at_m", var: ctx.var, param: ctx.param, eq: ctx.eq, value: e } : null;
      }
      // find m
      const HEAD = "tìm(?: tất cả)?(?: các)?(?: giá trị)?(?: thực)?(?: của)?(?: tham số)? M (?:để|sao cho) ";
      const COND = { "có H nghiệm phân biệt": "distinct", "có nghiệm kép": "double", "vô nghiệm": "none", "có nghiệm": "real", "có H nghiệm trái dấu": "opposite", "có H nghiệm phân biệt cùng dấu": "same2", "có H nghiệm dương phân biệt": "pos2", "có H nghiệm phân biệt (?:cùng|đều) dương": "pos2", "có H nghiệm âm phân biệt": "neg2", "có H nghiệm phân biệt (?:cùng|đều) âm": "neg2" };
      const eqOf = (k, mm) => (k === undefined ? (ctx && ctx.param === mm ? ctx : null) : equationIn(at(k), mm));
      const PT = "phương trình(?: đã cho)?" + NUM + "(?: M)?" + NUM;
      for (const c in COND) if ((r = find(s, HEAD + PT + " " + c.replace("H", TWO)))) {
        const mm = isM(at(r[1])), e = mm && eqOf(r[2], mm);
        return e ? { type: "param", cond: COND[c], var: e.var, param: mm, eq: e.eq } : null;
      }
      const ASK = "với(?: những)?(?: giá trị)? nào của(?: tham số)? M thì ";       // "for which m does the equation …?"
      for (const c in COND) if ((r = find(s, ASK + PT + " " + c.replace("H", TWO) + " \\??"))) {
        const mm = isM(at(r[1])), e = mm && eqOf(r[2], mm);
        return e ? { type: "param", cond: COND[c], var: e.var, param: mm, eq: e.eq } : null;
      }
      const SAT = "(?:(?:thỏa|thoả)(?: mãn)?(?: (?:điều kiện|hệ thức|đẳng thức))?|sao cho) :? M";
      let mm = null, e = null, dist = false, relT = null;
      if ((r = find(s, HEAD + PT + " có " + TWO + " nghiệm( phân biệt)?(?: là)? " + RN + " " + SAT))) { mm = isM(at(r[1])); e = mm && eqOf(r[2], mm); dist = !!r[3]; relT = rootNames(r[4]) ? at(r[7]) : null; }
      else if ((r = find(s, HEAD + TWO + " nghiệm " + RN + " của phương trình(?: đã cho)?" + NUM + " " + SAT))) { mm = isM(at(r[1])); e = mm && eqOf(undefined, mm); relT = rootNames(r[2]) ? at(r[5]) : null; }
      if (e && relT) {
        return relation(relT, e, mm, dist ? "rel_distinct" : "rel");
      }
      return more(s, ctx, { find, HEAD, ASK, PT, RN, SAT, eqOf });
    };
    // The further questions: roots compared with a number, one root known, the smallest value of an expression, a parabola
    // and a line, a system with a parameter.
    const more = (s, ctx, { find, HEAD, ASK, PT, RN, SAT, eqOf }) => {
      let r;
      const OF = "(?:(?: của)? phương trình(?: đã cho| trên)?(?: \\(1\\))?)?", param = (e, mm, cond, k) => ({ type: "param", cond, var: e.var, param: mm, eq: e.eq, at: k });
      if (ctx && ctx.sys) {
        const HPT = "hệ(?: phương trình)?(?: đã cho| trên)?", xy = (k) => /^\(?x[;,]y\)?$/.test(flat(at(k)));
        if ((r = find(s, "giải (?:hệ|hệ phương trình)(?: đã cho| trên)? (?:khi|với) M"))) { const v = at(r[1]).match(/^([a-z])\s*=\s*([\s\S]+)$/), e = v && v[1] === ctx.param ? numberOf(v[2]) : null; return e ? { type: "sys_at_m", vars: ctx.vars, param: ctx.param, eqs: ctx.eqs, value: e } : null; }
        const job = (k, cond, rels) => (at(k) === ctx.param ? { type: "sys_param", cond, vars: ctx.vars, param: ctx.param, eqs: ctx.eqs, rels } : null);
        if ((r = find(s, HEAD + HPT + " có nghiệm duy nhất"))) return job(r[1], "unique", []);
        if ((r = find(s, HEAD + HPT + " vô nghiệm"))) return job(r[1], "none", []);
        if ((r = find(s, HEAD + HPT + " có nghiệm( duy nhất)? M (?:(?:thỏa|thoả)(?: mãn)?(?: (?:điều kiện|hệ thức|đẳng thức))?|sao cho) :? M(?: (?:và|,) M)?"))) {
          if (!xy(r[3])) return null;
          const w = [r[4], r[5]].filter((k) => k !== undefined).map((k) => rel(at(k))); if (w.some((q) => !q || !q.vars.some((c) => c === "x" || c === "y") || q.vars.some((c) => c !== "x" && c !== "y" && c !== ctx.param))) return null;
          const j = job(r[1], "rel", w.map((q) => q.text)); return j && Object.assign(j, { unique: !!r[2] });
        }
        return null;
      }
      const g = ctx && ctx.graph;
      if (g) {
        const LINE = "(?:đường thẳng )?M", CURVE = "(?:parabol |đồ thị (?:hàm số )?)?M", two = (a, b) => { const k = [flat(at(a)).replace(/[()]/g, ""), flat(at(b)).replace(/[()]/g, "")].sort().join(); return k === "P,d"; };
        const base = { var: "x", param: ctx.param, eq: ctx.eq, graph: g }, cut = LINE + " cắt " + CURVE + " tại " + TWO + " điểm(?: phân biệt)?";
        if ((r = find(s, "tìm (?:tọa|toạ) độ(?: các)?(?: giao)? điểm(?: chung)? của " + LINE + " và " + CURVE + "(?: (?:khi|với) M)?"))) {
          if (!two(r[1], r[2])) return null;
          if (r[3] === undefined) return ctx.param ? null : Object.assign({ type: "meet" }, base);
          const v = at(r[3]).match(/^([a-z])\s*=\s*([\s\S]+)$/), e = v && v[1] === ctx.param ? numberOf(v[2]) : null; return e ? Object.assign({ type: "meet", value: e }, base) : null;
        }
        if (!ctx.param) return null;
        const EVERY = "(?:với|khi) mọi(?: giá trị(?: của)?)?(?: tham số)? M";
        if ((r = find(s, "(?:chứng minh|chứng tỏ)(?: rằng)? :? (?:" + EVERY + " ,? (?:thì )?)?" + LINE + "( luôn(?: luôn)?)? cắt " + CURVE + " tại " + TWO + " điểm phân biệt(?: " + EVERY + ")?"))) {
          const e = [r[1], r[5]].filter((k) => k !== undefined); return two(r[2], r[4]) && e.length === 1 && at(e[0]) === ctx.param ? Object.assign({ type: "always_two" }, base) : null;
        }
        const C = [[cut.replace("(?: phân biệt)?", " phân biệt"), "distinct"], [LINE + " (?:tiếp xúc|tiếp xúc với) " + CURVE, "double"], [LINE + " không cắt " + CURVE, "none"], [LINE + " và " + CURVE + " không có điểm chung", "none"], [LINE + " và " + CURVE + " có điểm chung", "real"],
          [LINE + " và " + CURVE + " có " + TWO + " điểm chung(?: phân biệt)?", "distinct"], [LINE + " (?:cắt|và) " + CURVE + " (?:tại|có) " + TWO + " điểm phân biệt (?:cùng |đều )?nằm (?:ở )?bên phải(?: của)? trục tung", "pos2"], [LINE + " cắt " + CURVE + " tại " + TWO + " điểm phân biệt (?:cùng |đều )?nằm (?:ở )?bên trái(?: của)? trục tung", "neg2"],
          [LINE + " cắt " + CURVE + " tại " + TWO + " điểm(?: phân biệt)? (?:nằm )?(?:ở |về )?hai phía(?: của)?(?: đối với| so với)? trục tung", "opposite"]];
        for (const [q, cond] of C) for (const h of [HEAD, ASK]) if ((r = find(s, h + q + " \\??"))) return at(r[1]) === ctx.param && two(r[2], r[3]) ? Object.assign({ type: "param", cond }, base) : null;
        const on = (t, cond) => { const j = relation(t, { var: "x", eq: ctx.eq }, ctx.param, cond); return j && Object.assign(j, { graph: g }); };
        if ((r = find(s, HEAD + cut + " có hoành độ(?: lần lượt)?(?: là)? " + RN + " " + SAT))) return at(r[1]) === ctx.param && two(r[2], r[3]) && rootNames(r[4]) ? on(at(r[7]), "rel_distinct") : null;
        const X = "gọi " + RN + " là hoành độ(?: của)?(?: các| hai)? giao điểm(?: của " + LINE + " và " + CURVE + ")? [.,] ";
        if ((r = find(s, X + HEAD.replace("để|sao cho", "để|sao cho|để có") + ":? M"))) return rootNames(r[1]) && (r[4] === undefined || two(r[4], r[5])) && at(r[6]) === ctx.param ? on(at(r[7]), "rel_both") : null;
        return null;
      }
      const K = "(?:M|(-?\\d+))", num = (a, b) => (a !== undefined ? numberOf(at(a)) : b);
      for (const h of [HEAD, ASK]) for (const [w, cond] of [["lớn", "gt2"], ["nhỏ|bé", "lt2"]]) if ((r = find(s, h + PT + " có " + TWO + " nghiệm phân biệt (?:cùng |đều )?(?:" + w + ") hơn " + K + " \\??"))) {
        const mm = isM(at(r[1])), e = mm && eqOf(r[2], mm), k = num(r[3], r[4]); return e && k ? param(e, mm, cond, k) : null;
      }
      // one root is known
      const ONE = " có(?: một| 1)? nghiệm(?: (?:bằng|là))? " + K, REST = "( ?[.,;]?(?: và)?(?: khi đó ,?)?(?: hãy)? (?:tìm|tính) nghiệm (?:còn lại|kia)" + OF + ")?";
      const known = (a, b, ctx) => { if (a === undefined) return b; const t = at(a).match(/^([a-z])\s*=\s*([\s\S]+)$/); return t ? (t[1] === "x" ? numberOf(t[2]) : null) : numberOf(at(a)); };
      if ((r = find(s, HEAD + PT + ONE + REST))) { const mm = isM(at(r[1])), e = mm && eqOf(r[2], mm), k = known(r[3], r[4]); return e && k ? param(e, mm, r[5] ? "root_other" : "root", k) : null; }
      if (!ctx && (r = find(s, "(?:cho|biết)(?: rằng)? phương trình M" + ONE + " [.,] (?:hãy )?tìm(?: giá trị(?: của)?)? M và(?: tìm)? nghiệm (?:còn lại|kia)" + OF))) { const mm = isM(at(r[4])), e = mm && equationIn(at(r[1]), mm), k = known(r[2], r[3]); return e && k ? param(e, mm, "root_other", k) : null; }
      // the two roots are the legs of a right triangle
      if ((r = find(s, HEAD + PT + " có " + TWO + " nghiệm(?: phân biệt)?(?: " + RN + ")? là(?: số đo)?(?: độ dài)?(?: của)? " + TWO + " cạnh góc vuông của(?: một)? tam giác vuông có(?: độ dài)? cạnh huyền(?: bằng| là)? " + K))) {
        const mm = isM(at(r[1])), e = mm && eqOf(r[2], mm), k = num(r[6], r[7]); if (r[3] !== undefined && !rootNames(r[3])) return null;
        return e && k && !/phân biệt/.test(s) ? param(e, mm, "legs", k) : e && k ? param(e, mm, "legs2", k) : null;
      }
      // "x1, x2 are the two roots. Find m so that …"
      const NAMED = "gọi " + RN + " là " + TWO + " nghiệm( phân biệt)?" + OF + " [.,] ";
      if (ctx && ctx.positive) return null;                    // "has two positive roots x1, x2": a condition more on m
      if (ctx && ctx.param && (r = find(s, "(?:" + NAMED + ")?" + HEAD + M0))) {
        const named = r[1] !== undefined ? rootNames(r[1]) : ctx.named; if (!named || at(r[5]) !== ctx.param) return null;
        return relation(at(r[6]), ctx, ctx.param, r[4] ? "rel_distinct" : "rel_both");
      }
      // the smallest or largest value of an expression in the roots
      const BEST = " đạt(?: giá trị)? (nhỏ nhất|lớn nhất|gtnn|gtln)", WITH = "(?: ,? (?:với|trong đó|biết) " + RN + " là " + TWO + " nghiệm( phân biệt)?" + OF + ")?", want = (t) => (/nhỏ|nn/.test(t) ? "min" : "max");
      const best = (k, w, e, mm, ask, distinct, unsure) => { const t = /[pq]/.test(mm) ? null : exprOf(at(k)); if (!t) return null; const L = lettersOf(t.expr); return L.length && L.every((c) => c === "p" || c === "q") ? { type: "optimum", var: e.var, param: mm, eq: e.eq, target: t.expr, name: t.name, want: want(w), ask, distinct, unsure } : null; };
      if ((r = find(s, HEAD + PT + " có " + TWO + " nghiệm( phân biệt)?(?: là)? " + RN + " (?:(?:thỏa|thoả)(?: mãn)?|sao cho|để)(?: giá trị(?: của)?)?(?: biểu thức)? M" + BEST))) { const mm = isM(at(r[1])), e = mm && eqOf(r[2], mm); return e && rootNames(r[4]) ? best(r[7], r[8], e, mm, "m", !!r[3]) : null; }
      if (ctx && ctx.param && (r = find(s, "(?:" + NAMED + ")?" + HEAD + "(?: ?giá trị(?: của)? )?(?:biểu thức )?M" + BEST + WITH))) { if (at(r[5]) !== ctx.param || ![r[1], r[8]].some((k) => k !== undefined && rootNames(k)) && !ctx.named) return null; return best(r[6], r[7], ctx, ctx.param, "m", !!(r[4] || r[11]), true); }
      if (ctx && ctx.param && (r = find(s, "(?:" + NAMED + ")?tìm(?: giá trị)? (nhỏ nhất|lớn nhất|gtnn|gtln) của(?: biểu thức)? M" + WITH))) { if (![r[1], r[7]].some((k) => k !== undefined && rootNames(k)) && !ctx.named) return null; return best(r[6], r[5], ctx, ctx.param, "value", !!(r[4] || r[10]), true); }
      return null;
    };
    const given = (s0) => { const s = routineWords(s0, tex);                                  // "Cho phương trình …": the equation, and whether x1, x2 are its roots
      const ROOTS = "(?: ,? có " + TWO + " nghiệm(?: phân biệt| dương phân biệt)?(?: là)? " + RN + ")?";
      let r = find(s, "(?:(?:cho|xét|biết) )?phương trình(?: bậc hai)? :? M" + NUM + DECL + ROOTS);
      let eq, par, names;
      // a linear system with a parameter; a parabola y = ax^2 and a line
      let g = find(s, "(?:cho|xét) hệ phương trình :? M" + DECL);
      if (g) { const k = systemIn(at(g[1]), g[3] === undefined ? null : at(g[3])); return k && (g[2] === undefined) ? k : null; }
      const PLANE = "(?:trong|trên) mặt phẳng(?: với)?(?: hệ)?(?: trục)?(?: (?:tọa|toạ) độ)?(?: (?:M|oxy))? ,? ";
      if ((g = find(s, "(?:" + PLANE + ")?cho(?: hàm số)?(?: parabol)? M (?:và|,)(?: đường thẳng)? M" + DECL))) {
        if (g[1] !== undefined && !/^O_?xy$/.test(flat(at(g[1])))) return null;
        const P = at(g[2]).match(/^(?:\\left)?\(\s*P\s*(?:\\right)?\)\s*:?\s*y\s*=\s*([\s\S]+)$/), d = at(g[3]).match(/^(?:\\left)?\(?\s*d\s*(?:\\right)?\)?\s*:?\s*y\s*=\s*([\s\S]+)$/); if (!P || !d || g[4] !== undefined) return null;
        const a = scoutTex(P[1]), b = scoutTex(d[1]); if (a == null || b == null || lettersOf(a).join() !== "x") return null;
        const v = lettersOf(b), pr = v.filter((c) => c !== "x"); if (!v.includes("x") || pr.length > 1 || (pr.length && !isM(pr[0])) || (g[5] !== undefined && at(g[5]) !== pr[0])) return null;
        return { graph: { P: a, d: b }, param: pr[0] || null, var: "x", eq: a + " = " + b, named: false };
      }
      let un;
      if (r) { eq = r[1]; un = r[2]; par = r[3]; names = r[4]; }
      else if ((r = find(s, "(?:gọi|biết|cho) " + RN + " là " + TWO + " nghiệm(?: phân biệt)? của phương trình(?: bậc hai)? :? M" + NUM + DECL))) { names = r[1]; eq = r[4]; un = r[5]; par = r[6]; }
      else if ((r = find(s, "biết phương trình :? M" + NUM + " có " + TWO + " nghiệm(?: phân biệt)?(?: là)? " + RN))) { eq = r[1]; names = r[2]; }
      else return null;
      if ((names && !rootNames(names)) || (un !== undefined && at(un) !== "x")) return null;
      const t = at(eq); let param = par !== undefined ? isM(at(par)) : null;
      if (par !== undefined && !param) return null;
      if (!param) { const w = rel(t.replace(/\s*\(\d\)\s*$/, "")); if (w && w.vars.length === 2 && w.vars.includes("m")) param = "m"; }
      const e = equationIn(t, param); if (!e || e.var !== "x") return null;
      return Object.assign(e, { param, named: !!names, positive: / dương phân biệt/.test(s) });
    };
    const done = (list) => (list.length && list.every(Boolean) ? { parts: list } : null);
    if (parts.length) {
      const kind = stem.match(rx(SOLVE)), ctx = kind ? null : given(stem);
      if (!kind && !ctx) return null;
      return done(parts.map((p) => {
        const one = p.s.match(rx("M"));
        const j = kind ? (one ? solveJob(at(one[1]), /và/.test(kind[1]) || /^phương trình$/.test(kind[1]) && !/\\begin/.test(at(one[1])) ? "" : kind[1]) : job(p.s, null)) : job(p.s, ctx);
        return j && (!kind || !/^phương trình$/.test(kind[1]) || j.type === "equation") ? Object.assign({ part: p.l }, j) : null;
      }));
    }
    // "… . Gọi x1, x2 là hai nghiệm của phương trình . …" between the equation and the question only names the roots
    const called = stem.match(new RegExp("[.,;]\\s+(gọi " + RN.replace(/M/g, M).replace(/ /g, "\\s*") + "\\s+là\\s+(?:hai|2)\\s+nghiệm\\s+của\\s+phương\\s+trình(?:\\s+(?:trên|đã\\s+cho))?)(?=[.,])"));
    let rootsNamed = false;
    if (called && rootNames(called[2])) { rootsNamed = true; stem = clean(stem.replace(called[0], "")); }
    const inSystem = stem.match(new RegExp("^(tìm .*?(?:để|sao cho) hệ phương trình) " + M + "( .+)$"));
    if (inSystem) { const k = systemIn(at(inSystem[2]), null), j = k && job(clean(inSystem[1] + inSystem[3]), k); return j ? done([Object.assign({ part: "" }, j)]) : null; }
    const alone = job(stem, null);
    if (alone) return done([Object.assign({ part: "" }, alone)]);
    // "Cho phương trình … . <question>" in one paragraph: split at a sentence end or a comma before the question
    const cut = /[.,;]\s+(?=(?:không giải|hãy|với giá trị|gọi|tính|tìm|xác định|chứng minh|giải|find|determine|compute|calculate|evaluate|without|show|prove|solve))/g;
    while ((m = cut.exec(stem))) {
      const ctx = given(clean(stem.slice(0, m.index)));
      if (ctx && rootsNamed) ctx.named = true;
      const j = ctx && job(clean(stem.slice(cut.lastIndex)), ctx);
      if (j) return done([Object.assign({ part: "" }, j)]);
    }
    return null;
  }
  // Text typed without dollar signs ("Giải phương trình x^2 - 5x + 6 = 0"): put the formulas between $…$, so that a routine
  // problem needs no formatting call either. Only used when the result is read by readRoutine; otherwise it is dropped.
  function routineText(raw) {
    const t = String(raw || "").normalize("NFC").trim();
    if (/[$\\]/.test(t)) return t;
    const sup = { "²": "2", "³": "3", "⁴": "4" }, subs = { "₁": "1", "₂": "2" };
    let s = t.replace(/[²³⁴]/g, (c) => "^" + sup[c]).replace(/[₁₂]/g, (c) => "_" + subs[c]).replace(/\bx([12])\b/g, "x_$1").replace(/−|–/g, "-").replace(/√\s*(\d+|[a-z])/g, "sqrt($1)").replace(/√/g, "sqrt");
    // sqrt( … ) → \sqrt{ … }, spaces inside removed so that it stays one word below
    for (let k = 0, i; k < 20 && (i = s.indexOf("sqrt(")) >= 0; k++) {
      let d = 0, j = i + 4;
      for (; j < s.length; j++) { if (s[j] === "(") d++; else if (s[j] === ")" && --d === 0) break; }
      if (j >= s.length) return t;
      s = s.slice(0, i) + "\\sqrt{" + s.slice(i + 5, j).replace(/\s+/g, "") + "}" + s.slice(j + 1);
    }
    s = s.replace(/<=/g, "≤").replace(/>=/g, "≥");
    const lines = s.split("\n").map((line) => {
      const w = line.split(/\s+/).filter(Boolean), out = [];
      let run = [];
      const flush = () => { if (run.length) { let f = run.join(" "), e = (f.match(/[.,;:]+$/) || [""])[0]; f = f.slice(0, f.length - e.length); out.push((f ? "$" + f + "$" : "") + e); run = []; } };
      w.forEach((x, i) => {
        const core = x.replace(/[.,;:]+$/, "");
        const word = /[^\x00-\x7F≤≥]/.test(core) || (/^\(?[a-zA-Z]{2,}\)?$/.test(core.replace(/^\(|\)$/g, "")) && !/^(?:[xy]{2}|m[xy])$/.test(core)) || /^[a-e1-5]\)$/.test(x) || /^\(?\d+$/.test(core) && /^(?:nghiệm|điểm)/.test(w[i + 1] || "") || /^\d+$/.test(core) && /^(?:câu|bài)$/i.test(w[i - 1] || "") || /^\(\d\)$/.test(core) || !core;
        if (word) { flush(); out.push(x); } else { run.push(x); if (/[.,;:]$/.test(x)) flush(); }
      });
      flush();
      return out.join(" ");
    });
    return lines.join("\n").replace(/≤/g, "\\le ").replace(/≥/g, "\\ge ");
  }
  function routineIntake(raw) {                              // the text to queue without a formatting call, or null
    if (!routineOn()) return null;
    const t = routineText(raw);
    return readRoutine(t) ? t : null;
  }

  // ---------- the run ----------
  // Fast (any presentation) and Normal in the answer-key presentation, when nothing personal has to be respected
  // (background, documents, a sticking point) and the student didn't ask Claude for it. Deep keeps its own way.
  function routineReady(R) {
    const c = R.ctx, mode = R.mode || "normal";
    if (!routineOn() || R.useAG === false || R.askClaude || !(mode === "fast" || (mode === "normal" && R.present === "key"))) return null;
    if (!routineLevel(c, null) || String(c.stuck || "").trim() || !/Vietnamese|English/.test(c.lang || "")) return null;
    const job = readRoutine(c.problemRaw || c.problem);
    return job && routineLevel(c, job) ? job : null;
  }
  // "What you already know": empty, or nothing but "Lớp 9 (Việt Nam)" or a higher Vietnamese grade. Everything the templates
  // use (quadratic formula, Viète, systems) is taught by grade 9; quadratic inequalities only in grade 10. Anything else
  // the student wrote, and any document, has to be read by the model.
  function routineLevel(c, job) {
    if (noBackground(c)) return true;
    if (c.matsDigest && c.mats) return false;
    const g = String(c.bg).normalize("NFC").trim().match(/^lớp\s*(9|1[0-2])(?:\s*[–-]\s*1[0-2])?\s*(?:\(\s*việt nam\s*\)|(?:ở\s+)?việt nam)?\s*\.?$/i);
    return !!g && (!job || +g[1] >= 10 || job.parts.every((p) => p.type !== "inequality"));
  }
  const ROUTINE_IDEA = {
    equation: ["đưa phương trình về dạng bậc nhất, bậc hai rồi đối chiếu điều kiện (nếu có).", "bring it to a linear or quadratic equation, then check the condition (if any)."],
    system: ["khử bớt một ẩn để còn phương trình một ẩn.", "eliminate one unknown to get an equation in the other."],
    inequality: ["đưa về dạng bậc nhất hoặc bậc hai rồi xét dấu.", "bring it to a linear or quadratic inequality and look at the sign."],
    evaluate: ["đơn giản từng căn thức rồi cộng lại.", "simplify each root, then add."],
    vieta: ["biểu diễn biểu thức theo tổng và tích hai nghiệm (định lí Vi-ét).", "write the expression with the sum and the product of the roots (Vieta)."],
    param: ["chuyển yêu cầu của đề thành điều kiện của biệt thức và hệ thức Vi-ét theo tham số.", "turn the request into conditions on the discriminant and Vieta's formulas."],
    always_real: ["chứng minh biệt thức không âm với mọi giá trị của tham số.", "show that the discriminant is never negative."],
    always_two: ["chứng minh biệt thức luôn dương.", "show that the discriminant is always positive."],
    two_distinct: ["tính biệt thức và chỉ ra nó dương.", "compute the discriminant and see that it is positive."],
    optimum: ["viết biểu thức theo tham số nhờ định lí Vi-ét rồi tìm giá trị lớn nhất, nhỏ nhất của tam thức bậc hai.", "write the expression in terms of the parameter with Vieta's formulas, then find the extreme value of the quadratic."],
    meet: ["giải phương trình hoành độ giao điểm.", "solve the equation for the x-coordinates of the common points."],
    sys_at_m: ["thay giá trị của tham số rồi giải hệ.", "put the value of the parameter in and solve the system."],
    sys_param: ["rút một ẩn theo ẩn kia để được phương trình bậc nhất một ẩn có tham số.", "express one unknown by the other to get a linear equation with the parameter."],
    at_m: ["thay giá trị của tham số rồi giải phương trình bậc hai.", "put the value of the parameter in and solve."]
  };
  function routineMarks(lines, points) {                     // quarter points on the graded lines, adding up to the total
    const g = lines.map((l, i) => (l.graded ? i : -1)).filter((i) => i >= 0), q = Math.round(points * 4), marks = lines.map(() => 0);
    if (!g.length || q < 1) return marks;
    if (g.length >= q) { for (let k = 0; k < q; k++) marks[g[Math.round((k + 1) * g.length / q) - 1]]++; } else for (let k = 0; k < q; k++) marks[g[g.length - 1 - (k % g.length)]]++;
    return marks;
  }
  function routineMarkdown(R, job, out) {
    const vi = isVi(R), W = (a) => a[vi ? 0 : 1], fmt = (v) => (vi ? String(v).replace(".", ",") : String(v)), many = out.parts.length > 1;
    const pts = (n) => fmt(n.toFixed(2).replace(/(\.\d)0$/, "$1"));
    const printed = String(R.ctx.problemRaw || "").match(/\(\s*(\d+(?:[.,]\d+)?)\s*(?:điểm|đ|points?|marks?)\s*\)/i);
    const total = printed ? Number(printed[1].replace(",", ".")) : 0, each = total > 0 && Number.isInteger(total * 4 / out.parts.length) ? total / out.parts.length : 1;
    const name = (l) => (l ? l + ") " : "");
    const ans = out.parts.map((p) => name(p.part) + (p.answer.kind === "proof" ? (vi ? "đã chứng minh" : "proved") : p.answer.text || "$" + p.answer.tex + "$"));
    const md = ["## Problem", R.ctx.problemRaw || R.ctx.problem, "", "## Answer", ans.join("\n\n"), "", "## Solution"];
    const TITLE = { equation: ["Giải phương trình", "Solve the equation"], system: ["Giải hệ phương trình", "Solve the system"], inequality: ["Giải bất phương trình", "Solve the inequality"], evaluate: ["Tính giá trị", "Compute"], vieta: ["Tính giá trị biểu thức", "Find the value"], param: ["Tìm tham số", "Find the parameter"], always_two: ["Chứng minh", "Proof"], always_real: ["Chứng minh", "Proof"], two_distinct: ["Chứng minh", "Proof"], at_m: ["Giải phương trình", "Solve the equation"], optimum: ["Giá trị lớn nhất, nhỏ nhất", "Extreme value"], meet: ["Tọa độ giao điểm", "Common points"], sys_at_m: ["Giải hệ phương trình", "Solve the system"], sys_param: ["Tìm tham số", "Find the parameter"] };
    out.parts.forEach((p, i) => {
      const type = job.parts[i].type, marks = R.ctx.examPoints ? routineMarks(p.lines, each) : null;
      if (many) md.push("", "### " + name(p.part) + W(TITLE[type]) + (marks ? (vi ? " (" + pts(each) + " điểm)" : " (" + pts(each) + " points)") : ""));
      md.push("> **" + (vi ? "Hướng suy nghĩ" : "Idea") + ":** " + W(ROUTINE_IDEA[type]), "");
      p.lines.forEach((l, k) => {
        const mk = marks && marks[k] ? " (" + pts(marks[k] / 4) + (vi ? "đ)" : " pts)") : "";
        md.push(/\$\$$/.test(l.text) && mk ? l.text + "\n" + mk.trim() : l.text + mk);
      });
    });
    return md.join("\n");
  }
  // true when the run is finished here (solved, or stopped by the student); false → the usual pipeline
  async function routineRun(R) {
    const job = routineReady(R);
    if (!job) return false;
    const vi = isVi(R), t0 = Date.now();
    R.status = "running"; R.ctl = new AbortController();
    const signal = R.ctl.signal;
    setStyle(R, R.mode === "fast");
    renderQueue(); if (isSel(R)) selectRun(R);
    R.stage = "routine"; R.progress = 0.3; R.stageLabel = vi ? "Máy giải" : "Engine"; if (isSel(R)) renderProgress();
    runStatus(R, vi ? "Bài dạng quen thuộc: máy trong trình duyệt đang giải và kiểm lại…" : "A routine problem: the engine in your browser is solving and checking it…");
    let out = null, timer = null;
    try {
      const wait = new Promise((r) => { timer = setTimeout(() => r(null), ROUTINE.waitMs); });
      out = await fastUntil(Promise.race([ALG.run({ mode: "routine", parts: job.parts, lang: vi ? "vi" : "en", seconds: ROUTINE.seconds }, ROUTINE.waitMs + 5000), wait]), signal);
    } catch (e) { out = null; }
    clearTimeout(timer);
    if (signal.aborted) { R.status = "stopped"; runStatus(R, "Stopped. What finished is kept."); R.ctl = null; renderQueue(); if (isSel(R)) renderProgress(); saveRunSoon(R, true); pump(); return true; }
    if (!out || out.status !== "solved" || out.parts.length !== job.parts.length) { R.toolLog.push([vi ? "máy giải dạng quen thuộc" : "engine, routine problem", (out && (out.why || out.message || out.status)) || (vi ? "chưa kịp" : "not in time")]); return false; }
    R.routine = { types: job.parts.map((p) => p.type), seconds: Math.round((Date.now() - t0) / 100) / 10 };
    const ctx = R.ctx;
    ctx.profile = defaultProfile(ctx); ctx.profileText = profileToText(ctx.profile); R.view.profile = ctx.profile;
    R.sources = [{ title: "Web sources.", note: vi ? " Máy tự giải, không cần tìm trên web." : " Solved by the engine: no web search.", results: [] }];
    if (isSel(R)) { renderProfile(R.view.profile); renderSourceGroups(R.sources); }
    setRunSolution(R, routineMarkdown(R, job, out), true);
    setRunBadge(R, "ok", vi ? "Máy giải · đã kiểm chính xác" : "Solved by the engine · checked exactly");
    R.checkSummary = vi ? "Máy trong trình duyệt tự giải theo mẫu đáp án và kiểm lại từng đáp án bằng cách khác; không dùng lượt gọi " + BRAND + " nào." : "The engine in your browser solved it with answer-key templates and checked every answer again in a different way; no " + BRAND + " call was used.";
    setRunVerdict(R, { checks: out.parts.map((p) => "- " + (p.part ? p.part + ") " : "") + (vi ? "đáp án đã được kiểm lại bằng cách khác ✓" : "the answer was checked again in a different way ✓")).join("\n"), issues: "None" }, "");
    R.solMeta = (vi ? "Máy trong trình duyệt · 0 lượt gọi " : "Engine in your browser · 0 calls to ") + BRAND + " · " + R.routine.seconds + " s";
    if (isSel(R)) { el.solMeta.textContent = R.solMeta; el.checkSummary.textContent = R.checkSummary; }
    if (el.autoPath && el.autoPath.checked && R.mode !== "fast") { R.status = "done"; renderRoutineNote(R); await buildPathNow(R); pump(); return true; }
    R.pathDeferred = true; R.status = "done"; R.ctl = null;
    runStatus(R, vi ? "Xong, máy tự giải. Bấm “Tạo lộ trình học” nếu bạn muốn các định lý và bước phía sau lời giải." : "Done, solved by the engine. Press “Build the learning path” when you want the theorems and steps behind this solution.");
    if (isSel(R)) { renderOverview(); updateSolTools(R); renderRoutineNote(R); renderProgress(); }
    renderQueue(); saveRunSoon(R, true); pump();
    return true;
  }
  function renderRoutineNote(R) {                            // "let Claude solve it" under the engine's solution
    let box = q("#routineNote");
    if (!box) { box = document.createElement("div"); box.id = "routineNote"; box.className = "fastnote"; el.solution.parentNode.insertBefore(box, el.solution); }
    box.hidden = !(R && R.routine && R.status !== "running");
    if (box.hidden) return;
    const vi = isVi(R);
    box.innerHTML = '<p></p><button type="button" class="ghost small"></button>';
    box.querySelector("p").textContent = vi ? "Bài dạng quen thuộc nên máy tự giải, không tốn lượt gọi " + BRAND + "." : "A routine problem, so the engine solved it without a " + BRAND + " call.";
    const b = box.querySelector("button");
    b.textContent = vi ? "Nhờ " + BRAND + " giải" : "Let " + BRAND + " solve it"; b.hidden = !sample;
    b.addEventListener("click", () => queueProblems([{ title: R.title, text: R.ctx.problem, kind: R.ctx.kind || "", level: R.ctx.level || "" }], { bg: R.ctx.bg || "", stuck: "", lang: R.ctx.lang, mats: null, mode: R.mode, fresh: true, askClaude: true, keepInput: true }));
  }
