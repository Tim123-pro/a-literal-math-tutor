// ---------- porism (github.com/AndreiCiubara/porism, MIT) in its own worker ----------
// The prover is porism's C code compiled to WebAssembly (porism/porism.wasm, built by tools/build_porism.py from
// vendor/porism). Nothing it says is believed here: `check` below, a port of porism's own independent checker
// (src/porism/check.py), goes through every proof against OUR givens and OUR figures, and a proof it does not accept
// is thrown away. This file runs as the source of a worker and, for the tests, in Node (dev-tests/porism-trial).
"use strict";
const Porism = (() => {
  // ---- numbers: fixed point, 208 bits after the point (62 digits). Jacobians are ordinary doubles.
  const F = 208n, ONE = 1n << F, TWO_F = 2 ** 208;
  const num = (x) => Number(x) / TWO_F;
  const fix = (d) => BigInt(Math.trunc(d * TWO_F));
  const mul = (a, b) => (a * b) >> F;
  const div = (a, b) => (a << F) / b;
  function sqrt(a) {
    if (a <= 0n) return 0n;
    let r = fix(Math.sqrt(num(a)));
    if (r <= 0n) r = 1n;
    for (let i = 0; i < 4; i++) r = (r + div(a, r)) >> 1n;
    return r;
  }
  function parseDecimal(s) {
    const m = /^([+-]?)(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(String(s).trim());
    if (!m) throw new Error("not a number: " + s);
    const d = BigInt(m[2] + (m[3] || "")), e = Number(m[4] || 0) - (m[3] || "").length;
    const v = e >= 0 ? d * 10n ** BigInt(e) * ONE : d * ONE / 10n ** BigInt(-e);
    return m[1] === "-" ? -v : v;
  }
  let PI = 0n;
  function pi() {
    if (PI) return PI;
    const inv = (n) => { let t = ONE / n, s = t, k = 1n; const q = n * n; while (t) { t = -t / q; k += 2n; s += t / k; } return s; };
    return (PI = 4n * (4n * inv(5n) - inv(239n)));
  }
  const TURN = new Map();
  function turn(deg) {            // cos, sin of a whole number of degrees
    if (TURN.has(deg)) return TURN.get(deg);
    const x = pi() * BigInt(deg) / 180n, xx = mul(x, x);
    let c = ONE, s = x, tc = ONE, ts = x;
    for (let k = 2n; tc || ts; k += 2n) { tc = -mul(tc, xx) / ((k - 1n) * k); ts = -mul(ts, xx) / (k * (k + 1n)); c += tc; s += ts; if (k > 400n) break; }
    TURN.set(deg, [c, s]);
    return [c, s];
  }
  let seed = 1;
  function random() { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

  // ---- exact rationals
  const gcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
  const Q = (n, d = 1n) => { n = BigInt(n); d = BigInt(d); if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; return [n / g, d / g]; };
  const qadd = (a, b) => Q(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
  const qmul = (a, b) => Q(a[0] * b[0], a[1] * b[1]);

  // ---- relations: sum of c * u = 0 over the unknowns of one system (dir, log, len, sqr). Keys: "a b" for a pair of
  // points, "#1" one degree (dir), "#2" "#3" "#5" "#7" logarithms of primes (log). dir is meant modulo 180 degrees.
  const pair = (a, b) => (a < b ? a + " " + b : b + " " + a);
  function relation(sys, list) {
    const t = new Map();
    for (const [c, k] of list) { const q = qadd(t.get(k) || [0n, 1n], Array.isArray(c) ? c : Q(c)); if (q[0]) t.set(k, q); else t.delete(k); }
    return { sys, t };
  }
  const fromJson = (r) => relation(r.sys, r.terms.map(([c, ...w]) => [c, w.length === 1 ? "#" + w[0] : pair(w[0], w[1])]));
  const pointsOf = (r) => { const s = new Set(); for (const k of r.t.keys()) if (k[0] !== "#") k.split(" ").forEach((p) => s.add(p)); return s; };
  function same(x, y) {           // the same statement: up to a factor, and up to half-turns
    if (x.sys !== y.sys) return false;
    const turns = x.sys === "dir", keys = (r) => [...r.t.keys()].filter((k) => !(turns && k === "#1"));
    const a = keys(x), b = keys(y);
    if (!a.length || a.length !== b.length || a.some((k) => !y.t.has(k))) return false;
    const inv = (q) => Q(q[1], q[0]), f = qmul(x.t.get(a[0]), inv(y.t.get(a[0])));
    if (a.some((k) => { const q = qmul(f, y.t.get(k)), p = x.t.get(k); return q[0] !== p[0] || q[1] !== p[1]; })) return false;
    if (!turns) return true;
    if (f[1] !== 1n || (f[0] !== 1n && f[0] !== -1n)) return false;
    const d = qadd(x.t.get("#1") || [0n, 1n], qmul([-f[0], 1n], y.t.get("#1") || [0n, 1n]));
    return d[1] === 1n && d[0] % 180n === 0n;
  }

  // ---- what OUR predicates mean (the AlphaGeometry 2 language of 14-geometry.js): a list of statements, each with its
  // equivalent forms. null: this kind of fact can't be used (it is then left out of the givens, never changed).
  const dirs = (list, deg = 0) => relation("dir", list.map(([c, a, b]) => [c, pair(a, b)]).concat([[-deg, "#1"]]));
  function logs(list, n = 1, d = 1) {
    const extra = [];
    for (let [x, s] of [[n, -1], [d, 1]]) { for (const p of [2, 3, 5, 7]) while (x % p === 0) { x /= p; extra.push([s, "#" + p]); } if (x !== 1) return null; }
    return relation("log", list.map(([c, a, b]) => [c, pair(a, b)]).concat(extra));
  }
  function degrees(s) {           // 4pi/9, pi/2, 60 → whole degrees, or null
    const m = /^(-?\d*)pi\/(\d+)$/.exec(s), v = m ? Number(m[1] === "" ? 1 : m[1] === "-" ? -1 : m[1]) * 180 / Number(m[2]) : Number(s);
    return Number.isInteger(v) ? ((v % 180) + 180) % 180 : null;
  }
  function ratio(s) { const m = /^(\d+)(?:\/(\d+))?$/.exec(s); return m && +m[1] && (!m[2] || +m[2]) ? [+m[1], +(m[2] || 1)] : null; }
  const split = (pred) => { const w = pred.trim().split(/\s+/); const isNum = (x) => /^-?\d/.test(x) || /^-?\d*pi\//.test(x); return { name: w[0], p: w.slice(1).filter((x) => !isNum(x)), n: w.slice(1).filter(isNum) }; };
  const combos = (a) => [[a[0], a[1]], [a[0], a[2]], [a[1], a[2]]];
  function statements(pred) {
    const { name, p, n } = split(pred);
    if (name === "coll" && p.length >= 3) return p.slice(2).map((c) => combos([[p[0], p[1]], [p[0], c], [p[1], c]]).map(([s, t]) => dirs([[1, ...s], [-1, ...t]])));
    if (name === "cyclic" && p.length >= 4) return p.slice(3).map((d) => combos([[[p[0], p[1]], [p[2], d]], [[p[0], p[2]], [p[1], d]], [[p[0], d], [p[1], p[2]]]]).map(([s, t]) => dirs([[1, ...s[0]], [1, ...s[1]], [-1, ...t[0]], [-1, ...t[1]]])));
    if (name === "para" && p.length === 4) return [[dirs([[1, p[0], p[1]], [-1, p[2], p[3]]])]];
    if (name === "perp" && p.length === 4) return [[dirs([[1, p[0], p[1]], [-1, p[2], p[3]]], 90)]];
    if (name === "cong" && p.length === 4) return [[logs([[1, p[0], p[1]], [-1, p[2], p[3]]])]];
    if (name === "eqangle" && p.length === 8) return [[dirs([[1, p[2], p[3]], [-1, p[0], p[1]], [-1, p[6], p[7]], [1, p[4], p[5]]])]];
    if (name === "eqratio" && p.length === 8) return [[logs([[1, p[0], p[1]], [-1, p[2], p[3]], [-1, p[4], p[5]], [1, p[6], p[7]]])]];
    if (name === "rconst" && p.length === 4 && n.length === 1) { const r = ratio(n[0]), s = r && logs([[1, p[0], p[1]], [-1, p[2], p[3]]], r[0], r[1]); return s ? [[s]] : null; }
    if (name === "aconst" && p.length === 4 && n.length === 1) { const d = degrees(n[0]); return d == null ? null : [[dirs([[1, p[0], p[1]], [-1, p[2], p[3]]], d)]]; }
    if (name === "cyclic_with_centers" && n.length === 1) {
      const k = Number(n[0]), on = p.slice(k);
      return on.length < 2 ? null : p.slice(0, k).flatMap((o) => on.slice(1).map((x) => [logs([[1, o, on[0]], [-1, o, x]])]));
    }
    return null;
  }
  // The same facts in porism's language (a list of its predicates), or null: then it is left out.
  function translate(pred) {
    const { name, p, n } = split(pred);
    if (!statements(pred)) return null;
    if (name === "coll") return p.slice(2).map((c) => "coll " + p[0] + " " + p[1] + " " + c);
    if (name === "cyclic") return p.slice(3).map((d) => "cyclic " + p.slice(0, 3).join(" ") + " " + d);
    if (["para", "perp", "cong", "eqangle", "eqratio"].includes(name)) return [name + " " + p.join(" ")];
    if (name === "rconst") { const r = ratio(n[0]); return r[0] < 100 && r[1] < 100 ? ["rconst " + p.join(" ") + " " + r[0] + " " + r[1]] : null; }
    if (name === "cyclic_with_centers") { const k = Number(n[0]), on = p.slice(k); return p.slice(0, k).flatMap((o) => on.slice(1).map((x) => "cong " + [o, on[0], o, x].join(" "))); }
    if (name === "aconst") {
      const d = degrees(n[0]), v = [p[0], p[1]].find((x) => x === p[2] || x === p[3]);
      if (d === 0) return ["para " + p.join(" ")];
      if (d === 90) return ["perp " + p.join(" ")];
      // porism's angle has a vertex: dir(vertex, last) - dir(vertex, first)
      return v ? ["aconst " + [p[2] === v ? p[3] : p[2], v, p[0] === v ? p[1] : p[0], d].join(" ")] : null;
    }
    return null;
  }
  // What each construction of a new point grants (read from porism's definitions.inc; only those its search uses).
  const GRANTS = {
    on_line: ["x a b", "coll x a b"], on_circum: ["x a b c", "cyclic a b c x"], on_circle: ["x o a", "cong o x o a"], on_pline: ["x a b c", "para x a b c"],
    on_tline: ["x a b c", "perp x a b c"], on_bline: ["x a b", "cong x a x b"], foot: ["x a b c", "perp x a b c, coll x b c"], midpoint: ["x a b", "coll x a b, cong x a x b"],
    circle: ["x a b c", "cong x a x b, cong x b x c"], reflect: ["x a b c", "cong b a b x, cong c a c x"], mirror: ["x a b", "coll x a b, cong b a b x"],
    parallelogram: ["a b c x", "para a b c x, para a x b c"], incenter: ["x a b c", "eqangle a b a x a x a c, eqangle c a c x c x c b, eqangle b c b x b x b a"]
  };
  function readAux(clause) {      // "x1 = on_line x1 a b, on_circum x1 c d e" → { point, calls, facts }
    const [left, right] = clause.split("="), point = left.trim(), calls = right.split(",").map((c) => c.trim().split(/\s+/)), facts = [];
    for (const [name, ...args] of calls) {
      const g = GRANTS[name];
      if (!g) throw new Error("unknown construction " + name);
      const at = new Map(g[0].split(" ").map((k, i) => [k, args[i]]));
      if (at.get("x") !== point || args.length !== at.size) throw new Error("can't read " + clause);
      g[1].split(", ").forEach((f) => facts.push(f.split(" ").map((w, i) => (i ? at.get(w) : w)).join(" ")));
    }
    return { point, calls, facts };
  }

  // ---- measuring a relation on a figure (Map point → [x, y] in fixed point). Returns [how far from true, gradient];
  // the value is a double computed from the 62-digit one, so a tiny residual keeps its 16 digits.
  function measure(r, at, index) {
    const grad = index ? new Float64Array(2 * index.size) : null;
    let re = ONE, im = 0n, up = ONE, dn = ONE, e = 0, sum = 0n;
    const grow = (x, y) => { let v = mul(x, y); const s = v.toString(2).length - 209; if (s > 0) v >>= BigInt(s); else if (s < 0) v <<= BigInt(-s); return [v, s]; };
    for (const [key, q] of r.t) {
      const c = Number(q[0]) / Number(q[1]), n = Number(q[0]);
      if (q[1] !== 1n) throw new Error("fractions in a claim");
      if (key[0] === "#") {
        if (r.sys === "dir") { const [co, si] = turn(((n % 360) + 360) % 360); [re, im] = [mul(re, co) - mul(im, si), mul(re, si) + mul(im, co)]; }
        else { const p = BigInt(key.slice(1)) ** BigInt(2 * Math.abs(n)) * ONE; const g = grow(c > 0 ? up : dn, p); if (c > 0) { up = g[0]; e += g[1]; } else { dn = g[0]; e -= g[1]; } }
        continue;
      }
      const sp = key.indexOf(" "), a = key.slice(0, sp), b = key.slice(sp + 1), A = at.get(a), B = at.get(b);
      const x = B[0] - A[0], y = B[1] - A[1], dx = num(x), dy = num(y), sq = dx * dx + dy * dy;
      let gx, gy;
      if (r.sys === "dir") {
        const s = fix(1 / Math.sqrt(sq)), ux = mul(x, s), uy = c > 0 ? mul(y, s) : -mul(y, s);
        for (let i = Math.abs(n); i > 0; i--) [re, im] = [mul(re, ux) - mul(im, uy), mul(re, uy) + mul(im, ux)];
        gx = -dy / sq; gy = dx / sq;
      } else if (r.sys === "log") {
        const s = mul(x, x) + mul(y, y);
        for (let i = Math.abs(n); i > 0; i--) { const g = grow(c > 0 ? up : dn, s); if (c > 0) { up = g[0]; e += g[1]; } else { dn = g[0]; e -= g[1]; } }
        gx = dx / sq; gy = dy / sq;
      } else if (r.sys === "len") {
        const l = Math.sqrt(sq); sum += BigInt(n) * sqrt(mul(x, x) + mul(y, y)); gx = dx / l; gy = dy / l;
      } else { sum += BigInt(n) * (mul(x, x) + mul(y, y)); gx = 2 * dx; gy = 2 * dy; }
      if (grad) for (const [name, s] of [[a, -c], [b, c]]) { const i = index.get(name); if (i != null) { grad[2 * i] += s * gx; grad[2 * i + 1] += s * gy; } }
    }
    let v;
    if (r.sys === "dir") { const t = re ? num(div(im, re)) : Infinity; v = Math.abs(t) < 1e-3 ? t - t * t * t / 3 : Math.atan(t); }
    else if (r.sys === "log") {
      const E = BigInt(Math.abs(e)), a = e > 0 ? up << E : up, b = e < 0 ? dn << E : dn;
      if (!a || !b) v = Infinity;
      else { const t = num(div(a - b, a + b)); v = Math.abs(t) < 1e-3 ? t + t * t * t / 3 : Math.atanh(t); }   // log(a/b)/2
    } else v = num(sum);
    return [v, grad];
  }

  // ---- moving points until relations hold (Gauss-Newton, least change), as in porism's checker
  const TOL = 1e-40, SLOW = 1e-18, DEPENDENT = [1e-9, 1e-3], MOVES = [0.05, 0.02, 0.01, 0.004, 0.001, 0.0002, 0.00002, 0.000002], CROSSING = 20;
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  function independent(measured, limit) {     // an orthonormal basis of the gradients, each with its target
    const rows = [];
    for (let [v, g] of measured) {
      const size = Math.sqrt(dot(g, g));
      if (!size) continue;
      g = g.slice();
      for (let twice = 0; twice < 2; twice++) for (const [h, t] of rows) { const d = dot(g, h); if (d) { for (let i = 0; i < g.length; i++) g[i] -= d * h[i]; v -= d * t; } }
      const l = Math.sqrt(dot(g, g));
      if (l > size * limit) { for (let i = 0; i < g.length; i++) g[i] /= l; rows.push([g, v / l]); }
    }
    return rows;
  }
  function correct(at, rels, movable) {
    const names = [...(movable || at.keys())], index = new Map(names.map((n, i) => [n, i]));
    for (const limit of DEPENDENT) {
      const now = new Map(at);
      for (let round = 0; round < 90; round++) {
        const M = rels.map((r) => measure(r, now, index));
        let size = 0;
        for (const [v] of M) size = Math.max(size, Math.abs(v));
        if (size < TOL / 1000) return [now, round < 15 ? TOL : SLOW];
        if (!(size <= 3) || (round === 14 && size > 1e-6)) break;
        const step = new Float64Array(2 * names.length);
        for (const [g, t] of independent(M, limit)) for (let i = 0; i < step.length; i++) step[i] += g[i] * t;
        names.forEach((n, i) => { const [x, y] = now.get(n); now.set(n, [x - fix(step[2 * i]), y - fix(step[2 * i + 1])]); });
      }
    }
    return null;
  }
  const shake = (at, s) => new Map([...at].map(([n, [x, y]]) => [n, [x + fix(gauss() * s), y + fix(gauss() * s)]]));
  const flat = (at) => [...at.values()].map(([x, y]) => [num(x), num(y)]);
  function collapsed(before, after) {
    const p = flat(before), q = flat(after);
    for (let i = 0; i < p.length; i++) for (let j = 0; j < i; j++) { const d = Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]); if (d > 1e-12 && Math.hypot(q[i][0] - q[j][0], q[i][1] - q[j][1]) < d / 3) return true; }
    return false;
  }
  function turns(at) {
    const p = flat(at), out = [];
    for (let k = 2; k < p.length; k++) for (let j = 1; j < k; j++) for (let i = 0; i < j; i++) { const u = (p[j][0] - p[i][0]) * (p[k][1] - p[i][1]), v = (p[j][1] - p[i][1]) * (p[k][0] - p[i][0]); out.push(Math.abs(u - v) <= 1e-9 * (Math.abs(u) + Math.abs(v)) ? 0 : u > v ? 1 : -1); }
    return out.join();
  }

  class Wrong extends Error {}
  function combination(target, parts, claims, where) {
    const list = [];
    for (const [i, n, d] of parts) {
      if (!(i >= 0 && i < claims.length)) throw new Wrong(where + " uses a claim before it is proved");
      if (claims[i].sys !== target.sys) throw new Wrong(where + " mixes systems");
      for (const [k, c] of claims[i].t) list.push([qmul(c, Q(n, d)), k]);
    }
    const got = relation(target.sys, list);
    if (got.t.size !== target.t.size || [...target.t].some(([k, c]) => { const g = got.t.get(k); return !g || g[0] !== c[0] || g[1] !== c[1]; })) throw new Wrong(where + ": the combination does not give the premise");
  }
  const rank = (rels, at) => { const index = new Map([...at.keys()].map((n, i) => [n, i])); return independent(rels.map((r) => [0, measure(r, at, index)[1]]), 1e-10).length; };
  // One step is a theorem on its own: its points are moved at random, only its premises repaired, and the claim must hold.
  function theorem(premises, claim, base, number) {
    const names = new Set(pointsOf(claim));
    premises.forEach((p) => pointsOf(p).forEach((n) => names.add(n)));
    const start = new Map([...names].map((n) => [n, base.get(n)]));
    let trials = 0, r0 = null;
    for (const move of MOVES) {
      let agreed = 0, wanted = 2;
      for (let i = 0; i < 3 * CROSSING; i++) {
        trials++;
        const found = correct(shake(start, move), premises);
        if (!found || collapsed(start, found[0])) { if (trials % 3 === 0 && !agreed) break; continue; }
        if (Math.abs(measure(claim, found[0])[0]) >= found[1]) break;
        if (++agreed === 1) { if (r0 == null) r0 = rank(premises, start); if (found[1] === SLOW || r0 < rank(premises, found[0])) wanted = CROSSING; }
        if (agreed === wanted) return;
      }
    }
    throw new Wrong("step " + number + " does not follow from its premises");
  }

  const nearest = (forms, at) => forms.reduce((b, r) => { const d = Math.abs(measure(r, at)[0]); return !b || d < b[1] ? [r, d] : b; }, null)[0];
  // Another figure of the same kind, a little away: every point moved, then all givens put right again.
  function another(at, facts, move) {
    const got = correct(shake(at, move), facts.flatMap((f) => (statements(f) || []).map((forms) => nearest(forms, at))));
    return got && got[1] === TOL && !collapsed(at, got[0]) ? got[0] : null;
  }
  const AGAIN = [0.01, 0.01, 0.003, 0.003, 0.001, 0.001, 0.0003, 0.0003, 0.0001, 0.0001];

  /** Every line of a proof, against our givens, our goal (its statements) and our figures. Throws Wrong. Returns how
   *  much was looked at. */
  function check(proof, auxiliary, facts, wanted, figures) {
    seed = 20270101;
    const given = facts.flatMap((f) => statements(f) || []);
    const aux = auxiliary.map(readAux), granted = given.concat(aux.flatMap((a) => a.facts.flatMap((f) => statements(f))));
    // the new points: where the prover drew them, turned back into our figure, then placed exactly by their own facts
    const own = figures[0], names = [...own.keys()], P = (n) => proof.points[n];
    let far = [names[0], names[1]], top = -1;
    for (const a of names) for (const b of names) { const d = Math.hypot(P(a)[0] - P(b)[0], P(a)[1] - P(b)[1]); if (d > top) { top = d; far = [a, b]; } }
    const at2 = (n) => own.get(n).map(num), [u, v] = far, w = [P(v)[0] - P(u)[0], P(v)[1] - P(u)[1]], z = [at2(v)[0] - at2(u)[0], at2(v)[1] - at2(u)[1]], l = w[0] * w[0] + w[1] * w[1];
    const k = [(z[0] * w[0] + z[1] * w[1]) / l, (z[1] * w[0] - z[0] * w[1]) / l];
    const back = (n) => { const x = P(n)[0] - P(u)[0], y = P(n)[1] - P(u)[1]; return [at2(u)[0] + k[0] * x - k[1] * y, at2(u)[1] + k[1] * x + k[0] * y]; };
    for (const n of names) { const b = back(n), o = at2(n); if (Math.hypot(b[0] - o[0], b[1] - o[1]) > 1e-6) throw new Wrong("the proof is about another figure"); }
    function draw(points, guess) {
      const at = new Map(points);
      for (const a of aux) {
        at.set(a.point, guess(a.point));
        const got = correct(at, a.facts.flatMap((f) => statements(f).map((forms) => nearest(forms, at))), [a.point]);
        if (!got) return null;
        at.set(a.point, got[0].get(a.point));
      }
      return at;
    }
    const base = draw(own, (n) => back(n).map(fix));
    if (!base || aux.some((a) => { const b = back(a.point), o = base.get(a.point).map(num); return Math.hypot(b[0] - o[0], b[1] - o[1]) > 1e-5; })) throw new Wrong("a new point is not where it should be");
    const claims = [], rep = { givens: 0, steps: 0, figures: 0 };
    proof.steps.forEach((s, i) => {
      const claim = fromJson(s.claim);
      if (s.rule === "given") {
        if (!granted.some((forms) => forms.some((r) => same(claim, r)))) throw new Wrong("step " + i + " is not a given");
        rep.givens++;
      } else {
        const prem = s.premises.map((p) => { const r = fromJson(p.claim); combination(r, p.from, claims, "step " + i); return r; });
        theorem(prem, claim, base, i);
        rep.steps++;
      }
      claims.push(claim);
    });
    const end = proof.goal.map((g) => { const r = fromJson(g.claim); combination(r, g.from, claims, "the goal"); return r; });
    for (const forms of wanted) if (!forms.some((f) => end.some((r) => same(r, f)))) throw new Wrong("the proof does not end with the goal");
    // on fresh figures of the whole problem every claim holds
    const shape = turns(base);
    const fresh = figures.slice(1), more = AGAIN.slice();
    for (let fig = base; fig || rep.figures < 3; fig = fresh.shift()) {
      if (!fig && !more.length) break;
      if (!fig) { fig = another(own, facts, more.shift()); if (!fig) continue; }
      const full = fig === base ? base : draw(fig, (n) => base.get(n));
      if (!full || turns(full) !== shape || collapsed(base, full)) continue;
      for (const r of claims.concat(end)) if (!(Math.abs(measure(r, full)[0]) < TOL)) throw new Wrong("a claim fails on a fresh figure");
      for (const forms of given) if (!(Math.abs(measure(nearest(forms, full), full)[0]) < TOL)) throw new Wrong("a given fails on a fresh figure");
      rep.figures++;
    }
    if (rep.figures < 3) throw new Wrong("no fresh figures to test on");
    return rep;
  }

  // ---- figures: 50-digit strings from exact_check.py, brought to size one. Without them (coordinates typed by hand)
  // the drawn figure is moved a little and put back onto the givens here.
  function figuresOf(job, facts) {
    let list = (job.figures || []).map((f) => new Map(job.points.map((n) => [n, f[n].map(parseDecimal)])));
    if (!list.length && job.coords) {
      const rough = new Map(job.points.map((n) => [n, job.coords[n].map(fix)]));
      list = [rough];
    }
    if (!list.length) return [];
    const p = flat(list[0]), cx = p.reduce((s, q) => s + q[0], 0) / p.length, cy = p.reduce((s, q) => s + q[1], 0) / p.length;
    const d = []; for (let i = 0; i < p.length; i++) for (let j = 0; j < i; j++) d.push(Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]));
    d.sort((a, b) => a - b);
    const s = fix(1 / Math.min(d[d.length - 1], 5 * d[d.length >> 1] || Infinity)), ox = fix(cx), oy = fix(cy);
    list = list.map((f) => new Map([...f].map(([n, [x, y]]) => [n, [mul(x - ox, s), mul(y - oy, s)]])));
    if (job.figures && job.figures.length) return list;
    seed = 7;
    const want = turns(list[0]).split(","), out = [];
    for (const m of AGAIN) {
      if (out.length > 3) break;
      const got = another(out[0] || list[0], facts, m);
      if (!got) continue;
      const t = turns(got);
      if (out.length ? t === turns(out[0]) : t.split(",").every((x, i) => x === want[i] || want[i] === "0")) out.push(got);
    }
    return out;
  }

  // ---- the prover
  let c = null;
  const enc = new TextEncoder(), dec = new TextDecoder();
  async function load(module) {
    let mem = null;
    const clock = (id, precision, at) => { new DataView(mem.buffer).setBigUint64(at, BigInt(Math.round(performance.now() * 1e6)), true); return 0; };
    const inst = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: { clock_time_get: clock } });
    c = (inst.instance || inst).exports; mem = c.memory; c._initialize();
  }
  function prove(points, givens, goal, at, o) {
    const text = (s) => { const b = enc.encode(s + "\0"), p = c.alloc(b.length); new Uint8Array(c.memory.buffer, p, b.length).set(b); return p; };
    const ins = [text(points.join(" ")), text(givens.join(";")), text(goal), c.alloc(8 * 128)];
    new Float64Array(c.memory.buffer, ins[3], 128).fill(0).set(points.flatMap((n) => at.get(n).map(num)));
    const out = c.app_solve(...ins, o.attempts, o.seconds, 4, o.seed || 1, o.use);
    const m = new Uint8Array(c.memory.buffer), s = dec.decode(m.subarray(out, m.indexOf(0, out)));
    c.release(out); ins.forEach((p) => c.release(p));
    return JSON.parse(s);
  }

  /** job: points, facts (string), goals [pred], figures | coords, tries [{attempts, seconds, use}]. Per goal:
   *  { status: proved | open | false | skipped | rejected, proof, auxiliary, use, seconds, check_seconds, why }. */
  function run(job) {
    const t0 = performance.now(), facts = String(job.facts || "").split(/[,;\n]/).map((f) => f.trim()).filter(Boolean);
    if (!c) return { status: "unavailable" };
    if (job.points.length > 40) return { status: "done", results: job.goals.map(() => ({ status: "skipped", why: "too many points" })) };
    const left = [], givens = facts.flatMap((f) => { const t = translate(f); if (!t) left.push(f); return t || []; });
    const figs = figuresOf(job, facts), results = [];
    for (const goal of job.goals) {
      const t = translate(goal), r = { status: "skipped" };
      results.push(r);
      if (!figs.length) { r.why = "no figure"; continue; }
      if (!t || (job.skip || []).includes(goal)) { r.why = "the goal can't be written for the prover"; continue; }
      // a list of points ("coll a b c d") is proved point by point; only then is the whole goal proved
      const parts = [], wanted = statements(goal);
      if (wanted.length !== t.length) { r.why = "the goal can't be split"; continue; }
      for (const [i, g] of t.entries()) {
        let got = null;
        for (const o of job.tries) {
          const s0 = performance.now(), ans = prove(job.points, givens, g, figs[0], o);
          r.seconds = (r.seconds || 0) + (performance.now() - s0) / 1000; r.attempts = ans.attempts;
          if (ans.status !== "proved" || !ans.proof) { r.status = ans.status === "proved" ? "open" : ans.status; r.why = ans.message; if (r.status !== "open") break; continue; }
          const s1 = performance.now();
          try { got = { goal: g, proof: ans.proof, auxiliary: ans.auxiliary, use: o.use, checked: check(ans.proof, ans.auxiliary, facts, [wanted[i]], figs) }; }
          catch (e) { if (!(e instanceof Wrong)) r.error = String(e && e.stack || e).slice(0, 300); r.status = "rejected"; r.why = e.message; }
          r.check_seconds = (r.check_seconds || 0) + (performance.now() - s1) / 1000;
          if (got) break;
        }
        if (!got) break;
        parts.push(got);
      }
      if (parts.length === t.length) { r.status = "proved"; r.parts = parts; delete r.why; }
    }
    return { status: "done", results, dropped: left, seconds: (performance.now() - t0) / 1000 };
  }
  return { load, run, check, statements, translate, figuresOf, prove, fromJson, same, measure, Wrong };
})();
if (typeof self !== "undefined" && typeof self.postMessage === "function" && typeof window === "undefined") {
  self.onmessage = async (e) => {
    const { id, type, bytes, job } = e.data;
    try {
      if (type === "init") { await Porism.load(bytes); self.postMessage({ id, ok: true }); return; }
      self.postMessage({ id, ok: true, result: Porism.run(job) });
    } catch (err) { self.postMessage({ id, ok: false, error: String((err && err.message) || err).slice(0, 300) }); }
  };
}
