  // ---------- the geometry panel and figure ----------
  function renderGeometryPanel(R) {
    const ag = R && R.ag;
    el.geoPanel.hidden = !ag || (ag.status === "unsupported" && !!R.alg);
    if (el.geoPanel.hidden) return;
    const title = el.geoPanel.querySelector(".geo-status");
    const body = el.geoBody;
    body.innerHTML = "";
    const words = {
      working: ["", "Working…"], proven: ["ok", ag.value_deg ? "Angle certified" : ag.aux && ag.aux.length ? "Proved with " + ag.aux.length + " auxiliary point" + (ag.aux.length > 1 ? "s" : "") : "Proved"],
      not_proven: ["bad", "Not proved"], partial: ["", "Proved " + ((ag.goals || []).filter((g) => g.status === "proven").length) + " of " + ((ag.goals || []).length)],
      unsupported: ["", "Not a fit"], translate_failed: ["bad", "Couldn't translate"],
      engine_unavailable: ["bad", "Engine unavailable"], timeout: ["bad", "Timed out"]
    }[ag.status] || ["", ag.status];
    title.className = "badge geo-status " + words[0];
    title.textContent = words[1];
    const say = (md) => { const d = document.createElement("div"); d.className = "md"; setMD(d, md); body.appendChild(d); };
    if (ag.status === "working") { say(BRAND + " is translating the problem into AlphaGeometry 2's language, then the engine runs here in your browser."); return; }
    if (ag.status === "unsupported") { say("This problem isn't the kind AlphaGeometry 2 handles, so it was solved without it. " + (ag.message || "")); return; }
    if (ag.status === "translate_failed" || ag.status === "engine_unavailable" || ag.status === "timeout") { say((ag.message || "") + " The problem was still solved and checked as usual."); }
    if (ag.coords) body.appendChild(drawFigure(ag));
    if (ag.form && ag.form.plain) say("**What the engine checked:** " + ag.form.plain);
    if (ag.goals && (ag.goals.length > 1 || (ag.skipped || []).length)) {
      const box = document.createElement("div");
      box.className = "geo-claims";
      box.innerHTML = '<p class="label">Each part, checked by the engine</p><ul></ul>';
      const ul = box.querySelector("ul");
      ag.goals.forEach((g) => {
        const li = document.createElement("li");
        const ok = g.status === "proven";
        li.innerHTML = '<span class="badge"></span> <span class="md"></span>';
        li.querySelector(".badge").className = "badge " + (ok ? "ok" : "bad");
        li.querySelector(".badge").className = "badge " + (ok ? "ok" : g.verified ? "" : "bad");
        li.querySelector(".badge").textContent = ok ? (g.value_deg ? "Angle = " + g.value_deg + "°" : g.method === "coords" ? "Proved (coordinates)" : g.method === "exact" ? "True (exact check)" : g.method === "chain" ? "Proved (lemmas)" : g.method === "porism" ? "Proved (porism)" : g.aux && g.aux.length ? "Proved (aux)" : "Proved") : g.verified ? "True (30-digit check)" : "Not proved";
        setMD(li.querySelector(".md"), (g.part ? "**" + g.part + ")** " : "") + (g.say || "") + " `" + g.pred + "`", true);
        ul.appendChild(li);
      });
      (ag.skipped || []).forEach((x) => {
        const li = document.createElement("li");
        li.innerHTML = '<span class="badge"></span> <span class="md"></span>';
        li.querySelector(".badge").textContent = "Algebra engine";
        setMD(li.querySelector(".md"), (x.part ? "**" + x.part + ")** " : "") + "can't be written for AlphaGeometry 2" + (x.why ? " (" + x.why + ")" : "") + ", so it goes to the algebra engine.", true);
        ul.appendChild(li);
      });
      body.appendChild(box);
    }
    if ((ag.goals || []).some((g) => g.method === "coords")) say("Where AlphaGeometry 2 found no synthetic proof, the algebra engine proved the statement exactly with symbolic coordinates (marked “Proved (coordinates)”). The written solution still gives a proof by reasoning.");
    if ((ag.goals || []).some((g) => g.method === "exact")) say("“True (exact check)”: the figure was rebuilt at random positions in exact arithmetic (integers modulo a large prime) and the statement held every time; a false statement would pass with probability below 10⁻³⁰. No synthetic proof was found by the engine; the written solution gives one.");
    (ag.goals || []).filter((g) => g.method === "porism" && g.porism && (g.porism.parts || []).length).forEach((g) => {
      const vi = uiVi(), d = document.createElement("details");
      d.className = "geo-claims";
      d.innerHTML = "<summary></summary><p class=\"footnote\"></p>";
      d.querySelector("summary").textContent = (vi ? "Chứng minh do porism tìm ra" : "Proof found by porism") + (g.part ? (vi ? ", câu " : ", part ") + g.part : "");
      d.querySelector("p").textContent = vi ? "porism là một chương trình chứng minh hình học khác, chạy ngay trong trình duyệt. Từng dòng đã được kiểm tra riêng trên các hình ngẫu nhiên. ∡ là góc giữa hai đường thẳng (tính theo modulo 180°)."
        : "porism is a second geometry prover that runs in your browser. Every line was checked on its own on random figures. ∡ is the angle between two lines (modulo 180°).";
      g.porism.parts.forEach((p) => {
        const ul = document.createElement("ul");
        (p.points || []).concat(p.short ? [vi ? "Các ý chính của một chứng minh " + p.total + " bước:" : "The key facts of a proof of " + p.total + " steps:"] : [], p.lines || []).forEach((t) => { const li = document.createElement("li"); li.textContent = t; ul.appendChild(li); });
        d.appendChild(ul);
      });
      body.appendChild(d);
    });
    if ((ag.goals || []).some((g) => g.exactFalse)) say("A part marked “Not proved” failed at random figures of this construction: it held only in the drawn figure, so the translation (or the statement) is suspect.");
    if ((ag.lemmas || []).length) {
      const box = document.createElement("div");
      box.className = "geo-claims";
      box.innerHTML = '<p class="label">Lemmas found in the figure (true at every random figure, not immediate from the givens)</p><ul></ul>';
      const ul = box.querySelector("ul");
      ag.lemmas.slice(0, 8).forEach((l) => { const li = document.createElement("li"); li.className = "md"; setMD(li, l.text + (l.pred ? " `" + l.pred + "`" : ""), true); ul.appendChild(li); });
      body.appendChild(box);
    }
    (ag.goals || []).filter((g) => g.chain && (g.chain.steps || []).length).forEach((g) => {
      say("**Synthetic route" + (g.part ? " for part " + g.part : "") + "** (" + (g.chain.status === "synthetic" ? "every step derived by the engine" : "steps marked open are true but not derived") + "): " +
        g.chain.steps.map((st, i) => (i + 1) + ". " + st.text + (st.by === "open" ? " (open)" : st.by === "aux" ? " (with an auxiliary point)" : "")).join("; ") + "; then the goal.");
    });
    if ((ag.goals || []).some((g) => g.verified && g.status !== "proven")) say("“True (30-digit check)”: the statement holds at random figures to more than 22 digits, which makes it almost certainly true, but no proof was found.");
    if (ag.timeLimited) say("The figure is large, so the engine stopped at its time limit. Parts marked “Not proved” may still be true; the written proof covers them.");
    if (ag.status === "partial") say("The engine proved the parts marked above. The solution builds on them and proves the rest by hand.");
    if (ag.status === "proven" && ag.goals && ag.goals.length > 1) say("The engine proved every part it could express" + ((ag.aux || []).length ? ", using the auxiliary points below where needed." : (ag.goals || []).some((g) => g.method === "porism") ? "." : " from the givens alone."));
    else if (ag.status === "proven") say(ag.value_deg ? "The engine certified the angle **" + ag.value_deg + "°** (measured between lines, so it may be written as 180° minus this)." : (ag.goals || []).some((g) => g.method === "porism") ? "The engine proved the statement (porism, below)." : ag.aux.length ? "The givens alone weren't enough. With the auxiliary points below, the engine proved the statement. The solution below is built around them." : "The engine proved the statement from the givens alone." + (ag.seconds != null ? " (" + ag.seconds + " s)" : ""));
    if (ag.status === "not_proven") say("The engine couldn't finish the proof" + (ag.auto ? ", even after trying " + ag.auto.tried + " standard auxiliary points" : "") + (R.quick ? "" : (ag.auto ? " and" : ", even after") + " " + BRAND + "'s proposals") + ". That doesn't make the statement false; the solution was checked in the usual way.");
    (ag.aux || []).forEach((a, i) => {
      const d = document.createElement("div");
      d.className = "geo-aux";
      d.innerHTML = '<span class="label"></span><div class="md"></div>';
      d.querySelector(".label").textContent = "Auxiliary point" + (a.points.length > 1 ? "s " : " ") + a.points.join(", ").toUpperCase() + (a.forPart ? " · part " + a.forPart : "") + (a.auto ? " · found by the engine's own search" + (ag.auto ? " (" + ag.auto.tried + " tried)" : "") : " · proposed by " + BRAND);
      setMD(d.querySelector(".md"), (a.why || "") + "\n\n`" + a.facts + "`");
      body.appendChild(d);
    });
    if (ag.claims && ag.claims.length) {
      const box = document.createElement("div");
      box.className = "geo-claims";
      const nF = ag.claims.filter((c) => c.result === "follows").length, nX = ag.claims.filter((c) => c.result === "false").length;
      box.innerHTML = '<p class="label"></p><ul></ul>';
      box.querySelector(".label").textContent = "Steps of the written proof, checked by the engine: " + nF + " of " + ag.claims.length + " derived" + (nX ? ", " + nX + " false" : "");
      const ul = box.querySelector("ul");
      const mark = { follows: ["ok", "Derived"], unconfirmed: ["", "True in the figure, not derived"], false: ["bad", "False in the figure"] };
      ag.claims.forEach((c) => {
        const li = document.createElement("li");
        const m = mark[c.result] || ["", "Couldn't check"];
        li.innerHTML = '<span class="badge"></span> <span class="md"></span>';
        li.querySelector(".badge").className = "badge " + m[0];
        li.querySelector(".badge").textContent = m[1];
        setMD(li.querySelector(".md"), (c.step ? "**" + c.step + ":** " : "") + (c.say || "") + " `" + c.pred + "`", true);
        ul.appendChild(li);
      });
      body.appendChild(box);
    }
    if (ag.form) {
      const det = document.createElement("details");
      det.className = "fold";
      det.innerHTML = '<summary>Formal statement in AlphaGeometry 2’s language</summary><pre class="geo-pre"></pre>';
      det.querySelector("pre").textContent = "Facts: " + ag.form.facts + "\n" + (ag.goals && ag.goals.length ? "Goals:\n" + ag.goals.map((g) => "  " + (g.part ? g.part + ") " : "") + g.pred).join("\n") : "Goal:  " + ag.form.goal) + ((ag.aux || []).length ? "\nAuxiliary: " + ag.aux.map((a) => a.facts).join(", ") : "");
      body.appendChild(det);
    }
  }
  // ---------- interactive figures: zoom, pan, and drag points like GeoGebra ----------
  // A figure is built from point definitions (NAME = helper(args)). Free points can be dragged,
  // points on a line or circle slide along it, and everything built from them follows.
  document.addEventListener("pointerdown", (ev) => {
    document.querySelectorAll(".geo-figwrap.active").forEach((w) => { if (!w.contains(ev.target)) w.classList.remove("active"); });
  }, true);
  function drawFigure(ag, caption) {
    const ns = "http://www.w3.org/2000/svg";
    const vi = /Vietnamese/.test((selRun && selRun.ctx && selRun.ctx.lang) || "") || (el.lang && el.lang.value === "vi");
    const auxNames = new Set((ag.aux || []).flatMap((a) => a.points));
    const trace = ag.trace || [];
    // Definitions: from a figure block, or rebuilt from the engine's construction.
    let defs = ag.defs || null;
    if (!defs && ag.form && ag.form.construction) {
      const txt = [ag.form.construction].concat((ag.aux || []).map((a) => a.construction || "")).join("\n");
      const f = parseFigureSpec(txt);
      const want = Object.keys(ag.coords || {});
      if (!f.errors.length && want.every((n) => f.coords[n] && Math.hypot(f.coords[n][0] - ag.coords[n][0], f.coords[n][1] - ag.coords[n][1]) < 1e-6 * (1 + Math.hypot(ag.coords[n][0], ag.coords[n][1])))) defs = f.defs;
    }
    let C = Object.assign({}, ag.coords);
    const C0 = JSON.parse(JSON.stringify(C));
    const defs0 = defs ? JSON.parse(JSON.stringify(defs)) : null;
    const names = Object.keys(C);
    const spec = [{ s: (ag.form && ag.form.draw && ag.form.draw.trim()) ? ag.form.draw : names.slice(0, 3).map((n, i, arr) => "seg " + n + " " + arr[(i + 1) % arr.length]).join("; "), aux: false }]
      .concat((ag.aux || []).map((a) => ({ s: a.draw || "", aux: true })));
    const items = [];
    spec.forEach(({ s, aux }) => String(s || "").split(/[;\n]+/).map((x) => x.trim().split(/\s+/)).forEach((t) => { if (t[0]) items.push({ t, aux }); }));
    // points the proof says are collinear: one emphasised line through all of them
    ((ag.form && ag.form.goals) || []).forEach((g) => {
      const t = String((g && g.pred) || g || "").trim().split(/\s+/);
      if (t[0] === "coll" && t.length >= 4 && !items.some(({ t: u }) => u[0] === "line" && t.slice(1).every((n) => u.includes(n)))) items.push({ t: ["line"].concat(t.slice(1)), aux: false });
    });
    const userMarks = [];
    const dragKind = (d) => !d ? null
      : (d.fn === "P" || d.fn === "Pt") && typeof d.args[0] === "number" && typeof d.args[1] === "number" ? "free"
      : (d.fn === "onseg" || d.fn === "OnLine") && typeof d.args[2] === "number" ? "line"
      : (d.fn === "polar" || d.fn === "OnCircle" || d.fn === "rotdeg" || d.fn === "Rotate") && typeof d.args[2] === "number" ? "circle" : null;
    const defOf = (n) => defs && defs.find((d) => d.name === n);
    const movable = (n) => !!dragKind(defOf(n));

    // ----- which points are connected to the drawing; the others get the lines they come from, or stay hidden
    const DRAWN = ["seg", "dash", "line", "circle", "circle3", "right", "tick", "angle"];
    const connected = new Set();
    items.forEach(({ t }) => { if (DRAWN.includes(t[0])) t.slice(1).forEach((n) => { if (C[n] !== undefined) connected.add(n); }); });
    // where a point comes from, as world-coordinate lines/circles (recomputed after every drag)
    function supportOf(n) {
      const d = defOf(n);
      if (!d) return null;
      const P = (a) => (typeof a === "number" ? null : C[a]);
      const A = d.args.map(P), X = C[n];
      const line = (...pts) => {
        // one segment covering all the points on a line
        const q = pts.filter(Boolean); if (q.length < 2) return null;
        const u = [q[1][0] - q[0][0], q[1][1] - q[0][1]];
        const t = q.map((p) => (p[0] - q[0][0]) * u[0] + (p[1] - q[0][1]) * u[1]);
        const lo = q[t.indexOf(Math.min(...t))], hi = q[t.indexOf(Math.max(...t))];
        return { type: "seg", a: lo, b: hi };
      };
      const circ = (o, through) => (o && through ? { type: "circle", o, r: Math.hypot(through[0] - o[0], through[1] - o[1]) } : null);
      const f = d.fn;
      let out = [];
      if (/^(foot|Foot)$/.test(f)) out = [line(A[0], X), line(A[1], A[2], X)];
      else if (/^(inter|LL)$/.test(f)) out = [line(A[0], A[1], X), line(A[2], A[3], X)];
      else if (/^(mid|Mid|onseg|OnLine)$/.test(f)) out = [line(A[0], A[1], X)];
      else if (/^(reflect|Reflect)$/.test(f)) out = [line(A[0], X), line(A[1], A[2])];
      else if (/^(reflect_pt|ReflectPoint)$/.test(f)) out = [line(A[0], A[1], X)];
      else if (/^(other_lc|LCOther|line_circle|LC)$/.test(f)) out = [line(A[0], A[1], X), f === "other_lc" ? circ(A[2], A[0]) : circ(A[2], A[3])];
      else if (/^(other_cc)$/.test(f)) out = [circ(A[0], A[2]), circ(A[1], A[2])];
      else if (/^(CC|CCOther)$/.test(f)) out = [circ(A[0], A[1]), circ(A[2], A[3])];
      else if (/^(circumcenter|Circumcenter)$/.test(f)) out = [circ(X, A[0])];
      else if (/^(orthocenter|Orthocenter)$/.test(f)) { try { out = [line(A[0], FIG_HELPERS.foot(A[0], A[1], A[2]), X), line(A[1], FIG_HELPERS.foot(A[1], A[0], A[2]), X)]; } catch (e) { out = []; } }
      else if (/^(centroid|Centroid)$/.test(f)) out = [line(A[0], FIG_HELPERS.mid(A[1], A[2]), X), line(A[1], FIG_HELPERS.mid(A[0], A[2]), X)];
      else if (/^(incenter|Incenter|Excenter)$/.test(f)) out = [line(A[0], X), line(A[1], X)];
      else if (/^(Bisector)$/.test(f)) out = [line(A[1], X)];
      else if (/^(rotdeg|Rotate)$/.test(f)) out = [line(A[1], A[0]), line(A[1], X)];
      else if (/^(polar|OnCircle)$/.test(f)) out = [circ(A[0], X)];
      else if (/^(Translate)$/.test(f)) out = [line(A[0], X), line(A[1], A[2])];
      else if (/^(PerpPoint)$/.test(f)) out = [line(A[0], X), line(A[1], A[2])];
      else if (/^(tangent_pt|Tangent)$/.test(f)) out = [line(A[0], X), line(A[1], X)];
      out = out.filter(Boolean);
      return out.length ? out : null;
    }
    const orphanShown = (n) => !connected.has(n) && !!supportOf(n);
    const visible = (n) => C[n] && (connected.has(n) || orphanShown(n) || auxNames.has(n));

    // ----- view: world point at the centre and pixels per unit (uniform, so circles stay round)
    const W = 520;
    function circleOf(t) {
      if (t[0] === "circle" && C[t[1]] && C[t[2]]) return [C[t[1]], Math.hypot(C[t[2]][0] - C[t[1]][0], C[t[2]][1] - C[t[1]][1])];
      if (t[0] === "circle3" && C[t[1]] && C[t[2]] && C[t[3]]) { try { const o = FIG_HELPERS.circumcenter(C[t[1]], C[t[2]], C[t[3]]); return [o, Math.hypot(C[t[1]][0] - o[0], C[t[1]][1] - o[1])]; } catch (e) { return null; } }
      return null;
    }
    function bounds() {
      let pts = names.filter(visible).map((n) => C[n]);
      if (!pts.length) pts = names.map((n) => C[n]);
      // frame the main part of the figure: points far from the rest (an intersection near infinity)
      // are left outside the first view; zooming out shows them
      const med = (arr) => { const a = arr.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
      const mx = med(pts.map((p) => p[0])), my = med(pts.map((p) => p[1]));
      const rad = med(pts.map((p) => Math.hypot(p[0] - mx, p[1] - my))) || 1;
      const core = pts.filter((p) => Math.hypot(p[0] - mx, p[1] - my) <= 3.2 * rad);
      if (core.length >= 3) pts = core;
      const cr = Math.max(...pts.map((p) => Math.hypot(p[0] - mx, p[1] - my)));
      pts = pts.concat(trace);
      items.forEach(({ t }) => { const c = circleOf(t); if (c && isFinite(c[1]) && c[1] < 3 * cr && Math.hypot(c[0][0] - mx, c[0][1] - my) < 3 * cr) pts.push([c[0][0] - c[1], c[0][1] - c[1]], [c[0][0] + c[1], c[0][1] + c[1]]); });
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    }
    const [bx0, bx1, by0, by1] = bounds();
    const spanX = Math.max(bx1 - bx0, 1e-6), spanY = Math.max(by1 - by0, 1e-6);
    const H = Math.round(Math.max(280, Math.min(520, W * spanY / spanX)));
    const fit = () => ({ cx: (bx0 + bx1) / 2, cy: (by0 + by1) / 2, s: Math.min(W / (spanX * 1.18), H / (spanY * 1.18)) });
    let view = fit();
    const sx = (x) => W / 2 + (x - view.cx) * view.s;
    const sy = (y) => H / 2 - (y - view.cy) * view.s;
    const wx = (px) => view.cx + (px - W / 2) / view.s;
    const wy = (py) => view.cy - (py - H / 2) / view.s;
    const S = (p) => [sx(p[0]), sy(p[1])];

    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("class", "geo-fig interactive");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Figure with points " + names.join(", "));
    let TARGET = null;
    const add = (tagName, attrs, parent) => { const e = document.createElementNS(ns, tagName); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); (parent || TARGET || svg).appendChild(e); return e; };
    const figId = "fig" + Math.random().toString(36).slice(2, 8);
    const label = (n) => (ag.keepCase ? n : n.toUpperCase());

    // ----- marks: equal segments (ticks), equal angles (arcs), right angles
    function drawTicks(a, b, k, cls) {
      const A = S(a), B = S(b), m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 8) return;
      const u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], nv = [-u[1], u[0]];
      for (let i = 0; i < k; i++) {
        const off = (i - (k - 1) / 2) * 4.5, c = [m[0] + u[0] * off, m[1] + u[1] * off];
        add("line", { x1: c[0] - nv[0] * 6, y1: c[1] - nv[1] * 6, x2: c[0] + nv[0] * 6, y2: c[1] + nv[1] * 6, class: "geo-mark " + cls });
        markSegs.push([[c[0] - nv[0] * 6, c[1] - nv[1] * 6], [c[0] + nv[0] * 6, c[1] + nv[1] * 6]]);
      }
    }
    function drawArc(p1, v, p2, k, cls) {
      const V = S(v), a1 = Math.atan2(S(p1)[1] - V[1], S(p1)[0] - V[0]), a2 = Math.atan2(S(p2)[1] - V[1], S(p2)[0] - V[0]);
      let dl = a2 - a1; while (dl > Math.PI) dl -= 2 * Math.PI; while (dl <= -Math.PI) dl += 2 * Math.PI;
      for (let i = 0; i < k; i++) {
        const r = 15 + i * 4;
        const s = [V[0] + r * Math.cos(a1), V[1] + r * Math.sin(a1)], e = [V[0] + r * Math.cos(a1 + dl), V[1] + r * Math.sin(a1 + dl)];
        add("path", { d: "M" + s[0] + " " + s[1] + " A" + r + " " + r + " 0 0 " + (dl > 0 ? 1 : 0) + " " + e[0] + " " + e[1], class: "geo-mark " + cls });
        markSegs.push([s, [V[0] + r * Math.cos(a1 + dl / 2), V[1] + r * Math.sin(a1 + dl / 2)]], [[V[0] + r * Math.cos(a1 + dl / 2), V[1] + r * Math.sin(a1 + dl / 2)], e]);
      }
    }
    let rightVerts = [], markSegs = [];
    function drawRight(v, p1, p2, cls) {
      const V = S(v), a = [S(p1)[0] - V[0], S(p1)[1] - V[1]], b = [S(p2)[0] - V[0], S(p2)[1] - V[1]];
      const la = Math.hypot(a[0], a[1]), lb = Math.hypot(b[0], b[1]);
      if (la < 1 || lb < 1) return;
      // size: about a fifth of the shorter side, between 6 and 12 px, and small enough not to touch another right angle
      let k = Math.max(6, Math.min(12, 0.22 * Math.min(la, lb)));
      rightVerts.forEach((q) => { const d = Math.hypot(q[0] - V[0], q[1] - V[1]); if (d > 0.5) k = Math.min(k, Math.max(4.5, 0.4 * d)); });
      rightVerts.push(V);
      const u = [a[0] / la * k, a[1] / la * k], w = [b[0] / lb * k, b[1] / lb * k];
      const c1 = [V[0] + u[0], V[1] + u[1]], c2 = [V[0] + u[0] + w[0], V[1] + u[1] + w[1]], c3 = [V[0] + w[0], V[1] + w[1]];
      add("polygon", { points: [V, c1, c2, c3].map((q) => q.join(",")).join(" "), class: "geo-right " + cls });
      markSegs.push([c1, c2], [c2, c3]);
    }
    function drawMark(t, cls) {
      const n = (i) => C[t[i]];
      if (t[0] === "right" && n(1) && n(2) && n(3)) drawRight(n(1), n(2), n(3), cls);
      else if (t[0] === "tick" && n(1) && n(2)) drawTicks(n(1), n(2), Math.max(1, Math.min(4, parseInt(t[3], 10) || 1)), cls);
      else if (t[0] === "angle" && n(1) && n(2) && n(3)) drawArc(n(1), n(2), n(3), Math.max(1, Math.min(4, parseInt(t[4], 10) || 1)), cls);
    }

    // ----- labels placed where they collide least with points, lines and other labels
    function placeLabels(segsPx, circlesPx) {
      const vis = names.filter(visible);
      const P = vis.map((n) => S(C[n]));
      const cx0 = P.reduce((q, p) => q + p[0], 0) / Math.max(1, P.length), cy0 = P.reduce((q, p) => q + p[1], 0) / Math.max(1, P.length);
      const placed = [];
      const distSeg = (p, a, b) => { const vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy || 1; let t = ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy); };
      const segsCross = (a, b, c, d) => { const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b); };
      // gap between a segment and the label's box (0 when the segment passes through it)
      const segBox = (a, b, bx) => {
        const [x0, y0, x1, y1] = bx;
        const inside = (q) => q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1;
        if (inside(a) || inside(b)) return 0;
        const cs = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
        for (let i = 0; i < 4; i++) if (segsCross(a, b, cs[i], cs[(i + 1) % 4])) return 0;
        return Math.min(...cs.map((q) => distSeg(q, a, b)), distSeg(a, cs[0], cs[1]), distSeg(a, cs[1], cs[2]), distSeg(a, cs[2], cs[3]), distSeg(a, cs[3], cs[0]), distSeg(b, cs[0], cs[1]), distSeg(b, cs[1], cs[2]), distSeg(b, cs[2], cs[3]), distSeg(b, cs[3], cs[0]));
      };
      const circBox = (o, r, bx) => {
        const [x0, y0, x1, y1] = bx;
        const nx = Math.max(x0, Math.min(o[0], x1)), ny = Math.max(y0, Math.min(o[1], y1));
        const dmin = Math.hypot(nx - o[0], ny - o[1]);
        const dmax = Math.max(...[[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((q) => Math.hypot(q[0] - o[0], q[1] - o[1])));
        if (dmin <= r && r <= dmax) return 0;
        return r < dmin ? dmin - r : r - dmax;
      };
      const obst = segsPx.concat(markSegs);
      const GAP = 6;                                   // wanted clearance between a label and any line, px
      // the most crowded points choose first
      const crowd = P.map((p) => obst.filter(([a, b]) => distSeg(p, a, b) < 22).length + circlesPx.filter(([o, rr]) => Math.abs(Math.hypot(p[0] - o[0], p[1] - o[1]) - rr) < 22).length);
      const order = vis.map((_, i) => i).sort((i, j) => crowd[j] - crowd[i]);
      const out = new Array(vis.length);
      order.forEach((i) => {
        const n = vis[i], p = P[i], w = (7.6 * label(n).length + 4) * fs / 14, h = 12 * fs / 14;
        let best = null;
        for (const r of [9, 13, 18, 24, 31]) for (let k = 0; k < 16; k++) {
          const ang = k * Math.PI / 8, c = [p[0] + Math.cos(ang) * (r + w / 2), p[1] + Math.sin(ang) * (r + h / 2)];
          const bx = [c[0] - w / 2, c[1] - h / 2, c[0] + w / 2, c[1] + h / 2];
          let score = r * 0.12;
          P.forEach((q, j) => { const dx = Math.max(bx[0] - q[0], 0, q[0] - bx[2]), dy = Math.max(bx[1] - q[1], 0, q[1] - bx[3]); const d = Math.hypot(dx, dy); if (d < 5) score += j === i ? 40 : 18; });
          placed.forEach((b) => { if (!(bx[2] + 2 < b[0] || b[2] + 2 < bx[0] || bx[3] + 1 < b[1] || b[3] + 1 < bx[1])) score += 25; });
          obst.forEach(([a, b]) => { const d = segBox(a, b, bx); if (d < GAP) score += d <= 0.01 ? 14 : (GAP - d) * 1.6; });
          circlesPx.forEach(([o, rr]) => { const d = circBox(o, rr, bx); if (d < GAP) score += d <= 0.01 ? 10 : (GAP - d) * 1.2; });
          const away = (c[0] - p[0]) * (p[0] - cx0) + (c[1] - p[1]) * (p[1] - cy0);
          score -= Math.sign(away) * 0.6;
          if (bx[0] < 2 || bx[2] > W - 2 || bx[1] < 2 || bx[3] > H - 2) score += 30;
          if (!best || score < best.score) best = { score, c, bx };
        }
        placed.push(best.bx);
        out[i] = { n, x: best.c[0], y: best.c[1] + 4.2 * fs / 14 };
      });
      return out;
    }

    let selPts = [], fs = 14, hl = [];
    const lc = {}; names.forEach((n) => { lc[n.toLowerCase()] = n; });
    function render() {
      // keep labels readable when the figure is shown small (phones)
      const shown = svg.getBoundingClientRect().width;
      fs = shown ? Math.min(22, Math.max(14, 14 * 0.78 * W / shown)) : 14;
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      add("rect", { x: 0, y: 0, width: W, height: H, class: "geo-bg" });
      const main = scene(false);
      magnifier(main);
    }
    // ----- magnifier: where points crowd together (closer than ~20 px), an enlarged inset of that spot
    // with its own labels and marks, placed in the emptiest corner and linked to the spot
    function magnifier(main) {
      const vis = names.filter(visible).map((n) => [n, S(C[n])]);
      let pair = null;
      for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
        const d = Math.hypot(vis[i][1][0] - vis[j][1][0], vis[i][1][1] - vis[j][1][1]);
        if (d > 0.5 && d < 20 && (!pair || d < pair.d)) pair = { d, a: vis[i][1], b: vis[j][1] };
      }
      if (!pair) return;
      const mid = [(pair.a[0] + pair.b[0]) / 2, (pair.a[1] + pair.b[1]) / 2];
      const members = vis.filter(([, q]) => Math.hypot(q[0] - mid[0], q[1] - mid[1]) < 28).map(([, q]) => q);
      const cc = [members.reduce((t, q) => t + q[0], 0) / members.length, members.reduce((t, q) => t + q[1], 0) / members.length];
      const rho = Math.max(10, ...members.map((q) => Math.hypot(q[0] - cc[0], q[1] - cc[1]))) + 8;
      const R = Math.round(Math.min(92, 0.17 * Math.min(W, H) + 8));
      let mag = Math.max(2.2, Math.min(6, 62 / pair.d));
      mag = Math.min(mag, 0.78 * R / rho);
      if (mag < 1.8) return;
      // emptiest place for the inset that doesn't cover the spot itself
      const distSeg = (p, a, b) => { const vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy || 1; let t = ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy); };
      const m = R + 6;
      const spots = [[m, m], [W - m, m], [m, H - m], [W - m, H - m], [m, H / 2], [W - m, H / 2], [W / 2, m], [W / 2, H - m]];
      let best = null;
      spots.forEach((c) => {
        if (Math.hypot(c[0] - cc[0], c[1] - cc[1]) < R + rho + 12) return;
        let score = 0;
        main.segsPx.forEach(([a, b]) => { if (distSeg(c, a, b) < R) score += 3; });
        main.circlesPx.forEach(([o, r]) => { if (Math.abs(Math.hypot(c[0] - o[0], c[1] - o[1]) - r) < R) score += 2; });
        vis.forEach(([, q]) => { if (Math.hypot(q[0] - c[0], q[1] - c[1]) < R + 14) score += 8; });
        score += Math.hypot(c[0] - cc[0], c[1] - cc[1]) * 0.01;
        if (!best || score < best.score) best = { score, c };
      });
      if (!best) return;
      const L = best.c;
      // the spot and the link to the inset
      const u = [L[0] - cc[0], L[1] - cc[1]], ul = Math.hypot(u[0], u[1]) || 1;
      add("circle", { cx: cc[0], cy: cc[1], r: rho, class: "geo-lens-src" });
      add("line", { x1: cc[0] + u[0] / ul * rho, y1: cc[1] + u[1] / ul * rho, x2: L[0] - u[0] / ul * R, y2: L[1] - u[1] / ul * R, class: "geo-lens-src" });
      // the inset: the same scene drawn again around the spot, clipped to a circle
      const defsEl = add("defs", {});
      const clip = add("clipPath", { id: figId + "lens" }, defsEl);
      add("circle", { cx: L[0], cy: L[1], r: R }, clip);
      const g = add("g", { "clip-path": "url(#" + figId + "lens)", class: "geo-lens" });
      const saved = view, savedFs = fs;
      const cw = [wx(cc[0]), wy(cc[1])];
      const s2 = view.s * mag;
      view = { cx: cw[0] - (L[0] - W / 2) / s2, cy: cw[1] + (L[1] - H / 2) / s2, s: s2 };
      TARGET = g;
      try {
        add("circle", { cx: L[0], cy: L[1], r: R, class: "geo-bg" });
        scene(true);
      } finally { TARGET = null; view = saved; fs = savedFs; }
      add("circle", { cx: L[0], cy: L[1], r: R, class: "geo-lens-ring" });
      const below = L[1] + R + 14 < H;
      const tag = add("text", { x: L[0], y: below ? L[1] + R + 13 : L[1] - R - 5, class: "geo-lens-tag", "text-anchor": "middle" });
      tag.textContent = "×" + (Math.round(mag * 10) / 10);
    }
    function scene(lens) {
      const segsPx = [], circlesPx = [];
      rightVerts = []; markSegs = [];
      let circleNo = 0;
      // support lines for points that would otherwise come from nowhere
      names.forEach((n) => {
        if (!C[n] || connected.has(n)) return;
        (supportOf(n) || []).forEach((o) => {
          if (o.type === "seg") { const a = S(o.a), b = S(o.b); add("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: "geo-line support" }); segsPx.push([a, b]); }
          else if (o.type === "circle" && isFinite(o.r)) { const c = S(o.o); add("circle", { cx: c[0], cy: c[1], r: o.r * view.s, class: "geo-line support" }); circlesPx.push([c, o.r * view.s]); }
        });
      });
      items.forEach(({ t, aux }) => {
        if ((t[0] === "seg" || t[0] === "dash") && C[t[1]] && C[t[2]]) {
          const a = S(C[t[1]]), b = S(C[t[2]]);
          add("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: t[0] === "dash" ? "geo-line dash" : "geo-line" + (aux ? " aux" : "") });
          segsPx.push([a, b]);
        } else if (t[0] === "line") {
          // collinear points: one line from the first to the last point along it, a little longer at both ends
          const Q = t.slice(1).map((n) => C[n]).filter(Boolean).map(S);
          if (Q.length >= 2) {
            let a = Q[0], b = Q[1], L = 0;
            Q.forEach((x) => Q.forEach((y) => { const d = Math.hypot(x[0] - y[0], x[1] - y[1]); if (d > L) { L = d; a = x; b = y; } }));
            if (L > 1) {
              const e = Math.min(14, 0.12 * L), u = [(b[0] - a[0]) / L * e, (b[1] - a[1]) / L * e];
              const A = [a[0] - u[0], a[1] - u[1]], B = [b[0] + u[0], b[1] + u[1]];
              add("line", { x1: A[0], y1: A[1], x2: B[0], y2: B[1], class: "geo-line coll" });
              segsPx.push([A, B]);
            }
          }
        } else if (t[0] === "circle" || t[0] === "circle3") {
          const c = circleOf(t);
          // each circle its own line style (solid, dashed, dotted, dash-dot) so they can be told apart
          if (c && isFinite(c[1])) { const o = S(c[0]); add("circle", { cx: o[0], cy: o[1], r: c[1] * view.s, class: "geo-line circ cs" + (circleNo++ % 4) + (aux ? " aux" : "") }); circlesPx.push([o, c[1] * view.s]); }
        }
      });
      if (trace.length > 1) add("polyline", { points: trace.map((p) => sx(p[0]) + "," + sy(p[1])).join(" "), class: "geo-line aux trace" });
      items.forEach(({ t }) => drawMark(t, ""));
      userMarks.forEach((t) => drawMark(t, "user"));
      // highlighted objects for the step being explained (signalling)
      hl.forEach((t) => {
        const P = t.slice(1).map((n) => C[lc[n.toLowerCase()]]);
        if (P.some((q) => !q)) return;
        if (t[0] === "seg" || t[0] === "line") { const a = S(P[0]), b = S(P[1]); add("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: "geo-hl" }); }
        else if (t[0] === "point") { const a = S(P[0]); add("circle", { cx: a[0], cy: a[1], r: 8, class: "geo-hl ring" }); }
        else if (t[0] === "circle" && P.length >= 2) { const o = S(P[0]); add("circle", { cx: o[0], cy: o[1], r: Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) * view.s, class: "geo-hl" }); }
        else if (t[0] === "angle" && P.length >= 3) drawArc(P[0], P[1], P[2], 1, "hl");
        else if ((t[0] === "tri" || t[0] === "poly") && P.length >= 3) add("polygon", { points: P.map((q) => S(q).join(",")).join(" "), class: "geo-hl fill" });
      });
      names.forEach((n) => {
        if (!visible(n)) return;
        const [x, y] = S(C[n]);
        const mv = movable(n) && !mode;
        if (mv && !lens) add("circle", { cx: x, cy: y, r: 9, class: "geo-halo", "data-pt": n });
        add("circle", { cx: x, cy: y, r: mv ? 4.2 : 3, class: "geo-pt" + (auxNames.has(n) ? " aux" : "") + (mv ? " free" : "") + (selPts.includes(n) ? " sel" : ""), "data-pt": lens ? "" : n });
      });
      placeLabels(segsPx, circlesPx).forEach(({ n, x, y }) => {
        const tx = add("text", { x, y: y + (fs - 14) * 0.35, class: "geo-lbl" + (auxNames.has(n) ? " aux" : ""), "text-anchor": "middle", "font-size": fs });
        tx.textContent = label(n);
      });
      return { segsPx, circlesPx };
    }

    // ----- recompute everything from the (changed) definitions
    function recompute(trialDefs) {
      const out = {};
      for (const d of trialDefs) {
        const fn = FIG_HELPERS[d.fn];
        const args = d.args.map((a) => (typeof a === "number" ? a : out[a]));
        if (args.some((a) => a === undefined)) throw new Error("missing");
        const v = fn(...args);
        if (!v || !isFinite(v[0]) || !isFinite(v[1])) throw new Error("bad");
        out[d.name] = v;
      }
      return out;
    }
    function moveTo(n, X, Y) {
      const trial = JSON.parse(JSON.stringify(defs));
      const d = trial.find((q) => q.name === n);
      const kind = dragKind(d);
      if (kind === "free") { d.args[0] = X; d.args[1] = Y; }
      else if (kind === "line") {
        const a = C[d.args[0]], b = C[d.args[1]];
        const vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy;
        let t = ((X - a[0]) * vx + (Y - a[1]) * vy) / L;
        if (d.fn === "onseg") t = Math.max(0, Math.min(1, t));
        d.args[2] = t;
      } else if (kind === "circle") {
        const o = C[d.fn === "polar" || d.fn === "OnCircle" ? d.args[0] : d.args[1]];
        let deg = Math.atan2(Y - o[1], X - o[0]) * 180 / Math.PI;
        if (d.fn === "rotdeg" || d.fn === "Rotate") { const p = C[d.args[0]]; deg -= Math.atan2(p[1] - o[1], p[0] - o[0]) * 180 / Math.PI; }
        d.args[2] = deg;
      }
      try { const nc = recompute(trial); defs = trial; C = nc; render(); } catch (e) { /* that position would break the figure; stay put */ }
    }

    // ----- marking tools
    let mode = null, group = { tick: 0, angle: 0 };
    const need = { tick: 2, angle: 3, right: 3 };
    function setMode(m) {
      mode = mode === m ? null : m;
      if (mode === "tick" || mode === "angle") group[mode] = group[mode] % 4 + 1;
      selPts = [];
      ctlBtns.forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
      wrap.classList.toggle("marking", !!mode);
      howEl.textContent = mode ? toolHint() : how;
      render();
    }
    function toolHint() {
      if (mode === "tick") return vi ? "Đánh dấu đoạn bằng nhau: chọn 2 đầu mút của từng đoạn (mỗi lần bấm nút là một nhóm mới). Bấm lại nút để xong." : "Equal segments: pick the two ends of each segment (each press of the button starts a new group). Press it again to finish.";
      if (mode === "angle") return vi ? "Đánh dấu góc bằng nhau: chọn điểm trên cạnh, đỉnh góc, điểm trên cạnh kia (mỗi lần bấm nút là một nhóm mới)." : "Equal angles: pick a point on one side, the vertex, then a point on the other side (each press starts a new group).";
      return vi ? "Góc vuông: chọn đỉnh góc vuông rồi một điểm trên mỗi cạnh." : "Right angle: pick the vertex, then a point on each side.";
    }
    function pickPoint(n) {
      selPts.push(n);
      if (selPts.length >= need[mode]) {
        const s = selPts;
        if (mode === "tick" && s[0] !== s[1]) userMarks.push(["tick", s[0], s[1], String(group.tick)]);
        if (mode === "angle" && new Set(s).size === 3) userMarks.push(["angle", s[0], s[1], s[2], String(group.angle)]);
        if (mode === "right" && new Set(s).size === 3) userMarks.push(["right", s[0], s[1], s[2]]);
        selPts = [];
      }
      render();
    }

    // ----- pointer handling
    const pts = new Map();
    let drag = null, pinch = null;
    const toView = (ev) => { const r = svg.getBoundingClientRect(); return [(ev.clientX - r.left) * W / r.width, (ev.clientY - r.top) * H / r.height]; };
    const hitAny = (p, onlyMovable) => {
      let best = null, bd = 18;
      names.forEach((n) => { if (!visible(n) || (onlyMovable && !movable(n))) return; const d = Math.hypot(sx(C[n][0]) - p[0], sy(C[n][1]) - p[1]); if (d < bd) { bd = d; best = n; } });
      return best;
    };
    svg.addEventListener("pointerdown", (ev) => {
      wrap.classList.add("active");
      svg.setPointerCapture(ev.pointerId);
      const p = toView(ev);
      pts.set(ev.pointerId, p);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        drag = null;
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: view.s, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], c: [view.cx, view.cy] };
        return;
      }
      if (mode) {
        const n = hitAny(p, false);
        if (n) { pickPoint(n); drag = null; ev.preventDefault(); return; }
      }
      const n = defs && !mode ? hitAny(p, true) : null;
      drag = n ? { pt: n } : { pan: p, c: [view.cx, view.cy] };
      if (n) wrap.classList.add("dragging");
      ev.preventDefault();
    });
    svg.addEventListener("pointermove", (ev) => {
      const p = toView(ev);
      if (!pts.has(ev.pointerId)) { svg.style.cursor = mode ? (hitAny(p, false) ? "pointer" : "move") : defs && hitAny(p, true) ? "grab" : "move"; return; }
      pts.set(ev.pointerId, p);
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const s = Math.max(fit().s / 20, Math.min(pinch.s * d / Math.max(pinch.d, 1), fit().s * 30));
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        const wx0 = pinch.c[0] + (pinch.mid[0] - W / 2) / pinch.s, wy0 = pinch.c[1] - (pinch.mid[1] - H / 2) / pinch.s;
        view = { s, cx: wx0 - (mx - W / 2) / s, cy: wy0 + (my - H / 2) / s };
        render();
        return;
      }
      if (!drag) return;
      if (drag.pt) moveTo(drag.pt, wx(p[0]), wy(p[1]));
      else if (drag.pan) { view = { s: view.s, cx: drag.c[0] - (p[0] - drag.pan[0]) / view.s, cy: drag.c[1] + (p[1] - drag.pan[1]) / view.s }; render(); }
    });
    const end = (ev) => { pts.delete(ev.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) { drag = null; wrap.classList.remove("dragging"); } };
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
    const zoomAt = (f, px, py) => {
      const X = wx(px), Y = wy(py);
      const s = Math.max(fit().s / 20, Math.min(view.s * f, fit().s * 30));
      view = { s, cx: X - (px - W / 2) / s, cy: Y + (py - H / 2) / s };
      render();
    };
    svg.addEventListener("wheel", (ev) => {
      // zoom with the wheel once the figure is in use (or with Ctrl/⌘); otherwise let the page scroll
      if (!wrap.classList.contains("active") && !ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      const p = toView(ev);
      zoomAt(Math.exp(-ev.deltaY * 0.0015), p[0], p[1]);
    }, { passive: false });

    // ----- wrapper with controls
    const wrap = document.createElement("figure");
    wrap.className = "geo-figwrap";
    const stage = document.createElement("div");
    stage.className = "fig-stage";
    const ctl = document.createElement("div");
    ctl.className = "fig-ctl";
    const ctlBtns = [];
    const btn = (txt, title, fn, m) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = txt; b.title = title; b.setAttribute("aria-label", title);
      if (m) { b.dataset.mode = m; ctlBtns.push(b); }
      b.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); ctl.appendChild(b); return b;
    };
    btn("+", vi ? "Phóng to" : "Zoom in", () => zoomAt(1.35, W / 2, H / 2));
    btn("−", vi ? "Thu nhỏ" : "Zoom out", () => zoomAt(1 / 1.35, W / 2, H / 2));
    btn("⟲", vi ? "Về hình ban đầu" : "Reset", () => { view = fit(); if (defs0) { defs = JSON.parse(JSON.stringify(defs0)); C = JSON.parse(JSON.stringify(C0)); } render(); });
    const sep = document.createElement("span"); sep.className = "fig-sep"; ctl.appendChild(sep);
    btn("⫽", vi ? "Đánh dấu đoạn bằng nhau" : "Mark equal segments", () => setMode("tick"), "tick");
    btn("∠", vi ? "Đánh dấu góc bằng nhau" : "Mark equal angles", () => setMode("angle"), "angle");
    btn("∟", vi ? "Đánh dấu góc vuông" : "Mark a right angle", () => setMode("right"), "right");
    btn("↶", vi ? "Bỏ dấu vừa đánh" : "Undo the last mark", () => { userMarks.pop(); selPts = []; render(); });
    stage.appendChild(ctl);
    stage.appendChild(svg);
    wrap.appendChild(stage);
    const cap = document.createElement("figcaption");
    cap.className = "footnote";
    const how = defs
      ? (vi ? "Kéo các điểm có vòng tròn để thay đổi hình; kéo chỗ trống để di chuyển; + / − hoặc chụm hai ngón để phóng to; ⫽ ∠ ∟ để đánh dấu." : "Drag the ringed points to change the figure; drag empty space to move it; + / − or pinch to zoom; ⫽ ∠ ∟ to add marks.")
      : (vi ? "Kéo để di chuyển; + / − hoặc chụm hai ngón để phóng to; ⫽ ∠ ∟ để đánh dấu." : "Drag to move; + / − or pinch to zoom; ⫽ ∠ ∟ to add marks.");
    const base = caption === "" ? "" : (caption || (auxNames.size ? "Figure computed for the engine. Auxiliary points are dashed." : "Figure computed for the engine."));
    cap.textContent = base ? base + " · " : "";
    const howEl = document.createElement("span");
    howEl.className = "fig-how";
    howEl.textContent = how;
    cap.appendChild(howEl);
    wrap.appendChild(cap);
    wrap.highlight = (list) => {
      hl = (list || []).map((x) => String(x).trim().split(/\s+/)).filter((t) => t[0] && t.length > 1);
      render();
    };
    render();
    if (window.ResizeObserver) {
      let lastW = 0;
      new ResizeObserver(() => { const w = Math.round(svg.getBoundingClientRect().width); if (w && Math.abs(w - lastW) > 8) { lastW = w; render(); } }).observe(svg);
    }
    return wrap;
  }

  // ---------- figures written by Claude in the solution (```figure blocks) ----------
  // Point definitions "NAME = helper(args)", a line "---", then what to draw. Evaluated without eval().
  const FIGV = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1]], add: (a, b) => [a[0] + b[0], a[1] + b[1]],
    mul: (a, k) => [a[0] * k, a[1] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1],
    len: (a) => Math.hypot(a[0], a[1]), rot: (v, ang) => [v[0] * Math.cos(ang) - v[1] * Math.sin(ang), v[0] * Math.sin(ang) + v[1] * Math.cos(ang)]
  };
  const FIG_HELPERS = {
    P: (x, y) => [x, y],
    mid: (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    onseg: (a, b, t) => FIGV.add(a, FIGV.mul(FIGV.sub(b, a), t)),
    foot: (p, a, b) => { const d = FIGV.sub(b, a); const t = FIGV.dot(FIGV.sub(p, a), d) / FIGV.dot(d, d); return FIGV.add(a, FIGV.mul(d, t)); },
    reflect: (p, a, b) => { const f = FIG_HELPERS.foot(p, a, b); return [2 * f[0] - p[0], 2 * f[1] - p[1]]; },
    reflect_pt: (p, c) => [2 * c[0] - p[0], 2 * c[1] - p[1]],
    inter: (a, b, c, d) => {
      const r = FIGV.sub(b, a), q = FIGV.sub(d, c), den = r[0] * q[1] - r[1] * q[0];
      if (Math.abs(den) < 1e-12) throw new Error("parallel lines");
      const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den;
      return FIGV.add(a, FIGV.mul(r, t));
    },
    circumcenter: (a, b, c) => {
      const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
      if (Math.abs(d) < 1e-12) throw new Error("collinear points");
      const sq = (p) => p[0] * p[0] + p[1] * p[1];
      return [(sq(a) * (b[1] - c[1]) + sq(b) * (c[1] - a[1]) + sq(c) * (a[1] - b[1])) / d, (sq(a) * (c[0] - b[0]) + sq(b) * (a[0] - c[0]) + sq(c) * (b[0] - a[0])) / d];
    },
    orthocenter: (a, b, c) => { const o = FIG_HELPERS.circumcenter(a, b, c); return [a[0] + b[0] + c[0] - 2 * o[0], a[1] + b[1] + c[1] - 2 * o[1]]; },
    centroid: (a, b, c) => [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3],
    incenter: (a, b, c) => {
      const la = FIGV.len(FIGV.sub(b, c)), lb = FIGV.len(FIGV.sub(c, a)), lc = FIGV.len(FIGV.sub(a, b)), s = la + lb + lc;
      return [(la * a[0] + lb * b[0] + lc * c[0]) / s, (la * a[1] + lb * b[1] + lc * c[1]) / s];
    },
    rotdeg: (p, o, deg) => FIGV.add(o, FIGV.rot(FIGV.sub(p, o), deg * Math.PI / 180)),
    polar: (o, r, deg) => [o[0] + r * Math.cos(deg * Math.PI / 180), o[1] + r * Math.sin(deg * Math.PI / 180)],
    other_lc: (p, q, o) => { const d = FIGV.sub(q, p); const t = -2 * FIGV.dot(FIGV.sub(p, o), d) / FIGV.dot(d, d); return FIGV.add(p, FIGV.mul(d, t)); },
    other_cc: (o1, o2, p) => FIG_HELPERS.reflect(p, o1, o2),
    tangent_pt: (p, o, a, k) => {
      const r = FIGV.len(FIGV.sub(a, o)), v = FIGV.sub(p, o), d = FIGV.len(v);
      if (d <= r) throw new Error("point inside the circle");
      const ang = Math.acos(r / d) * (k === 2 ? -1 : 1);
      return FIGV.add(o, FIGV.mul(FIGV.rot(v, ang), r / d));
    },
    line_circle: (p, q, o, a, k) => {
      // intersections of line pq with the circle centre o through a; k = 1 or 2 (along p→q)
      const r = FIGV.len(FIGV.sub(a, o)), d = FIGV.sub(q, p), f = FIGV.sub(p, o);
      const A = FIGV.dot(d, d), B = 2 * FIGV.dot(f, d), Cc = FIGV.dot(f, f) - r * r, disc = B * B - 4 * A * Cc;
      if (disc < 0) throw new Error("line misses the circle");
      const t = (-B + (k === 2 ? 1 : -1) * Math.sqrt(disc)) / (2 * A);
      return FIGV.add(p, FIGV.mul(d, t));
    }
  };
  (function addEngineHelpers() {
    const H = FIG_HELPERS;
    const lc = (a, b, o, r) => {
      const R = FIGV.len(FIGV.sub(r, o)), d = FIGV.sub(b, a), f = FIGV.sub(a, o);
      const A = FIGV.dot(d, d), B = 2 * FIGV.dot(f, d), Cc = FIGV.dot(f, f) - R * R, disc = B * B - 4 * A * Cc;
      if (disc < -1e-12) throw new Error("line misses the circle");
      const s2 = Math.sqrt(Math.max(disc, 0));
      return [FIGV.add(a, FIGV.mul(d, (-B - s2) / (2 * A))), FIGV.add(a, FIGV.mul(d, (-B + s2) / (2 * A)))];
    };
    const cc = (o1, r1, o2, r2) => {
      const R1 = FIGV.len(FIGV.sub(r1, o1)), R2 = FIGV.len(FIGV.sub(r2, o2)), v = FIGV.sub(o2, o1), d = FIGV.len(v);
      if (d < 1e-12) throw new Error("concentric circles");
      const a = (R1 * R1 - R2 * R2 + d * d) / (2 * d), h2 = R1 * R1 - a * a;
      if (h2 < -1e-12) throw new Error("circles do not meet");
      const h = Math.sqrt(Math.max(h2, 0)), m = FIGV.add(o1, FIGV.mul(v, a / d)), pp = [-v[1] / d, v[0] / d];
      return [FIGV.add(m, FIGV.mul(pp, h)), FIGV.sub(m, FIGV.mul(pp, h))];
    };
    const far = (sols, known) => (FIGV.len(FIGV.sub(sols[0], known)) > FIGV.len(FIGV.sub(sols[1], known)) ? sols[0] : sols[1]);
    Object.assign(H, {
      Pt: H.P, Mid: H.mid, OnLine: H.onseg, Foot: H.foot, Reflect: H.reflect, ReflectPoint: H.reflect_pt,
      Rotate: H.rotdeg, Translate: (p, a, b) => FIGV.add(p, FIGV.sub(b, a)),
      PerpPoint: (p, a, b) => { const d = FIGV.sub(b, a); return [p[0] - d[1], p[1] + d[0]]; },
      LL: H.inter, Circumcenter: H.circumcenter, Orthocenter: H.orthocenter, Centroid: H.centroid, Incenter: H.incenter,
      Excenter: (a, b, c) => { const la = FIGV.len(FIGV.sub(b, c)), lb = FIGV.len(FIGV.sub(c, a)), lc2 = FIGV.len(FIGV.sub(a, b)), s = -la + lb + lc2; return [(-la * a[0] + lb * b[0] + lc2 * c[0]) / s, (-la * a[1] + lb * b[1] + lc2 * c[1]) / s]; },
      Bisector: (a, b, c) => { const u = FIGV.add(FIGV.mul(FIGV.sub(a, b), 1 / FIGV.len(FIGV.sub(a, b))), FIGV.mul(FIGV.sub(c, b), 1 / FIGV.len(FIGV.sub(c, b)))); return FIGV.add(b, u); },
      OnCircle: (o, r, deg) => H.polar(o, FIGV.len(FIGV.sub(r, o)), deg),
      LC: (a, b, o, r, k) => lc(a, b, o, r)[k ? 1 : 0], LCOther: (a, b, o, r, known) => far(lc(a, b, o, r), known),
      CC: (o1, r1, o2, r2, k) => cc(o1, r1, o2, r2)[k ? 1 : 0], CCOther: (o1, r1, o2, r2, known) => far(cc(o1, r1, o2, r2), known),
      Tangent: (p, o, r, k) => { const R = FIGV.len(FIGV.sub(r, o)); if (FIGV.len(FIGV.sub(p, o)) <= R) throw new Error("point inside the circle"); return cc(o, r, H.mid(p, o), p)[k ? 1 : 0]; }
    });
  })();
  function figNum(src) {
    // numbers with + - * / ^ ( ), sqrt, sin/cos/tan in degrees, pi
    const toks = String(src).match(/\d*\.\d+|\d+|[A-Za-z_]+|[-+*/^(),]/g) || [];
    let i = 0;
    const peek = () => toks[i], next = () => toks[i++];
    const F = { sqrt: Math.sqrt, sin: (x) => Math.sin(x * Math.PI / 180), cos: (x) => Math.cos(x * Math.PI / 180), tan: (x) => Math.tan(x * Math.PI / 180), abs: Math.abs };
    function prim() {
      const t = next();
      if (t === "(") { const v = expr(); next(); return v; }
      if (t === "-") return -prim();
      if (t === "+") return prim();
      if (t === "pi") return Math.PI;
      if (F[t]) { next(); const v = expr(); next(); return F[t](v); }
      const v = parseFloat(t);
      if (!isFinite(v)) throw new Error("bad number '" + t + "'");
      return v;
    }
    function pow() { let v = prim(); while (peek() === "^") { next(); v = Math.pow(v, prim()); } return v; }
    function term() { let v = pow(); while (peek() === "*" || peek() === "/") { v = next() === "*" ? v * pow() : v / pow(); } return v; }
    function expr() { let v = term(); while (peek() === "+" || peek() === "-") { v = next() === "+" ? v + term() : v - term(); } return v; }
    const v = expr();
    if (i < toks.length) throw new Error("unexpected '" + toks[i] + "'");
    return v;
  }
  function splitArgs(s) {
    const out = []; let depth = 0, cur = "";
    for (const ch of s) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) { out.push(cur.trim()); cur = ""; } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function parseFigureSpec(text) {
    const [defText, draw] = String(text).split(/^\s*-{3,}\s*$/m);
    const C = {}, errors = [], defs = [];
    (defText || "").split(/[\n;]+/).forEach((line) => {
      const l = line.replace(/#.*$/, "").trim();
      if (!l) return;
      const m = l.match(/^([A-Za-z][A-Za-z0-9_']*)\s*=\s*([A-Za-z_]+)\s*\((.*)\)\s*$/);
      if (!m) { errors.push(l); return; }
      const fn = FIG_HELPERS[m[2]];
      if (!fn) { errors.push(l); return; }
      try {
        const raw = splitArgs(m[3]).map((a) => (C[a] ? a : figNum(a)));
        const v = fn(...raw.map((a) => (typeof a === "number" ? a : C[a])));
        if (!v || !isFinite(v[0]) || !isFinite(v[1])) throw new Error("not a point");
        C[m[1]] = v;
        defs.push({ name: m[1], fn: m[2], args: raw });
      } catch (e) { errors.push(l + " (" + e.message + ")"); }
    });
    return { coords: C, draw: (draw || "").trim(), errors, defs };
  }
  function hydrateFigures(root, caption) {
    if (!root) return;
    root.querySelectorAll(".figspec").forEach((box) => {
      let spec = "";
      try { spec = decodeURIComponent(box.getAttribute("data-spec") || ""); } catch (e) { spec = ""; }
      const f = parseFigureSpec(spec);
      if (Object.keys(f.coords).length < 2) { box.remove(); return; }
      const fig = drawFigure({ coords: f.coords, defs: f.errors.length ? null : f.defs, form: { draw: f.draw }, aux: [], keepCase: true }, caption || "");
      fig.classList.add("solfig");
      box.replaceWith(fig);
    });
  }

