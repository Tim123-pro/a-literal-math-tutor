# Exact random verification of a geometry construction (the format of ag_runner: helpers Pt, Mid, Foot, LL, ...).
#
# The figure is rebuilt many times with its free parameters (every Pt coordinate, every OnLine / OnCircle parameter)
# chosen at random, in two kinds of arithmetic:
#  * exact: integers modulo a large prime p (127 bits). Every helper is a rational function of the free parameters,
#    except the square roots of line-circle / circle-circle intersections, tangents, incentres and bisectors, which
#    are taken in the field mod p (a random one of the two roots; a sample where a radicand is not a square mod p is
#    skipped). A goal is a polynomial condition; if it is not an identity, its numerator is a nonzero polynomial of
#    degree <= D (tracked through the construction) and a random sample satisfies it with probability <= 4^k D / p
#    (k square roots; Schwartz-Zippel, conjugates included). Several independent samples give a bound far below
#    10^-30: a probabilistic proof, and a FAILED sample is an exact disproof.
#    Equality statements cannot tell conjugate roots apart (incentre vs excentre, either intersection point) when the
#    radicand is not a perfect square, which is why any root may be used; a radicand that is always a square (a line
#    through a point already on the circle, LC instead of LCOther) would make the branch matter, so such
#    constructions are checked with the real numbers below instead.
#  * real: Python's decimal module at 60 digits (stdlib: runs in the geometry worker before SymPy is loaded), the
#    drawn figure plus figures with the free parameters moved a little, branches as drawn. Used for what modular
#    arithmetic can't express (angle values, sums of lengths, rotations by angles that are not multiples of 15 degrees).
# Facts must hold identically too; when one holds only in the drawn figure the construction is "rigid" and the goal
# can only be checked there ("unknown").
import ast, math, random, time
from decimal import Decimal, getcontext
from fractions import Fraction

PRIMES = [170141183460469231731687303715884104927, 170141183460469231731687303715884103127,
          170141183460469231731687303715884103007, 170141183460469231731687303715884102239,
          170141183460469231731687303715884101927, 170141183460469231731687303715884099743]   # p = 23 mod 24: 2, 3 squares

class Degenerate(Exception): pass      # a division by zero at this sample
class Missing(Exception): pass         # no real intersection / no square root mod p at this sample
class Unsupported(Exception): pass

HELPERS = ("Pt", "Mid", "OnLine", "Foot", "Reflect", "ReflectPoint", "Rotate", "Translate", "PerpPoint", "LL", "Circumcenter",
           "Orthocenter", "Centroid", "Incenter", "Excenter", "Bisector", "OnCircle", "LC", "LCOther", "CC", "CCOther", "Tangent")
_NPTS = {"Pt": 0, "OnLine": 2, "Rotate": 2, "OnCircle": 2, "LC": 4, "CC": 4, "Tangent": 3}

# ------------------------------------------------------------------ numbers mod p, with a degree bound
class M:
    """x mod P, with n / d: bounds on the total degrees of numerator and denominator in the free parameters."""
    __slots__ = ("v", "n", "d")
    P = PRIMES[0]
    def __init__(self, v, n=0, d=0): self.v = v; self.n = n; self.d = d
    @staticmethod
    def c(x):
        if isinstance(x, M): return x
        if isinstance(x, int): return M(x % M.P)
        f = Fraction(x).limit_denominator(10 ** 9) if isinstance(x, float) else Fraction(x)
        return M(f.numerator * pow(f.denominator, -1, M.P) % M.P)
    def __add__(a, b):
        b = M.c(b); return M((a.v + b.v) % M.P, max(a.n + b.d, b.n + a.d), a.d + b.d)
    __radd__ = __add__
    def __sub__(a, b):
        b = M.c(b); return M((a.v - b.v) % M.P, max(a.n + b.d, b.n + a.d), a.d + b.d)
    def __rsub__(a, b): return M.c(b) - a
    def __mul__(a, b):
        b = M.c(b); return M(a.v * b.v % M.P, a.n + b.n, a.d + b.d)
    __rmul__ = __mul__
    def __truediv__(a, b):
        b = M.c(b)
        if b.v == 0: raise Degenerate()
        return M(a.v * pow(b.v, -1, M.P) % M.P, a.n + b.d, a.d + b.n)
    def __rtruediv__(a, b): return M.c(b) / a
    def __neg__(a): return M((-a.v) % M.P, a.n, a.d)
    def __pow__(a, k):
        out = M(1)
        for _ in range(k): out = out * a
        return out
    def zero(self): return self.v == 0

def _sqrt_mod(a, p):
    """A square root of a mod p (p = 3 mod 4), or None."""
    if a == 0: return 0
    r = pow(a, (p + 1) // 4, p)
    return r if r * r % p == a else None

# ------------------------------------------------------------------ 60-digit reals (stdlib decimal)
DPS = 60
def _dec(x):
    if isinstance(x, Decimal): return x
    if isinstance(x, Fraction): return Decimal(x.numerator) / Decimal(x.denominator)
    return Decimal(repr(x)) if isinstance(x, float) else Decimal(x)

_PI = None
def _pi():
    global _PI
    if _PI is None:
        getcontext().prec = DPS + 10
        # Machin: pi = 16 atan(1/5) - 4 atan(1/239)
        def atan_inv(n):
            x = Decimal(1) / n; x2 = x * x; s = x; t = x; k = 1
            while True:
                t = -t * x2; k += 2; d = t / k
                if abs(d) < Decimal(10) ** (-(DPS + 8)): break
                s += d
            return s
        _PI = 16 * atan_inv(5) - 4 * atan_inv(239)
    return _PI

def _cs_dec(deg):
    """cos and sin of deg degrees (a number) at 60 digits."""
    x = _dec(deg) * _pi() / 180
    x = x % (2 * _pi())
    c, s, t, k = Decimal(1), x, Decimal(1), 0
    term_c, term_s = Decimal(1), x
    while True:
        k += 2
        term_c = -term_c * x * x / ((k - 1) * k)
        term_s = -term_s * x * x / (k * (k + 1))
        c += term_c; s += term_s
        if abs(term_c) + abs(term_s) < Decimal(10) ** (-(DPS + 8)): break
    return c, s

# cos, sin of 15k degrees as (a, b, c, d): (a + b sqrt2 + c sqrt3 + d sqrt6) / 4
_CS15_BASE = [((4, 0, 0, 0), (0, 0, 0, 0)), ((0, 1, 0, 1), (0, -1, 0, 1)), ((0, 0, 2, 0), (2, 0, 0, 0)),
              ((0, 2, 0, 0), (0, 2, 0, 0)), ((2, 0, 0, 0), (0, 0, 2, 0)), ((0, -1, 0, 1), (0, 1, 0, 1))]
def _cs15(k):
    q, i = divmod(k % 24, 6)
    c, s = _CS15_BASE[i]
    for _ in range(q): c, s = tuple(-x for x in s), c
    return c, s

# ------------------------------------------------------------------ backends
class ModB:
    """One random sample mod p."""
    exact = True
    def __init__(self, p, rnd, sites, fixed=()):
        M.P = p; self.p = p; self.rnd = rnd; self.sites = sites; self.k = 0; self.site = 0; self.memo = {}
        self.s2 = _sqrt_mod(2, p); self.s3 = _sqrt_mod(3, p)
        self.fixed = fixed; self.i = 0; self.kinds = []
    def free(self, v, kind="pt"):
        i = self.i; self.i += 1; self.kinds.append(kind)
        if i in self.fixed: return M.c(Fraction(float(v)).limit_denominator(10 ** 6))
        return M(self.rnd.randrange(1, self.p), 1, 0)
    def number(self, v): raise Unsupported("a coordinate used as a number")
    def const(self, v): return M.c(v)
    def sqrt(self, x):
        if x.v in self.memo: return self.memo[x.v]        # the same radicand twice: the same root (LC k=0 and k=1)
        i = self.site; self.site += 1
        st = self.sites.setdefault(i, [0, 0, 0])      # reached, not a square, zero
        st[0] += 1
        if x.v == 0: st[2] += 1; return M(0, x.n, x.d)
        r = _sqrt_mod(x.v, self.p)
        if r is None: st[1] += 1; raise Missing()
        self.k += 1
        if self.rnd.random() < 0.5: r = self.p - r
        out = M(r, (x.n + x.d + 1) // 2, x.d)
        self.memo[x.v] = out
        return out
    def cs(self, deg):
        f = Fraction(deg).limit_denominator(10 ** 6)
        if abs(float(f) - float(deg)) > 1e-9 or f % 15 != 0: raise Unsupported("rotation by %s degrees" % deg)
        out = []
        for a, b, c, d in _cs15(int(f // 15)):
            out.append(M.c(Fraction(a, 4)) + M.c(Fraction(b, 4)) * self.s2 + M.c(Fraction(c, 4)) * self.s3 + M.c(Fraction(d, 4)) * self.s2 * self.s3)
        return tuple(out)
    def oncircle(self, o, r, deg):
        if self.i in self.fixed:
            self.free(deg, "circle")
            rad = self.sqrt(_d2(o, r)); c, s = self.cs(deg)
            return (o[0] + rad * c, o[1] + rad * s)
        t = self.free(None, "circle")
        den = 1 + t * t
        c, s = (1 - t * t) / den, (t + t) / den
        x, y = r[0] - o[0], r[1] - o[1]
        return (o[0] + c * x - s * y, o[1] + s * x + c * y)
    def zero(self, v, size): return v.v == 0

class DecB:
    """One real figure at 60 digits: the drawn one (jitter 0) or one with the free parameters moved."""
    exact = False
    def __init__(self, rnd, jitter, fixed=(), values=None):
        getcontext().prec = DPS
        self.rnd = rnd; self.j = jitter; self.k = 0; self.fixed = fixed; self.i = 0; self.kinds = []
        self.values = values; self.used = []
    def free(self, v, kind="pt"):
        i = self.i; self.i += 1; self.kinds.append(kind)
        if self.values is not None:
            x = self.values[i] if i < len(self.values) else _dec(float(v))
            self.used.append(x); return x
        v = float(v)
        if i in self.fixed or not self.j: return _dec(Fraction(v).limit_denominator(10 ** 6)) if i in self.fixed else _dec(v)
        return _dec(v + self.rnd.uniform(-self.j, self.j) * (1 + abs(v)))
    def number(self, v): return float(v)
    def const(self, v): return _dec(v)
    def sqrt(self, x):
        if x < 0:
            if x > -Decimal(10) ** (-(DPS - 12)): return Decimal(0)
            raise Missing()
        return x.sqrt()
    def cs(self, deg): return _cs_dec(deg)
    def oncircle(self, o, r, deg):
        deg = float(deg)
        fx = self.i in self.fixed
        dv = self.free(deg, "circle")
        if self.values is not None: deg = dv
        elif self.j and not fx: deg += self.rnd.uniform(-8, 8) * self.j / 0.06
        rad = self.sqrt(_d2(o, r)); c, s = _cs_dec(deg)
        return (o[0] + rad * c, o[1] + rad * s)
    def zero(self, v, size):
        return abs(v) <= Decimal(10) ** (-(DPS - 15)) * (size if size > 1 else 1)

# ------------------------------------------------------------------ geometry, written once for both backends
def _vec(a, b): return (b[0] - a[0], b[1] - a[1])
def _dot(u, v): return u[0] * v[0] + u[1] * v[1]
def _cross(u, v): return u[0] * v[1] - u[1] * v[0]
def _d2(a, b): return (b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1])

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

def helper(B, fn, P, X):
    if fn == "Mid": a, b = P; return ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    if fn == "OnLine":
        a, b = P; t = B.free(X[0], "line"); return (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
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
        if fn == "Excenter": la = -la
        s_ = la + lb + lc
        return ((la * a[0] + lb * b[0] + lc * c[0]) / s_, (la * a[1] + lb * b[1] + lc * c[1]) / s_)
    if fn == "Bisector":
        a, b, c = P; u1, u2 = _vec(b, a), _vec(b, c); n1, n2 = B.sqrt(_dot(u1, u1)), B.sqrt(_dot(u2, u2))
        return (b[0] + u1[0] / n1 + u2[0] / n2, b[1] + u1[1] / n1 + u2[1] / n2)
    if fn == "OnCircle": return B.oncircle(P[0], P[1], X[0])
    if fn == "LC": return _lc(B, *P)[int(round(float(X[0]))) if X else 0]
    if fn == "LCOther":
        a, b, o, r, kn = P
        d = _vec(a, b); f = _vec(o, a); A2, B2 = _dot(d, d), 2 * _dot(f, d)
        t1 = _dot(_vec(a, kn), d) / A2; t2 = -B2 / A2 - t1
        return (a[0] + t2 * d[0], a[1] + t2 * d[1])
    if fn == "CC": return _cc(B, *P)[int(round(float(X[0]))) if X else 0]
    if fn == "CCOther":
        o1, _, o2, _, kn = P; d = _vec(o1, o2); k = _dot(_vec(o1, kn), d) / _dot(d, d)
        f = (o1[0] + k * d[0], o1[1] + k * d[1]); return (2 * f[0] - kn[0], 2 * f[1] - kn[1])
    if fn == "Tangent":
        q, o, r = P; m = ((q[0] + o[0]) / 2, (q[1] + o[1]) / 2)
        return _cc(B, o, r, m, q)[int(round(float(X[0]))) if X else 0]
    raise Unsupported("helper " + fn)

# ------------------------------------------------------------------ reading the construction
_NUM_FUNS = {"sqrt": math.sqrt, "sin": lambda d: math.sin(math.radians(d)), "cos": lambda d: math.cos(math.radians(d)),
             "tan": lambda d: math.tan(math.radians(d)), "abs": abs, "float": float}

def _numeric(node, nums):
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool): return node.value
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
        v = _numeric(node.operand, nums); return -v if isinstance(node.op, ast.USub) else v
    if isinstance(node, ast.BinOp):
        x, y = _numeric(node.left, nums), _numeric(node.right, nums)
        ops = {ast.Add: lambda: x + y, ast.Sub: lambda: x - y, ast.Mult: lambda: x * y, ast.Div: lambda: x / y, ast.Pow: lambda: x ** y}
        if type(node.op) in ops: return ops[type(node.op)]()
    if isinstance(node, ast.Name):
        if node.id == "pi": return math.pi
        if node.id in nums: return nums[node.id]
    if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Name) and isinstance(node.slice, ast.Constant) \
            and ("@" + node.value.id) in nums and node.slice.value in (0, 1):
        return nums["@" + node.value.id](node.slice.value)       # a coordinate of a point used as a number
    if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == "math" and isinstance(getattr(math, node.attr, None), float):
        return getattr(math, node.attr)
    if isinstance(node, ast.Call) and not node.keywords:
        f = node.func
        if isinstance(f, ast.Name) and f.id in _NUM_FUNS: return float(_NUM_FUNS[f.id](*[float(_numeric(a, nums)) for a in node.args]))
        if isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name) and f.value.id == "math" and callable(getattr(math, f.attr, None)):
            return float(getattr(math, f.attr)(*[float(_numeric(a, nums)) for a in node.args]))
    raise Unsupported("can't read the number " + ast.unparse(node)[:60])

def read(construction):
    out = []
    for node in ast.parse(construction).body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            out.append((node.targets[0].id, node.value))
        elif isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Tuple) and isinstance(node.value, ast.Tuple) \
                and len(node.targets[0].elts) == len(node.value.elts) and all(isinstance(t, ast.Name) for t in node.targets[0].elts):
            out.extend((t.id, v) for t, v in zip(node.targets[0].elts, node.value.elts))
        elif isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant):
            continue
        else:
            raise Unsupported("can't read: " + ast.unparse(node)[:80])
    return out

class Figure:
    """The construction evaluated once in backend B: name -> (x, y)."""
    def __init__(self, stmts, B):
        self.B, self.P, self.nums, self.pts = B, {}, {}, {}
        for name, node in stmts:
            if self._is_point(node):
                self.P[name] = self.ev(node)
                self.nums["@" + name] = (lambda k, q=self.P[name], B=self.B: B.number(q[k]))
            else: self.nums[name] = _numeric(node, self.nums)
    def _is_point(self, node):
        if isinstance(node, ast.Name): return node.id in self.P
        if isinstance(node, ast.Call): return isinstance(node.func, ast.Name) and node.func.id in HELPERS
        if isinstance(node, ast.BinOp): return self._is_point(node.left) or self._is_point(node.right)
        if isinstance(node, ast.UnaryOp): return self._is_point(node.operand)
        return False
    def ev(self, node):
        B = self.B
        if isinstance(node, ast.Name):
            if node.id not in self.P: raise Unsupported("unknown point " + node.id)
            return self.P[node.id]
        if isinstance(node, ast.BinOp):
            lp, rp = self._is_point(node.left), self._is_point(node.right)
            L = self.ev(node.left) if lp else B.const(_numeric(node.left, self.nums))
            R = self.ev(node.right) if rp else B.const(_numeric(node.right, self.nums))
            op = type(node.op)
            if lp and rp and op in (ast.Add, ast.Sub):
                return (L[0] + R[0], L[1] + R[1]) if op is ast.Add else (L[0] - R[0], L[1] - R[1])
            if lp and not rp and op in (ast.Mult, ast.Div):
                return (L[0] * R, L[1] * R) if op is ast.Mult else (L[0] / R, L[1] / R)
            if rp and not lp and op is ast.Mult: return (R[0] * L, R[1] * L)
            raise Unsupported("point arithmetic " + ast.unparse(node)[:60])
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            p = self.ev(node.operand); return (-p[0], -p[1])
        if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in HELPERS and not node.keywords):
            raise Unsupported("can't read " + ast.unparse(node)[:60])
        fn, args = node.func.id, node.args
        if fn == "Pt":
            x, y = float(_numeric(args[0], self.nums)), float(_numeric(args[1], self.nums))
            key = (round(x, 12), round(y, 12))
            if key not in self.pts: self.pts[key] = (B.free(x), B.free(y))
            return self.pts[key]
        k = _NPTS.get(fn, len(args))
        P = [self.ev(a) for a in args[:k]]
        X = [_numeric(a, self.nums) for a in args[k:]]
        return helper(B, fn, P, X)

# ------------------------------------------------------------------ predicates as polynomial conditions
def _angle_deg(c):
    return Fraction(c) if not isinstance(c, float) else Fraction(c).limit_denominator(10 ** 6)

def pred_terms(B, name, P, consts):
    """[(value, size)]: each value must vanish. Sizes scale the real tolerance."""
    def z(v, size=1): return (v, size)
    if name == "coll":
        return [z(_cross(_vec(P[0], P[1]), _vec(P[0], q)), _sz(B, _d2(P[0], P[1]), _d2(P[0], q))) for q in P[2:]]
    if name == "para": return [z(_cross(_vec(P[0], P[1]), _vec(P[2], P[3])), _sz(B, _d2(P[0], P[1]), _d2(P[2], P[3])))]
    if name == "perp": return [z(_dot(_vec(P[0], P[1]), _vec(P[2], P[3])), _sz(B, _d2(P[0], P[1]), _d2(P[2], P[3])))]
    if name == "cong": return [z(_d2(P[0], P[1]) - _d2(P[2], P[3]), _sz(B, _d2(P[0], P[1]) * _d2(P[0], P[1])))]
    if name == "eqratio":
        a, b = _d2(P[0], P[1]) * _d2(P[6], P[7]), _d2(P[2], P[3]) * _d2(P[4], P[5])
        return [z(a - b, _sz(B, a * a))]
    if name == "rconst":
        r = Fraction(consts[0]); a = _d2(P[0], P[1]) * (r.denominator ** 2)
        return [z(a - _d2(P[2], P[3]) * (r.numerator ** 2), _sz(B, a * a))]
    if name == "eqangle":
        u1, v1, u2, v2 = _vec(P[0], P[1]), _vec(P[2], P[3]), _vec(P[4], P[5]), _vec(P[6], P[7])
        return [z(_cross(u1, v1) * _dot(u2, v2) - _dot(u1, v1) * _cross(u2, v2),
                  _sz(B, _dot(u1, u1), _dot(v1, v1), _dot(u2, u2), _dot(v2, v2)))]
    if name == "cyclic":
        out = []; a = P[0]
        def row(q):
            x, y = q[0] - a[0], q[1] - a[1]; return (x * x + y * y, x, y)
        r1, r2 = row(P[1]), row(P[2])
        for q in P[3:]:
            r3 = row(q)
            det = r1[0] * (r2[1] * r3[2] - r2[2] * r3[1]) - r1[1] * (r2[0] * r3[2] - r2[2] * r3[0]) + r1[2] * (r2[0] * r3[1] - r2[1] * r3[0])
            out.append(z(det, _sz(B, r1[0], r2[0], r3[0], r1[0])))
        return out
    if name == "cyclic_with_centers":
        k = int(consts[0]); cs, on = P[:k], P[k:]
        return [z(_d2(o, q) - _d2(o, on[0]), _sz(B, _d2(o, on[0]) * _d2(o, on[0]))) for o in cs for q in on[1:]]
    if name in ("aconst", "s_angle"):
        c, s = B.cs(_angle_deg(consts[0]))
        u, v = _vec(P[0], P[1]), _vec(P[2], P[3])
        return [z(_cross(v, u) * c - _dot(u, v) * s, _sz(B, _dot(u, u), _dot(v, v)))]
    if name == "overlap": return [z(P[0][0] - P[1][0]), z(P[0][1] - P[1][1])]
    raise Unsupported(name)

def _sz(B, *xs):
    if B.exact: return 1
    out = Decimal(1)
    for x in xs: out *= abs(x)
    return out.sqrt() if out > 0 else Decimal(1)

def _num_pred(name, P, consts):
    """Real-only predicates (angle sums, sums and products of lengths) at 60 digits: (residual, size)."""
    getcontext().prec = DPS
    def ln(a, b): return _d2(a, b).sqrt()
    def ang(a, b):
        return Decimal(repr(math.degrees(math.atan2(float(b[1] - a[1]), float(b[0] - a[0]))) % 180.0))
    if name == "distseq":
        s = sum((_dec(c) * ln(P[2 * i], P[2 * i + 1]) for i, c in enumerate(consts)), Decimal(0))
        return s, max(Decimal(1), max(ln(P[2 * i], P[2 * i + 1]) for i in range(len(consts))))
    if name == "distmeq":
        s = sum((_dec(c) * ln(P[2 * i], P[2 * i + 1]).ln() for i, c in enumerate(consts[:-1])), Decimal(0)) + _dec(consts[-1]).ln()
        return s, Decimal(1)
    if name == "angeq":
        s = float(sum(float(c) * float(ang(P[2 * i], P[2 * i + 1])) for i, c in enumerate(consts[:-1])) + float(consts[-1])) % 180.0
        return Decimal(repr(min(s, 180 - s) * 1e-30 if min(s, 180 - s) < 1e-9 else min(s, 180 - s))), Decimal(1)
    raise Unsupported(name)

def angle_value(P, a, b, c, d):
    """dir(ab) - dir(cd) in degrees, mod 180, as a float."""
    u, v = _vec(P[a], P[b]), _vec(P[c], P[d])
    t = math.degrees(math.atan2(float(_cross(v, u)), float(_dot(u, v)))) % 180.0
    return t

# ------------------------------------------------------------------ the samples
def parse_pred(t):
    parts = t.replace(",", " ").split()
    name, pts, consts = parts[0], [], []
    for a in parts[1:]:
        if a[0].isdigit() or a[0] == "-":
            if "pi/" in a:
                n, dd = a.split("pi/"); consts.append(Fraction(int(n or 1) * 180, int(dd)))
            else: consts.append(Fraction(a))
        else: pts.append(a)
    return name, pts, consts

class Samples:
    """Random figures of one construction, kept for the goals and for lemma mining.
    mod: list of (prime, {name: (M, M)}); real: list of {name: (Decimal, Decimal)}, real[0] = the drawn figure."""
    def __init__(self, construction, n_mod=4, n_real=3, seed=7, seconds=3.0, fixed=frozenset()):
        t0 = time.time()
        self.stmts = read(construction)
        self.fixed = fixed; self.kinds = []
        self.rnd = random.Random(seed)
        self.mod, self.real, self.sites, self.ks = [], [], {}, []
        self.why_not_exact = None
        self.degenerate = False
        self.tol = Decimal(10) ** (-(DPS - 15))
        tries = 0
        pi = 0
        def undecided():
            # a square root site is settled once it has been a non-square at least once (its radicand is independent
            # of the earlier ones) or a square 16 times in a row (its branch matters: see the top of the file)
            return any(st[1] == 0 and st[0] - st[2] < 16 and st[2] < st[0] for st in self.sites.values())
        while (len(self.mod) < n_mod or undecided()) and tries < 80 * max(n_mod, 4) and time.time() - t0 < seconds and self.why_not_exact is None:
            tries += 1
            p = PRIMES[pi % len(PRIMES)]
            B = ModB(p, self.rnd, self.sites, fixed)
            try:
                F = Figure(self.stmts, B)
            except Missing:
                continue
            except Degenerate:
                continue
            except Unsupported as e:
                self.why_not_exact = str(e); break
            if len(self.mod) < 2 * n_mod: self.mod.append((p, F.P)); self.ks.append(B.k); pi += 1
        if self.why_not_exact is None:
            for i, st in sorted(self.sites.items()):
                reached, nonsq, zero = st
                if zero == reached: continue
                if nonsq == 0:
                    self.why_not_exact = "a square root whose branch matters (square radicand)"; break
            if self.why_not_exact is None and not self.mod:
                self.why_not_exact = "no random figure could be built (the construction degenerates)"; self.degenerate = True
            if self.why_not_exact is None and len(self.mod) < n_mod and len(self.mod) < 2:
                self.why_not_exact = "too few random figures"
        if self.why_not_exact: self.mod = []
        tries = 0
        while len(self.real) < n_real and tries < 30 * n_real and time.time() - t0 < seconds * 2:
            tries += 1
            B = DecB(self.rnd, 0 if not self.real else 0.06, fixed)
            try:
                F = Figure(self.stmts, B)
            except (Missing, Degenerate, ZeroDivisionError, ArithmeticError):
                if not self.real and tries == 1: self.drawn_failed = True
                continue
            self.real.append(F.P); self.kinds = B.kinds
        self.seconds = time.time() - t0

    def drawn(self):
        """The same construction judged at the drawn figure only."""
        D = object.__new__(Samples)
        D.__dict__.update(self.__dict__)
        D.mod, D.ks, D.real = [], [], self.real[:1]
        D.tol = Decimal(10) ** -9        # the drawn figure is typed with ordinary decimals
        return D

    def error_bound(self, degs):
        """Probability bound that a non-identity passed every exact sample."""
        b = 1.0
        for (p, _), k, n in zip(self.mod, self.ks, degs):
            b *= min(1.0, (4.0 ** k) * max(n, 1) / float(p))
        return b

    def check(self, t, real_only=False):
        """Verdict for one predicate string: dict(status=true|false|degenerate|unknown, exact, ...)."""
        name, pts, consts = parse_pred(t)
        allp = set(self.mod[0][1]) if self.mod else (set(self.real[0]) if self.real else set())
        for x in pts:
            if x not in allp: return {"status": "bad", "message": "unknown point " + x}
        if name == "acompute": return self._acompute(pts)
        # degenerate: two of the goal's points coincide identically (the statement says nothing)
        if self._coincide(pts, name): return {"status": "degenerate", "exact": bool(self.mod), "message": "two of its points coincide in every figure"}
        if self.mod and not real_only:
            try:
                degs, ok = [], True
                for p, P in self.mod:
                    M.P = p
                    B = ModB(p, self.rnd, {})
                    Q = {k: P[k] for k in pts}
                    terms = pred_terms(B, name, [Q[k] for k in pts], consts)
                    degs.append(max(v.n for v, _ in terms))
                    if not all(v.v == 0 for v, _ in terms): ok = False; break
                if ok:
                    eb = self.error_bound(degs)
                    if eb < 1e-12:
                        return {"status": "true", "exact": True, "error": eb, "samples": len(self.mod)}
                else:
                    return {"status": "false", "exact": True}
            except Unsupported:
                pass
        if not self.real: return {"status": "unknown", "exact": False, "message": "no real figure"}
        worst, held = 0.0, []
        for P in self.real:
            getcontext().prec = DPS
            Q = [P[k] for k in pts]
            try:
                terms = [_num_pred(name, Q, consts)] if name in ("distseq", "distmeq", "angeq") else pred_terms(DecB(self.rnd, 0), name, Q, consts)
            except Unsupported as e:
                return {"status": "unknown", "exact": False, "message": str(e)}
            ok = True
            for v, size in terms:
                rel = abs(v) / (size if size > 1 else 1)
                worst = max(worst, float(rel))
                if rel > self.tol: ok = False
            held.append(ok)
        if all(held): return {"status": "true", "exact": False, "samples": len(held), "residual": worst}
        if not held[0]: return {"status": "false", "exact": False, "drawn": False, "residual": worst}
        return {"status": "false", "exact": False, "drawn": True, "residual": worst}

    def _coincide(self, pts, name):
        if name in ("overlap",): return False
        S = self.mod or []
        if not S: return False
        p, P = S[0]
        seen = {}
        for x in pts:
            key = (P[x][0].v, P[x][1].v)
            if key in seen and seen[key] != x:
                a, b = seen[key], x
                if all(Q[a][0].v == Q[b][0].v and Q[a][1].v == Q[b][1].v for _, Q in S):
                    if name in ("coll",) or True:
                        # coll a b a is fine (trivial), anything else with a repeated point is degenerate
                        return name != "coll"
            seen[key] = x
        return False

    def _acompute(self, pts):
        if not self.real: return {"status": "unknown", "exact": False}
        vals = [angle_value(P, *pts) for P in self.real]
        v0 = vals[0]
        const = all(min(abs(v - v0), 180 - abs(v - v0)) < 1e-9 for v in vals)
        if not const or len(vals) < 2:
            return {"status": "false" if not const else "unknown", "exact": False, "value_deg": None, "drawn_deg": v0}
        f = Fraction(v0).limit_denominator(1000)
        if abs(float(f) - v0) > 1e-9: return {"status": "true", "exact": False, "value_deg": None, "drawn_deg": v0}
        out = {"status": "true", "exact": False, "value_deg": str(f), "samples": len(vals)}
        if f % 15 == 0 and self.mod:
            r = self.check("aconst %s %s %s %s %s" % (pts[0], pts[1], pts[2], pts[3], f))
            if r.get("status") == "true" and r.get("exact"): out.update(exact=True, error=r["error"])
            elif r.get("status") == "false" and r.get("exact"): out = {"status": "false", "exact": True, "value_deg": None}
        return out

def settle(cons, facts, n_mod=4, seconds=3.0):
    """Random figures in which the facts hold identically. When some facts hold only at the drawn coordinates (a
    ratio typed as OnLine(a, b, 4/3), an isosceles triangle typed by its coordinates), free parameters are fixed at
    their drawn values one at a time, those that make facts hold first, while at least one stays free; then every
    fixed parameter that isn't needed is freed again. Returns (samples, fixed parameter indices, facts still failing)."""
    S = Samples(cons, n_mod=n_mod, seconds=seconds)
    if not S.real: return S, frozenset(), []
    D = S.drawn()
    facts = [f for f in facts if D.check(f)["status"] != "false"]
    fails = lambda T: [f for f in facts if T.check(f)["status"] == "false"]
    bad = fails(S)
    if not bad: return S, frozenset(), []
    kinds = S.kinds
    n = len(kinds)
    order = [i for i in range(n) if kinds[i] == "line"] + [i for i in range(n) if kinds[i] == "circle"] + \
            [i for i in reversed(range(n)) if kinds[i] == "pt"]
    fixed, best, t0 = set(), S, time.time()
    while bad and time.time() - t0 < seconds * 2:
        gain = None
        for i in order:
            if i in fixed or len(fixed) + 1 >= n: continue
            T = Samples(cons, n_mod=2, n_real=2, seconds=seconds / 4, fixed=frozenset(fixed | {i}))
            if not T.real: continue
            b = fails(T)
            if len(b) < len(bad) and (gain is None or len(b) < gain[1]):
                gain = (i, len(b))
                if not b: break
        if gain is None: break
        fixed.add(gain[0])
        best = Samples(cons, n_mod=2, n_real=2, seconds=seconds / 4, fixed=frozenset(fixed)); bad = fails(best)
    if bad:
        P = project(S, facts)
        if P is not None: return P, frozenset(), []
        return S, frozenset(), fails(S)
    for i in sorted(fixed):
        T = Samples(cons, n_mod=2, n_real=2, seconds=seconds / 4, fixed=frozenset(fixed - {i}))
        if T.real and not fails(T): fixed.discard(i)
    fz = frozenset(fixed)
    return Samples(cons, n_mod=n_mod, seconds=seconds, fixed=fz), fz, []

def _solve(A, b):
    """Least-norm solution of A x = b (rows <= columns) by Gaussian elimination on A A^T, in Decimal."""
    m = len(A)
    G = [[sum(A[i][k] * A[j][k] for k in range(len(A[0]))) for j in range(m)] + [b[i]] for i in range(m)]
    for c in range(m):
        piv = max(range(c, m), key=lambda r: abs(G[r][c]))
        if abs(G[piv][c]) < Decimal(10) ** -(DPS - 5): G[piv][c] = Decimal(10) ** -(DPS - 5)
        G[c], G[piv] = G[piv], G[c]
        for r in range(m):
            if r != c and G[r][c] != 0:
                f = G[r][c] / G[c][c]
                G[r] = [x - f * y for x, y in zip(G[r], G[c])]
    y = [G[i][m] / G[i][i] for i in range(m)]
    return [sum(A[i][k] * y[i] for i in range(m)) for k in range(len(A[0]))]

def project(S, facts, n=3, seconds=3.0):
    """For constructions typed as bare coordinates: real figures near the drawn one in which every fact holds (to 50
    digits), found by moving all free parameters a little and projecting back onto the facts (Gauss-Newton, least
    norm). The goal is then judged on these figures, numerically."""
    t0 = time.time()
    getcontext().prec = DPS
    B0 = DecB(S.rnd, 0)
    try: F0 = Figure(S.stmts, B0)
    except Exception: return None
    x0 = list(B0.used) if B0.used else None
    if x0 is None:
        B0 = DecB(S.rnd, 0, values=[]); F0 = Figure(S.stmts, B0); x0 = list(B0.used)
    if not x0: return None
    parsed = [parse_pred(f) for f in facts]
    def resid(x):
        B = DecB(S.rnd, 0, values=x); F = Figure(S.stmts, B); out = []
        for name, pts, cs in parsed:
            if name in ("distseq", "distmeq", "angeq", "acompute"): continue
            out += [v for v, _ in pred_terms(B, name, [F.P[k] for k in pts], cs)]
        return out, F.P
    names = list(F0.P)
    figs = []
    for _ in range(4 * n):
        if len(figs) >= n or time.time() - t0 > seconds: break
        x = [v + _dec(S.rnd.uniform(-2e-3, 2e-3)) * (1 + abs(v)) for v in x0]
        ok = False
        try:
            for it in range(12):
                r, P = resid(x)
                if not r: break
                if max(abs(v) for v in r) < Decimal(10) ** -(DPS - 8): ok = True; break
                h = Decimal(10) ** -25
                J = [[None] * len(x) for _ in r]
                for k in range(len(x)):
                    xk = list(x); xk[k] += h
                    rk, _ = resid(xk)
                    for i in range(len(r)): J[i][k] = (rk[i] - r[i]) / h
                dx = _solve(J, [-v for v in r])
                x = [a + b for a, b in zip(x, dx)]
        except Exception:
            ok = False
        if not ok: continue
        # still the same kind of figure: no two points merged
        if any(abs(P[a][0] - P[b][0]) + abs(P[a][1] - P[b][1]) < Decimal(10) ** -6 for i, a in enumerate(names) for b in names[i + 1:]
               if abs(S.real[0][a][0] - S.real[0][b][0]) + abs(S.real[0][a][1] - S.real[0][b][1]) > Decimal(10) ** -6):
            continue
        figs.append(P)
    if len(figs) < 2: return None
    T = S.drawn()
    T.real = figs
    T.tol = Decimal(10) ** (-(DPS - 20))
    T.why_not_exact = "the construction types the figure by its coordinates: checked on nearby figures where every fact holds (60 digits)"
    T.projected = True
    return T

def near_figures(S, fixed, seed=11, n=4):
    """Real figures for a proof about ONE configuration (porism.js): the drawn figure with its free parameters moved, so
    that the accidents of the typed coordinates are gone, and up to n more around that one. Each list has the same
    left / right turns as the drawn figure. [{name: [x, y]}] as 50-digit strings, the first is the base; [] if none."""
    def turns(P):
        q = [(float(x), float(y)) for x, y in P.values()]; out = []
        for k in range(2, len(q)):
            for j in range(1, k):
                for i in range(j):
                    u = (q[j][0] - q[i][0]) * (q[k][1] - q[i][1]); v = (q[j][1] - q[i][1]) * (q[k][0] - q[i][0])
                    out.append(0 if abs(u - v) <= 1e-9 * (abs(u) + abs(v)) else 1 if u > v else -1)
        return out
    getcontext().prec = DPS
    if getattr(S, "projected", False): figs = list(S.real)
    else:
        rnd = random.Random(seed)
        def build(x):
            try:
                B = DecB(rnd, 0, values=x); return B, Figure(S.stmts, B).P
            except (Missing, Degenerate, ZeroDivisionError, ArithmeticError): return None, None
        B, P0 = build([])
        if P0 is None: return []
        x0, want, figs = list(B.used), turns(P0), []
        if fixed: x0 = [_dec(Fraction(float(v)).limit_denominator(10 ** 6)) if i in fixed else v for i, v in enumerate(x0)]
        def moved(x, j):
            # an angle on a circle is in degrees, everything else in the units of the figure
            return [v if i in fixed else v + _dec(rnd.uniform(-j, j) * (60 if S.kinds[i] == "circle" else 1 + abs(float(v)))) for i, v in enumerate(x)]
        for j in (0.05, 0.05, 0.02, 0.02, 0.008, 0.003, 0.001):
            x1 = moved(x0, j); _, P = build(x1)
            # three points in line only by accident may turn either way
            if P is not None and (len(P0) > 40 or all(t == w or w == 0 for t, w in zip(turns(P), want))): figs.append(P); break
        if not figs: return []
        want = turns(figs[0])
        for j in (0.02, 0.02, 0.005, 0.005, 0.001, 0.001, 0.0002, 0.0002):
            if len(figs) > n: break
            _, P = build(moved(x1, j))
            if P is not None and (len(P0) > 40 or turns(P) == want): figs.append(P)
    return [{k: [format(v[0], ".52e"), format(v[1], ".52e")] for k, v in P.items()} for P in figs] if len(figs) >= 2 else []

def describe_fixed(S, fixed):
    return ["%s parameter %d" % (S.kinds[i] if i < len(S.kinds) else "?", i) for i in sorted(fixed)]

def run_exact(job):
    """job: construction, facts, goals [, aux]. Returns per-goal verdicts and whether the facts hold identically."""
    t0 = time.time()
    cons = job["construction"]
    facts = [x.strip() for x in (job.get("facts") or "").replace(";", ",").replace("\n", ",").split(",") if x.strip()]
    for ax in job.get("aux") or []:
        cons += "\n" + ax["construction"]
        facts += [x.strip() for x in (ax.get("facts") or "").split(",") if x.strip()]
    try:
        S, fixed, rigid0 = settle(cons, facts, int(job.get("samples", 4)), float(job.get("seconds", 3)))
    except Unsupported as e:
        return {"status": "not_applicable", "message": str(e)[:200]}
    except SyntaxError as e:
        return {"status": "not_applicable", "message": "syntax: %s" % e}
    if not S.real:
        return {"status": "bad_construction", "message": "the drawn figure can't be built", "seconds": round(time.time() - t0, 3)}
    drawn = S.drawn()
    false_drawn = [f for f in facts if drawn.check(f)["status"] == "false"]
    if false_drawn:
        return {"status": "facts_false", "message": "false in the figure: " + ", ".join(false_drawn[:5]), "seconds": round(time.time() - t0, 3)}
    rigid = [f for f in facts if S.check(f)["status"] == "false"]
    if rigid: S = drawn          # the construction only satisfies these at the drawn coordinates: judge there only
    res = []
    for g in job.get("goals") or []:
        try:
            r = S.check(g)
        except Exception as e:
            r = {"status": "unknown", "message": "%s: %s" % (type(e).__name__, e)}
        r["pred"] = g
        if rigid and r["status"] == "true":
            r = {"pred": g, "status": "unknown", "exact": False, "value_deg": r.get("value_deg"),
                 "message": "holds in the drawn figure only; the construction does not encode: " + ", ".join(rigid[:3])}
        res.append(r)
    figs = []
    if job.get("figures") and not rigid:
        try: figs = near_figures(S, fixed)
        except Exception: figs = []          # only the proof search needs them
    return {"status": "done", "results": res, "figures": figs, "rigid": rigid, "exact": bool(S.mod) and not rigid, "why_not_exact": S.why_not_exact,
            "fixed": describe_fixed(S, fixed),
            "seconds": round(time.time() - t0, 3)}
