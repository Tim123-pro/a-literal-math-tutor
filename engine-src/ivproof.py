"""Computer-assisted proof by interval arithmetic (2.13.0; generalises dev-tests/ivproof_pr15.py).

For f(a, b, c) >= 0 with a, b, c > 0, f SYMMETRIC and HOMOGENEOUS (both checked exactly from the factor forms of its
terms), f continuous on the closed region below:
  WLOG c = 1 = max, 0 <= a <= b <= 1 (the closed triangle T).
  If f has its equality case at a = b = c: on the corner square D1 = [1-d, 1]^2, f(1,1) = 0 and grad f(1,1) = 0 (by
  symmetry and homogeneity; also checked with intervals) and the interval Hessian is positive definite on every box
  of D1, so f >= 0 on D1 (Taylor with integral remainder along the segment from (1,1)); on T minus D1, interval
  branch and bound shows f > 0 on every box. Without an equality case, branch and bound covers all of T.
Interval arithmetic: every float result is widened outward by one ulp (Python floats are correctly rounded for
+ - * / sqrt); other powers are widened by a relative 4e-16 on top.
"""
import math, time
import sympy as sp

INF = math.inf
def dn(x): return math.nextafter(x, -INF)
def up(x): return math.nextafter(x, INF)


class I:
    __slots__ = ("lo", "hi")
    def __init__(s, lo, hi=None):
        s.lo, s.hi = lo, (lo if hi is None else hi)
    def __add__(s, o):
        o = o if isinstance(o, I) else I(o); return I(dn(s.lo + o.lo), up(s.hi + o.hi))
    __radd__ = __add__
    def __neg__(s): return I(-s.hi, -s.lo)
    def __sub__(s, o):
        o = o if isinstance(o, I) else I(o); return I(dn(s.lo - o.hi), up(s.hi - o.lo))
    def __rsub__(s, o): return I(o) - s
    def __mul__(s, o):
        o = o if isinstance(o, I) else I(o)
        p = (s.lo * o.lo, s.lo * o.hi, s.hi * o.lo, s.hi * o.hi)
        return I(dn(min(p)), up(max(p)))
    __rmul__ = __mul__
    def __truediv__(s, o):
        o = o if isinstance(o, I) else I(o)
        if o.lo <= 0 <= o.hi: raise ZeroDivisionError
        p = (s.lo / o.lo, s.lo / o.hi, s.hi / o.lo, s.hi / o.hi)
        return I(dn(min(p)), up(max(p)))
    def __rtruediv__(s, o): return I(o) / s


def isqr(x):
    if x.lo >= 0: return I(dn(x.lo * x.lo), up(x.hi * x.hi))
    if x.hi <= 0: return I(dn(x.hi * x.hi), up(x.lo * x.lo))
    return I(0.0, up(max(x.lo * x.lo, x.hi * x.hi)))


def ipowi(x, n):
    if n == 0: return I(1.0)
    if n < 0: return I(1.0) / ipowi(x, -n)
    r = isqr(ipowi(x, n // 2)) if n > 1 else None
    if n == 1: return x
    return r * x if n % 2 else r


def isqrt(x):
    if x.hi < 0: raise ValueError("sqrt of a negative interval")
    return I(dn(math.sqrt(max(x.lo, 0.0))), up(math.sqrt(x.hi)))


def ipow(x, p):
    """x^p, p a non-integer rational (as float), x >= 0 (p > 0) or x > 0 (p < 0); monotone."""
    if p == 0.5: return isqrt(x)
    lo = max(x.lo, 0.0)
    if x.hi < 0 or (p < 0 and lo <= 0): raise ZeroDivisionError
    a, b = lo ** p, x.hi ** p
    lo_, hi_ = min(a, b), max(a, b)
    return I(dn(lo_ * (1 - 4e-16)), up(hi_ * (1 + 4e-16)))


# ---- hyper-duals: value, gradient (2), Hessian (2x2), all intervals ----
Z = None
class D:
    __slots__ = ("v", "g", "h")
    def __init__(s, v, g, h): s.v, s.g, s.h = v, g, h
    @staticmethod
    def const(c):
        z = I(0.0); return D(c if isinstance(c, I) else I(c), [z, z], [[z, z], [z, z]])
    @staticmethod
    def var(iv, k):
        z = I(0.0); g = [z, z]; g[k] = I(1.0); return D(iv, g, [[z, z], [z, z]])
    def _c(s, o): return o if isinstance(o, D) else D.const(o)
    def __add__(s, o):
        o = s._c(o); return D(s.v + o.v, [s.g[i] + o.g[i] for i in range(2)], [[s.h[i][j] + o.h[i][j] for j in range(2)] for i in range(2)])
    __radd__ = __add__
    def __neg__(s): return D(-s.v, [-x for x in s.g], [[-x for x in r] for r in s.h])
    def __sub__(s, o): return s + (-s._c(o))
    def __mul__(s, o):
        o = s._c(o)
        g = [s.g[i] * o.v + s.v * o.g[i] for i in range(2)]
        h = [[s.h[i][j] * o.v + s.g[i] * o.g[j] + s.g[j] * o.g[i] + s.v * o.h[i][j] for j in range(2)] for i in range(2)]
        return D(s.v * o.v, g, h)
    __rmul__ = __mul__


def unary(u, f0, f1, f2):
    g = [f1 * u.g[i] for i in range(2)]
    h = [[f2 * u.g[i] * u.g[j] + f1 * u.h[i][j] for j in range(2)] for i in range(2)]
    return D(f0, g, h)


def dpow(u, p):
    """u^p for a rational p (float), u > 0 (or any u for integer p)."""
    if float(p).is_integer():
        n = int(p)
        if n == 0: return D.const(1.0)
        if n == 1: return u
        if n < 0:
            v = ipowi(u.v, n); return unary(u, v, n * ipowi(u.v, n - 1), (n * (n - 1)) * ipowi(u.v, n - 2))
        r = u
        for _ in range(n - 1): r = r * u
        return r
    if u.v.lo <= 0: raise ZeroDivisionError
    return unary(u, ipow(u.v, p), p * ipow(u.v, p - 1), (p * (p - 1)) * ipow(u.v, p - 2))


# ---- compile a SymPy expression into interval / dual closures (c is fixed to 1) ----
def _compile(e, va, vb, vc, dual):
    if e == va: return (lambda a, b: a)
    if e == vb: return (lambda a, b: b)
    if e == vc: return ((lambda a, b: D.const(1.0)) if dual else (lambda a, b: I(1.0)))
    if e.is_Number:
        if e.is_Rational:
            q = sp.Rational(e)
            v = I(dn(float(q)), up(float(q))) if q.q != 1 or abs(q.p) > 2 ** 52 else I(float(q))
        else:
            f = float(e); v = I(dn(f), up(f))
        return (lambda a, b, v=v: D.const(v)) if dual else (lambda a, b, v=v: v)
    if e.is_Add:
        fs = [_compile(x, va, vb, vc, dual) for x in e.args]
        def add(a, b, fs=fs):
            r = fs[0](a, b)
            for f in fs[1:]: r = r + f(a, b)
            return r
        return add
    if e.is_Mul:
        fs = [_compile(x, va, vb, vc, dual) for x in e.args]
        def mul(a, b, fs=fs):
            r = fs[0](a, b)
            for f in fs[1:]: r = r * f(a, b)
            return r
        return mul
    if e.is_Pow:
        fb = _compile(e.base, va, vb, vc, dual)
        ex = e.exp
        if not ex.is_Rational: raise ValueError("power " + str(ex))
        p = float(ex)
        if dual: return lambda a, b, fb=fb, p=p: dpow(fb(a, b), p)
        if ex.is_Integer: return lambda a, b, fb=fb, n=int(ex): ipowi(fb(a, b), n)
        return lambda a, b, fb=fb, p=p: ipow(fb(a, b), p)
    raise ValueError("unsupported: " + type(e).__name__)


class Proof:
    def __init__(s, f, syms):
        va, vb, vc = syms
        s.val = _compile(f, va, vb, vc, False)
        s.dual = _compile(f, va, vb, vc, True)
        s.boxes = 0

    def h_dual(s, a, b): return s.dual(D.var(a, 0), D.var(b, 1))

    def hess_pd(s, alo, ahi, blo, bhi):
        H = s.h_dual(I(alo, ahi), I(blo, bhi)).h
        return H[0][0].lo > 0 and H[1][1].lo > 0 and (H[0][0] * H[1][1] - H[0][1] * H[1][0]).lo > 0

    def corner(s, d, deadline):
        stack = [(1 - d, 1.0, 1 - d, 1.0)]
        while stack:
            if time.perf_counter() > deadline: return False
            box = stack.pop(); s.boxes += 1
            alo, ahi, blo, bhi = box
            if alo > bhi: continue
            try:
                if s.hess_pd(*box): continue
            except (ZeroDivisionError, ValueError):
                pass
            if ahi - alo < 1e-6: return False
            am, bm = (alo + ahi) / 2, (blo + bhi) / 2
            stack += [(alo, am, blo, bm), (am, ahi, blo, bm), (alo, am, bm, bhi), (am, ahi, bm, bhi)]
        return True

    def lower(s, alo, ahi, blo, bhi):
        a, b = I(alo, ahi), I(blo, bhi)
        best = -INF
        try: best = s.val(a, b).lo
        except (ZeroDivisionError, ValueError): pass
        if alo > 0 and best <= 0:
            try:
                am, bm = (alo + ahi) / 2, (blo + bhi) / 2
                g = s.h_dual(a, b).g
                cen = s.val(I(am), I(bm)) + g[0] * (a - am) + g[1] * (b - bm)
                best = max(best, cen.lo)
            except (ZeroDivisionError, ValueError):
                pass
        return best

    def rest(s, d, deadline):
        stack = [(0.0, 1.0, 0.0, 1.0)]; minlow = INF
        while stack:
            if time.perf_counter() > deadline: return False, "time"
            alo, ahi, blo, bhi = stack.pop(); s.boxes += 1
            if alo > bhi: continue
            if d and alo >= 1 - d and blo >= 1 - d: continue
            lb = s.lower(alo, ahi, blo, bhi)
            if lb > 0: minlow = min(minlow, lb); continue
            if ahi - alo < 1e-9: return False, (alo, ahi, blo, bhi)
            am, bm = (alo + ahi) / 2, (blo + bhi) / 2
            stack += [(alo, am, blo, bm), (am, ahi, blo, bm), (alo, am, bm, bhi), (am, ahi, bm, bhi)]
        return True, minlow


def prepare(big, small):
    """big - small with the radical denominators cleared (multiplied by a positive M), the variables mapped to the
    module symbols of sos_radical, and the exact checks of symmetry and homogeneity done on the factor forms.
    Returns (f, M text, equality at a = b = c) or (None, reason)."""
    import sos_radical as SR
    terms = [(t, 1) for t in sp.Add.make_args(big)] + [(t, -1) for t in sp.Add.make_args(small)]
    fps = [(SR.fpow(t), sg) for t, sg in terms]
    if any(fp is None for fp, _ in fps): return None, "not a sum of products of powers of polynomials"
    mexp = {}
    for fp, _ in fps:
        for g, e in fp.items():
            if e < 0: mexp[g] = max(mexp.get(g, 0), -e)
    tl = [({g: fp.get(g, 0) + mexp.get(g, 0) for g in set(fp) | set(mexp)}, sg) for fp, sg in fps]
    tl = [({g: e for g, e in t.items() if e != 0}, sg) for t, sg in tl]
    deg = lambda t: sum(e * (sp.Poly(g, *SR.ABC).total_degree() if not g.is_Number else 0) for g, e in t.items())
    ds = {deg(t) for t, _ in tl}
    if len(ds) != 1: return None, "not homogeneous"
    key = lambda t, sg: (sg, tuple(sorted((sp.srepr(g), str(e)) for g, e in t.items())))
    for sw in ({SR.A_: SR.B_, SR.B_: SR.A_}, {SR.B_: SR.C_, SR.C_: SR.B_}):
        img = [({sp.expand(g.xreplace(sw)): e for g, e in t.items()}, sg) for t, sg in tl]
        if sorted(key(*x) for x in img) != sorted(key(*x) for x in tl): return None, "not symmetric"
    f = sum(sg * SR.fexpr(t) for t, sg in tl)
    eq = sp.nsimplify(sp.N(f.subs({SR.A_: 1, SR.B_: 1, SR.C_: 1}), 50), rational=True, tolerance=1e-40) == 0
    return (f, SR.fexpr(mexp), eq), ""


def prove(f, syms, equality, deadline):
    """f >= 0 on the triangle (symmetry/homogeneity checked by the caller). Returns text or None."""
    P = Proof(f, syms)
    t0 = time.perf_counter()
    d = 0.0
    if equality:
        # f(1,1) = 0 and the interval gradient at (1,1) contains 0 (it is 0 by symmetry and homogeneity)
        try:
            v = P.h_dual(I(1.0), I(1.0))
        except Exception:
            return None
        if not (v.v.lo <= 0 <= v.v.hi and all(g.lo <= 0 <= g.hi for g in v.g)): return None
        for d in (0.25, 0.12, 0.06, 0.03):
            if P.corner(d, deadline): break
        else:
            return None
    ok, info = P.rest(d, deadline)
    if not ok: return None
    secs = time.perf_counter() - t0
    if equality:
        return ("PROVED BY COMPUTER (interval arithmetic): by symmetry and homogeneity take c = 1 = max, 0 <= a <= b <= 1. "
                "On the square [%g, 1]^2 the difference is 0 at a = b = 1 with zero gradient, and its interval Hessian is positive "
                "definite on every box, so it is >= 0 there (Taylor with integral remainder); on the rest of the triangle "
                "interval branch and bound shows it is > 0 on every box (smallest lower bound %.3g). %d boxes, %.1f s."
                % (1 - d, info, P.boxes, secs))
    return ("PROVED BY COMPUTER (interval arithmetic): by symmetry and homogeneity take c = 1 = max, 0 <= a <= b <= 1; interval "
            "branch and bound shows the difference is > 0 on every box (smallest lower bound %.3g). %d boxes, %.1f s." % (info, P.boxes, secs))
