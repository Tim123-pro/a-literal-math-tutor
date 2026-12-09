# Coordinate prover ("bash") for AlphaGeometry 2 constructions: the same figure with symbolic coordinates.
# The first two free points become 0 and 1 (a similarity, so nothing is lost); every other free point, every
# OnLine / OnCircle parameter becomes a variable. Goals are polynomial conditions in the variables.
#
# Exact arithmetic: coordinates are elements of the rational function field QQ(variables) in SymPy's sparse
# representation (fast). A square root (line-circle and circle-circle intersections, tangents, incenters) becomes a
# new variable s with the relation s^2 = b; at the end the goal's numerator is reduced with these relations, and a
# zero remainder proves the goal identically (sound: the true square roots satisfy the relations). Rotations need
# exact cosines: multiples of 15 degrees use sqrt(2) and sqrt(3) the same way. Anything else (a rotation by 80
# degrees) falls back to SymPy expressions, the engine's older and slower path.
# Each goal is also evaluated at random points near the figure with 30 digits: "false" when it fails there,
# "verified" (numeric evidence) when it holds but no exact proof was found.
import ast, re, time, math, random, cmath
from fractions import Fraction
import sympy as sp
import mpmath

class Unsupported(Exception):
    pass

# ---------------------------------------------------------------- reading the construction
_NUM_FUNS = {"sqrt": math.sqrt, "sin": lambda d: math.sin(math.radians(d)), "cos": lambda d: math.cos(math.radians(d)),
             "tan": lambda d: math.tan(math.radians(d)), "abs": abs, "float": float}
HELPERS = ("Pt", "Mid", "OnLine", "Foot", "Reflect", "ReflectPoint", "Rotate", "Translate", "PerpPoint", "LL", "Circumcenter",
           "Orthocenter", "Centroid", "Incenter", "Excenter", "Bisector", "OnCircle", "LC", "LCOther", "CC", "CCOther", "Tangent")

def read(construction):
    """The construction as a list of (name, expression node). Only `name = expression` lines are allowed."""
    out = []
    for node in ast.parse(construction).body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            out.append((node.targets[0].id, node.value))
        elif isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant):
            continue
        else:
            raise ValueError("can't read: " + ast.unparse(node)[:80])
    return out

def _numeric(node, nums):
    """Value of a numeric (non-point) expression: numbers, + - * / **, sqrt, sin/cos/tan in degrees, pi, math.*."""
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool): return float(node.value)
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
        v = _numeric(node.operand, nums); return -v if isinstance(node.op, ast.USub) else v
    if isinstance(node, ast.BinOp):
        x, y = _numeric(node.left, nums), _numeric(node.right, nums)
        ops = {ast.Add: lambda: x + y, ast.Sub: lambda: x - y, ast.Mult: lambda: x * y, ast.Div: lambda: x / y, ast.Pow: lambda: x ** y}
        if type(node.op) in ops: return float(ops[type(node.op)]())
    if isinstance(node, ast.Name):
        if node.id == "pi": return math.pi
        if node.id in nums: return nums[node.id]
    if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == "math" and isinstance(getattr(math, node.attr, None), float):
        return getattr(math, node.attr)
    if isinstance(node, ast.Call) and not node.keywords:
        f = node.func
        if isinstance(f, ast.Name) and f.id in _NUM_FUNS: return float(_NUM_FUNS[f.id](*[_numeric(a, nums) for a in node.args]))
        if isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name) and f.value.id == "math" and callable(getattr(math, f.attr, None)):
            return float(getattr(math, f.attr)(*[_numeric(a, nums) for a in node.args]))
    raise ValueError("can't read the number " + ast.unparse(node)[:60])

# ---------------------------------------------------------------- arithmetic backends
class FloatB:
    """Plain floats: the figure itself, in the original coordinates (as ag_runner draws it)."""
    def sqrt(self, x):
        if x < -1e-12: raise ValueError("no real intersection")
        return math.sqrt(max(x, 0.0))
    def cs(self, deg): return math.cos(math.radians(deg)), math.sin(math.radians(deg))
    def free(self, v, prefix): return v
    def param(self, v, prefix): return v

_SURD = None
def _cs15(k):
    """cos and sin of 15k degrees as (a, b, c, d) with value a + b*sqrt2 + c*sqrt3 + d*sqrt6, divided by 4."""
    global _SURD
    if _SURD is None:
        base = [(4, 0, 0, 0, 0, 0, 0, 0), (0, 1, 0, 1, 0, -1, 0, 1), (0, 0, 2, 0, 2, 0, 0, 0), (0, 2, 0, 0, 0, 2, 0, 0),
                (2, 0, 0, 0, 0, 0, 2, 0), (0, -1, 0, 1, 0, 1, 0, 1)]   # (cos a,b,c,d, sin a,b,c,d) for 0..75 degrees
        _SURD = {}
        for q in range(4):
            for i, t in enumerate(base):
                c, s = t[:4], t[4:]
                for _ in range(q): c, s = tuple(-x for x in s), c       # add 90 degrees
                _SURD[6 * q + i] = (c, s)
    return _SURD[k % 24]

class FieldB:
    """Exact: elements of QQ(variables), SymPy's sparse rational functions. Square roots become new variables."""
    def __init__(self, nvars):
        from sympy.polys.fields import field
        self.K, *self.gens = field(",".join("v%d" % i for i in range(max(nvars, 1))), sp.QQ)
        self.R = self.K.ring
        self.vals = []        # float value of each variable used so far
        self.roots = []       # (index, numerator, denominator): v_index^2 * denominator = numerator
        self.consts, self.sqrts = {}, {}
    def _new(self, v):
        if len(self.vals) >= len(self.gens): raise Unsupported("too many variables")
        self.vals.append(float(v)); return self.gens[len(self.vals) - 1]
    def free(self, v, prefix): return self._new(v)
    def param(self, v, prefix): return self._new(v)
    def num(self, e):
        return _pev(e.numer, self.vals, float) / _pev(e.denom, self.vals, float)
    def sqrt(self, x):
        """sqrt(x) as an element: square factors come out, and each remaining irreducible factor q gets one shared
        variable s with s^2 = q, so related roots (sqrt(ab), sqrt(ac)) stay related. Each factor's sign is taken
        from the figure, so the branch matches the drawing."""
        if x == 0: return self.K(0)
        if x in self.sqrts: return self.sqrts[x]
        if self.num(x) < -1e-9: raise ValueError("no real intersection")
        out = self.K(1); const = Fraction(1)
        for poly, top in ((x.numer, True), (x.denom, False)):
            for i, n, d in reversed(self.roots):               # s^2 -> q inside the radicand (all roots have d = 1)
                poly = _reduce(self.R, poly, i, n, d)
            try:
                c, facs = poly.factor_list()
            except Exception:
                c, facs = poly.LC, [(poly.quo_ground(poly.LC), 1)]
            c = Fraction(int(c.numerator), int(c.denominator))
            part = self.K(1)
            for q, k in facs:
                if _pev(q, self.vals, float) < 0: q = -q; c *= (-1) ** k
                if k // 2: part *= self.K(q) ** (k // 2)
                if k % 2:
                    r = self._denest(q)                         # sqrt(A + B s) = alpha + beta s
                    if r is not None and _pev(r, self.vals, float) < 0: r = -r
                    part *= self.K(r) if r is not None else self._root(q)
            out = out * part if top else out / part
            const = const * c if top else const / c
        if const < 0:
            if abs(self.num(x)) > 1e-9: raise ValueError("no real intersection")
            const = -const
        return out * self._rational_sqrt(const)
    def _denest(self, q):
        """r with r^2 = q modulo the root relations, when q = A + B s (s one root variable) is such a square."""
        if q.is_ground: return None
        live = [(i, n) for i, n, _ in self.roots if q.degree(self.R.gens[i]) > 0]
        if len(live) != 1: return None
        i, n = live[0]
        s = self.R.gens[i]
        A, B = q.coeff_wrt(s, 0), q.coeff_wrt(s, 1)
        if q != A + B * s: return None
        P = _square_root(A ** 2 - B ** 2 * n)
        if P is None: return None
        for cand in ((A + P), (A - P)):
            if cand == 0: continue
            al = _square_root(cand.quo_ground(2))
            if al is None or al == 0: continue
            beta, rem = B.div(al * 2)
            if rem == 0 and (al + beta * s) ** 2 != 0:
                r = al + beta * s
                chk = r ** 2
                chk = _reduce(self.R, chk, i, n, self.R.one)
                if chk == q: return r
        return None
    def _root(self, q):
        """The variable s with s^2 = q (q a polynomial, positive at the figure)."""
        key = self.K(q)
        if key not in self.sqrts:
            g = self._new(math.sqrt(max(_pev(q, self.vals, float), 0.0)))
            self.roots.append((len(self.vals) - 1, q, self.R.one))
            self.sqrts[key] = g
        return self.sqrts[key]
    def _rational_sqrt(self, c):
        """sqrt of a positive rational: square factors out, one shared root per remaining prime."""
        out = self.K(1)
        for n, top in ((c.numerator, True), (c.denominator, False)):
            r = math.isqrt(n)
            if r * r == n:
                f = self.K(r)
            elif n < 10 ** 12:
                f = self.K(1)
                for pr, k in sp.factorint(n).items():
                    if k // 2: f *= self.K(pr) ** (k // 2)
                    if k % 2: f *= self._root(self.R(pr))
            else:
                f = self._root(self.R(n))
            out = out * f if top else out / f
        return out
    def _surd(self, n):
        return self._root(self.R(n))
    def cs(self, deg):
        f = Fraction(deg).limit_denominator(10 ** 6)
        if abs(float(f) - deg) > 1e-9 or f % 15 != 0: raise Unsupported("rotation by %s degrees" % deg)
        out = []
        for a, b, c, d in _cs15(int(f // 15)):
            e = self.K(sp.Rational(a, 4))
            if b or d: s2 = self._surd(2)
            if c or d: s3 = self._surd(3)
            if b: e += s2 * sp.Rational(b, 4)
            if c: e += s3 * sp.Rational(c, 4)
            if d: e += s2 * s3 * sp.Rational(d, 4)
            out.append(e)
        return tuple(out)
    def zero(self, e, deadline):
        """True when e is identically 0 (using the square-root relations); None when that can't be shown."""
        p = e.numer
        if p == 0: return True
        for i, n, d in reversed(self.roots):
            if time.time() > deadline: return None
            p = _reduce(self.R, p, i, n, d)
            if p == 0: return True
        return True if p == 0 else None

def _pev(p, vals, conv):
    tot = conv(0)
    for monom, c in p.items():
        t = conv(int(c.numerator)) / conv(int(c.denominator))
        for i, k in enumerate(monom):
            if k: t *= vals[i] ** k
        tot += t
    return tot

def _square_root(p):
    """r with r^2 = p exactly (p a polynomial), or None."""
    if p == 0: return p
    try:
        c, facs = p.factor_list()
    except Exception:
        return None
    c = Fraction(int(c.numerator), int(c.denominator))
    if c < 0 or any(k % 2 for _, k in facs): return None
    rn, rd = math.isqrt(c.numerator), math.isqrt(c.denominator)
    if rn * rn != c.numerator or rd * rd != c.denominator: return None
    r = p.ring.ground_new(sp.QQ(rn, rd))
    for q, k in facs: r = r * q ** (k // 2)
    return r

def _reduce(R, p, i, n, d):
    """Pseudo-reduce p modulo d*s^2 - n, where s is variable i: p * d^h with every s^2 replaced by n/d (h = half the
    highest power of s). Sound: wherever d != 0 and s^2 = n/d, the result vanishes exactly when p does."""
    groups = {}
    for monom, c in p.items():
        k = monom[i]
        if k:
            m = list(monom); m[i] = 0; monom = tuple(m)
        groups.setdefault(k, {})[monom] = c
    if not groups: return p
    h = max(groups) // 2
    if h == 0: return p
    s = R.gens[i]
    npow, dpow = [R.one], [R.one]
    for _ in range(h): npow.append(npow[-1] * n); dpow.append(dpow[-1] * d)
    out = R.zero
    for k, terms in groups.items():
        t = R.from_dict(terms) * npow[k // 2] * dpow[h - k // 2]
        if k % 2: t = t * s
        out += t
    return out

class ExprB:
    """SymPy expressions (the older path): any rotation angle, slower."""
    def __init__(self): self.free_syms = []; self.k = 0
    def _sym(self, v, prefix):
        s = sp.Symbol("%s%d" % (prefix, self.k), real=True); self.k += 1
        self.free_syms.append((s, float(v))); return s
    def free(self, v, prefix): return self._sym(v, prefix)
    def param(self, v, prefix): return self._sym(v, prefix)
    def num(self, e): return complex(sp.N(sp.sympify(e).subs({s: v for s, v in self.free_syms}), 20)).real
    def sqrt(self, x): return sp.sqrt(x)
    def cs(self, deg):
        r = sp.nsimplify(deg)
        return sp.cos(sp.pi * r / 180), sp.sin(sp.pi * r / 180)
    def zero(self, e, deadline):
        from alg_runner import _zero_algebraic
        return _zero_algebraic(e, deadline)

# ---------------------------------------------------------------- geometry, written once for every backend
def _vec(a, b): return (b[0] - a[0], b[1] - a[1])
def _dot(u, v): return u[0] * v[0] + u[1] * v[1]
def _cross(u, v): return u[0] * v[1] - u[1] * v[0]
def _d2(a, b): return (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2

def _lc(B, a, b, o, r):
    R2 = _d2(o, r); d = _vec(a, b); f = _vec(o, a)
    A, Bq, C = _dot(d, d), 2 * _dot(f, d), _dot(f, f) - R2
    s = B.sqrt(Bq * Bq - 4 * A * C)
    return [(a[0] + (-Bq - s) / (2 * A) * d[0], a[1] + (-Bq - s) / (2 * A) * d[1]),
            (a[0] + (-Bq + s) / (2 * A) * d[0], a[1] + (-Bq + s) / (2 * A) * d[1])]

def _cc(B, o1, r1, o2, r2):
    R1, R2 = _d2(o1, r1), _d2(o2, r2); v = _vec(o1, o2); D = _dot(v, v)
    a = (R1 - R2 + D) / (2 * D)
    h = B.sqrt(R1 / D - a * a)
    m = (o1[0] + a * v[0], o1[1] + a * v[1]); pp = (-v[1], v[0])
    return [(m[0] + h * pp[0], m[1] + h * pp[1]), (m[0] - h * pp[0], m[1] - h * pp[1])]

def _foot(q, a, b):
    d = _vec(a, b); k = _dot(_vec(a, q), d) / _dot(d, d)
    return (a[0] + k * d[0], a[1] + k * d[1])

def _circumcenter(a, b, c):
    d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
    sa, sb, sc = _dot(a, a), _dot(b, b), _dot(c, c)
    return ((sa * (b[1] - c[1]) + sb * (c[1] - a[1]) + sc * (a[1] - b[1])) / d, (sa * (c[0] - b[0]) + sb * (a[0] - c[0]) + sc * (b[0] - a[0])) / d)

def apply(B, fn, P, X, ctx):
    """Helper `fn` on points P (tuples) and numbers X (floats), in backend B. Returns a point, or the list of
    candidate points for a two-branch helper (LC, CC, Tangent)."""
    if fn == "Mid": a, b = P; return ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    if fn == "OnLine":
        a, b = P; t = B.param(X[0], "t"); return (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
    if fn == "Foot": return _foot(*P)
    if fn == "Reflect":
        q, a, b = P; f = _foot(q, a, b); return (2 * f[0] - q[0], 2 * f[1] - q[1])
    if fn == "ReflectPoint": q, c = P; return (2 * c[0] - q[0], 2 * c[1] - q[1])
    if fn == "Rotate":
        q, o = P; c, s = B.cs(X[0]); x, y = q[0] - o[0], q[1] - o[1]
        return (o[0] + c * x - s * y, o[1] + s * x + c * y)
    if fn == "Translate": q, a, b = P; return (q[0] + b[0] - a[0], q[1] + b[1] - a[1])
    if fn == "PerpPoint": q, a, b = P; d = _vec(a, b); return (q[0] - d[1], q[1] + d[0])
    if fn == "LL":
        a, b, c, d = P; u, v, w = _vec(a, b), _vec(c, d), _vec(a, c)
        k = _cross(w, v) / _cross(u, v); return (a[0] + k * u[0], a[1] + k * u[1])
    if fn == "Circumcenter": return _circumcenter(*P)
    if fn == "Orthocenter":
        a, b, c = P; o = _circumcenter(a, b, c); return (a[0] + b[0] + c[0] - 2 * o[0], a[1] + b[1] + c[1] - 2 * o[1])
    if fn == "Centroid": a, b, c = P; return ((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3)
    if fn in ("Incenter", "Excenter"):
        a, b, c = P; la, lb, lc = B.sqrt(_d2(b, c)), B.sqrt(_d2(c, a)), B.sqrt(_d2(a, b))
        sg = 1 if fn == "Incenter" else -1; s_ = sg * la + lb + lc
        return ((sg * la * a[0] + lb * b[0] + lc * c[0]) / s_, (sg * la * a[1] + lb * b[1] + lc * c[1]) / s_)
    if fn == "Bisector":
        a, b, c = P; u1, u2 = _vec(b, a), _vec(b, c); n1, n2 = B.sqrt(_dot(u1, u1)), B.sqrt(_dot(u2, u2))
        return (b[0] + u1[0] / n1 + u2[0] / n2, b[1] + u1[1] / n1 + u2[1] / n2)
    if fn == "OnCircle":
        # rotate r about o by a variable rational rotation ((1-t^2)/(1+t^2), 2t/(1+t^2)): no square root needed
        o, r = P
        if isinstance(B, FloatB):
            rad = math.sqrt(_d2(o, r)); th = math.radians(X[0]); return (o[0] + rad * math.cos(th), o[1] + rad * math.sin(th))
        t = B.param(ctx["t"], "t")
        c, s = (1 - t * t) / (1 + t * t), 2 * t / (1 + t * t)
        if ctx.get("flip"): c, s = -c, -s
        x, y = r[0] - o[0], r[1] - o[1]
        return (o[0] + c * x - s * y, o[1] + s * x + c * y)
    if fn == "LC": return _lc(B, *P)
    if fn == "LCOther":
        a, b, o, r, kn = P
        d = _vec(a, b); f = _vec(o, a); A2, B2 = _dot(d, d), 2 * _dot(f, d)
        t1 = _dot(_vec(a, kn), d) / A2; t2 = -B2 / A2 - t1      # Vieta: rational, no root
        return (a[0] + t2 * d[0], a[1] + t2 * d[1])
    if fn == "CC": return _cc(B, *P)
    if fn == "CCOther":
        o1, _, o2, _, kn = P; d = _vec(o1, o2); k = _dot(_vec(o1, kn), d) / _dot(d, d)
        f = (o1[0] + k * d[0], o1[1] + k * d[1]); return (2 * f[0] - kn[0], 2 * f[1] - kn[1])
    if fn == "Tangent":
        q, o, r = P; m = ((q[0] + o[0]) / 2, (q[1] + o[1]) / 2); return _cc(B, o, r, m, q)
    raise ValueError("helper %s isn't supported by the coordinate prover" % fn)

_BRANCHY = {"LC": 4, "CC": 4, "Tangent": 3}     # helper -> number of point arguments before the branch index

def _signature(fn, nargs):
    """Which arguments of a helper are points (True) and which are numbers (False)."""
    pts = {"Pt": 0, "OnLine": 2, "Rotate": 2, "OnCircle": 2, "LC": 4, "CC": 4, "Tangent": 3}
    k = pts.get(fn, nargs)
    return [i < k for i in range(nargs)]

class Model:
    """The construction rebuilt in one backend. P: name -> symbolic point; F: name -> float point in the similarity
    frame where the first free point is 0 and the second is 1."""
    def __init__(self, stmts, B):
        self.B, self.P, self.F, self.nums = B, {}, {}, {}
        self.frame = _frame(stmts)
        self.npt, self.pts = 0, {}
        for name, node in stmts:
            if _is_point(node, self):
                p, f = self.ev(node)
                if isinstance(B, ExprB): p = (sp.together(p[0]), sp.together(p[1]))
                self.P[name], self.F[name] = p, f
            else:
                self.nums[name] = _numeric(node, self.nums)
    def tf(self, x, y):
        z0, z1 = self.frame
        w = (complex(x, y) - z0) / (z1 - z0)
        return (w.real, w.imag)
    def ev(self, node):
        """(symbolic point, float point) of a point expression."""
        B = self.B
        if isinstance(node, ast.Name):
            if node.id not in self.P: raise ValueError("unknown point " + node.id)
            return self.P[node.id], self.F[node.id]
        if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in HELPERS and not node.keywords):
            raise ValueError("can't read " + ast.unparse(node)[:60])
        fn, args = node.func.id, node.args
        if fn == "Pt":
            f = self.tf(_numeric(args[0], self.nums), _numeric(args[1], self.nums))
            key = (round(f[0], 12), round(f[1], 12))           # the same coordinates written twice: the same point
            if key in self.pts: return self.pts[key]
            self.pts[key] = self._pt(f)
            return self.pts[key]
        return self._call(fn, args)
    def _pt(self, f):
        B = self.B
        if True:
            self.npt += 1
            if self.npt <= 2 and abs(f[0] - (self.npt - 1)) < 1e-12 and abs(f[1]) < 1e-12:
                return (_const(B, self.npt - 1), _const(B, 0)), (float(self.npt - 1), 0.0)
            return (B.free(f[0], "x"), B.free(f[1], "y")), f
    def _call(self, fn, args):
        B = self.B
        P, FP, X = [], [], []
        for a, is_pt in zip(args, _signature(fn, len(args))):
            if is_pt:
                s, f = self.ev(a); P.append(s); FP.append(f)
            else:
                X.append(_numeric(a, self.nums))
        ctx = {}
        if fn == "OnCircle":
            # the angle is the direction from o in the original drawing; the similarity turns directions by arg(z1 - z0)
            o, r = FP
            phi = math.radians(X[0]) - cmath.phase(self.frame[1] - self.frame[0]) - math.atan2(r[1] - o[1], r[0] - o[0])
            half = (phi / 2) % math.pi
            ctx = {"t": math.tan(half - math.pi / 2), "flip": True} if abs(math.cos(half)) < 0.2 else {"t": math.tan(half)}
            sym = apply(B, fn, P, X, ctx)
            return sym, (B.num(sym[0]), B.num(sym[1]))
        sym = apply(B, fn, P, X, ctx)
        flt = apply(FloatB(), fn, FP, X, ctx)
        if fn not in _BRANCHY: return sym, flt
        fc = flt[int(round(X[0])) if X else 0]
        best, bd = None, None
        for cand in sym:
            try:
                d = abs(B.num(cand[0]) - fc[0]) + abs(B.num(cand[1]) - fc[1])
            except Exception:
                continue
            if bd is None or d < bd: best, bd = cand, d
        if best is None or bd > 1e-6 * (1 + abs(fc[0]) + abs(fc[1])): raise ValueError("no branch of %s fits the figure" % fn)
        return best, fc

def _frame(stmts):
    """The first two distinct free points Pt(x, y), in the order the construction evaluates them."""
    nums, found = {}, []
    def walk(node):
        if len(found) >= 2 or not isinstance(node, ast.Call): return
        if isinstance(node.func, ast.Name) and node.func.id == "Pt" and len(node.args) == 2:
            z = complex(_numeric(node.args[0], nums), _numeric(node.args[1], nums))
            if not found or abs(z - found[0]) > 1e-12: found.append(z)
            return
        for a in node.args: walk(a)
    for name, node in stmts:
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in HELPERS: walk(node)
        elif not isinstance(node, ast.Name):
            try: nums[name] = _numeric(node, nums)
            except ValueError: pass
        if len(found) >= 2: break
    if not found: raise ValueError("the construction has no free point Pt(x, y)")
    if len(found) == 1: found.append(found[0] + 1)
    return found

def _const(B, v):
    if isinstance(B, FieldB): return B.K(v)
    if isinstance(B, ExprB): return sp.Integer(v)
    return float(v)

def _is_point(node, M):
    if isinstance(node, ast.Name): return node.id in M.P
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in HELPERS

def _count_vars(stmts):
    n = 0
    for _, node in stmts:
        for sub in ast.walk(node):
            if isinstance(sub, ast.Call) and isinstance(sub.func, ast.Name):
                n += {"Pt": 2, "OnLine": 1, "OnCircle": 1, "LC": 1, "CC": 1, "Tangent": 1, "Incenter": 3, "Excenter": 3, "Bisector": 2}.get(sub.func.id, 0)
    return n + 2

def build(construction, B=None):
    stmts = read(construction)
    if B is None: B = FieldB(_count_vars(stmts))
    return Model(stmts, B)

# ---------------------------------------------------------------- predicates
def _angle_const(val):
    m = re.match(r"^(-?\d*)\s*pi\s*/\s*(\d+)$", val)
    if not m: raise ValueError("angle constant " + val)
    k = int(m.group(1)) if m.group(1) not in ("", "-") else (-1 if m.group(1) == "-" else 1)
    return 180 * k / int(m.group(2))

def pred_expr(M, txt):
    """Expressions that vanish exactly when the predicate holds."""
    parts = txt.replace(",", " ").split()
    name, pts = parts[0], parts[1:]
    if name in ("aconst", "s_angle", "rconst"): val = pts[-1]; pts = pts[:-1]
    for p in pts:
        if p not in M.P: raise ValueError("unknown point " + p)
    P = [M.P[p] for p in pts]
    if name == "coll": return [_cross(_vec(P[0], P[1]), _vec(P[0], P[i])) for i in range(2, len(P))]
    if name == "para": return [_cross(_vec(P[0], P[1]), _vec(P[2], P[3]))]
    if name == "perp": return [_dot(_vec(P[0], P[1]), _vec(P[2], P[3]))]
    if name == "cong": return [_d2(P[0], P[1]) - _d2(P[2], P[3])]
    if name == "eqratio": return [_d2(P[0], P[1]) * _d2(P[6], P[7]) - _d2(P[2], P[3]) * _d2(P[4], P[5])]
    if name == "rconst":
        r = Fraction(val).limit_denominator(10 ** 6) if "/" not in val else Fraction(val)
        return [_d2(P[0], P[1]) * r.denominator ** 2 - _d2(P[2], P[3]) * r.numerator ** 2]
    if name == "eqangle":
        u1, v1, u2, v2 = _vec(P[0], P[1]), _vec(P[2], P[3]), _vec(P[4], P[5]), _vec(P[6], P[7])
        return [_cross(u1, v1) * _dot(u2, v2) - _dot(u1, v1) * _cross(u2, v2)]
    if name == "cyclic":
        out = []
        a = P[0]
        def row(q):
            x, y = q[0] - a[0], q[1] - a[1]; return (x * x + y * y, x, y)
        r1, r2 = row(P[1]), row(P[2])
        for i in range(3, len(P)):
            r3 = row(P[i])
            out.append(r1[0] * (r2[1] * r3[2] - r2[2] * r3[1]) - r1[1] * (r2[0] * r3[2] - r2[2] * r3[0]) + r1[2] * (r2[0] * r3[1] - r2[1] * r3[0]))
        return out
    if name in ("aconst", "s_angle"):
        # directed angle from line cd to line ab is th: dir(ab) - dir(cd) = th (mod 180), as ag_runner measures it
        c, s = M.B.cs(_angle_const(val))
        u, v = _vec(P[0], P[1]), _vec(P[2], P[3])
        return [_cross(v, u) * c - _dot(u, v) * s]
    raise ValueError("predicate %s isn't supported by the coordinate prover" % name)

# ---------------------------------------------------------------- numeric evidence (30 digits, random points)
def _hp_values(M, rnd):
    """Values of all variables at a random point near the figure (square roots recomputed), or None."""
    B = M.B
    mpmath.mp.dps = 30
    if isinstance(B, FieldB):
        vals = []
        roots = {i: (n, d) for i, n, d in B.roots}
        for i, v in enumerate(B.vals):
            if i in roots:
                n, d = roots[i]
                x = _pev(n, vals, mpmath.mpf) / _pev(d, vals, mpmath.mpf)
                vals.append(mpmath.sqrt(x))          # complex when a line misses a circle there: identities still vanish
            else:
                vals.append(mpmath.mpf(round((v + rnd.uniform(-0.05, 0.05) * (1 + abs(v))) * 10 ** 6)) / 10 ** 6)
        return vals
    return {s: sp.Rational(round((v + rnd.uniform(-0.05, 0.05) * (1 + abs(v))) * 10 ** 6), 10 ** 6) for s, v in B.free_syms}

class _NumB:
    """mpmath numbers (30 digits), for the predicates evaluated at a random point."""
    def cs(self, deg):
        f = Fraction(deg).limit_denominator(10 ** 6)
        t = mpmath.pi * f.numerator / f.denominator / 180
        return mpmath.cos(t), mpmath.sin(t)

class _Lazy(dict):
    """Point name -> its value at given variable values, computed when a predicate asks for it."""
    def __init__(self, M, vals): super().__init__(); self.M, self.vals = M, vals
    def __contains__(self, k): return k in self.M.P
    def __missing__(self, name):
        M, vals = self.M, self.vals
        if isinstance(M.B, FieldB):
            c = []
            for e in M.P[name]:
                d = _pev(e.denom, vals, mpmath.mpf)
                if d == 0: raise ZeroDivisionError(name)
                c.append(_pev(e.numer, vals, mpmath.mpf) / d)
        else:
            c = [mpmath.mpc(complex(sp.N(sp.sympify(e).subs(vals), 30))) for e in M.P[name]]
        self[name] = tuple(c)
        return self[name]

class _NumView:
    def __init__(self, P): self.P, self.B = P, _NumB()

def _hp_zero(M, preds, rnd, n=5):
    """Largest |value| of the predicates' expressions at n random points near the figure, computed from the points'
    values (no symbolic work), or None when they can't be evaluated there."""
    worst = 0
    for _ in range(n):
        vals = _hp_values(M, rnd)
        if vals is None: return None
        try:
            mpmath.mp.dps = 30
            view = _NumView(_Lazy(M, vals))
            for p in preds:
                for v in pred_expr(view, p):
                    worst = max(worst, abs(v))
        except (ZeroDivisionError, ValueError, TypeError):
            return None
    return float(worst)

# ---------------------------------------------------------------- the job
def _model(construction):
    """Exact sparse model, or the SymPy-expression model when the construction needs other angles."""
    try:
        return build(construction)
    except Unsupported:
        return build(construction, ExprB())

def run_bash(job):
    t0 = time.time()
    budget = float(job.get("seconds", 40))
    try:
        M = _model(job["construction"])
    except Exception as e:
        return {"status": "not_applicable", "message": ("%s" % e)[:200]}
    rnd = random.Random(11)
    from guard import attempt
    # the facts must hold identically, or the construction relies on numeric coincidences
    for f in [x.strip() for x in job.get("facts", "").split(",") if x.strip()]:
        try:
            pred_expr(_NumView({k: (1, 0) for k in M.P}), f)      # a predicate the prover can read
        except Exception:
            continue
        w = _hp_zero(M, [f], rnd, n=3)
        if w is None or w > 1e-15:
            return {"status": "not_applicable", "message": "the construction only satisfies '%s' numerically, so coordinates can't prove it" % f}
        if time.time() - t0 > budget * 0.3: break
    results = []
    for g in job.get("goals", []):
        if time.time() - t0 > budget:
            results.append({"pred": g, "status": "unknown", "message": "out of time"}); continue
        try:
            ex = pred_expr(M, g)
        except Exception as e:
            results.append({"pred": g, "status": "unsupported", "message": str(e)[:120]}); continue
        left = budget - (time.time() - t0)
        proved = True
        for e in ex:
            sl = max(1.0, min(left, 20))
            if not attempt(M.B.zero, sl, None, e, time.time() + sl): proved = False; break
        if proved:
            results.append({"pred": g, "status": "proven", "free": len(_free(M))}); continue
        w = _hp_zero(M, [g], rnd)
        if w is None: results.append({"pred": g, "status": "unknown"}); continue
        if w > 1e-15: results.append({"pred": g, "status": "false", "value": float(w)}); continue
        results.append({"pred": g, "status": "verified", "free": len(_free(M))})
    return {"status": "done", "results": results, "free": len(_free(M)), "exact": "sparse" if isinstance(M.B, FieldB) else "expressions",
            "seconds": round(time.time() - t0, 2)}

def _free(M):
    B = M.B
    if isinstance(B, FieldB):
        r = {i for i, _, _ in B.roots}
        return [i for i in range(len(B.vals)) if i not in r]
    return B.free_syms
