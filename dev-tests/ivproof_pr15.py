"""Computer-assisted proof of
   sum sqrt((a^2+b^2)/(2(b+c)(c+a))) >= sqrt(3(a^2+b^2+c^2)) / cbrt((a+b)(b+c)(c+a)),  a,b,c > 0.

Equivalent form (multiply by sqrt(2P) > 0, P = (a+b)(b+c)(c+a)):
   h = sum sqrt((a^2+b^2)(a+b)) - sqrt(6 S) * P^(1/6) >= 0,   S = a^2+b^2+c^2.
h is symmetric and homogeneous, so WLOG c = 1 = max, 0 <= a <= b <= 1 (closed triangle; h is continuous there).
Region D1 = [1-d,1]^2: h(1,1) = 0, grad h(1,1) = 0 (symbolic check), and the interval Hessian is positive
definite on the whole square, so h >= 0 there (Taylor with integral remainder along the segment from (1,1)).
Region D2 = rest of the triangle: interval branch and bound shows h > 0 on every box.
Interval arithmetic: every float result is widened outward by ulps (Python floats are correctly rounded
for + - * / sqrt; cbrt is widened by a relative 4e-16 on top).
"""
import math, sys

INF = math.inf
def dn(x): return math.nextafter(x, -INF)
def up(x): return math.nextafter(x, INF)

class I:
    __slots__ = ("lo", "hi")
    def __init__(s, lo, hi=None):
        if hi is None: hi = lo
        s.lo, s.hi = lo, hi
    def __add__(s, o):
        o = o if isinstance(o, I) else I(o); return I(dn(s.lo + o.lo), up(s.hi + o.hi))
    __radd__ = __add__
    def __neg__(s): return I(-s.hi, -s.lo)
    def __sub__(s, o):
        o = o if isinstance(o, I) else I(o); return I(dn(s.lo - o.hi), up(s.hi - o.lo))
    def __rsub__(s, o): return I(o) - s
    def __mul__(s, o):
        o = o if isinstance(o, I) else I(o)
        p = [s.lo * o.lo, s.lo * o.hi, s.hi * o.lo, s.hi * o.hi]
        return I(dn(min(p)), up(max(p)))
    __rmul__ = __mul__
    def __truediv__(s, o):
        o = o if isinstance(o, I) else I(o)
        if o.lo <= 0 <= o.hi: raise ZeroDivisionError
        p = [s.lo / o.lo, s.lo / o.hi, s.hi / o.lo, s.hi / o.hi]
        return I(dn(min(p)), up(max(p)))
    def __rtruediv__(s, o): return I(o) / s
    def mag(s): return max(abs(s.lo), abs(s.hi))

def isqrt(x):
    lo = max(x.lo, 0.0)
    return I(dn(math.sqrt(lo)), up(math.sqrt(x.hi)))
def _cbrt(v, d):
    r = math.copysign(abs(v) ** (1.0 / 3.0), v)
    return r * (1 - d * 4e-16) - (5e-324 if d > 0 else -5e-324)
def icbrt(x):
    lo = max(x.lo, 0.0)
    return I(dn(_cbrt(lo, 1)), up(_cbrt(x.hi, -1)))
def ipow(x, p):            # x > 0, real power p, monotone
    if x.lo <= 0: raise ZeroDivisionError
    a, b = x.lo ** p, x.hi ** p
    lo, hi = min(a, b), max(a, b)
    return I(dn(lo * (1 - 4e-16)), up(hi * (1 + 4e-16)))

# ---- interval hyper-duals: value, gradient (2), Hessian (2x2) ----
class D:
    __slots__ = ("v", "g", "h")
    def __init__(s, v, g, h): s.v, s.g, s.h = v, g, h
    @staticmethod
    def const(c):
        z = I(0.0); return D(I(c) if not isinstance(c, I) else c, [z, z], [[z, z], [z, z]])
    @staticmethod
    def var(iv, k):
        z = I(0.0); g = [z, z]; g[k] = I(1.0); return D(iv, g, [[z, z], [z, z]])
    def _c(s, o): return o if isinstance(o, D) else D.const(o)
    def __add__(s, o):
        o = s._c(o); return D(s.v + o.v, [s.g[i] + o.g[i] for i in range(2)], [[s.h[i][j] + o.h[i][j] for j in range(2)] for i in range(2)])
    __radd__ = __add__
    def __sub__(s, o):
        o = s._c(o); return D(s.v - o.v, [s.g[i] - o.g[i] for i in range(2)], [[s.h[i][j] - o.h[i][j] for j in range(2)] for i in range(2)])
    def __mul__(s, o):
        o = s._c(o)
        g = [s.g[i] * o.v + s.v * o.g[i] for i in range(2)]
        h = [[s.h[i][j] * o.v + s.g[i] * o.g[j] + s.g[j] * o.g[i] + s.v * o.h[i][j] for j in range(2)] for i in range(2)]
        return D(s.v * o.v, g, h)
    __rmul__ = __mul__

def unary(u, f0, f1, f2):
    """f(u) with value f0, derivatives f1, f2 evaluated on the interval u.v."""
    g = [f1 * u.g[i] for i in range(2)]
    h = [[f2 * u.g[i] * u.g[j] + f1 * u.h[i][j] for j in range(2)] for i in range(2)]
    return D(f0, g, h)
def dsqrt(u):
    r = isqrt(u.v); return unary(u, r, 0.5 / r, I(-0.25) / (r * u.v))
def dpow(u, p):           # u > 0
    return unary(u, ipow(u.v, p), p * ipow(u.v, p - 1), (p * (p - 1)) * ipow(u.v, p - 2))

def h_val(a, b):          # interval value only
    c = I(1.0)
    A = [a * a + b * b, b * b + c * c, c * c + a * a]; X = [a + b, b + c, c + a]
    S = a * a + b * b + c * c; P = X[0] * X[1] * X[2]
    F = isqrt(A[0] * X[0]) + isqrt(A[1] * X[1]) + isqrt(A[2] * X[2])
    return F - isqrt(6.0 * S) * isqrt(icbrt(P))

def h_dual(a, b):         # value, gradient, Hessian (needs everything > 0)
    A_ = D.var(a, 0); B_ = D.var(b, 1); c = 1.0
    A = [A_ * A_ + B_ * B_, B_ * B_ + c * c, A_ * A_ + c * c]; X = [A_ + B_, B_ + c, A_ + c]
    S = A_ * A_ + B_ * B_ + c * c; P = X[0] * X[1] * X[2]
    F = dsqrt(A[0] * X[0]) + dsqrt(A[1] * X[1]) + dsqrt(A[2] * X[2])
    return F - dsqrt(S * 6.0) * dpow(P, 1.0 / 6.0)

# ---- D1: Hessian positive definite on the corner square ----
def hess_pd(alo, ahi, blo, bhi):
    H = h_dual(I(alo, ahi), I(blo, bhi)).h
    return H[0][0].lo > 0 and H[1][1].lo > 0 and (H[0][0] * H[1][1] - H[0][1] * H[1][0]).lo > 0

def prove_corner(d, depth=0):
    """Hessian PD on [1-d,1]^2 (split into sub-boxes; PD on each sub-box => PD on the union)."""
    stack = [(1 - d, 1.0, 1 - d, 1.0)]; n = 0
    while stack:
        box = stack.pop(); n += 1
        if hess_pd(*box): continue
        alo, ahi, blo, bhi = box
        if ahi - alo < 1e-6: return False, n
        am, bm = (alo + ahi) / 2, (blo + bhi) / 2
        stack += [(alo, am, blo, bm), (am, ahi, blo, bm), (alo, am, bm, bhi), (am, ahi, bm, bhi)]
    return True, n

# ---- D2: h > 0 on the triangle 0 <= a <= b <= 1 outside the corner square ----
def lower(alo, ahi, blo, bhi):
    a, b = I(alo, ahi), I(blo, bhi)
    best = h_val(a, b).lo
    if alo > 0:           # centred (mean value) form, better on small boxes
        try:
            am, bm = (alo + ahi) / 2, (blo + bhi) / 2
            g = h_dual(a, b).g
            cen = h_val(I(am), I(bm)) + g[0] * (a - am) + g[1] * (b - bm)
            best = max(best, cen.lo)
        except ZeroDivisionError:
            pass
    return best

def prove_rest(d):
    stack = [(0.0, 1.0, 0.0, 1.0)]; n = 0; minlow = INF
    while stack:
        alo, ahi, blo, bhi = stack.pop(); n += 1
        if alo > bhi: continue                                   # outside a <= b
        if alo >= 1 - d and blo >= 1 - d: continue               # inside the corner square
        lb = lower(alo, ahi, blo, bhi)
        if lb > 0: minlow = min(minlow, lb); continue
        if ahi - alo < 1e-9: return False, n, (alo, ahi, blo, bhi)
        am, bm = (alo + ahi) / 2, (blo + bhi) / 2
        stack += [(alo, am, blo, bm), (am, ahi, blo, bm), (alo, am, bm, bhi), (am, ahi, bm, bhi)]
    return True, n, minlow

if __name__ == "__main__":
    d = float(sys.argv[1]) if len(sys.argv) > 1 else 0.25
    ok1, n1 = prove_corner(d); print("corner square [1-d,1]^2, d=%g: Hessian PD:" % d, ok1, "boxes", n1)
    ok2, n2, info = prove_rest(d); print("rest of triangle: h > 0:", ok2, "boxes", n2, info)
    print("PROVED" if ok1 and ok2 else "NOT PROVED")
