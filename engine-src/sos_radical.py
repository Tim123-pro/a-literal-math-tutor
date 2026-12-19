"""SOS for symmetric 3-variable inequalities with radicals (2.12.0; brief claude/radical-ineq-fix-brief.md, fix 2).

Automates the method of the owner's pr15 proof:
 1. clear the radical denominators: multiply both sides by M > 0 so that the left side is a sum of three
    alpha_i * beta_i (square roots of polynomials);
 2. the Lagrange form: the right side squared is (exactly) sum alpha_i^2 * sum_{i<j} beta_i beta_j, or 3 * sum alpha_i^2
    times the geometric mean of the beta_i beta_j (then AM-GM), so it suffices that
        (sum alpha_i beta_i)^2 >= sum alpha_i^2 * sum_{i<j} beta_i beta_j;
 3. Lagrange's identity + the difference identity for each pair gives the SOS form
        S_a (b-c)^2 + S_b (c-a)^2 + S_c (a-b)^2 >= 0,   S = T1/(beta_i+beta_j)^2 - T2/(gamma_i+gamma_j)^2,
    gamma_i = alpha_i / beta_i (checked as an exact identity);
 4. WLOG a >= b >= c (the inequality is symmetric, checked exactly); try the standard SOS criteria, numerically first;
 5. prove each needed claim (S_k >= 0, S_k + S_l >= 0) by bounding the radicals with a small library of local bounds
    (gamma >= kappa*beta from a polynomial check, (sqrt x + sqrt y)^2 <= 2(x+y) and >= x+y, AM-GM / GM-HM on a product,
    Cauchy-Schwarz on a product of two-term sums), each bound screened numerically first, then close the polynomials
    left with the Buffalo Way (a = c+s+t, b = c+t) + weighted AM-GM (ineq_lib.cert_amgm).
Everything that is claimed is checked: identities exactly (proof_bank.radical_zero), polynomial positivity by
certificates, the sign of every coefficient a bound is applied to. The result is a proof outline for Claude.
"""
import itertools, math, random, time, os
DEBUG = os.environ.get("SOS_DEBUG")
def _dbg(*a):
    if DEBUG: print("[sos %.2f]" % time.perf_counter(), *a, flush=True)
from fractions import Fraction as Fr
import sympy as sp

A_, B_, C_ = sp.symbols("a b c", positive=True)
S_, T_ = sp.symbols("s t", nonnegative=True)
ABC = (A_, B_, C_)
ORD = {A_: C_ + S_ + T_, B_: C_ + T_}           # a >= b >= c
GAPS = (C_, S_, T_)


class Stop(Exception):
    pass


def _rz(expr):
    import proof_bank
    return proof_bank.radical_zero(expr, list(ABC))


# ------------------------------------------------------------ factor-power form
def fpow(expr):
    """expr = coefficient * prod f^e (f irreducible positive polynomials or primes, e rational) -> {f: e} or None."""
    out = {}
    def add(f, e):
        f = sp.expand(f)
        out[f] = out.get(f, 0) + sp.Rational(e)
    for arg in sp.Mul.make_args(sp.factor_terms(expr)):
        base, ex = arg.as_base_exp()
        if not ex.is_Rational: return None
        if base.is_Number:
            if not base.is_Rational or base <= 0: return None
            n, d = sp.fraction(base)
            for p, m in sp.factorint(int(n)).items(): add(p, m * ex)
            for p, m in sp.factorint(int(d)).items(): add(p, -m * ex)
            continue
        cf, fl = sp.factor_list(sp.together(base))
        if cf != 1:
            if not cf.is_Rational or cf <= 0: return None
            n, d = sp.fraction(cf)
            for p, m in sp.factorint(int(n)).items(): add(p, m * ex)
            for p, m in sp.factorint(int(d)).items(): add(p, -m * ex)
        for f, m in fl:
            try:
                P = sp.Poly(f, *ABC)
            except Exception:
                return None                               # a radical inside: not a product of polynomial factors
            if not all(co > 0 for co in P.coeffs()): return None
            add(f, m * ex)
    return {f: e for f, e in out.items() if e != 0}


def _fp_add(x, y, k=1):
    """x + k*y for factor-power dicts (zero exponents dropped); x alone scaled when y is empty and k given."""
    if y == {} and k != 1:
        return {g: e * k for g, e in x.items() if e * k != 0}
    out = dict(x)
    for g, e in y.items(): out[g] = out.get(g, 0) + k * e
    return {g: e for g, e in out.items() if e != 0}


def fexpr(fp):
    return sp.Mul(*[sp.Pow(f, e) for f, e in fp.items()])


# ------------------------------------------------------------ radical expressions: {frozenset(factors): coeff}
def _sqrt_parts(W):
    """sqrt(W), W a positive rational function -> (rational factor, frozenset of factors under one square root)."""
    fp = fpow(W)
    if fp is None: raise Stop("radicand not a product of positive factors")
    rat, rad = sp.Integer(1), []
    for f, e in fp.items():
        if not e.is_Integer: raise Stop("nested radical")
        e = int(e)
        rat *= f ** (e // 2)
        if e % 2: rad.append(f)
    return rat, frozenset(rad)


def rsqrt(W):
    r, m = _sqrt_parts(W)
    return {m: r}


def radd(*xs):
    out = {}
    for x in xs:
        for m, c in x.items(): out[m] = out.get(m, 0) + c
    return {m: c for m, c in out.items() if c != 0}


def rscale(x, k):
    return {m: c * k for m, c in x.items()}


def rmul(x, y):
    out = {}
    for m1, c1 in x.items():
        for m2, c2 in y.items():
            sq = m1 & m2
            m = m1 ^ m2
            out[m] = out.get(m, 0) + c1 * c2 * sp.Mul(*sq)
    return {m: c for m, c in out.items() if c != 0}


def rclear(x):
    """Multiply by the (positive) common denominator: polynomial coefficients. Returns (x', denominator)."""
    parts, L = [], {}
    for m, c in x.items():
        n, d = sp.fraction(sp.together(c))
        fd = fpow(d) if not d.is_Number or d != 1 else {}
        if fd is None: raise Stop("denominator sign")
        if any(not e.is_Integer for e in fd.values()): raise Stop("denominator")
        parts.append((m, n, fd))
        for g, e in fd.items(): L[g] = max(L.get(g, 0), e)
    out = {}
    for m, n, fd in parts:
        mult = sp.Mul(*[g ** (e - fd.get(g, 0)) for g, e in L.items()])
        out[m] = sp.expand(n * mult)
    return {m: c for m, c in out.items() if c != 0}, fexpr(L)


_LAM = {}
def _lam(c):
    f = _LAM.get(c)
    if f is None:
        f = _LAM[c] = sp.lambdify(ABC, c, "math")
    return f


def rnum(x, pts):
    """Values at points (floats)."""
    fns = [(_lam(c), [_lam(f) for f in m]) for m, c in x.items()]
    out = []
    for p in pts:
        v = 0.0
        for fc, fs in fns:
            r = fc(*p)
            for f in fs: r *= math.sqrt(f(*p))
            v += r
        out.append(v)
    return out


def _evident_pos(P):
    """P > 0 for positive a, b, c: a nonzero polynomial (or a fraction of such) with only positive coefficients."""
    n, d = sp.fraction(sp.together(P))
    try:
        for q in (n, d):
            if q.is_Number:
                if q <= 0: return False
                continue
            Pq = sp.Poly(sp.expand(q), *ABC)
            if not all(co > 0 for co in Pq.coeffs()): return False
        return True
    except Exception:
        return False


# ------------------------------------------------------------ polynomial positivity on a >= b >= c > 0
class Certs:
    def __init__(self, deadline):
        self.deadline = deadline
        self.cache = {}
        self.why = {}

    def nonneg(self, P):
        """P >= 0 when a >= b >= c > 0 (polynomial, or a fraction with an evidently positive denominator)."""
        _dbg("nonneg", str(P)[:80])
        if time.perf_counter() > self.deadline: raise Stop("time")
        n, d = sp.fraction(sp.together(P))
        if not _evident_pos(d): return None
        n = sp.expand(n)
        key = sp.srepr(n)
        if key in self.cache: return self.cache[key]
        res = None
        if n == 0: res = "it is 0"
        elif min(_num(n, _PTS)) < 0:
            res = None                                  # false somewhere: no certificate to look for
        else:
            Q = sp.Poly(sp.expand(n.xreplace(ORD)), *GAPS)
            if all(co >= 0 for co in Q.coeffs()):
                res = "after a = c+s+t, b = c+t every coefficient is non-negative"
            elif Q.total_degree() <= 14 and len(Q.terms()) <= 160:
                import ineq_lib
                left = self.deadline - time.perf_counter()
                txt = ineq_lib.cert_amgm(n, list(ABC), time.perf_counter() + min(6.0, max(0.2, left * 0.5)), perms=[ABC])
                if txt:
                    body = txt.split("weighted AM-GM covers the negative terms: ")[-1]
                    res = ("after a = c+s+t, b = c+t (m = c, s1 = s, s2 = t) its %d negative terms are covered by weighted AM-GM with exact rational weights: %s"
                           % (sum(1 for co in Q.coeffs() if co < 0), _short(body, 900)))
        self.cache[key] = res
        return res

    def sign(self, P, pts=None):
        """+1 / -1 if P >= 0 / P <= 0 on the region (evident or certified), else 0. Screened numerically first."""
        n, d = sp.fraction(sp.together(P))
        if not _evident_pos(d): return 0
        Q = sp.Poly(sp.expand(sp.expand(n).xreplace(ORD)), *GAPS)
        cs = Q.coeffs()
        k = sp.srepr(P)
        # factored: squares and factors with one sign (cheap, and catches -(square) * positive)
        try:
            cf, fl = sp.factor_list(sp.expand(n))
            sg = 1 if cf > 0 else -1
            for f, e in fl:
                if e % 2 == 0: continue
                Qf = sp.Poly(sp.expand(f.xreplace(ORD)), *GAPS).coeffs()
                if all(co >= 0 for co in Qf): continue
                if all(co <= 0 for co in Qf): sg = -sg; continue
                sg = 0; break
            if sg:
                self.why[k] = "its factors are squares or have one sign"; return sg
        except Exception:
            pass
        if all(co >= 0 for co in cs): self.why[k] = "after a = c+s+t, b = c+t all its coefficients are >= 0"; return 1
        if all(co <= 0 for co in cs): self.why[k] = "after a = c+s+t, b = c+t all its coefficients are <= 0"; return -1
        v = _num(n, pts or samples())
        if min(v) < 0 < max(v): return 0
        if min(v) >= 0:
            c = self.nonneg(n)
            if c: self.why[k] = c; return 1
        if max(v) <= 0:
            c = self.nonneg(-n)
            if c: self.why[k] = "its negative: " + c; return -1
        return 0


# ------------------------------------------------------------ samples on a >= b >= c > 0
def samples(n=70, seed=5):
    rnd = random.Random(seed)
    pts = []
    for cc in (1.0, 0.2, 0.01):
        for ss in (0.0, 0.05, 0.5, 2.0, 9.0):
            for tt in (0.0, 0.05, 0.5, 3.0):
                pts.append((cc + ss + tt, cc + tt, cc))
    while len(pts) < 60 + n:
        cc = 10 ** rnd.uniform(-3, 0); ss = 10 ** rnd.uniform(-3, 1.5); tt = 10 ** rnd.uniform(-3, 1.5)
        pts.append((cc + ss + tt, cc + tt, cc))
    return pts


_PTS = samples()

# ------------------------------------------------------------ bounds for sqrt(prod f)
def _two_terms(f):
    if f.is_Number: return None
    ts = sp.Add.make_args(sp.expand(f))
    if len(ts) != 2: return None
    for t in ts:
        cf, _ = t.as_coeff_Mul()
        if cf <= 0: return None
    return ts


def rstr(x):
    """A radical expression as text."""
    out = []
    for m, c in sorted(x.items(), key=lambda kv: len(kv[0])):
        r = sp.sqrt(sp.Mul(*m), evaluate=False) if m else None
        cf = sp.factor(c)
        cs = ("(%s)" % sp.sstr(cf)) if cf.is_Add else sp.sstr(cf)
        out.append(sp.sstr(cf) if not m else ("%s*sqrt(%s)" % (cs, sp.sstr(sp.Mul(*m))) if c != 1 else "sqrt(%s)" % sp.sstr(sp.Mul(*m))))
    return " + ".join(out) if out else "0"


def _sqrt_mono(u):
    """sqrt of a positive monomial as a radical expression."""
    return rsqrt(u)


def lower_bounds(m):
    """Candidate lower bounds for sqrt(prod m): (name, radical expression)."""
    fs = sorted(m, key=sp.srepr)
    out = [("sqrt(%s) >= 0" % sp.sstr(sp.Mul(*fs)), {})]
    for r in range(1, len(fs)):
        for G in itertools.combinations(fs, r):
            if r > len(fs) - r or (2 * r == len(fs) and sp.srepr(G[0]) > sp.srepr(fs[0])): continue
            H = [f for f in fs if f not in G]
            g, h = sp.Mul(*G), sp.Mul(*H)
            out.append(("GM >= HM: sqrt((%s)(%s)) >= %s" % (g, h, sp.sstr(sp.factor(2 * g * h / (g + h)))), {frozenset(): 2 * g * h / (g + h)}))
    for f1, f2 in itertools.combinations(fs, 2):
        t1, t2 = _two_terms(f1), _two_terms(f2)
        if not t1 or not t2: continue
        if sp.Poly(f1, *ABC).total_degree() != sp.Poly(f2, *ABC).total_degree(): continue
        rest = frozenset(f for f in fs if f not in (f1, f2))
        for (u1, u2), (v1, v2) in (((t1[0], t1[1]), (t2[0], t2[1])), ((t1[0], t1[1]), (t2[1], t2[0]))):
            cs = radd(_sqrt_mono(u1 * v1), _sqrt_mono(u2 * v2))
            out.append(("Cauchy-Schwarz: (%s)(%s) >= (%s)^2, so sqrt(%s) >= %s" % (f1, f2, rstr(cs), sp.sstr(sp.Mul(*fs)), rstr(rmul(cs, {rest: 1}))), rmul(cs, {rest: 1})))
    return out


def upper_bounds(m):
    fs = sorted(m, key=sp.srepr)
    out = []
    for r in range(1, len(fs)):
        for G in itertools.combinations(fs, r):
            if r > len(fs) - r or (2 * r == len(fs) and sp.srepr(G[0]) > sp.srepr(fs[0])): continue
            H = [f for f in fs if f not in G]
            g, h = sp.Mul(*G), sp.Mul(*H)
            lam2 = sp.nsimplify(h.subs({A_: 1, B_: 1, C_: 1}) / g.subs({A_: 1, B_: 1, C_: 1}))
            lam = sp.sqrt(lam2)
            if not lam.is_Rational: lam = sp.Integer(1)
            txt = "AM-GM: sqrt((%s)(%s)) <= (%s)/2" % (g, h, sp.sstr(sp.expand(lam * g + h / lam)))
            out.append((txt, {frozenset(): (lam * g + h / lam) / 2}))
    return out


# ------------------------------------------------------------ the bound search: prove sum_m C_m sqrt(prod m) >= 0
def bound_search(X, certs, pts, depth=0, used=None, maxdepth=6):
    """X: radical expression with polynomial coefficients. Returns a list of step texts, or None."""
    if time.perf_counter() > certs.deadline: raise Stop("time")
    vals = rnum(X, pts)
    if min(vals) < -1e-9 * max(1.0, max(abs(v) for v in vals)): return None
    rad = [m for m in X if m]
    if not rad:
        P = X.get(frozenset(), 0)
        c = certs.nonneg(P)
        if not c: return None
        return ["the polynomial left, %s, is >= 0: %s" % (_short(P), c)]
    if depth >= maxdepth: return None
    key = tuple(sorted((tuple(sorted(map(sp.srepr, m))), sp.srepr(c)) for m, c in X.items()))
    seen = certs.cache.setdefault("_seen", set())
    if key in seen: return None
    seen.add(key)
    signs = {m: certs.sign(X[m], pts) for m in rad}
    for m in sorted(rad, key=lambda m: (signs[m], -len(m))):      # upper bounds (AM-GM) first, then bigger radicals
        sg = signs[m]
        _dbg("  " * depth + "monomial", [str(f) for f in m], "sign", sg)
        if sg == 0: continue
        cands = lower_bounds(m) if sg > 0 else upper_bounds(m)
        tried = []
        for name, bnd in cands:
            Y = radd({k: v for k, v in X.items() if k != m}, rmul({frozenset(): X[m]}, bnd))
            try:
                Y, _ = rclear(Y)
            except Stop:
                continue
            tried.append((min(rnum(Y, pts)), name, Y))
        tried.sort(key=lambda t: -t[0])
        _dbg("  " * depth + "candidates", [(round(t[0], 4), t[1][:50]) for t in tried][:8])
        for mv, name, Y in tried[:3]:
            if mv < -1e-9: break
            sub = bound_search(Y, certs, pts, depth + 1, used, maxdepth)
            if sub is not None:
                where = "sqrt(%s)" % _short(sp.Mul(*m), 60)
                return ["%s has a %s coefficient (%s), so use %s" % (where, "non-negative" if sg > 0 else "non-positive", certs.why.get(sp.srepr(X[m]), "evident"), name)] + sub
    return None


def _short(e, n=220):
    s = str(e)
    return s if len(s) <= n else s[:n] + " …(%d chars)" % len(s)


# ------------------------------------------------------------ main
def _perm_of(t1, ti):
    """A permutation sigma of (a, b, c) with sigma(t1) == ti (both factor-power dicts), or None."""
    for perm in itertools.permutations(ABC):
        sig = dict(zip(ABC, perm))
        img = {sp.expand(f.xreplace(sig)): e for f, e in t1.items()}
        if set(img) == set(ti) and all(img[f] == ti[f] for f in img):
            return sig
    return None


def prove(big, small, deadline):
    """big >= small, symmetric in a, b, c > 0 (the module's own symbols). Returns {"text", "steps"} or None."""
    certs = Certs(deadline)
    terms = sp.Add.make_args(big)
    if len(terms) != 3: return None
    fps = [fpow(t) for t in terms]
    rp = fpow(small)
    if any(x is None for x in fps): return None
    if rp is None:                                       # e.g. sqrt(2S (sqrt(xy) + ...)): only its square is used
        if small.is_positive is not True: return None
        rp_sq = sp.expand(small ** 2)
    # symmetric: each swap maps the set of left terms to itself and the right side to itself (canonical factor form)
    key = lambda fp: tuple(sorted((sp.srepr(g), str(e)) for g, e in fp.items()))
    for sw in ({A_: B_, B_: A_}, {B_: C_, C_: B_}):
        img = lambda fp: {sp.expand(g.xreplace(sw)): e for g, e in fp.items()}
        if sorted(key(img(fp)) for fp in fps) != sorted(key(fp) for fp in fps):
            _dbg("not symmetric"); return None
        if rp is not None and key(img(rp)) != key(rp): return None
        if rp is None and _rz(rp_sq.xreplace(sw) - rp_sq) is not True: return None
    _dbg("symmetric")
    # 1. the multiplier M
    mexp = {}
    for fp in fps:
        for g, e in fp.items():
            if e < 0: mexp[g] = max(mexp.get(g, 0), -e)
    tl = []
    for fp in fps:
        t = {g: fp.get(g, 0) + mexp.get(g, 0) for g in set(fp) | set(mexp)}
        tl.append({g: e for g, e in t.items() if e != 0})
    if any(not (2 * e).is_Integer or e < 0 for t in tl for e in t.values()): return None
    M = fexpr(mexp)
    if rp is not None:
        rr = dict(rp)
        for g, e in mexp.items(): rr[g] = rr.get(g, 0) + e
        rr = {g: e for g, e in rr.items() if e != 0}
        R2 = fexpr({g: 2 * e for g, e in rr.items()})
    else:
        rr, R2 = None, rp_sq * M ** 2
    _dbg("multiplier", M)
    # 2. the Lagrange split
    t1 = tl[0]
    sigs = [None] + [_perm_of(t1, t) for t in tl[1:]]
    if any(s is None for s in sigs[1:]): return None
    keys = sorted(t1, key=sp.srepr)
    found = None
    for r in range(1, len(keys)):
        for al in itertools.combinations(keys, r):
            a2, b2 = [], []
            for i in range(3):
                sig = sigs[i] or {}
                img = lambda g: sp.expand(g.xreplace(sig)) if sig else g
                a2.append(sp.Mul(*[img(g) ** (2 * t1[g]) for g in al]))
                b2.append(sp.Mul(*[img(g) ** (2 * t1[g]) for g in keys if g not in al]))
            sa2 = sp.expand(sum(a2))
            # the left terms are alpha_i beta_i (canonical factor forms agree exactly)
            if any(_fp_add(fpow(a2[i] * b2[i]), {}, sp.Rational(1, 2)) != tl[i] for i in range(3)): continue
            # AM-GM form: (R^2 / sum alpha^2)^3 = 27 prod beta_i^2, compared in canonical factor form (exact)
            if rr is not None and fpow(sa2) is not None:
                # (R^2 / sum alpha^2)^3 / prod beta_i^2 must be a constant k^3 <= 27 (then R^2 <= 3 sum alpha^2 GM)
                ratio = _fp_add(_fp_add({g: 6 * e for g, e in rr.items()}, fpow(sa2), -3), _fp_add(_fp_add(fpow(b2[0]), fpow(b2[1])), fpow(b2[2])), -1)
                if all(g.is_Number for g in ratio):
                    v = sp.Mul(*[g ** e for g, e in ratio.items()])
                    if v.is_Rational and 0 < v <= 27: found = (a2, b2, sa2, "amgm", v); break
            bb = [sp.sqrt(b2[i] * b2[j]) for i, j in ((0, 1), (1, 2), (2, 0))]
            k = sp.nsimplify(sp.N(R2.subs({A_: 2, B_: 3, C_: 5}) / (sa2 * sum(bb)).subs({A_: 2, B_: 3, C_: 5}), 30), rational=True, tolerance=1e-20)
            if k.is_Rational and 0 < k <= 1 and _rz(R2 - k * sa2 * sum(bb)) is True: found = (a2, b2, sa2, "exact", k); break
        if found: break
    if not found: return None
    a2, b2, sa2, kind, kconst = found
    _dbg("split", kind, a2, b2)
    al = [sp.sqrt(x) for x in a2]; be = [sp.sqrt(x) for x in b2]
    # 3. SOS form
    diffs = {A_: B_ - C_, B_: C_ - A_, C_: A_ - B_}
    S = {}
    for i, j in ((0, 1), (1, 2), (0, 2)):
        g2i, g2j = sp.cancel(a2[i] / b2[i]), sp.cancel(a2[j] / b2[j])
        hit = None
        for lab, d in diffs.items():
            Db = sp.cancel((b2[i] - b2[j]) / d); Dg = sp.cancel((g2i - g2j) / d)
            if all(sp.gcd(sp.fraction(x)[1], d).is_number for x in (Db, Dg)) and all(sp.gcd(sp.fraction(sp.together(x))[0], d).is_number is False or True for x in (Db,)):
                if sp.cancel(Db * d - (b2[i] - b2[j])) == 0 and sp.cancel(Dg * d - (g2i - g2j)) == 0:
                    hit = (lab, d, Db, Dg); break
        if not hit or hit[0] in S: return None
        lab, d, Db, Dg = hit
        T1 = sp.factor(sa2 / 2 * Db ** 2); T2 = sp.factor(b2[i] * b2[j] * Dg ** 2)
        S[lab] = {"pair": (i, j), "d": d, "T1": T1, "T2": T2, "b2": (b2[i], b2[j]), "g2": (g2i, g2j),
                  "expr": T1 / (be[i] + be[j]) ** 2 - T2 / (sp.sqrt(g2i) + sp.sqrt(g2j)) ** 2}
    if len(S) != 3: return None
    _dbg("S built")
    # the SOS identity follows from (i) Lagrange's identity (a polynomial identity in x_i, y_i, checked once),
    # (ii) u - v = (u^2 - v^2)/(u + v) for u, v > 0, (iii) the rational identities beta_i^2 - beta_j^2 = d*Db,
    # gamma_i^2 - gamma_j^2 = d*Dg (checked above with cancel) and T1, T2 as defined. (i):
    if not _lagrange_ok(): return None
    _dbg("identities ok")
    # 4. criteria, numerically first
    pts = samples()
    sval = {k: [float(v) for v in _num(S[k]["expr"], pts)] for k in S}
    crit = [
        ("S_a, S_b, S_c >= 0", [("a",), ("b",), ("c",)]),
        ("S_a >= 0, S_b >= 0, S_b + S_c >= 0 (then S_b(a-c)^2 + S_c(a-b)^2 >= (S_b + S_c)(a-b)^2, as (a-c)^2 >= (a-b)^2)", [("a",), ("b",), ("b", "c")]),
        ("S_c >= 0, S_b >= 0, S_a + S_b >= 0 (then S_b(a-c)^2 + S_a(b-c)^2 >= (S_a + S_b)(b-c)^2, as (a-c)^2 >= (b-c)^2)", [("c",), ("b",), ("a", "b")]),
        ("S_b >= 0, S_a + S_b >= 0, S_b + S_c >= 0 (as (a-c)^2 >= (a-b)^2 + (b-c)^2)", [("b",), ("a", "b"), ("b", "c")]),
    ]
    lab = {A_: "a", B_: "b", C_: "c"}
    SS = {lab[k]: v for k, v in S.items()}
    sv = {lab[k]: v for k, v in sval.items()}
    done = {}
    rel = {}
    for name, claims in crit:
        if not all(min(sum(sv[k][n] for k in cl) for n in range(len(pts))) >= -1e-12 for cl in claims): continue
        lines = []
        ok = True
        for cl in claims:
            if cl not in done:
                _dbg("claim", cl)
                done[cl] = _claim(cl, SS, certs, pts, rel)
            if not done[cl]: ok = False; break
            lines += done[cl]
        if ok:
            return _write(M, kind, kconst, a2, b2, sa2, SS, name, lines, big, small)
    return None


_LAG = None
def _lagrange_ok():
    global _LAG
    if _LAG is None:
        x = sp.symbols("x1:4", positive=True); y = sp.symbols("y1:4", positive=True)
        P = ((0, 1), (1, 2), (0, 2))
        lhs = sum(x[i] * y[i] for i in range(3)) ** 2 - sum(v ** 2 for v in x) * sum(y[i] * y[j] for i, j in P)
        rhs = sum(v ** 2 for v in x) * sum((y[i] - y[j]) ** 2 for i, j in P) / 2 - sum((y[i] * y[j] * (x[i] / y[i] - x[j] / y[j])) ** 2 for i, j in P)
        _LAG = sp.simplify(sp.expand(sp.together(lhs - rhs))) == 0
    return _LAG


def _num(e, pts):
    fn = _lam(e)
    out = []
    for p in pts:
        try: out.append(float(fn(*p)))
        except Exception: out.append(float("nan"))
    return out


def _rel_form(k, SS, certs, pts, rel):
    """S_k >= N_k/(beta_i+beta_j)^2 with gamma >= kappa*beta (kappa^2 rational, checked). (N_k, text) or None."""
    if k in rel: return rel[k]
    s = SS[k]
    g2i, g2j = s["g2"]; b2i, b2j = s["b2"]
    ratio = min(min(_num(g2i / b2i, pts)), min(_num(g2j / b2j, pts)))
    out = None
    if ratio > 0:
        for k2 in sorted({Fr(1, 2), Fr(1, 3), Fr(1, 4), Fr(2, 3), Fr(3, 4), Fr(1), Fr(1, 8)} | {Fr(ratio).limit_denominator(12)}, reverse=True):
            if k2 > ratio + 1e-12: continue
            kk = sp.Rational(k2.numerator, k2.denominator)
            c1 = certs.nonneg(sp.together(g2i - kk * b2i)); c2 = certs.nonneg(sp.together(g2j - kk * b2j))
            if c1 and c2:
                N = sp.factor(s["T1"] - s["T2"] / kk)
                out = (N, kk, "gamma_i^2 >= %s beta_i^2 for both terms (%s), so (gamma_i + gamma_j)^2 >= %s (beta_i + beta_j)^2 and S_%s >= N_%s/(beta_i + beta_j)^2 with N_%s = %s"
                       % (kk, c1 if c1 == c2 else c1 + "; " + c2, kk, k, k, k, _short(N, 160)))
                break
    rel[k] = out
    return out


def _claim(cl, SS, certs, pts, rel):
    """Prove S_k >= 0 or S_k + S_l >= 0 on a >= b >= c. Returns text lines or None."""
    try:
        if len(cl) == 1:
            k = cl[0]
            r = _rel_form(k, SS, certs, pts, rel)
            if r:
                c = certs.nonneg(r[0])
                if c: return ["S_%s >= 0: %s; N_%s >= 0: %s." % (k, r[2], k, c)]
            s = SS[k]
            gi, gj = (rsqrt(x) for x in s["g2"]); bi, bj = (rsqrt(x) for x in s["b2"])
            G = rmul(radd(gi, gj), radd(gi, gj)); B = rmul(radd(bi, bj), radd(bi, bj))
            X, _ = rclear(radd(rmul({frozenset(): s["T1"]}, G), rmul({frozenset(): -s["T2"]}, B)))
            steps = bound_search(X, certs, pts)
            if steps:
                return ["S_%s >= 0, i.e. T1 (gamma_i + gamma_j)^2 >= T2 (beta_i + beta_j)^2 with T1 = %s, T2 = %s: " % (k, _short(s["T1"], 120), _short(s["T2"], 120)) + "; ".join(steps) + "."]
            return None
        # a sum: the rel forms, a case split on the sign of each N
        forms = [(_rel_form(k, SS, certs, pts, rel), k) for k in cl]
        if any(f[0] is None for f in forms): return None
        known = {k: certs.sign(f[0], pts) for f, k in forms}
        unk = [k for k in cl if known[k] <= 0]
        head = []
        for f, k in forms:
            b2i, b2j = SS[k]["b2"]
            head.append("S_%s >= N_%s/(sqrt(%s) + sqrt(%s))^2 with N_%s = %s (gamma >= sqrt(%s) beta)" % (k, k, b2i, b2j, k, _short(f[0], 160), f[1]))
        lines = []
        for case in itertools.product((1, -1), repeat=len(unk)):
            sgn = dict(known); sgn.update(dict(zip(unk, case)))
            total, desc = sp.Integer(0), []
            cname = ", ".join("N_%s %s 0" % (k, ">=" if s_ > 0 else "<") for k, s_ in zip(unk, case))
            if all(sgn[k] > 0 for k in cl):
                lines.append("if %s: every term is >= 0" % cname if cname else "every term is >= 0")
                continue
            for f, k in forms:
                b2i, b2j = SS[k]["b2"]
                if sgn[k] > 0:
                    total += f[0] / (2 * (b2i + b2j)); desc.append("(sqrt(%s) + sqrt(%s))^2 <= 2(%s) as N_%s >= 0" % (b2i, b2j, sp.sstr(sp.expand(b2i + b2j)), k))
                else:
                    total += f[0] / (b2i + b2j); desc.append("(sqrt(%s) + sqrt(%s))^2 >= %s as N_%s < 0" % (b2i, b2j, sp.sstr(sp.expand(b2i + b2j)), k))
            c = certs.nonneg(sp.together(total))
            if not c: return None
            num = sp.factor(sp.fraction(sp.together(total))[0])
            lines.append("if %s: %s, so the sum is >= %s, and the numerator P = %s is >= 0: %s"
                         % (cname, "; ".join(desc), " + ".join(("N_%s/(2(%s))" if sgn[k] > 0 else "N_%s/(%s)") % (k, sp.sstr(sp.expand(sum(SS[k]["b2"])))) for _, k in forms), _short(num, 400), c))
        return ["%s >= 0 (N_%s >= 0 shown above): %s. %s." % (" + ".join("S_" + k for k in cl), cl[0], "; ".join(head), " ".join(x[0].upper() + x[1:] + "." for x in lines))]
    except Stop:
        raise
    except Exception:
        return None


def _write(M, kind, kconst, a2, b2, sa2, SS, crit, lines, big, small):
    L = []
    L.append("SOS PROOF (found and checked by the algebra engine; every identity exact, every polynomial certified):")
    L.append("1. Multiply both sides by M = %s > 0: the left side becomes sum alpha_i beta_i with alpha_i = sqrt(%s), sqrt(%s), sqrt(%s) and beta_i = sqrt(%s), sqrt(%s), sqrt(%s); sum alpha_i^2 = %s." % ((sp.sstr(M),) + tuple(map(sp.sstr, a2)) + tuple(map(sp.sstr, b2)) + (sp.sstr(sp.factor(sa2)),)))
    if kind == "amgm":
        kk = sp.real_root(kconst, 3)
        L.append("2. The right side times M, squared, equals %s (sum alpha_i^2) times the geometric mean of beta_1 beta_2, beta_2 beta_3, beta_3 beta_1 (exact)%s, so by AM-GM it is at most (sum alpha_i^2)(beta_1 beta_2 + beta_2 beta_3 + beta_3 beta_1): it suffices that (sum alpha_i beta_i)^2 >= sum alpha_i^2 * sum_{i<j} beta_i beta_j." % (sp.sstr(kk), "" if kconst == 27 else ", and %s <= 3" % sp.sstr(kk)))
    else:
        L.append("2. The right side times M, squared, equals %s(sum alpha_i^2)(beta_1 beta_2 + beta_2 beta_3 + beta_3 beta_1) (exact)%s: it suffices that (sum alpha_i beta_i)^2 >= sum alpha_i^2 * sum_{i<j} beta_i beta_j." % ("" if kconst == 1 else sp.sstr(kconst) + " ", "" if kconst == 1 else ", and %s <= 1" % sp.sstr(kconst)))
    L.append("3. Lagrange's identity with gamma_i = alpha_i/beta_i and beta_i - beta_j = (beta_i^2 - beta_j^2)/(beta_i + beta_j), gamma_i - gamma_j likewise, turns this into S_a(b-c)^2 + S_b(c-a)^2 + S_c(a-b)^2 >= 0 (exact identity) with " + "; ".join("S_%s = (%s)/(sqrt(%s) + sqrt(%s))^2 - (%s)/(gamma_%d + gamma_%d)^2" % (k, _short(SS[k]["T1"], 100), SS[k]["b2"][0], SS[k]["b2"][1], _short(SS[k]["T2"], 140), SS[k]["pair"][0] + 1, SS[k]["pair"][1] + 1) for k in "abc") + "; gamma_i = " + ", ".join("sqrt(%s)" % sp.sstr(sp.factor(a2[i] / b2[i])) for i in range(3)) + ".")
    L.append("4. The inequality is symmetric (exact check), so assume a >= b >= c. Criterion: " + crit + ".")
    for i, ln in enumerate(lines): L.append("   " + ln)
    L.append("5. Equality: a = b = c.")
    return {"text": "\n".join(L)}
