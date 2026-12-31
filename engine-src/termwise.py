"""Two exact strategies for inequalities with radicals (2.18.0), used by solver.prove after the certificates.

1. one_radical: an inequality with exactly ONE radical R = P^(p/q), appearing linearly (A*R + B >= 0, A of known
   sign). With A > 0 it reads R >= Q (Q = -B/A): where Q < 0 it holds because R >= 0; where Q >= 0 both sides are
   non-negative, so it is equivalent to P^p >= Q^q (p > 0) or 1 >= Q^q P^|p| (p < 0): a radical-free inequality,
   proved by the solver's own certificates (Sturm, SOS, Buffalo Way, ...). With A < 0 it reads R <= Q: Q >= 0 and
   Q^q >= P^p are both proved.
2. termwise ("tangent / secant line trick"): for f(x1..xn) >= 0 with positive variables and either a constraint
   x1+...+xn = k or a homogeneous f (then WLOG x1+...+xn = n), f is split into groups G that each depend on one
   variable (or on a pair, for cyclic sums), after using the constraint where it makes a term depend on one variable
   (b + c = k - a) and after rewriting a symmetric polynomial part with power sums (ab+bc+ca = (k^2 - sum x^2)/2).
   A bound G >= m_G + (lambda/c) * (sum of its variables) is LEARNED from samples: lambda maximises the concave dual
   sum m_G(lambda) + lambda*k + C, m_G = numeric infimum (c = how many groups each variable is in). The bound is
   then made exact (tangent at a recognised equality point, or small rationals) and every piece is PROVED: each
   group's bound by the solver (usually via one_radical), the final sum by exact arithmetic. Nothing is trusted
   from the numerics: a wrong guess just fails to prove.

sub(expr, givens, deadline) is the solver's prover: True when expr >= 0 is proved (givens: list of (expr, op) with
op one of "<", "<=", ">", ">=", "==" relative to 0, as in solver._rel).
"""
import itertools, math, time
from fractions import Fraction
import sympy as sp


def _rads(e):
    """The radicals of e with a variable inside (sqrt(3) is a number, not a radical here)."""
    return {p for p in e.atoms(sp.Pow) if p.exp.is_Rational and not p.exp.is_Integer and p.base.free_symbols}


def _quick_pos(P):
    """P > 0 for positive symbols by inspection: a positive number, or numerator and denominator polynomials with
    positive coefficients only."""
    try:
        P = sp.together(P)
        if P.is_number: return bool(P > 0)
        if not all(s.is_positive for s in P.free_symbols): return False
        for X in sp.fraction(P):
            X = sp.expand(X)
            if X.is_number:
                if not X > 0: return False
                continue
            if _rads(X): return False
            if not all(c > 0 for c in sp.Poly(X, *sorted(X.free_symbols, key=str)).coeffs()): return False
        return True
    except Exception:
        return False


def _s(x):
    return sp.sstr(x)


# ------------------------------------------------------------------ 1. one radical
def _merge(f, cons, sub, deadline):
    """sqrt(x)*sqrt(1/(1-x)) -> sqrt(x/(1-x)): radicals multiplied in one term become one radical (SymPy splits them
    when a factor is positive). Valid when every radicand is >= 0, which is checked (by inspection or proved)."""
    out = []
    for T in sp.Add.make_args(f):
        fs = [x for x in sp.Mul.make_args(T) if x.is_Pow and x.exp.is_Rational and not x.exp.is_Integer]
        if len(fs) < 2: out.append(T); continue
        Q = 1
        for x in fs: Q = sp.ilcm(Q, int(x.exp.q))
        for x in fs:
            if not _quick_pos(x.base):
                if time.perf_counter() > deadline or not sub(x.base, cons, deadline): return None
        base = sp.Mul(*[x.base ** int(x.exp * Q) for x in fs])
        rest = sp.Mul(*[x for x in sp.Mul.make_args(T) if x not in fs])
        out.append(rest * sp.Pow(sp.together(base), sp.Rational(1, Q), evaluate=False))
    return sp.Add(*out)


def _regions(Q, x):
    """The intervals of x > 0 where Q >= 0, as lists of givens, or None when they aren't simple."""
    try:
        S = sp.solve_univariate_inequality(sp.together(Q) >= 0, x, relational=False)
        if x.is_positive: S = S.intersect(sp.Interval.open(0, sp.oo))
        elif x.is_nonnegative: S = S.intersect(sp.Interval(0, sp.oo))
    except Exception:
        return None
    if S is sp.S.EmptySet: return []                    # Q < 0 everywhere: nothing left to prove
    ivs = list(S.args) if isinstance(S, sp.Union) else [S]
    # an irrational end is replaced by a rational just outside it: H >= 0 on the larger interval is a stronger claim
    out = []
    for I in ivs:
        if not isinstance(I, sp.Interval): return None
        g = []
        if I.start.is_finite and not (x.is_nonnegative and I.start <= 0):
            lo = I.start if I.start.is_Rational else sp.Rational(math.floor(float(I.start) * 1000), 1000)
            g.append((x - lo, ">="))
        if I.end.is_finite:
            hi = I.end if I.end.is_Rational else sp.Rational(math.ceil(float(I.end) * 1000), 1000)
            g.append((x - hi, "<="))
        out.append(g)
    return out


def one_radical(f, cons, sub, deadline):
    rads = _rads(f)
    if len(rads) > 1:
        f = _merge(f, cons, sub, deadline)
        if f is None: return None
        rads = _rads(f)
    if len(rads) != 1: return None
    Rad = next(iter(rads)); P, r = Rad.base, Rad.exp
    if r.q > 4 or abs(r.p) > 6: return None
    if _rads(P): return None
    t = sp.Dummy("t")
    T = f.xreplace({Rad: t})
    if _rads(T) or t not in T.free_symbols: return None
    A = sp.together(sp.diff(T, t))
    if t in A.free_symbols: return None
    B = sp.together(T.subs(t, 0))
    sign = 1 if _quick_pos(A) else (-1 if _quick_pos(-A) else 0)
    if not sign: return None
    Q = sp.factor(sp.together(-B / A))
    # the radicand must be positive (R real, R >= 0, and x -> x^q monotone on the non-negative numbers)
    if not _quick_pos(P):
        if time.perf_counter() > deadline or not sub(P, cons, deadline): return None
    p, q = int(r.p), int(r.q)
    if sign > 0:
        H = (P ** p - Q ** q) if p > 0 else (1 - Q ** q * P ** (-p))
        H = sp.together(H)
        how = None
        if time.perf_counter() < deadline and sub(H, cons, deadline): how = "everywhere"
        elif time.perf_counter() < deadline:
            xs = (H.free_symbols | Q.free_symbols)
            regs = _regions(Q, next(iter(xs))) if len(xs) == 1 else None
            if regs is not None:
                if all(time.perf_counter() < deadline and sub(H, list(cons) + g, deadline) for g in regs): how = "where Q >= 0"
            elif sub(H, list(cons) + [(Q, ">=")], deadline): how = "where Q >= 0"
        if not how: return None
        text = ("Write it as R >= Q with R = %s and Q = %s. Where Q < 0 it holds because R >= 0. Where Q >= 0 both sides "
                "are non-negative, so it is equivalent to R^%d >= Q^%d, i.e. %s >= 0, which holds %s (checked exactly)."
                % (_s(Rad), _s(Q), q, q, _s(sp.factor(H)), "for every admissible value" if how == "everywhere" else "wherever Q >= 0"))
    else:
        if time.perf_counter() > deadline or not sub(Q, cons, deadline): return None
        H = sp.together((Q ** q - P ** p) if p > 0 else (Q ** q * P ** (-p) - 1))
        if time.perf_counter() > deadline or not sub(H, cons, deadline): return None
        text = ("Write it as R <= Q with R = %s and Q = %s. Q >= 0, so it is equivalent to R^%d <= Q^%d, i.e. %s >= 0, "
                "which holds (checked exactly)." % (_s(Rad), _s(Q), q, q, _s(sp.factor(H))))
    return {"kind": "radical_isolation", "text": text}


# ------------------------------------------------------------------ 2. termwise bounds
def _hdeg(e, syms):
    """Degree of homogeneity, read off the structure (sufficient, exact), or None."""
    if e in syms: return sp.Integer(1)
    if e.is_number: return sp.Integer(0)
    if e.is_Symbol: return None
    if e.is_Add:
        ds = set()
        for a in e.args:
            d = _hdeg(a, syms)
            if d is None: return None
            if not (a.is_number and a == 0): ds.add(d)
        return ds.pop() if len(ds) == 1 else None
    if e.is_Mul:
        tot = sp.Integer(0)
        for a in e.args:
            d = _hdeg(a, syms)
            if d is None: return None
            tot += d
        return tot
    if e.is_Pow and e.exp.is_Rational:
        d = _hdeg(e.base, syms)
        return None if d is None else d * e.exp
    return None


def _sum_constraint(cons, syms):
    for ce, op in cons:
        if op != "==": continue
        try:
            Pp = sp.Poly(sp.expand(ce), *syms)
        except Exception:
            continue
        if Pp.total_degree() != 1: continue
        cs = [Pp.coeff_monomial(s) for s in syms]
        if cs[0] != 0 and all(c == cs[0] for c in cs):
            k = -Pp.coeff_monomial(1) / cs[0]
            if k.is_Rational and k > 0: return k
    return None


def _split(f, syms, k):
    """f = C + sum of groups {frozenset(vars): expr} on the constraint surface sum x = k, or None."""
    groups, C, poly, orig = {}, sp.Integer(0), sp.Integer(0), {}
    for T in sp.Add.make_args(f):
        T0 = T
        S = T.free_symbols & set(syms)
        if not S: C += T; continue
        if not _rads(T) and T.is_polynomial(*syms): poly += T; continue
        if len(S) > 1:
            for i in syms:
                done = False
                for j in syms:
                    if j == i or j not in S: continue
                    T2 = T.xreplace({j: k - sum(s for s in syms if s != j)})
                    if (T2.free_symbols & set(syms)) == {i}:
                        T, S, done = T2, {i}, True; break
                if done: break
        if len(S) > 2: return None
        key = frozenset(S)
        groups[key] = groups.get(key, 0) + T
        orig.setdefault(key, [0, False]); orig[key][0] += T0; orig[key][1] |= T is not T0
    if poly != 0:
        poly = sp.expand(poly)
        if any(sum(1 for e_ in m if e_) > 1 for m in sp.Poly(poly, *syms).monoms()):
            # a symmetric polynomial part: power sums, then sum x = k
            from sympy.polys.polyfuncs import symmetrize
            try:
                sym, rem, defs = symmetrize(poly, *syms, formal=True)
            except Exception:
                return None
            if rem != 0: return None
            env = dict(defs)
            e1, e2 = defs[0][0], defs[1][0]
            if len(defs) > 2 and sym.has(defs[2][0]): return None
            ps = sp.Dummy("p2")
            expr = sp.expand(sym.xreplace({e1: k}))
            expr = sp.expand(expr.xreplace({e2: (k ** 2 - ps) / 2}))
            if expr.has(e2) or sp.degree(expr, ps) > 1: return None
            a2 = expr.coeff(ps, 1); C += expr.coeff(ps, 0)
            poly = a2 * sum(s ** 2 for s in syms)
        for m, c in sp.Poly(poly, *syms).terms():
            term = c * sp.prod([s ** e_ for s, e_ in zip(syms, m)])
            S = term.free_symbols & set(syms)
            if not S: C += term; continue
            key = frozenset(S)
            if key not in groups:
                # a pure linear piece with equal coefficients is a constant on sum x = k: handled below
                groups[key] = 0
            groups[key] += term
    # linear pieces c*x_i with the same c for all i in groups of their own, when the other groups are pairs
    pairs = [g for g in groups if len(g) == 2]
    if pairs:
        singles = [g for g in groups if len(g) == 1]
        if singles:
            cs = []
            for g in singles:
                (x,) = tuple(g)
                G = sp.expand(groups[g])
                if not (G.is_polynomial(x) and sp.degree(G, x) <= 1): return None
                cs.append(G.coeff(x, 1)); C += G.coeff(x, 0)
            if len(singles) != len(syms) or any(c != cs[0] for c in cs): return None
            C += cs[0] * k
            for g in singles: del groups[g]
    groups = {g: G for g, G in groups.items() if G != 0}
    return (groups, C, orig) if groups else None


def _lam(G, xs):
    F = sp.lambdify(xs, G, "math")
    def h(*v):
        try:
            y = F(*v)
            if isinstance(y, complex): return math.inf
            return float(y) if math.isfinite(y) else math.inf
        except Exception:
            return math.inf
    return h


def _grid1(k, n=260):
    k = float(k)
    pts = [k * (i + 0.5) / n for i in range(n)] + [k * 10 ** (-e) for e in range(3, 10)] + [k * (1 - 10 ** (-e)) for e in range(3, 7)]
    return sorted(pts)


def _inf1(h, lam, k):
    best, arg = math.inf, None
    for x in _grid1(k):
        v = h(x) - lam * x
        if v < best: best, arg = v, x
    if arg is None: return math.inf, None
    lo, hi = max(1e-12, arg - float(k) / 130), min(float(k) * (1 - 1e-12), arg + float(k) / 130)
    for _ in range(60):
        m1, m2 = lo + (hi - lo) / 3, hi - (hi - lo) / 3
        if h(m1) - lam * m1 < h(m2) - lam * m2: hi = m2
        else: lo = m1
    x = (lo + hi) / 2; v = h(x) - lam * x
    return (v, x) if v < best else (best, arg)


def _inf2(h, lam, k, n=48):
    k = float(k); best, arg = math.inf, None
    for i in range(n):
        for j in range(n - i):
            u, v = k * (i + 0.5) / (n + 1), k * (j + 0.5) / (n + 1)
            y = h(u, v) - lam * (u + v)
            if y < best: best, arg = y, (u, v)
    if arg is None: return math.inf, None
    u, v = arg; step = k / n
    for _ in range(80):
        moved = False
        for du, dv in ((step, 0), (-step, 0), (0, step), (0, -step), (step, -step), (-step, step)):
            a, b = u + du, v + dv
            if a <= 0 or b <= 0 or a + b >= k: continue
            y = h(a, b) - lam * (a + b)
            if y < best: best, u, v, moved = y, a, b, True
        if not moved: step /= 2
        if step < 1e-10: break
    return best, (u, v)


def _rat(x, den=64, tol=1e-6):
    fr = Fraction(x).limit_denominator(den)
    return sp.Rational(fr.numerator, fr.denominator) if abs(float(fr) - x) < tol else None


def _exact_sign(total):
    v = sp.N(total, 60)
    if not v.is_real: return None
    if abs(v) > 1e-40: return 1 if v > 0 else -1
    return 0 if sp.simplify(total) == 0 else None


def termwise(f, syms, cons, sub, deadline):
    n = len(syms)
    if n < 2 or n > 4 or not all(s.is_positive for s in syms): return None
    if not _rads(f) and f.is_polynomial(*syms): return None          # polynomial: the certificates' job
    k = _sum_constraint(cons, syms)
    wlog = False
    if k is None:
        if any(op != ">" for _, op in cons) or cons: return None
        if _hdeg(f, syms) is None: return None
        k, wlog = sp.Integer(n), True
    elif len([1 for _, op in cons if op == "=="]) > 1 or any(op != "==" for _, op in cons):
        return None
    sp_ = _split(f, syms, k)
    if not sp_: return None
    groups, C, orig = sp_
    occ = {s: sum(1 for g in groups if s in g) for s in syms}
    c = occ[syms[0]]
    if c == 0 or any(v != c for v in occ.values()): return None
    keys = list(groups)
    hs = {g: _lam(groups[g], sorted(g, key=lambda s: syms.index(s))) for g in keys}
    Cf = float(C); kf = float(k)

    def inf_of(g, lam):
        return _inf1(hs[g], lam / c, kf) if len(g) == 1 else _inf2(hs[g], lam / c, kf)

    def dual(lam):
        tot = lam * kf + Cf
        for g in keys:
            tot += inf_of(g, lam)[0]
            if time.perf_counter() > deadline: raise TimeoutError
        return tot
    # bracket lambda by the slopes of the groups near the middle of the range
    try:
        lo, hi = -50.0, 50.0
        for _ in range(70):
            m1, m2 = lo + (hi - lo) / 3, hi - (hi - lo) / 3
            if dual(m1) < dual(m2): lo = m1
            else: hi = m2
            if hi - lo < 1e-9: break
        lam_n = (lo + hi) / 2; D = dual(lam_n)
    except TimeoutError:
        return None
    if not (D > -1e-7): return None                      # no termwise linear bound can work
    # exact candidates for lambda: the tangent at a recognised interior minimum point, then small rationals
    cands = []
    for g in keys:
        v, at = inf_of(g, lam_n)
        if at is None: continue
        xs = sorted(g, key=lambda s: syms.index(s))
        pt = [at] if len(g) == 1 else list(at)
        rp = [_rat(x) for x in pt]
        if all(rp) and all(0 < x < k for x in rp):
            d = sp.diff(groups[g], xs[0]).subs(dict(zip(xs, rp)))
            cands.append(sp.nsimplify(sp.simplify(d * c)))
    for den in (1, 2, 3, 4, 6, 8, 12, 24, 60):
        q = _rat(lam_n, den, 2e-3)          # a candidate only: everything is proved afterwards
        if q is not None: cands.append(q)
    seen, lams = set(), []
    for L in cands:
        key_ = str(L)
        if key_ not in seen and L.is_real: seen.add(key_); lams.append(L)
    for L in lams[:4]:
        if time.perf_counter() > deadline: return None
        Lf = float(L)
        ms, ok = {}, True
        for g in keys:
            v, at = inf_of(g, Lf)
            if not math.isfinite(v): ok = False; break
            xs = sorted(g, key=lambda s: syms.index(s))
            pt = [at] if len(g) == 1 else list(at)
            rp = [_rat(x) for x in pt]
            opts = []
            if all(rp) and all(0 < x < k for x in rp):
                opts.append(sp.nsimplify(sp.simplify(groups[g].subs(dict(zip(xs, rp))) - L / c * sum(rp))))
            q = _rat(v, 1000, 1e-9)
            if q is not None: opts.append(q)
            opts = [o for o in opts if o.is_real and float(o) <= v + 1e-9]
            if not opts: ok = False; break
            ms[g] = max(opts, key=lambda o: float(o))
        if not ok: continue
        total = sum(ms.values()) + L * k + C
        sgn = _exact_sign(total)
        if sgn is None or sgn < 0: continue
        # prove every group's bound (identical groups up to renaming once)
        proved, lines = {}, []
        for g in keys:
            xs = sorted(g, key=lambda s: syms.index(s))
            claim = groups[g] - L / c * sum(xs) - ms[g]
            canon = sp.srepr(claim.xreplace(dict(zip(xs, sp.symbols("u_tw v_tw", positive=True)[:len(xs)]))))
            inside = [(sum(xs) - k, "<")] if len(xs) < n else []
            if canon not in proved:
                if time.perf_counter() < deadline and sub(claim, [], deadline): proved[canon] = False
                elif inside and time.perf_counter() < deadline and sub(claim, inside, deadline): proved[canon] = True
                else: break
            o = orig.get(g)
            # a term rewritten with the constraint is shown in both forms (when the group is only such terms)
            reduced = o and o[1] and len(sp.Add.make_args(groups[g])) == len(sp.Add.make_args(o[0]))
            shown = ("%s = %s (as %s = %s)" % (_s(o[0]), _s(groups[g]), " + ".join(map(str, syms)), _s(k))) if reduced else _s(groups[g])
            lines.append("%s >= %s for %s > 0%s" % (shown, _s(sp.expand(L / c * sum(xs) + ms[g])), ", ".join(map(str, xs)),
                                                    (" with " + _s(sum(xs)) + " < " + _s(k)) if proved[canon] else ""))
        else:
            head = ("The inequality is homogeneous, so we may assume %s = %s. " % (" + ".join(map(str, syms)), _s(k))) if wlog else ""
            text = (head + "Bound each term by a line (tangent / secant line trick, slope %s):\n" % _s(L) +
                    "\n".join("- " + ln for ln in lines) +
                    "\nEach bound is proved exactly (one radical isolated and raised to its power, then a polynomial certificate). "
                    "Adding them and using %s = %s gives the inequality%s." % (" + ".join(map(str, syms)), _s(k),
                    " (the bounds add up to exactly the right-hand side)" if sgn == 0 else ""))
            return {"kind": "termwise", "text": text, "slope": str(L)}
    return None


# ------------------------------------------------------------------ 3. power weights (homogeneous of degree 0)
def power_weights(f, syms, sub, deadline):
    """f = T_1 + ... + T_n - K with every T_i homogeneous of degree 0 and T_i = K/n when all variables are equal:
    look for T_i >= K * m_i / (m_1 + ... + m_n) with monomials m_i (rational exponents). The derivatives at
    x_1 = ... = x_n fix the exponents. Adding the n bounds gives f >= 0 (the classical proof of IMO 2001/2)."""
    n = len(syms)
    if n < 2 or n > 4 or not all(s.is_positive for s in syms): return None
    args = sp.Add.make_args(sp.expand(f, deep=False, power_base=False, power_exp=False, log=False, multinomial=False, basic=False))
    K = -sum((a for a in args if a.is_number), sp.Integer(0)); T = [a for a in args if not a.is_number]
    if len(T) != n or K == 0 or not K.is_Rational: return None
    if any(_hdeg(t, syms) != 0 for t in T): return None
    ones = dict.fromkeys(syms, sp.Integer(1))
    if any(sp.simplify(t.subs(ones) - K / n) != 0 for t in T): return None
    ex = []
    for t in T:
        row = [sp.nsimplify(sp.simplify(sp.diff(t, s).subs(ones))) * n / K for s in syms]
        if not all(r.is_Rational for r in row): return None
        ex.append(row)
    if any(sum(r[j] for r in ex) != 0 for j in range(n)): return None
    low = [min(r[j] for r in ex) for j in range(n)]
    ex = [[r[j] - low[j] for j in range(n)] for r in ex]                      # a common monomial cancels in the quotient
    if all(v == 0 for r in ex for v in r) or any(v.q > 6 or v > 12 for r in ex for v in r): return None
    q = sp.ilcm(*[v.q for r in ex for v in r])
    mon = [sp.prod([s ** v for s, v in zip(syms, r)]) for r in ex]
    big = [sp.prod([s ** int(v * q) for s, v in zip(syms, r)]) for r in ex]   # after x -> x^q
    up = {s: s ** q for s in syms}
    claims = [sp.powdenest(t.xreplace(up), force=True) - K * m / sum(big) for t, m in zip(T, big)]
    fs = [_lam(c, syms) for c in claims]
    pts = [[1.0 + 0.5 * ((7 * i + 3 * j * j + 5 * i * j) % 11 - 5) / 6 for j in range(n)] for i in range(40)]
    pts += [[10.0 ** (((i // 5 ** j) % 5) - 2) for j in range(n)] for i in range(5 ** min(n, 3))]
    try:
        if any(g(*p) < -1e-9 for g in fs for p in pts): return None           # a screen only
    except Exception:
        return None
    proved = set()
    for c in claims:
        if any(sp.srepr(c.xreplace(dict(zip(syms, p)))) in proved for p in itertools.permutations(syms)): continue
        if time.perf_counter() > deadline or not sub(c, [], deadline): return None
        proved.add(sp.srepr(c))
    S = " + ".join(_s(m) for m in mon)
    text = ("Bound each term by its share of a sum of powers:\n" +
            "\n".join("- %s >= %s" % (_s(t), ("" if K == 1 else _s(K) + "*") + "(" + _s(m) + ")/(" + S + ")") for t, m in zip(T, mon)) +
            ("\nTo get rid of the fractional powers replace %s; each" % ", ".join("%s by %s^%d" % (s, s, q) for s in syms) if q > 1 else "\nEach") +
            " bound is then proved exactly (a radical is isolated and raised to its power, then a polynomial certificate). "
            "Adding the %d bounds gives %s on the right-hand side, which is the claim." % (n, _s(K)))
    return {"kind": "power_weights", "text": text}
