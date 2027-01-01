  // ---------- porism: a second geometry prover (github.com/AndreiCiubara/porism, MIT) ----------
  // It finds synthetic proofs DDAR misses (law of sines, Pythagoras, new points) in hundredths of a second. It runs in its
  // own worker (src/worker/porism-worker.js) on porism/porism.wasm, 236 KB (90 KB compressed), only when a geometry problem is
  // solved. Every proof is checked line by line there by code that doesn't know the prover's theorems; a proof that
  // fails, a file that doesn't load or a search that takes too long leaves everything as it was without porism.
  const PORISM = {
    on: true, seconds: 2.5, attempts: 4000, hardMs: 9000, lateMs: 600, maxLines: 12, maxChars: 1000,      // of the proofs of one problem, in the prompts
   
    worker: null, ready: null, seq: 0, waiting: new Map(), log: [],
    url() {
      if (window.__PORISM_URL) return window.__PORISM_URL;
      try { return /^https?:$/.test(location.protocol) ? new URL((/\/gemini\/[^/]*$/.test(location.pathname) ? "../" : "") + "porism/porism.wasm", location.href).href : ""; } catch (e) { return ""; }
    },
    stop(why) {
      try { if (this.worker) this.worker.terminate(); } catch (e) {}
      this.worker = null; this.ready = null;
      const w = [...this.waiting.values()]; this.waiting.clear();
      w.forEach((x) => { clearTimeout(x.timer); x.reject(new Error(why)); });
    },
    call(msg, ms, move) {
      const id = ++this.seq;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => this.stop("took too long"), ms);
        this.waiting.set(id, { resolve, reject, timer });
        this.worker.postMessage(Object.assign({ id }, msg), move || []);
      });
    },
    start() {
      if (this.ready) return this.ready;
      const p = (async () => {
        const url = this.on && typeof WebAssembly === "object" && typeof BigInt === "function" ? this.url() : "";
        if (!url) throw new Error("not available here");
        const r = await fetch(url);
        if (!r.ok) throw new Error("porism.wasm: " + r.status);
        const bytes = await r.arrayBuffer();
        this.worker = new Worker(URL.createObjectURL(new Blob([q("#porism-worker").textContent], { type: "text/javascript" })));
        this.worker.onmessage = (e) => { const d = e.data || {}, w = this.waiting.get(d.id); if (!w) return; this.waiting.delete(d.id); clearTimeout(w.timer); if (d.ok) w.resolve(d.result); else w.reject(new Error(d.error)); };
        this.worker.onerror = () => this.stop("the worker stopped");
        await this.call({ type: "init", bytes }, 20000, [bytes]);
      })();
      this.ready = p;
      p.catch(() => { this.ready = null; });
      return p;
    },
    // one goal → { status, parts } or null; never throws
    async prove(job) {
      try { await this.start(); const r = await this.call({ type: "run", job }, this.hardMs); return (r && r.results && r.results[0]) || null; }
      catch (e) { return { status: "unavailable", why: String((e && e.message) || e) }; }
    }
  };

  // What the prover may use for this student. Without any limit: everything, the law of sines only when nothing simpler is
  // found. A student who told us what they know: the law of sines only if it is on their list, or they are in grade 10 or
  // higher and it isn't on the list of gaps ("thi vào lớp 10" is a grade-9 student). The pure-geometry option never gets it.
  function porismLevel(ctx) {
    if (noLimits(ctx)) return { sines: !ctx.pure, stewart: true };
    const text = (x) => (typeof x === "string" ? x.normalize("NFC") : ""), [have, rest = ""] = text(ctx.profileText).split(/^Not yet learned/m);
    const bg = text(ctx.bg), known = [bg, have, text(ctx.matsDigest), text(ctx.mats)].join("\n"), gaps = rest.split(/^Conventions:/m)[0];
    const grade = (x) => {
      const g = [...x.replace(/(?:vào|lên|tuyển sinh|thi|into|entering|for)\s+(?:lớp\s+|grade\s+)?10/gi, "").matchAll(/(?:lớp|khối|grade|year)\s*(\d{1,2})/gi)].map((m) => +m[1]);
      return g.length ? Math.min(...g) : /THPT|trung học phổ thông|đại học|university/i.test(x) && !/vào THPT|tuyển sinh/i.test(x) ? 10 : 0;
    };
    const learnt = (re, from) => !re.test(gaps) && (re.test(known) || (from > 0 && (grade(bg) || grade(have.split("\n")[0])) >= from));
    return { sines: !ctx.pure && learnt(/định l[íý]\s+(?:hàm\s+)?sin(?!\p{L})|law of sines|sine (?:rule|law)/iu, 10), stewart: learnt(/stewart/i, 0) };
  }
  const PORISM_SINES = new Set(["sines", "arcsine", "ceva"]);
  const PORISM_STEWART = new Set(["stewart", "stewart-converse"]);

  // Names of the prover's theorems, as a teacher says them.
  const PORISM_NAMES = {
    line: ["qua một điểm chỉ có một đường thẳng song song (tiên đề Euclid)", "parallels through one point"],
    circle: ["góc nội tiếp", "inscribed angles"],
    isosceles: ["tam giác cân", "isosceles triangle"], "base-angles": ["hai góc đáy bằng nhau", "equal base angles"],
    centre: ["góc ở tâm và góc nội tiếp", "central and inscribed angles"], "on-circle": ["góc ở tâm, phần đảo", "central angle, converse"],
    "perpendicular-bisector": ["đường trung trực", "perpendicular bisector"], median: ["trung tuyến ứng với cạnh huyền", "median to the hypotenuse"],
    AA: ["đồng dạng g.g", "similar, AA"], SAS: ["đồng dạng c.g.c", "similar, SAS"], SSS: ["đồng dạng c.c.c", "similar, SSS"],
    bisector: ["tính chất đường phân giác", "angle bisector theorem"], "bisector-converse": ["tính chất đường phân giác, phần đảo", "angle bisector theorem, converse"],
    split: ["tỉ số trên một đường thẳng", "ratios on a line"], thales: ["định lí Thalès", "Thales"], "thales-converse": ["định lí Thalès đảo", "Thales, converse"],
    between: ["cộng đoạn thẳng", "a point between two others"], straight: ["ba điểm thẳng hàng vì AB + BC = AC", "equality in the triangle inequality"],
    scale: ["tỉ số đã biết", "a known ratio"], pythagoras: ["định lí Pythagore (hai lần)", "Pythagoras, twice"],
    "pythagoras-converse": ["hiệu bình phương bằng nhau thì vuông góc", "equal differences of squares: perpendicular"],
    "median-length": ["công thức độ dài đường trung tuyến", "length of a median"],
    stewart: ["định lí Stewart", "Stewart's theorem"], "stewart-converse": ["định lí Stewart, phần đảo", "Stewart's theorem, converse"],
    power: ["phương tích của một điểm", "power of a point"], "power-converse": ["phương tích, phần đảo", "power of a point, converse"],
    sines: ["định lí sin trong các tam giác liên tiếp", "law of sines around a chain of triangles"], arcsine: ["hai góc có sin bằng nhau", "equal sines, equal angles"],
    "same-point": ["hai đường cắt nhau tại một điểm duy nhất ở đây", "two curves meet only once here"], ceva: ["định lí Ceva dạng sin", "Ceva, sine form"]
  };

  // A claim of the proof in words: "AB ⊥ CD", "∡BAC = ∡BDC" (angles between lines), "AB·CD = AC·BD", "AB² − AC² = …"
  const pName = (s) => s[0].toUpperCase() + s.slice(1);
  function porismClaim(r, vi) {
    const seg = (t) => [pName(t[1]), pName(t[2])].sort().join("");
    const two = r.terms.filter((t) => t.length === 3), k = r.terms.filter((t) => t.length === 2);
    const plus = two.filter((t) => t[0] > 0).flatMap((t) => Array(r.sys === "dir" ? t[0] : 1).fill(t)), minus = two.filter((t) => t[0] < 0).flatMap((t) => Array(r.sys === "dir" ? -t[0] : 1).fill(t));
    if (r.sys === "dir") {
      const deg = ((-k.reduce((s, t) => s + t[0], 0) % 180) + 180) % 180;      // plus − minus = deg
      const shared = (a, b) => [a[1], a[2]].filter((x) => x === b[1] || x === b[2]);
      const ang = (m, p) => { const v = shared(m, p); const o = (t) => pName(t[1] === v[0] ? t[2] : t[1]); return v.length === 1 ? "∡" + o(m) + pName(v[0]) + o(p) : "∡(" + seg(m) + "," + seg(p) + ")"; };
      if (plus.length === 1 && minus.length === 1) {
        const [p, m] = [plus[0], minus[0]];
        if (deg === 0) return shared(p, m).length ? [...new Set([p[1], p[2], m[1], m[2]])].map(pName).sort().join(", ") + (vi ? " thẳng hàng" : " collinear") : seg(p) + " ∥ " + seg(m);
        return deg === 90 ? seg(p) + " ⊥ " + seg(m) : ang(m, p) + " = " + deg + "°";
      }
      if (plus.length === 2 && minus.length === 2) {
        // AB, CD against AC, BD: four points on a circle
        const apart = (x, y) => !shared(x, y).length, all = new Set(two.flatMap((t) => [t[1], t[2]]));
        if (!deg && all.size === 4 && apart(plus[0], plus[1]) && apart(minus[0], minus[1])) return [...all].map(pName).sort().join(", ") + (vi ? " cùng thuộc một đường tròn" : " concyclic");
        const score = (x, y) => Math.min(1, shared(x, y).length);
        const a = score(minus[0], plus[0]) + score(plus[1], minus[1]), b = score(minus[0], plus[1]) + score(plus[0], minus[1]);
        const [x, y] = a >= b ? [0, 1] : [1, 0];
        return ang(minus[0], plus[x]) + " = " + ang(plus[y], minus[1]) + (deg ? " + " + deg + "°" : "");
      }
      const sum = (l) => l.map((t) => "(" + seg(t) + ")").join(" + ");
      return sum(plus) + " = " + sum(minus) + (deg ? " + " + deg + "°" : "") + (vi ? " (góc định hướng)" : " (directions)");
    }
    const sup = (c) => (c === 1 ? "" : c === 2 ? "²" : c === 3 ? "³" : "^" + c);
    if (r.sys === "log") {
      const half = two.every((t) => Math.abs(t[0]) === 2);          // AB² : CD² = 2 : 1, said as AB = √2·CD
      let n = 1, d = 1;
      k.forEach(([c, p]) => { if (c > 0) n *= p ** c; else d *= p ** -c; });
      const num = (v) => (v === 1 ? [] : half ? [Number.isInteger(Math.sqrt(v)) ? String(Math.sqrt(v)) : "√" + v] : [String(v)]);
      const side = (l, v) => num(v).concat(l.map((t) => seg(t) + sup(half ? 1 : Math.abs(t[0])))).join("·") || "1";
      return side(plus, n) + " = " + side(minus, d);
    }
    if (r.sys === "sqr" && two.length === 2 && two.every((t) => Number.isInteger(Math.sqrt(Math.abs(t[0]))))) return porismClaim({ sys: "len", terms: two.map((t) => [Math.sign(t[0]) * Math.sqrt(Math.abs(t[0])), t[1], t[2]]) }, vi);
    const mark = r.sys === "sqr" ? "²" : "", term = (t) => (Math.abs(t[0]) === 1 ? "" : Math.abs(t[0])) + seg(t) + mark;
    if (mark && plus.length === 2 && minus.length === 2 && two.every((t) => Math.abs(t[0]) === 1)) return term(plus[0]) + " − " + term(minus[0]) + " = " + term(minus[1]) + " − " + term(plus[1]);
    return (plus.map(term).join(" + ") || "0") + " = " + (minus.map(term).join(" + ") || "0");
  }
  function porismPoint(clause, vi) {        // "x1 = on_line x1 a b, on_circum x1 c d e" → X1 = AB ∩ (CDE)
    const [x, rest] = clause.split("=").map((s) => s.trim());
    const calls = rest.split(",").map((c) => { const [f, ...a] = c.trim().split(/\s+/); return [f, a.map(pName)]; });
    const W = (a, b) => (vi ? a : b);
    const one = {
      foot: (a) => W("chân đường vuông góc từ ", "foot from ") + a[1] + W(" xuống ", " to ") + a[2] + a[3], midpoint: (a) => W("trung điểm ", "midpoint of ") + a[1] + a[2],
      circle: (a) => W("tâm đường tròn (", "centre of circle (") + a.slice(1).join("") + ")", reflect: (a) => W("đối xứng của ", "reflection of ") + a[1] + W(" qua đường thẳng ", " in line ") + a[2] + a[3],
      mirror: (a) => W("đối xứng của ", "reflection of ") + a[1] + W(" qua điểm ", " in point ") + a[2], parallelogram: (a) => W("đỉnh thứ tư của hình bình hành ", "fourth vertex of parallelogram ") + a.join(""),
      incenter: (a) => W("giao các phân giác của tam giác ", "meeting point of bisectors of triangle ") + a.slice(1).join("")
    };
    const curve = {
      on_line: (a) => a[1] + a[2], on_circum: (a) => "(" + a.slice(1).join("") + ")", on_circle: (a) => W("đường tròn tâm ", "circle centre ") + a[1] + W(" qua ", " through ") + a[2],
      on_pline: (a) => W("đường qua ", "line through ") + a[1] + " ∥ " + a[2] + a[3], on_tline: (a) => W("đường qua ", "line through ") + a[1] + " ⊥ " + a[2] + a[3], on_bline: (a) => W("trung trực của ", "perpendicular bisector of ") + a[1] + a[2]
    };
    return pName(x) + " = " + (one[calls[0][0]] ? one[calls[0][0]](calls[0][1]) : calls.map(([f, a]) => (curve[f] ? curve[f](a) : f + " " + a.join(" "))).join(" ∩ "));
  }

  // A checked proof → { points, lines, total, short, theorems }: one line per use of a theorem, the givens left out. A
  // long proof keeps the lines that say something about the figure (not the ratios and angles in between).
  function porismText(part, vi, room) {
    const steps = part.proof.steps, groups = [], of = [], byKey = new Map(), L = vi ? 0 : 1;
    // the engine's Stewart covers easier things: a multiple of a length, and the length of a median
    const ruleOf = (s) => {
      if (s.rule !== "stewart") return s.rule;
      const c = s.claim.terms.map((t) => Math.abs(t[0])).sort().join();
      return c.split(",").length === 2 ? "scale" : c === "1,2,2,4" ? "median-length" : "stewart";
    };
    steps.forEach((s, i) => {
      if (s.rule === "given") { of[i] = 0; return; }
      const key = s.rule + JSON.stringify(s.points) + JSON.stringify(s.premises);
      let g = byKey.get(key);
      if (!g) { g = { rule: ruleOf(s), says: [], from: new Set(), n: groups.length + 1, tri: /^(AA|SAS|SSS)$/.test(s.rule) ? s.points : null, plain: false }; groups.push(g); byKey.set(key, g); }
      of[i] = g.n;
      const t = porismClaim(s.claim, vi);
      if (!g.says.includes(t)) g.says.push(t);
      if (/thẳng hàng|collinear|đường tròn|concyclic|⊥|∥/.test(t) || /^[A-Z]\w*[A-Z]\w* = [A-Z]\w*[A-Z]\w*$/.test(t) || g.tri) g.plain = true;
      s.premises.forEach((p) => p.from.forEach(([j]) => { if (of[j] && of[j] !== g.n) g.from.add(of[j]); }));
    });
    const name = (r) => (PORISM_NAMES[r] || [r, r])[L];
    const line = (g) => g.n + ". " + (g.tri ? "△" + g.tri.slice(0, 3).map(pName).join("") + " ∽ △" + g.tri.slice(3, 6).map(pName).join("") + ": " : "") + g.says.join("; ") + " [" + name(g.rule) + (g.from.size ? "; " + [...g.from].sort((a, b) => a - b).join(", ") : "") + "]";
    let lines = groups.map(line), short = false;
    const size = () => lines.join("\n").length;
    room = room || 700;
    if (lines.length > PORISM.maxLines || size() > room) {
      short = true;
      lines = groups.filter((g) => g.plain && g.rule !== "line").map((g) => line(g).replace(/;( \d+,?)+\]$/, "]"));
      while (lines.length > PORISM.maxLines || (lines.length > 3 && size() > room)) lines.shift();     // the first ones are the easy ones
    }
    return { points: part.auxiliary.map((a) => porismPoint(a, vi)), lines, short, total: groups.length, theorems: [...new Set(groups.map((g) => g.rule))] };
  }

  /** The goals DDAR left without a synthetic proof, one after the other. Resolves when all are done; `settle(g)` is told
   *  about each proof. goals: of R.ag; ex: the answer of exact_check.py (its figures). */
  async function porismStage(R, form, goals, ex, coords, settle) {
    const room = Math.max(350, Math.min(700, Math.round(PORISM.maxChars / goals.length)));
    const level = porismLevel(R.ctx), vi = /vietnam/i.test(R.ctx.lang || "");
    const tries = [{ use: 2, attempts: 0 }].concat(level.sines ? [{ use: 3, attempts: 0 }] : [], { use: 2, attempts: 256, seconds: 0.8 }, level.sines ? { use: 3, attempts: PORISM.attempts, seconds: PORISM.seconds } : { use: 2, attempts: PORISM.attempts, seconds: PORISM.seconds });
    for (const g of goals) {
      const deg = g.value_deg || (g.exact && g.exact.value_deg) || null;      // an angle to find: the value the exact check measured
      const ang = /^acompute\b/.test(g.pred) ? (deg ? g.pred.replace("acompute", "aconst") + " " + deg : "") : g.pred;
      if (!ang) continue;
      const r = await PORISM.prove({ points: form.points, facts: form.facts, goals: [ang], figures: ex && ex.figures, coords, tries: tries.map((t) => Object.assign({ seconds: 1 }, t)) });
      if (!r || r.status === "unavailable") { PORISM.log.push({ goal: g.pred, status: "unavailable", why: r && r.why }); return; }
      // a proof the checker refused is dropped here, and noted
      PORISM.log.push({ goal: g.pred, status: r.status, why: r.why, seconds: r.seconds, check: r.check_seconds });
      g.porism = { status: r.status, seconds: Math.round(1000 * ((r.seconds || 0) + (r.check_seconds || 0))) / 1000, why: r.status === "rejected" ? String(r.why || "").slice(0, 120) : undefined };
      if (r.status !== "proved") continue;
      const texts = r.parts.map((p) => porismText(p, vi, Math.round(room / r.parts.length))), rules = [...new Set(texts.flatMap((t) => t.theorems))];
      g.porism.parts = texts.map(({ points, lines, short, total }) => ({ points, lines, short, total }));
      // outside what the student has learnt: the proof counts, its steps stay out of the prompts
      if ((!level.stewart && rules.some((x) => PORISM_STEWART.has(x))) || (!level.sines && rules.some((x) => PORISM_SINES.has(x)))) g.porism.beyond = true;
      if (deg && /^acompute\b/.test(g.pred)) g.value_deg = deg;
      settle(g);
    }
  }
  // The proof for the prompts. Private facts, like the lemmas: the solution must still be a human proof.
  function porismPrompt(g) {
    const P = g.porism, out = [];
    if (P.beyond) return out;
    (P.parts || []).forEach((p, i) => {
      if (p.points.length) out.push("  New points: " + p.points.join("; ") + ".");
      out.push("  " + (p.short ? "Key facts of a " + p.total + "-step proof" : "Proof") + (P.parts.length > 1 ? " (" + (i + 1) + " of " + P.parts.length + ")" : "") + ":");
      p.lines.forEach((l) => out.push("  " + l));
    });
    return out;
  }
