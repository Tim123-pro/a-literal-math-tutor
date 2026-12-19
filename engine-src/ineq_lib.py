"""Inequality lemma library + search for the algebra solver (2.7.0).

- LIB: the 134 verified scaling lemmas of NeqLIPS (ineq_lemmas_data.py, MIT) compiled to SymPy.
- match_side(): our own structural matcher (SymPy's .match gives degenerate bindings such as u = 0, k = 0).
- search(): goal L <= R; "left" lemmas enlarge L, "right" lemmas shrink R; every new goal is screened on
  sample points first (a false goal is dropped in milliseconds), then closed by the solver's certificates.
- cert_amgm(): Buffalo Way + weighted AM-GM covering found by an exact LP over Fractions (no scipy in Pyodide).
- THEOREM_NAMES / theorem_note(): display names of the lemma families, statements from IneqMath (CC BY-SA).
"""
import itertools, math, time
from fractions import Fraction as Fr
import sympy as sp

from ineq_lemmas_data import LEMMAS

FAMILY = {"Cauchy_Schwarz": "Cauchy–Schwarz", "AM_GM": "AM-GM", "weighted_AM_GM": "weighted AM-GM",
          "weighted_Power_Mean": "power mean", "Rearrange": "rearrangement", "Chebyshev": "Chebyshev",
          "Muirhead": "Muirhead", "AM_HM": "AM-HM", "Jensen": "Jensen", "weighted_Jensen": "weighted Jensen",
          "Karamata": "Karamata", "Titu": "Titu (Engel form of Cauchy–Schwarz)", "Schur": "Schur",
          "Holder": "Hölder", "Vasc": "Vasc (Vasile Cîrtoaje)"}

def family(name):
    for k in sorted(FAMILY, key=len, reverse=True):
        if name.startswith(k): return FAMILY[k]
    return name.split("_")[0]

# ---------------------------------------------------------------- compiling the lemmas
class Lemma:
    __slots__ = ("name", "dir", "params", "core_in", "core_out", "hyps", "arity", "kpos", "extra")
    def __init__(s, L):
        s.name, s.dir = L["name"], L["dir"]
        s.extra = bool(L.get("source"))
        syms = {v: sp.Symbol("_" + v) for v in L["vars"]}
        loc = dict(syms); loc["sqrt"] = sp.sqrt
        I = sp.sympify(L["input"], locals=loc); O = sp.sympify(L["output"], locals=loc)
        k, l = syms.get("k"), syms.get("l")
        if k is None or l is None: raise ValueError("no k, l")
        s.core_in = I.subs({k: 1, l: 0}); s.core_out = O.subs({k: 1, l: 0})
        for E, C in ((I, s.core_in), (O, s.core_out)):     # the lemma must be k * core + l
            if sp.simplify(E - (k * C + l)) != 0: raise ValueError("not linear in k")
        s.params = [syms[v] for v in L["vars"] if v not in ("k", "l")]
        s.hyps = []
        for h in L["hyps"]:
            if "!=" in h: continue
            if "=" in h and not any(o in h for o in (">=", "<=")):
                a_, b_ = h.split("=", 1); s.hyps.append(("eq", sp.sympify(a_, locals=loc) - sp.sympify(b_, locals=loc)))
                continue
            r = sp.sympify(h, locals=loc)
            if isinstance(r, (sp.GreaterThan, sp.StrictGreaterThan)): s.hyps.append((">=" if isinstance(r, sp.GreaterThan) else ">", r.lhs - r.rhs))
            elif isinstance(r, (sp.LessThan, sp.StrictLessThan)): s.hyps.append((">=" if isinstance(r, sp.LessThan) else ">", r.rhs - r.lhs))
        have = {str(e) for op, e in s.hyps if op in (">=", ">")}
        for v in s.params:                      # base variables u, v, w (u1, v2, ...) non-negative: some Lean
            nm = str(v)[1:]                      # headers omit it (the Titu variants need u > 0); an extra
            if nm[:1] in "uvw" and str(v) not in have:   # premise only narrows where a lemma applies
                s.hyps.append((">=", v))
        s.kpos = any(str(e) == "_k" and op == ">" for op, e in s.hyps)
        s.arity = len(s.core_in.args) if s.core_in.is_Add else 1

_LIB = None
_LIB_EXT = None
def lib(extended=False):
    """The compiled lemmas. Lemmas with a "source" (added after the NeqLIPS import, 2.16.0) are the extended set:
    on the eval set they prove nothing the 134 don't, and they make a failing search run to its time cap, so they are
    used only when a claim is stuck (escalation strategy "lemmas")."""
    global _LIB, _LIB_EXT
    if _LIB_EXT is None:
        allc = _compile_all()
        _LIB_EXT = allc
        _LIB = [x for x in allc if not getattr(x, "extra", False)]
    return _LIB_EXT if extended else _LIB

def _compile_all():
    if True:
        out = []
        for L in LEMMAS:
            try: out.append(Lemma(L))
            except Exception: pass
        return out

# ---------------------------------------------------------------- structural matcher
def _same(a, b):
    if a == b: return True
    try: return sp.expand(a - b) == 0
    except Exception: return False

def _m(p, e, B, P):
    """Yield bindings (dicts) extending B so that p (pattern, parameters P) equals e."""
    if p in P:
        if p in B:
            if _same(B[p], e): yield B
            return
        if e == 0: return
        nb = dict(B); nb[p] = e; yield nb; return
    if not p.free_symbols & P:
        if _same(p, e): yield B
        return
    if p.is_Pow:
        bp, xp = p.args
        if e.is_Pow:
            be, xe = e.args
            for b1 in _m(xp, xe, B, P):
                yield from _m(bp, be, b1, P)
        if xp.is_Number and bp in P and bp not in B:       # u**2 matched to (a+b): u = sqrt(a+b)
            if e.is_Pow and e.args[1].is_Number:
                if e.args[1] != xp: yield {**B, bp: e.args[0] ** (e.args[1] / xp)}
            elif e.is_Symbol or e.is_Add or e.is_Mul:
                yield {**B, bp: sp.Pow(e, 1 / xp)}
        if xp in P and xp not in B and (e.is_Symbol or e.is_Add) and _m_ok(bp, e):
            for b1 in _m(bp, e, B, P):
                yield {**b1, xp: sp.Integer(1)}
        return
    if p.func != e.func or not (p.is_Add or p.is_Mul):
        if p.is_Mul and not e.is_Mul:                       # pattern c*u against a single factor
            cp, rest = p.as_coeff_Mul()
            if cp != 1 and cp.is_Number:
                yield from _m(rest, sp.expand(e / cp) if e.is_Add else e / cp, B, P)
        return
    pa, ea = list(p.args), list(e.args)
    if len(pa) == len(ea):
        for perm in itertools.permutations(ea):
            yield from _seq(pa, list(perm), B, P)
        return
    if len(ea) > len(pa):                                   # one free parameter absorbs the rest
        free_ = [i for i, x in enumerate(pa) if x in P and x not in B]
        for i in free_:
            others = pa[:i] + pa[i + 1:]
            for pick in itertools.permutations(range(len(ea)), len(others)):
                rest = [ea[j] for j in range(len(ea)) if j not in pick]
                for b1 in _seq(others, [ea[j] for j in pick], B, P):
                    yield from _m(pa[i], p.func(*rest), b1, P)
            break

def _m_ok(bp, e): return True

def _seq(ps, es, B, P):
    if not ps: yield B; return
    for b1 in _m(ps[0], es[0], B, P):
        yield from _seq(ps[1:], es[1:], b1, P)

# ---------------------------------------------------------------- premises of a lemma instance
def nonneg(e):
    """Structural proof that e >= 0 when every free symbol is positive (or non-negative)."""
    if e.is_Number: return e >= 0
    if e.is_Symbol: return bool(e.is_nonnegative)
    if e.is_Add or e.is_Mul: return all(nonneg(a) for a in e.args)
    if e.is_Pow:
        b, x = e.args
        if x.is_Integer and x % 2 == 0: return True
        return nonneg(b)
    if isinstance(e, (sp.Abs,)): return True
    return False

def positive(e):
    if e.is_Number: return e > 0
    if e.is_Symbol: return bool(e.is_positive)
    if e.is_Add: return all(nonneg(a) for a in e.args) and any(positive(a) for a in e.args)
    if e.is_Mul: return all(positive(a) for a in e.args)
    if e.is_Pow: return positive(e.args[0])
    return False

def hyps_ok(lem, B, k):
    """'proved' if every premise is proved structurally, 'numeric' if some hold only on samples, None if one fails."""
    sub = dict(B); sub[sp.Symbol("_k")] = k
    worst = "proved"
    for op, ex in lem.hyps:
        e = ex.xreplace(sub)
        if e.free_symbols & set(lem.params): return None
        if op == "eq":
            if not _same(e, 0): return None
            continue
        if op == ">" and positive(e): continue
        if op == ">=" and nonneg(e): continue
        try:
            if e.is_Number:
                if (op == ">" and e > 0) or (op == ">=" and e >= 0): continue
                return None
        except TypeError:
            return None
        worst = "numeric"
    return worst

# ---------------------------------------------------------------- applying lemmas to one side
def _terms(S): return list(S.args) if S.is_Add else [S]

def apply_side(S, side_dir, limit=400, deadline=None, extended=False):
    """All (new_side, lemma, binding, premise_status) for lemmas of direction side_dir applied to side S."""
    out, seen = [], set()
    T = _terms(S)
    for lem in lib(extended):
        if lem.dir != side_dir: continue
        P = set(lem.params)
        groups = []
        if lem.arity == 1:
            groups = [(t,) for t in T]
        elif len(T) >= lem.arity and math.comb(len(T), lem.arity) <= 60:
            groups = list(itertools.combinations(T, lem.arity))
        if len(T) == 1 and lem.arity > 1 and T[0].is_Mul:   # k * (sum) as one term
            groups.append((T[0],))
        for g in groups:
            if deadline and time.perf_counter() > deadline: return out
            G = sp.Add(*g)
            rest = S - G
            cands = []
            c, body = G.as_coeff_Mul() if not G.is_Add else (sp.Integer(1), G)
            cands.append((c, body))
            if G.is_Add:
                cs = [t.as_coeff_Mul()[0] for t in G.args]
                if all(x.is_Rational for x in cs):
                    gk = cs[0]
                    for x in cs[1:]: gk = sp.gcd(gk, x)
                    if gk not in (0, 1) and gk > 0: cands.append((gk, sp.expand(G / gk)))
            if not G.is_Add and body.is_Mul:                # k * (u + v) written as a product with a sum factor
                facs = body.args
                for i, f in enumerate(facs):
                    if f.is_Add or f.is_Pow:
                        cands.append((c * sp.Mul(*(facs[:i] + facs[i + 1:])), f))
            for k, body in cands:
                if not (positive(k) or (lem.kpos is False and nonneg(k))): continue
                n = 0
                for B in _m(lem.core_in, body, {}, P):
                    n += 1
                    if n > 6: break
                    st = hyps_ok(lem, B, k)
                    if st is None: continue
                    new = rest + k * lem.core_out.xreplace(B)
                    key = sp.srepr(new)
                    if key in seen: continue
                    seen.add(key); out.append((new, lem, B, st))
                    if len(out) >= limit: return out
    return out

# ---------------------------------------------------------------- numeric screening
def margin(L, R, free, pts):
    """Smallest R - L over the sample points (normalised); None if not finite somewhere."""
    try:
        f = sp.lambdify(free, R - L, "math"); sc = sp.lambdify(free, sp.Abs(R) + sp.Abs(L) + 1, "math")
    except Exception:
        return None
    worst = math.inf
    for p in pts:
        try:
            v = f(*p); s = sc(*p)
        except (ValueError, ZeroDivisionError, OverflowError, TypeError):
            continue
        if isinstance(v, complex) or not math.isfinite(v): return None
        worst = min(worst, v / s)
    return worst

def complexity(e):
    radicals = sum(1 for x in sp.preorder_traversal(e) if x.is_Pow and not x.args[1].is_Integer)
    return radicals * 10 + sp.count_ops(e)

# ---------------------------------------------------------------- the search
def search(L, R, free, pts, closer, deadline, beam=6, depth=3, log=None, extended=False):
    """Prove L <= R. closer(L, R) -> (name, text) or None. Returns dict with steps or None."""
    start = (L, R, [])
    frontier = [start]; seen = {sp.srepr((L, R))}
    tried = 0
    for d in range(depth + 1):
        nxt = []
        for (Lc, Rc, steps) in frontier:
            if time.perf_counter() > deadline: return {"steps": None, "tried": tried, "timeout": True}
            if steps:
                cl = closer(Lc, Rc)
                if cl:
                    return {"steps": steps, "closed_by": cl, "tried": tried,
                            "proved": all(s["premises"] == "proved" for s in steps)}
            if d == depth: continue
            for side_dir, S in (("left", Lc), ("right", Rc)):
                for new, lem, B, st in apply_side(S, side_dir, deadline=deadline, extended=extended):
                    tried += 1
                    L2, R2 = (new, Rc) if side_dir == "left" else (Lc, new)
                    key = sp.srepr((L2, R2))
                    if key in seen: continue
                    seen.add(key)
                    mg = margin(L2, R2, free, pts)
                    if mg is None or mg < -1e-9: continue
                    step = {"lemma": lem.name, "family": family(lem.name), "side": side_dir, "premises": st,
                            "goal": "%s <= %s" % (sp.sstr(L2), sp.sstr(R2))}
                    nxt.append((complexity(L2) + complexity(R2) - 50 * min(mg, 1), L2, R2, steps + [step]))
                    if time.perf_counter() > deadline: break
        nxt.sort(key=lambda x: x[0])
        frontier = [(a, b, c) for _, a, b, c in nxt[:beam]]
        if not frontier: break
    return {"steps": None, "tried": tried}

# ---------------------------------------------------------------- exact LP (Fractions) for AM-GM covering
def _lp_feasible(A, b, max_iter=4000):
    """Find x >= 0 with A x <= b (Fractions), or None. Phase-1 simplex, Bland's rule."""
    m, n = len(A), len(A[0]) if A else 0
    # rows with b < 0: multiply by -1 -> -A x >= -b; add surplus + artificial
    T = []; basis = []; nart = 0
    cols = n + m   # x, slack/surplus
    art_rows = [i for i in range(m) if b[i] < 0]
    width = cols + len(art_rows) + 1
    for i in range(m):
        row = [Fr(0)] * width
        sgn = -1 if b[i] < 0 else 1
        for j in range(n): row[j] = Fr(A[i][j]) * sgn
        row[n + i] = Fr(sgn)               # slack (+1) or surplus (-1 after the sign flip)
        row[-1] = Fr(b[i]) * sgn
        if b[i] < 0:
            row[cols + nart] = Fr(1); basis.append(cols + nart); nart += 1
        else:
            basis.append(n + i)
        T.append(row)
    if not nart: return [Fr(0)] * n
    obj = [Fr(0)] * width
    for i in range(m):
        if basis[i] >= cols:
            for j in range(width): obj[j] -= T[i][j]
    for j in range(cols, cols + nart): obj[j] += 1
    for _ in range(max_iter):
        enter = next((j for j in range(width - 1) if obj[j] < 0), None)
        if enter is None: break
        best = None
        for i in range(m):
            if T[i][enter] > 0:
                r = T[i][-1] / T[i][enter]
                if best is None or r < best[0] or (r == best[0] and basis[i] < basis[best[1]]): best = (r, i)
        if best is None: return None
        i = best[1]; pv = T[i][enter]
        T[i] = [x / pv for x in T[i]]
        for r_ in range(m):
            if r_ != i and T[r_][enter] != 0:
                f = T[r_][enter]; T[r_] = [x - f * y for x, y in zip(T[r_], T[i])]
        if obj[enter] != 0:
            f = obj[enter]; obj = [x - f * y for x, y in zip(obj, T[i])]
        basis[i] = enter
    if -obj[-1] != 0: return None
    x = [Fr(0)] * n
    for i, bv in enumerate(basis):
        if bv < n: x[bv] = T[i][-1]
    return x

def amgm_cover(terms, max_cols=900):
    """terms: {exponent tuple: Fraction coeff}. Cover every negative monomial by weighted AM-GM of two positive
    ones (n = lam*p1 + (1-lam)*p2). Returns list of (w, lam, p1, p2, n) or None."""
    pos = {m: c for m, c in terms.items() if c > 0}; neg = {m: -c for m, c in terms.items() if c < 0}
    if not neg: return []
    P, N = list(pos), list(neg)
    cols = []
    for nm in N:
        for p1, p2 in itertools.combinations(P, 2):
            d = [y - x for x, y in zip(p1, p2)]
            k = next((i for i, x in enumerate(d) if x != 0), None)
            if k is None: continue
            mu = Fr(nm[k] - p1[k], d[k])
            if not (0 < mu < 1): continue
            if all(Fr(p1[i]) + mu * d[i] == nm[i] for i in range(len(d))):
                cols.append((1 - mu, p1, p2, nm))
                if len(cols) > max_cols: return None
    if not cols: return None
    A, b = [], []
    for p in P:
        A.append([c[0] if c[1] == p else (1 - c[0]) if c[2] == p else 0 for c in cols]); b.append(pos[p])
    for nm in N:
        A.append([-1 if c[3] == nm else 0 for c in cols]); b.append(-neg[nm])
    x = _lp_feasible(A, b)
    if x is None: return None
    return [(x[i],) + cols[i] for i in range(len(cols)) if x[i] > 0]

def _orderings(P, syms):
    """Orderings to check for the Buffalo Way: one if P is symmetric, else all."""
    E = sp.expand(P)
    sym = all(sp.expand(E.xreplace(dict(zip(syms, perm))) - E) == 0 for perm in itertools.permutations(syms))
    perms = [tuple(syms)] if sym else list(itertools.permutations(syms))
    return perms, sym

def cert_amgm(P, syms, deadline=None, perms=None):
    """Buffalo Way + AM-GM covering for a polynomial P >= 0 in non-negative syms (<= 4). Returns text or None."""
    if len(syms) > 4: return None
    if perms is None: perms, sym = _orderings(P, syms)
    else: sym = False
    gaps = sp.symbols("s_1:%d" % len(syms), nonnegative=True)
    base = sp.Symbol("m_0", nonnegative=True)
    lines = []
    for perm in perms:
        if deadline and time.perf_counter() > deadline: return None
        # perm[0] >= perm[1] >= ... >= perm[-1] = m_0 ; perm[i] = m_0 + gaps[i] + ...
        sub = {}
        for i, v in enumerate(perm):
            sub[v] = base + sum(gaps[i:len(syms) - 1])
        Q = sp.Poly(sp.expand(P.xreplace(sub)), base, *gaps)
        terms = {m: Fr(int(c.p), int(c.q)) for m, c in Q.terms()}
        cov = amgm_cover(terms)
        if cov is None: return None
        lines.append((perm, cov))
    def mono(m):
        names = ["m"] + ["s%d" % (i + 1) for i in range(len(m) - 1)]
        return "*".join(n + ("^%d" % e if e > 1 else "") for n, e in zip(names, m) if e) or "1"
    txt = []
    for perm, cov in lines:
        head = "ordering %s: put %s = m, the others m + gaps s1, s2, ... >= 0" % (" >= ".join(map(str, perm)), perm[-1])
        if not cov: txt.append(head + "; every coefficient is non-negative"); continue
        body = "; ".join("%s*(%s*%s + %s*%s) >= %s*%s" % (w, lam, mono(p1), 1 - lam, mono(p2), w, mono(n)) for w, lam, p1, p2, n in cov[:24])
        txt.append(head + "; weighted AM-GM covers the negative terms: " + body + ("; ..." if len(cov) > 24 else ""))
    return ("(the inequality is symmetric, so one ordering is enough) " if sym else "") + " | ".join(txt)

# ---------------------------------------------------------------- IneqMath statements for the families used
_CAT = {"AM-GM": "Inequality Between Means", "weighted AM-GM": "Inequality Between Means", "power mean": "Inequality Between Means",
        "AM-HM": "Inequality Between Means", "Cauchy–Schwarz": "Cauchy-Schwarz", "Titu (Engel form of Cauchy–Schwarz)": "Cauchy-Schwarz",
        "Chebyshev": "Chebishev", "rearrangement": "Rearrangement", "Jensen": "Jensen", "weighted Jensen": "Jensen",
        "Hölder": "Hölder", "Schur": "Schur", "Muirhead": "Muirhead", "Karamata": "Karamata"}

def theorem_note(families, chars=220):
    """One short statement per family (IneqMath, CC BY-SA 4.0), for Claude's write-up."""
    try:
        from ineq_theorems_data import THEOREMS
    except Exception:
        return []
    out, seen = [], set()
    for fam in families:
        cat = _CAT.get(fam)
        if not cat or fam in seen: continue
        seen.add(fam)
        t = next((x for x in THEOREMS if cat.lower() in x["category"].lower()), None)
        if t:
            st = " ".join(t["statement"].split())
            out.append("%s: %s" % (fam, st[:chars] + ("…" if len(st) > chars else "")))
    return out
