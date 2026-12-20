
  // ---------- research while solving (2.9.0, claude/research-loop-brief.md) ----------
  // The web search is not only one search of the question before solving: when Claude or the engines are STUCK on a
  // gap, the gap is handed to the research engine, which looks it up; what it finds is checked by the exact engines
  // before anyone uses it; the solution is repaired with it and checked again; this repeats until the solution passes
  // the checks or the next round would not fit the token budget. Nothing changes when web search is off.
  //  - "stuck" = the same gap survived one ordinary repair (a step still false / configuration-dependent / only
  //    "holds numerically", a reviewer issue still open), a geometry goal the engines could not prove, or Claude says a
  //    fact is missing (<missing> in a repair, or Claude calls the research tool while solving in Deep).
  //  - no fixed number of rounds: every round is estimated first (prompt chars / 3.2 + measured outputs + the search
  //    results kept) and runs only if it fits under the cap with a margin; a gap that gets nothing new twice in a row is
  //    searched once more with a different query, then reported as open.
  const RESEARCH = {
    on: true,
    queries: 3,             // web queries per research call
    seconds: 30,            // one search, at most
    keepChars: 1500,        // what one research call hands on (statements, formulas, sources)
    gapsPerRound: 2,        // gaps researched together (one search each, one reading call for all)
    findingsCarried: 4,     // verified findings carried into a repair (the newest first)
    tokenCap: 200000,       // Normal: estimated tokens (in + out) for the whole run; Deep uses DEEP.tokenBudget / maxCalls
    margin: 0.2,            // a round starts only if its estimate × (1 + margin) fits in what is left
    readerOut: 1200,        // expected output tokens of the reading call, until measured in this run
    repairOut: 3000,        // expected output tokens of a repair, until measured
    roundTokens: 25000,     // a review round, until measured
    roundCalls: 4,
    verifySeconds: 15,      // engine check of one batch of findings
    stall: 2,               // research rounds in a row with nothing new for a gap → change the query; once more → open
    // 2.13.0: before a gap is reported open, the engines try their own strategies on it (radical-inequality brief)
    escalate: true,
    escalateWebOff: true,   // also when web search is off (engines only: no extra Claude call unless a proof is found)
    escalateSeconds: 40,    // one engine job for all the gaps (Normal)
    escalateSecondsDeep: 150 // Deep adds the interval-arithmetic proof ("proved by computer")
  };
  if (window.__RESEARCH_TEST) Object.assign(RESEARCH, window.__RESEARCH_TEST);   // test pages only

  function researchReady(R) { return RESEARCH.on && !!R && R.useWeb !== false && !R.quick && R.mode !== "fast" && !!(Platform.search && Platform.search.available) && webReady && !!sample; }
  // the engines' own strategies on a stuck gap (2.13.0): no web needed
  function escalateReady(R) { return RESEARCH.escalate && !!R && !R.quick && R.mode !== "fast" && R.useAG !== false && typeof ALG !== "undefined" && ALG.state !== "failed" && (RESEARCH.escalateWebOff || researchReady(R)); }
  function researchState(R) {
    if (!R.research) R.research = { searches: 0, cached: 0, readers: 0, rounds: 0, repairs: 0, found: 0, verified: 0, dropped: [], findings: [], gaps: [], stop: "", est: [], loops: 0 };
    if (!R.researchCache) R.researchCache = new Map();
    return R.research;
  }
  const rTok = (R) => { const u = R.usage || {}; return (u.tin || 0) + (u.tout || 0); };
  const rSnap = (R) => { const u = R.usage || {}; return { tin: u.tin || 0, tout: u.tout || 0, calls: u.calls || 0 }; };
  const rDiff = (R, s) => { const n = rSnap(R); return { tin: n.tin - s.tin, tout: n.tout - s.tout, calls: n.calls - s.calls }; };

  // plain words of a piece of math text (for queries and for matching gaps between rounds)
  function rPlain(s) {
    return String(s || "").replace(/\$+/g, " ").replace(/\\(?:left|right|displaystyle|mathrm|text|operatorname)\b/g, " ")
      .replace(/\\(frac|sqrt|cdot|times|geq?|leq?|ne|angle|perp|parallel|triangle|sum|prod|in)\b/g, (m, w) => ({ geq: "≥", ge: "≥", leq: "≤", le: "≤", ne: "≠", cdot: "·", times: "×", perp: "⊥", parallel: "∥", angle: "∠", triangle: "△", in: "∈" }[w] || " " + w + " "))
      .replace(/[{}\\]/g, " ").replace(/\s+/g, " ").trim();
  }
  // a SymPy claim as people write it (a**2*b → a^2 b), for web queries
  function rMath(goal) { return String(goal || "").replace(/\*\*/g, "^").replace(/\s*\*\s*/g, "").replace(/\s+/g, " ").trim(); }
  function rWords(s) { return new Set(rPlain(s).toLowerCase().split(/[^0-9a-zà-ỹđ]+/i).filter((w) => w.length >= 3)); }
  function rSimilar(a, b) {
    if (a.claim && b.claim) return a.claim === b.claim;
    const A = rWords(a.text), B = rWords(b.text);
    if (!A.size || !B.size) return false;
    let k = 0; A.forEach((w) => { if (B.has(w)) k++; });
    return k / (A.size + B.size - k) >= 0.4;
  }

  // ---------- the research engine: search, keep the useful part, list the sources ----------
  // queries for a question (the research tool) or a gap (the loop): its formula first, then the problem's topic
  function researchQueries(R, question, alt, G) {
    const q = rPlain(question).slice(0, 150);
    const topic = rPlain((R.ctx && (R.ctx.problemRaw || R.ctx.problem)) || "").split(/(?<=[.?!])\s/)[0].slice(0, 90);
    const f = G && G.task && G.task.goal ? rMath(G.task.goal) : G && G.pred ? G.pred : "";
    const say = G ? rPlain(G.say || "").slice(0, 60) : "";
    if (f) {
      if (alt === 2) return ['"' + f + '"', topic + " key lemma"];
      if (alt === 1) return [f + " lemma", (say ? say + " " : "") + f + " known inequality"];
      return [f + " proof", (say ? say + " " : "") + topic];
    }
    if (alt === 2) return [q.replace(/[^\p{L}\p{N}\s=≥≤<>+\-*/^()²³√∠⊥∥]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100) + " known result", topic + " " + q.slice(0, 60) + " theorem"];
    if (alt === 1) return [q + " proof", "lemma " + q.slice(0, 100)];
    return [q + " lemma proof", topic ? topic + " " + q.slice(0, 70) : q + " theorem"];
  }
  // the lines worth keeping: those sharing words with the question or carrying a formula / named result
  function researchExtract(res, question, keep) {
    const want = rWords(question);
    const mathy = /(=|≥|≤|≠|<|>|\\frac|\\sqrt|\^|√|∠|⊥|∥|\$|theorem|lemma|identity|inequality|formula|định lý|bổ đề|hệ thức|bất đẳng thức|công thức|known)/i;
    const blocks = [];
    (res.results || []).slice(0, 6).forEach((r, i) => {
      const lines = String(r.text || "").split(/\n+|(?<=[.;])\s+(?=[A-ZÀ-Ỹ])/).map((l) => l.trim()).filter((l) => l.length > 12 && l.length < 600);
      const scored = lines.map((l, j) => { const w = rWords(l); let k = 0; w.forEach((x) => { if (want.has(x)) k++; }); return { l, j, s: k + (mathy.test(l) ? 1.5 : 0) }; })
        .filter((x) => x.s >= 1.5).sort((a, b) => b.s - a.s).slice(0, 3).sort((a, b) => a.j - b.j);
      if (!scored.length) return;
      let host = ""; try { host = new URL(r.url).hostname.replace(/^www\./, ""); } catch (e) { host = ""; }
      blocks.push({ n: i + 1, head: "[" + (i + 1) + "] " + String(r.title || r.url).slice(0, 90) + (host ? " (" + host + ")" : ""), lines: scored.map((x) => x.l) });
    });
    let out = "", used = [];
    for (const b of blocks) {
      const piece = b.head + "\n" + b.lines.map((l) => "  " + l).join("\n") + "\n";
      if (out.length + piece.length > keep) { const room = keep - out.length - b.head.length - 8; if (room > 120) { out += b.head + "\n  " + b.lines.join(" ").slice(0, room) + "…\n"; used.push(b.n); } break; }
      out += piece; used.push(b.n);
    }
    return { text: out.trim(), used };
  }
  function researchAddSources(R, results, question) {
    if (!results || !results.length) return;
    R.sources = R.sources || [];
    let G = R.sources.find((g) => g.research);
    if (!G) { G = { research: true, title: dl(R, "Tìm được trong lúc giải.", "Found while solving."), note: "", results: [], asked: [] }; R.sources.push(G); }
    G.asked = (G.asked || []).concat([rPlain(question).slice(0, 70)]).slice(-6);
    G.note = " " + dl(R, "Tìm cho: ", "Looked up: ") + G.asked.join(" · ");
    results.forEach((r) => { if (!G.results.some((x) => x.url === r.url)) G.results.push({ url: r.url, title: r.title }); });
    G.results = G.results.slice(0, 12);
    if (isSel(R)) renderSourceGroups(R.sources);
  }
  // one research call: ≤ RESEARCH.queries queries, a deadline, cached per run; returns { text (≤ keepChars), results, error }
  async function researchSearch(R, question, why, signal, queries) {
    const S = researchState(R);
    const q = String(question || "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!q) return { error: "empty question", text: "", results: [] };
    queries = (queries && queries.length ? queries : researchQueries(R, q, 0)).map((x) => String(x).trim()).filter(Boolean).slice(0, RESEARCH.queries);
    const key = queries.join(" | ").toLowerCase();
    if (R.researchCache.has(key)) { S.cached++; return Object.assign({}, R.researchCache.get(key), { cached: true }); }
    S.searches++;
    const objective = ("Find the mathematical fact a solver needs: " + q + (why ? " (needed for: " + String(why).slice(0, 200) + ")" : "") + ". Prefer exact statements of lemmas, theorems, identities, formulas and known results, with proofs or references.").slice(0, 600);
    const res = await toolDeadline(searchWeb(objective, queries, signal, R.model), RESEARCH.seconds, signal);
    if (signal && signal.aborted) throw { code: "cancelled" };
    let out;
    if (!res || res.status === "timeout" || res.status === "error" || res.status === "cancelled") out = { error: (res && res.message) || "the search didn't answer", text: "", results: [] };
    else if (res.error && !(res.results || []).length) out = { error: res.error, text: "", results: [] };
    else {
      const ex = researchExtract(res, q, RESEARCH.keepChars);
      const results = (res.results || []).filter((r, i) => ex.used.includes(i + 1)).map((r) => ({ url: r.url, title: r.title }));
      out = { text: ex.text, results: results.length ? results : (res.results || []).slice(0, 3).map((r) => ({ url: r.url, title: r.title })), queries, raw: ex.text ? "" : String(res.text || "").slice(0, RESEARCH.keepChars) };
      if (!out.text && out.raw) out.text = out.raw;
      researchAddSources(R, out.results, q);
    }
    R.toolLog.push(["research", rPlain(q).slice(0, 80) + " → " + (out.error ? out.error : (out.results.length + dl(R, " nguồn", " sources")))]);
    if (isSel(R)) renderToolLog(R);
    if (!out.error) R.researchCache.set(key, out);
    return out;
  }
  // the engine tool (06f): Claude looks up a missing fact while it solves
  function researchTool(R, signal) {
    return {
      name: "research",
      description: "Web research for a fact you are MISSING: a lemma, theorem, identity, formula or known result (not the problem's own solution). question: the exact statement or the result you need; why: the step it is for. Returns the useful lines of the sources (≤ " + RESEARCH.keepChars + " chars) with their numbers. Web results are NOT verified: check a found formula or lemma with check / geo_check before relying on it, and never present it as proven unless it is a standard named theorem or you prove it.",
      inputSchema: { type: "object", properties: { question: { type: "string" }, why: { type: "string" } }, required: ["question"] },
      run: async (input) => {
        const r = await researchSearch(R, input.question, input.why, signal);
        const st = researchState(R); st.byTool = (st.byTool || 0) + 1;
        return [{ status: r.error ? "error" : r.text ? "found" : "nothing", found: r.text || "", message: r.error || undefined, note: "unverified web results" }, null];
      }
    };
  }

  // ---------- gaps: what is still open in a review round, matched across rounds ----------
  function researchGapsOf(R, N, rd) {
    const out = [];
    (rd.blocking || []).forEach((f) => out.push({ kind: f.engine ? "step" : "review", say: f.where || "", text: (f.where ? f.where + ": " : "") + (f.issue || ""), claim: f.task && f.task.goal ? "alg " + f.task.goal : f.pred ? "geo " + f.pred : "", task: f.task || null, pred: f.pred || "", part: f.part || "" }));
    (rd.numeric || []).forEach((st) => out.push({ kind: "numeric", say: st.say || "", text: (st.part ? st.part + ") " : "") + (st.say || "") + dl(R, " — chỉ đúng kiểm bằng số, chưa chứng minh", " — only holds numerically, not proved"), claim: st.task && st.task.goal ? "alg " + st.task.goal : "", task: st.task || null, pred: "", part: st.part || "" }));
    ((R.ag && R.ag.goals) || []).filter((g) => g.status !== "proven" && g.pred).forEach((g) => out.push({ kind: "goal", text: dl(R, "máy chưa chứng minh được ", "the engines could not prove ") + (g.part ? g.part + ") " : "") + g.pred, claim: "geo " + g.pred, task: null, pred: g.pred, part: g.part || "" }));
    (N.missing || []).forEach((m) => out.push({ kind: "missing", text: m, claim: "", task: null, pred: "", part: "" }));
    return out;
  }
  // registers this round's gaps; a gap seen in two review rounds (a repair in between) or named as missing is stuck
  function researchGaps(R, N, rd) {
    const S = researchState(R);
    rd.gapsDone = true;
    const cur = researchGapsOf(R, N, rd);
    cur.forEach((g) => {
      let G = S.gaps.find((x) => rSimilar(x, g));
      if (!G) { G = Object.assign({ id: S.gaps.length + 1, rounds: [], tries: 0, nothing: 0, open: false, closed: false, nextQuery: "", findings: 0 }, g); S.gaps.push(G); }
      else { G.text = g.text; G.task = g.task || G.task; G.pred = g.pred || G.pred; }
      if (!G.rounds.includes(rd.n)) G.rounds.push(rd.n);
      G.stuck = G.kind === "missing" || G.kind === "goal" || G.rounds.length >= 2;
      g.ref = G;
    });
    S.gaps.forEach((G) => { if (!cur.some((g) => g.ref === G) && G.rounds.length && !G.open) G.closed = true; });
    return cur.map((g) => g.ref).filter((G, i, a) => a.indexOf(G) === i);
  }

  // ---------- reading the results: statements + one machine check each (one light call for all gaps) ----------
  function researchReaderPrompt(R, gaps, found) {
    const ctx = R.ctx;
    const geo = !!(R.ag && R.ag.form && R.ag.form.construction);
    return [
      "You read web search results for a mathematics tutor whose solution is stuck on the GAPS below. For each gap, find in the RESULTS a statement that closes it: a lemma, theorem, identity, formula, known result or the missing case. Copy the statement as the source gives it (plain math); never invent a statement the results do not contain.",
      "For each useful statement write:",
      "<finding><gap>gap number</gap><statement>the statement</statement><use>one line: how it closes the gap in THIS problem</use><source>result number(s), e.g. 1-2</source><check>ONE machine check of the statement as it applies to this problem, or leave empty if it can't be written. Algebra (SymPy syntax): {\"claim\": \"a**3 + b**3 >= a*b*(a + b)\", \"vars\": [\"a:positive\", \"b:positive\"], \"given\": []}" + (geo ? ". Geometry (predicates on the formal point names below): {\"geo\": [\"perp i j a g\", \"cyclic e f j k\"]}" : "") + "</check></finding>",
      "If nothing in the results helps a gap, write <next_query gap=\"n\">a better web search query for it</next_query>. Write nothing else.",
      "",
      "PROBLEM:", (ctx.problemRaw || ctx.problem || "").slice(0, 2500),
      geo ? "\nFORMAL STATEMENT (geometry; use exactly these lowercase point names):\n" + formalText(R.ag.form, R.ag.aux || []) : "",
      "",
      "GAPS:", gaps.map((G, i) => (i + 1) + ". " + G.text.slice(0, 400) + (G.task && G.task.goal ? " [claim: " + G.task.goal + (G.task.vars ? "; vars " + [].concat(G.task.vars).join(", ") : "") + "]" : G.pred ? " [claim: " + G.pred + "]" : "")).join("\n"),
      "",
      "RESULTS:", found.map((f, i) => "GAP " + (i + 1) + ":\n" + (f.text || "(nothing found)")).join("\n\n")
    ].filter((x) => x !== "").join("\n");
  }
  function researchParse(text, gaps) {
    const out = [];
    [...String(text || "").matchAll(/<finding>([\s\S]*?)<\/finding>/gi)].slice(0, 8).forEach((m) => {
      const b = m[1];
      const n = parseInt(tag(b, "gap"), 10);
      const G = gaps[(n || 1) - 1] || gaps[0];
      const statement = tag(b, "statement").trim();
      if (!statement || !G) return;
      let check = null;
      const c = tag(b, "check").trim();
      if (c) { try { check = JSON.parse(c.replace(/^```(?:json)?|```$/g, "").trim()); } catch (e) { check = null; } }
      out.push({ gap: G, statement: statement.slice(0, 600), use: tag(b, "use").trim().slice(0, 300), source: tag(b, "source").trim().slice(0, 20), check });
    });
    const next = [...String(text || "").matchAll(/<next_query(?:\s+gap="?(\d+)"?)?>([\s\S]*?)<\/next_query>/gi)].map((m) => ({ G: gaps[(parseInt(m[1], 10) || 1) - 1], q: m[2].trim().slice(0, 150) }));
    return { findings: out, next };
  }

  // ---------- engine check of every finding before anyone uses it ----------
  async function researchVerify(R, findings, signal) {
    const alg = findings.filter((f) => f.check && f.check.claim && R.useAG !== false && ALG.state !== "failed");
    const geo = findings.filter((f) => f.check && Array.isArray(f.check.geo) && f.check.geo.length && geoToolsReady(R) && R.useAG !== false);
    const base = () => ({ construction: R.ag.form.construction, points: R.ag.form.points, facts: R.ag.form.facts, goal: R.ag.form.goal });
    const jobs = [];
    if (alg.length) jobs.push((async () => {
      const s = RESEARCH.verifySeconds;
      const out = await toolDeadline(ALG.run({ mode: "solve", tasks: alg.map((f, i) => ({ id: "r" + i, part: "", kind: "prove", goal: String(f.check.claim), vars: f.check.vars || [], given: f.check.given || [], plain: String(f.check.claim).slice(0, 80) })), seconds: s }, (s + 15) * 1000), s + 5, signal);
      alg.forEach((f, i) => {
        const r = out && out.results && out.results[i];
        const st = r ? r.status : "";
        if (st === "proven" || st === "proven_none") { f.status = "proven"; f.how = r.certificate ? String(r.certificate).slice(0, 80) : ""; }
        else if (st === "false") { f.status = "false"; f.how = r.counterexample ? JSON.stringify(r.counterexample).slice(0, 120) : String(r.evidence || "").slice(0, 120); }
        else if (st === "holds_numerically") f.status = "numeric";
        else f.status = "unchecked";
      });
    })());
    if (geo.length) jobs.push((async () => {
      const preds = [], offs = [];
      geo.forEach((f) => { const ps = f.check.geo.slice(0, 6).map((p) => String(p).trim()).filter(Boolean); offs.push([preds.length, ps]); preds.push(...ps); });
      const out = await toolDeadline(AG.run(Object.assign(base(), { mode: "exact", goals: preds, aux: R.ag.aux || [] }), 60000), RESEARCH.verifySeconds, signal);
      geo.forEach((f, i) => {
        const [o, ps] = offs[i];
        const st = ps.map((p, j) => (out && out.status === "done" && out.results && out.results[o + j] ? out.results[o + j].status : "unknown"));
        f.status = !ps.length ? "unchecked" : st.includes("false") ? "false" : st.every((x) => x === "true") ? "figure" : "unchecked";
        if (f.status === "false") f.how = ps.filter((p, j) => st[j] === "false").join(", ");
      });
      // a true lemma for a geometry gap: does the deduction engine now prove the gap's claim from it?
      for (const f of geo.filter((x) => x.status === "figure" && x.gap.pred)) {
        const job = Object.assign(base(), { goal: f.gap.pred, aux: R.ag.aux || [], closure_seconds: RESEARCH.verifySeconds });
        job.facts = [job.facts].concat(f.check.geo).filter(Boolean).join(", ");
        const r = await toolDeadline(AG.run(job, (RESEARCH.verifySeconds + 20) * 1000), RESEARCH.verifySeconds + 5, signal);
        if (r && r.status === "proven") f.closes = true;
      }
    })());
    await Promise.all(jobs);
    if (signal && signal.aborted) throw { code: "cancelled" };
    findings.forEach((f) => { if (!f.status) f.status = "unchecked"; });
    return findings;
  }

  // ---------- one research step: search the stuck gaps, read, verify; updates the no-progress guard ----------
  async function researchStep(R, gaps, signal) {
    const S = researchState(R);
    S.rounds++;
    runStatus(R, dl(R, "Còn vướng ở " + gaps.length + " chỗ sau một lần sửa: tìm tài liệu trên web cho đúng những chỗ đó, rồi máy kiểm những gì tìm được…", "Still stuck on " + gaps.length + " point" + (gaps.length > 1 ? "s" : "") + " after a repair: researching exactly those on the web, then the engines check what comes back…"));
    const found = await Promise.all(gaps.map((G) => {
      G.tries++;
      const alt = G.nothing >= RESEARCH.stall ? 2 : G.nothing >= 1 ? 1 : 0;
      const q = alt === 1 && G.nextQuery ? [G.nextQuery] : researchQueries(R, G.say || G.text, alt, G);
      const question = G.task && G.task.goal ? rMath(G.task.goal) + (G.say ? " (" + G.say + ")" : "") : G.pred ? G.pred + (G.say ? " (" + G.say + ")" : "") : G.text;
      return researchSearch(R, question, G.kind === "missing" ? "a fact the solver says it lacks" : G.text, signal, q);
    }));
    let fresh = [];
    if (found.some((f) => f.text)) {
      const snap = rSnap(R);
      try {
        const res = await sample(researchReaderPrompt(R, gaps, found), lightOptsFor(R, { effort: "medium", signal, __run: R.id, cache: false }));
        const P = researchParse(res.text, gaps);
        P.next.forEach((x) => { if (x.G && x.q) x.G.nextQuery = x.q; });
        const seen = new Set(S.findings.map((f) => rPlain(f.statement).toLowerCase()));
        fresh = P.findings.filter((f) => !seen.has(rPlain(f.statement).toLowerCase()));
      } catch (e) {
        if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      }
      S.readers++;
      (S.cost = S.cost || { reader: [] }).reader.push(rDiff(R, snap));
      if (fresh.length) {
        runStatus(R, dl(R, "Máy kiểm " + fresh.length + " kết quả tìm được trước khi dùng…", "The engines check " + fresh.length + " finding" + (fresh.length > 1 ? "s" : "") + " before they are used…"));
        await researchVerify(R, fresh, signal);
      }
    }
    S.found += fresh.length;
    fresh.forEach((f) => {
      const say = rPlain(f.statement).slice(0, 70);
      if (f.status === "false") {
        S.dropped.push({ statement: f.statement.slice(0, 200), why: f.how || "" });
        R.toolLog.push(["research check", say + " → " + dl(R, "SAI, bỏ", "FALSE, dropped") + (f.how ? " (" + f.how + ")" : "")]);
      } else {
        if (f.status === "proven" || f.status === "figure") S.verified++;
        f.gap.findings++;
        S.findings.push(f);
        R.toolLog.push(["research check", say + " → " + ({ proven: dl(R, "đã chứng minh chính xác", "proved exactly"), figure: dl(R, "đúng trên hình (kiểm chính xác)", "true in the figure (exact check)"), numeric: dl(R, "đúng khi kiểm bằng số", "holds numerically"), unchecked: dl(R, "máy chưa kiểm được", "not checkable by the engines") }[f.status] || f.status) + (f.closes ? dl(R, "; máy suy luận chứng minh được chỗ vướng nhờ nó", "; with it the deduction engine proves the gap") : "")]);
      }
    });
    if (isSel(R)) renderToolLog(R);
    // the no-progress guard (not a round cap): nothing new twice → a different query; once more → the gap is open
    gaps.forEach((G) => {
      if (fresh.some((f) => f.gap === G && f.status !== "false")) { G.nothing = 0; return; }
      G.nothing++;
      if (G.nothing > RESEARCH.stall) G.open = true;
    });
    return fresh.filter((f) => f.status !== "false");
  }

  // ---------- escalate before giving up (2.13.0): the engines' own strategies on every stuck algebra claim ----------
  // In order: the verified proof bank, the SOS module for radical inequalities, a substitution x = t^2 for variables
  // under square roots, and in Deep an interval-arithmetic proof ("proved by computer"). One engine job for all the
  // claims (no Claude call); a claim proved here becomes a PROVED finding for the next repair, with the proof.
  async function researchEscalate(R, gaps, signal, mode) {
    const S = researchState(R);
    const E = S.esc = S.esc || { tried: 0, proved: 0, claims: [], seconds: 0 };
    const cands = [];
    // claims the engines have not refuted: steps that only hold numerically, reviewer issues with a claim
    gaps.forEach((G) => { if (!G.escalated && G.task && G.task.goal && (G.kind === "numeric" || G.kind === "review")) cands.push(G); });
    // the problem's own claims the solver could not prove (once per run)
    const sol = R.solver;
    if (sol && sol.results && !S.escMain) {
      S.escMain = true;
      sol.results.forEach((r, i) => {
        const t = sol.tasks[i] || {};
        if (t.kind === "prove" && r && r.status === "holds_numerically") {
          const G = { id: S.gaps.length + 1, kind: "main", text: dl(R, "chính bài toán", "the problem itself") + (t.part ? " (" + t.part + ")" : "") + ": " + (t.plain || t.goal), task: t, pred: "", part: t.part || "", rounds: [], tries: 0, nothing: 0, open: false, closed: false, findings: 0 };
          S.gaps.push(G); cands.unshift(G);
        }
      });
    }
    const todo = cands.filter((G, i, a) => a.findIndex((x) => x.task.goal === G.task.goal) === i).slice(0, 4);
    if (!todo.length) return [];
    todo.forEach((G) => { G.escalated = true; });
    const deep = mode === "deep";
    const strategies = ["bank", "sos", "subst", "lemmas"].concat(deep ? ["interval"] : []);
    const secs = deep ? RESEARCH.escalateSecondsDeep : RESEARCH.escalateSeconds;
    runStatus(R, dl(R, "Web không giúp được: máy thử các cách của chính nó (lời giải đã lưu, SOS, đổi biến, thêm bổ đề" + (deep ? ", chứng minh bằng số học khoảng" : "") + ") cho " + todo.length + " chỗ vướng…", "Research brought nothing: the engines try their own strategies (stored proofs, SOS, substitution, more lemmas" + (deep ? ", interval arithmetic" : "") + ") on " + todo.length + " stuck point" + (todo.length > 1 ? "s" : "") + "…"));
    const t0 = Date.now();
    const tasks = todo.map((G, i) => ({ id: "e" + i, part: G.part || "", kind: "prove", goal: String(G.task.goal), vars: G.task.vars || [], given: G.task.given || [], plain: String(G.task.plain || G.task.goal).slice(0, 80), escalate: strategies }));
    const out = await toolDeadline(ALG.run({ mode: "solve", tasks, seconds: secs }, (secs + 30) * 1000), secs + 20, signal);
    if (signal && signal.aborted) throw { code: "cancelled" };
    E.seconds += Math.round((Date.now() - t0) / 1000);
    E.tried += todo.length;
    const found = [];
    todo.forEach((G, i) => {
      const r = out && out.results && out.results[i];
      const how = r && r.status === "proven" ? r.certificate || "" : "";
      E.claims.push({ claim: String(G.task.goal).slice(0, 160), how: how || "", tried: ((r && r.escalation) || []).map((x) => x.strategy + ":" + x.result).join(" ") });
      R.toolLog.push(["engine strategies", rPlain(G.task.plain || G.task.goal).slice(0, 70) + " → " + (how ? dl(R, "chứng minh được (" + how + ")", "proved (" + how + ")") : dl(R, "chưa được", "not proved"))]);
      if (!how) return;
      E.proved++;
      const pb = r.proof_bank, ep = r.engine_proof;
      const proof = ep && ep.en ? ep.en : pb ? (isVi(R) ? pb.vi : pb.en) : String(r.evidence || "");
      const f = { gap: G, statement: (G.kind === "main" ? dl(R, "Bài toán: ", "The problem: ") : "") + rMath(G.task.goal), use: G.kind === "main" ? dl(R, "chứng minh toàn bộ bài toán", "proves the whole problem") : dl(R, "chứng minh chỗ vướng", "proves the stuck step"),
        source: "", status: "proven", how, engine: true, computer: !!(ep && ep.computer), proof: proof.slice(0, 6000) };
      G.findings++;
      S.findings.push(f); S.verified++;
      found.push(f);
    });
    if (isSel(R)) renderToolLog(R);
    return found;
  }

  // ---------- the budget: estimate the next round, compare with what is left ----------
  function researchLeft(R, mode) {
    if (mode === "deep") return { tokens: DEEP.tokenBudget - rTok(R), calls: DEEP.maxCalls - deepUsed(R) };
    return { tokens: RESEARCH.tokenCap - rTok(R), calls: Infinity };
  }
  function researchAvg(list, key, dflt) { const a = (list || []).map((x) => x[key]).filter((x) => x > 0); return a.length ? a.reduce((s, x) => s + x, 0) / a.length : dflt; }
  function researchMax(list, key, dflt) { const a = (list || []).map((x) => x[key]).filter((x) => x > 0); return a.length ? Math.max(...a) : dflt; }
  // tokens and calls of: (research step, if any gaps) + one repair + one review round, from this run's measurements
  function researchEstimate(R, N, solution, issues, gaps) {
    const S = researchState(R), C = N.cost || {};
    const kept = gaps * RESEARCH.keepChars;
    const reader = gaps ? (S.cost && S.cost.reader && S.cost.reader.length ? researchMax(S.cost.reader.map((x) => ({ t: x.tin + x.tout })), "t", 0) + kept / 3.2 : (3500 + kept * 1.3) / 3.2 + RESEARCH.readerOut) : 0;
    const repairPrompt = normalRepairPrompt(R.ctx, solution, issues, { findings: researchCarry(R), missing: true }).length;
    const repair = repairPrompt / 3.2 + researchAvg(C.repair, "tout", RESEARCH.repairOut) + kept / 3.2;
    const round = researchMax((C.round || []).map((x) => ({ t: x.tin + x.tout })), "t", RESEARCH.roundTokens);
    const calls = (gaps ? 1 : 0) + 1 + researchMax(C.round, "calls", RESEARCH.roundCalls);
    const tokens = Math.round((reader + repair + round) * (1 + RESEARCH.margin));
    return { tokens, calls, prompt: repairPrompt };
  }
  function researchFits(R, N, solution, issues, gaps, mode) {
    const S = researchState(R);
    const est = researchEstimate(R, N, solution, issues, gaps), left = researchLeft(R, mode);
    const lim = (typeof sampleLimits !== "undefined" && sampleLimits && sampleLimits.maxPromptBytes) || 262144;
    S.est.push({ tokens: est.tokens, left: Math.round(left.tokens), calls: est.calls, callsLeft: left.calls === Infinity ? null : left.calls });
    return est.tokens <= left.tokens && est.calls <= left.calls && est.prompt * 1.1 < lim;
  }
  // what a repair is given: verified findings first, newest first, a few only (rounds stay small)
  function researchCarry(R) {
    const S = R.research;
    if (!S || !S.findings.length) return [];
    const rank = { proven: 0, figure: 0, numeric: 1, unchecked: 2 };
    return S.findings.filter((f) => !f.gap.closed || f.gap.open).slice().reverse().sort((a, b) => (rank[a.status] || 0) - (rank[b.status] || 0)).slice(0, RESEARCH.findingsCarried);
  }
  function researchFindingsBlock(findings, R) {
    if (!findings.length) return "";
    const src = (f) => { const G = (R.sources || []).find((g) => g.research); return f.source ? " (source " + f.source + (G && G.results.length ? ")" : ")") : ""; };
    const W = { proven: "PROVED by the exact algebra engine", figure: "TRUE in this figure (exact check)", numeric: "holds numerically, not proved", unchecked: "NOT checked by the engines" };
    return [
      "WHAT RESEARCH FOUND for the problems that survived the first repair (web results, checked by the exact engines as marked; a statement marked PROVED by the engine's own strategy was proved by the engines themselves, with its proof). A statement marked NOT checked or not proved must be proved in the solution or not used; never present it as proven; a standard named theorem may be cited by name:",
      findings.map((f) => "- [" + (f.engine ? (f.computer ? "PROVED BY COMPUTER (interval arithmetic): in the solution say in one line that this part was verified by computer (máy chứng minh), do not invent a hand proof" : "PROVED by the engine's own strategy (" + f.how + "): write it as an ordinary proof from the outline below") : W[f.status]) + (f.closes ? "; with it the deduction engine proves the gap" : "") + "] " + f.statement + (f.use ? " — use: " + f.use : "") + src(f) + (f.proof ? "\n  PROOF:\n" + String(f.proof).split("\n").map((l) => "    " + l).join("\n") : "")).join("\n")
    ].join("\n");
  }
  const RESEARCH_MISSING = "If you still lack a fact, lemma, formula or known result to close one of these problems, end your reply with <missing>the exact statement you need</missing> (one tag each); it will be looked up.";

  // ---------- the loop: research the gap → repair with the findings → check again, until it passes or the budget ends ----------
  async function researchLoop(R, solution, research, resolveP, signal, mode) {
    const N = R.normal, S = researchState(R);
    S.loops++; S.stop = "";
    N.rounds.slice(0, -1).forEach((r) => { if (!r.gapsDone) researchGaps(R, N, r); });   // the rounds before: what survived a repair
    let rd = N.rounds[N.rounds.length - 1];
    while (rd.blocking.length) {
      if (signal.aborted) throw { code: "cancelled" };
      const gaps = researchGaps(R, N, rd);
      const fresh = gaps.filter((G) => !G.stuck);
      const pri = { missing: 0, step: 1, review: 2, goal: 3, numeric: 4 };
      let live = gaps.filter((G) => G.stuck && !G.open).sort((a, b) => pri[a.kind] - pri[b.kind]);
      let got = [];
      while (live.length && researchReady(R)) {
        const take = live.slice(0, RESEARCH.gapsPerRound);
        if (!researchFits(R, N, solution, rd.blocking, take.length, mode)) { S.stop = "budget"; break; }
        got = await researchStep(R, take, signal);
        if (got.length) break;
        live = live.filter((G) => !G.open);
      }
      if (S.stop === "budget") break;
      // research brought nothing (or there is no web): the engines' own strategies before anything is reported open
      if (!got.length && escalateReady(R)) got = await researchEscalate(R, gaps.filter((G) => G.stuck || G.kind === "numeric"), signal, mode);
      // nothing new to give the repair and no new problem to repair the ordinary way: what is left is open
      if (!got.length && !fresh.length) { S.stop = "open"; break; }
      if (!researchFits(R, N, solution, rd.blocking, 0, mode)) { S.stop = "budget"; break; }
      const snap = rSnap(R);
      N.missing = [];
      const fixed = await normalRepair(R, solution, rd.blocking, signal, { findings: researchCarry(R), missing: true });
      (N.cost.repair = N.cost.repair || []).push(rDiff(R, snap));
      S.repairs++;
      if (!fixed) { N.repairFailed = true; S.stop = "repair"; break; }
      solution = fixed; N.repaired = true; N.repairs = (N.repairs || 1) + 1;
      setRunSolution(R, solution, false);
      setRunBadge(R, "fixed", dl(R, "Đã sửa với tài liệu tìm được, đang kiểm lại", "Repaired with what research found, re-checking"));
      saveRunSoon(R);
      const s2 = rSnap(R);
      rd = await normalRound(R, solution, research, resolveP, signal);
      N.cost.round.push(rDiff(R, s2));
    }
    if (!rd.blocking.length) S.stop = "solved";
    // gaps still open at the end are reported as such (no fake proof)
    S.open = rd.blocking.length ? researchGapsOf(R, N, rd).map((g) => g.text.slice(0, 200)) : [];
    return solution;
  }

  // the lines of the checking panel
  function researchLines(R) {
    const S = R.research;
    if (!S || !(S.rounds || S.byTool || (S.esc && S.esc.tried))) return [];
    const W = { solved: dl(R, "đã giải quyết được mọi chỗ vướng", "every stuck point was resolved"), noweb: "", budget: dl(R, "dừng vì vòng tiếp theo không vừa ngân sách token", "stopped: the next round would not fit the token budget"), open: dl(R, "không tìm được gì mới cho những chỗ còn lại", "nothing new found for what is left"), repair: dl(R, "bản sửa không đọc được", "the repair could not be read") };
    const out = [S.searches || S.byTool ? "- " + dl(R, "Tìm tài liệu trong lúc giải: ", "Research while solving: ") + dl(R, S.searches + " lần tìm, " + S.found + " kết quả, " + S.verified + " được máy xác nhận, " + S.dropped.length + " bị bỏ vì sai, " + (S.repairs || 0) + " lần sửa", S.searches + " searches, " + S.found + " findings, " + S.verified + " confirmed by the engines, " + S.dropped.length + " dropped as false, " + (S.repairs || 0) + " repairs") + (S.byTool ? dl(R, " · " + BRAND + " tự tìm " + S.byTool + " lần", " · " + BRAND + " looked up " + S.byTool + " itself") : "") + (S.stop ? " — " + (W[S.stop] || S.stop) : "") : "- " + dl(R, "Trước khi bỏ cuộc (không có web): ", "Before giving up (no web): ") + dl(R, (S.repairs || 0) + " lần sửa", (S.repairs || 0) + " repairs") + (S.stop ? " — " + (W[S.stop] || S.stop) : "")];
    if (S.esc && S.esc.tried) out.push("  - " + dl(R, "Máy tự thử các cách của nó cho " + S.esc.tried + " chỗ vướng, chứng minh được " + S.esc.proved, "The engines' own strategies on " + S.esc.tried + " stuck point" + (S.esc.tried > 1 ? "s" : "") + ": " + S.esc.proved + " proved") + " (" + S.esc.seconds + " s)" + S.esc.claims.filter((c) => c.how).slice(0, 3).map((c) => "; " + rPlain(c.claim).slice(0, 60) + " — " + (c.how === "interval" ? dl(R, "máy chứng minh (số học khoảng)", "proved by computer (interval arithmetic)") : c.how)).join(""));
    S.dropped.slice(0, 3).forEach((d) => out.push("  - ✗ " + dl(R, "bỏ (máy kiểm thấy sai): ", "dropped (the engine found it false): ") + rPlain(d.statement).slice(0, 140) + (d.why ? " — " + d.why : "")));
    (S.open || []).slice(0, 3).forEach((t) => out.push("  - " + dl(R, "còn mở: ", "still open: ") + rPlain(t).slice(0, 160)));
    return out;
  }
  function researchRecord(S) {
    if (!S) return null;
    if (!S.searches && !S.rounds && !S.byTool && !(S.esc && S.esc.tried) && !S.repairs && (!S.stop || S.stop === "open")) return null;   // nothing happened (web off, nothing to try)
    return { esc: S.esc ? { tried: S.esc.tried, proved: S.esc.proved, seconds: S.esc.seconds, claims: S.esc.claims.slice(0, 6) } : null, searches: S.searches, cached: S.cached, readers: S.readers, rounds: S.rounds, repairs: S.repairs || 0, found: S.found, verified: S.verified, byTool: S.byTool || 0, stop: S.stop || "", dropped: S.dropped.slice(0, 6), open: (S.open || []).slice(0, 6), est: S.est.slice(-8),
      findings: S.findings.slice(0, 8).map((f) => ({ statement: f.statement.slice(0, 300), status: f.status, closes: !!f.closes, source: f.source || "" })) };
  }
