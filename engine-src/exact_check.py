# Exact random verification of geometry constructions (the AlphaGeometry 2 language the app uses), and the shared
# figure sampler that lemma mining (lemma_mine.py) builds on.
#
# What it answers: is a statement TRUE for the construction as drawn, with every free number moved (free points,
# OnLine / OnCircle parameters, any literal whose change keeps the facts true)? That is what "a theorem about this
# figure" means; a trap (true only because of the chosen coordinates) fails once the numbers move.
#
# Two arithmetics, chosen per construction:
# - "exact": every step is rational (midpoints, feet, intersections of lines, circumcentres, rotations by multiples of
#   90 degrees, the second intersection of a line or circle with a circle through a known point, points on circles by a
#   rational rotation, and an incentre of a free triangle, rebuilt incircle-first). The figure is computed in the field
#   of integers modulo the prime p = 2^127 - 1 at random parameters: a relation is an exact identity check there, no
#   rounding. With the degree of every expression bounded along the construction (Deg below), a statement that holds
#   at k independent random points is an identity with error probability at most (D/p)^k (Schwartz-Zippel).
# - "real": square roots with a branch (line-circle, circle-circle intersections, tangents, bisectors, other angles):
#   mpmath with 60 digits at random figures near the drawn one; every branch is taken the way the helper takes it in
#   the drawing (the same index, continuous under small moves). A true relation leaves |residual| < 1e-40 (relative),
#   a false one 1e-20 or more; in between is "unsure".
# Pure Python + mpmath (shipped with SymPy in the app's Pyodide).
import ast, math, random, time
from fractions import Fraction
import mpmath
from bash_engine import read, _numeric, HELPERS as HELPER_NAMES

P127 = (1 << 127) - 1
DPS = 60
ZERO_REAL, NONZERO_REAL = 1e-40, 1e-20

class NeedReal(Exception):
    """A step the exact arithmetic can't take (a square root with a branch, a rotation by another angle)."""

class Degenerate(Exception):
    pass

def _need(what): raise NeedReal(what)

# ------------------------------------------------------------------ the three arithmetics
class Fp:
    __slots__ = ("v",)
    def __init__(self, v): self.v = v % P127
    def _c(self, o): return o if isinstance(o, Fp) else Fp(_fp_of(o))
    def __add__(self, o): return Fp(self.v + self._c(o).v)
    __radd__ = __add__
    def __sub__(self, o): return Fp(self.v - self._c(o).v)
    def __rsub__(self, o): return Fp(self._c(o).v - self.v)
    def __mul__(self, o): return Fp(self.v * self._c(o).v)
    __rmul__ = __mul__
    def __truediv__(self, o):
        o = self._c(o)
        if o.v == 0: raise Degenerate("division by zero")
        return Fp(self.v * pow(o.v, P127 - 2, P127))
    def __rtruediv__(self, o): return self._c(o) / self
    def __neg__(self): return Fp(-self.v)
    def __pos__(self): return self
    def __pow__(self, k): return Fp(pow(self.v, k, P127))
    def is_zero(self): return self.v == 0

def _fp_of(x):
    if isinstance(x, Fp): return x.v
    if isinstance(x, bool): raise TypeError("bool")
    if isinstance(x, int): return x % P127
    if isinstance(x, float): x = Fraction(repr(x))
    if isinstance(x, Fraction): return x.numerator * pow(x.denominator, P127 - 2, P127) % P127
    raise NeedReal("number %r" % (x,))

class Deg:
    """Degree bounds (numerator, denominator) of an expression as a rational function of the parameters, built the
    way the computation builds it (no cancellation): a bound on the degree of the polynomial whose vanishing the
    exact check tests."""
    __slots__ = ("n", "d")
    def __init__(self, n, d=0): self.n, self.d = n, d
    @staticmethod
    def _c(o): return o if isinstance(o, Deg) else Deg(0, 0)
    def __add__(self, o):
        o = Deg._c(o)
        if o.n == 0 and o.d == 0: return Deg(max(self.n, self.d), self.d)
        if self.n == 0 and self.d == 0: return Deg(max(o.n, o.d), o.d)
        return Deg(max(self.n + o.d, o.n + self.d), self.d + o.d)
    __radd__ = __add__
    def __sub__(self, o): return self + o
    def __rsub__(self, o): return self + o
    def __mul__(self, o): o = Deg._c(o); return Deg(self.n + o.n, self.d + o.d)
    __rmul__ = __mul__
    def __truediv__(self, o): o = Deg._c(o); return Deg(self.n + o.d, self.d + o.n)
    def __rtruediv__(self, o): return Deg._c(o) / self
    def __neg__(self): return self
    def __pos__(self): return self
    def __pow__(self, k): return Deg(self.n * k, self.d * k)

class RealA:
    kind = "real"
    def __init__(self): mpmath.mp.dps = DPS
    def num(self, x):
        if isinstance(x, Fraction): return mpmath.mpf(x.numerator) / x.denominator
        return mpmath.mpf(x)
    def sqrt(self, x):
        if x < 0:
            if x < -mpmath.mpf(10) ** (-30) * (1 + abs(x)): raise Degenerate("no real intersection")
            return mpmath.mpf(0)
        return mpmath.sqrt(x)
    def cs(self, deg):
        t = mpmath.pi * self.num(deg) / 180
        return mpmath.cos(t), mpmath.sin(t)
    def is_zero(self, x): return x == 0

class FpA:
    kind = "exact"
    def num(self, x): return Fp(_fp_of(x))
    def sqrt(self, x): raise NeedReal("square root")
    def cs(self, deg):
        if isinstance(deg, (Fp, Deg)): raise NeedReal("rotation by a free angle")
        f = Fraction(repr(float(deg))) if isinstance(deg, float) else Fraction(deg)
        if f % 90 != 0: raise NeedReal("rotation by %s degrees" % deg)
        k = int(f // 90) % 4
        return (Fp(1), Fp(0)) if k == 0 else (Fp(0), Fp(1)) if k == 1 else (Fp(-1), Fp(0)) if k == 2 else (Fp(0), Fp(-1))

class DegA(FpA):
    kind = "deg"
    def num(self, x):
        if isinstance(x, Deg): return x
        _fp_of(x)                      # same failures as the exact arithmetic
        return Deg(0, 0)
    def cs(self, deg):
        FpA.cs(self, deg); return Deg(0, 0), Deg(0, 0)


# ------------------------------------------------------------------ geometry on (x, y) tuples, any arithmetic
def _v(a, b): return (b[0] - a[0], b[1] - a[1])
def _dot(u, v): return u[0] * v[0] + u[1] * v[1]
def _cr(u, v): return u[0] * v[1] - u[1] * v[0]
def _d2(a, b): return (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2

def _foot(q, a, b):
    d = _v(a, b); k = _dot(_v(a, q), d) / _dot(d, d)
    return (a[0] + k * d[0], a[1] + k * d[1])

def _circumcenter(a, b, c):
    d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
    sa, sb, sc = _dot(a, a), _dot(b, b), _dot(c, c)
    return ((sa * (b[1] - c[1]) + sb * (c[1] - a[1]) + sc * (a[1] - b[1])) / d, (sa * (c[0] - b[0]) + sb * (a[0] - c[0]) + sc * (b[0] - a[0])) / d)

def _ll(a, b, c, d):
    u, v, w = _v(a, b), _v(c, d), _v(a, c)
    k = _cr(w, v) / _cr(u, v)
    return (a[0] + k * u[0], a[1] + k * u[1])

def _rot_t(A, t, flip=False):
    """cos, sin of a rational rotation with tan(half angle) = t (flip: plus 180 degrees)."""
    c, s = (1 - t * t) / (1 + t * t), 2 * t / (1 + t * t)
    return (-c, -s) if flip else (c, s)

def _lc_roots(A, a, b, o, r):
    R2 = _d2(o, r); d = _v(a, b); f = _v(o, a)
    qa, qb, qc = _dot(d, d), 2 * _dot(f, d), _dot(f, f) - R2
    s = A.sqrt(qb * qb - 4 * qa * qc)
    return [(a[0] + (-qb - s) / (2 * qa) * d[0], a[1] + (-qb - s) / (2 * qa) * d[1]),
            (a[0] + (-qb + s) / (2 * qa) * d[0], a[1] + (-qb + s) / (2 * qa) * d[1])]

def _cc_roots(A, o1, r1, o2, r2):
    R1, R2 = _d2(o1, r1), _d2(o2, r2); v = _v(o1, o2); D = _dot(v, v)
    a = (R1 - R2 + D) / (2 * D)
    h = A.sqrt(R1 / D - a * a)
    m = (o1[0] + a * v[0], o1[1] + a * v[1]); pp = (-v[1], v[0])
    return [(m[0] + h * pp[0], m[1] + h * pp[1]), (m[0] - h * pp[0], m[1] - h * pp[1])]

def _is0(A, x):
    if A.kind == "real": return abs(x) <= mpmath.mpf(10) ** (-45) * (1 + abs(x))
    if A.kind == "deg": return True
    return x.is_zero()

def _farther(A, s, kn):
    if A.kind != "real": raise NeedReal("choice by distance")
    return s[0] if _d2(s[0], kn) > _d2(s[1], kn) else s[1]

# ------------------------------------------------------------------ the construction as a program with free numbers
_NUMARG = {"Pt": (0, 1), "OnLine": (2,), "Rotate": (2,), "OnCircle": (2,)}
_BRANCH_IDX = {"LC": 4, "CC": 4, "Tangent": 3}
_MATH_NAMES = {"sqrt", "sin", "cos", "tan", "abs", "float", "pi", "math"}

class Program:
    """The construction, read once: statements, the free numbers (slots) and how the figure is computed from them."""
    def __init__(self, construction, names):
        self.stmts = read(construction)
        self.names = list(names)
        self.slots = []          # [kind, base value, (stmt index, arg index) keys]
        self.slot_at = {}        # (stmt index, path) -> slot index
        self.tri = {}            # Incenter/Excenter statement index -> (vertex statement indexes): incircle-first rebuild
        self._find_tri()

    def _find_tri(self):
        """An incentre (or excentre) of three free points a = Pt(..), b = Pt(..), c = Pt(..): exactly, the triangle is
        rebuilt from its incircle (centre, radius, three touch points by rational rotations), so the incentre and the
        side lengths are rational. Used only by the exact arithmetic."""
        defs = {}
        for i, (n, node) in enumerate(self.stmts):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
                defs[n] = (i, node)
        used = {}
        for i, (n, node) in enumerate(self.stmts):
            for sub in ast.walk(node):
                if isinstance(sub, ast.Name): used.setdefault(sub.id, []).append(i)
        for i, (n, node) in enumerate(self.stmts):
            if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in ("Incenter", "Excenter")): continue
            args = node.args
            if len(args) != 3 or not all(isinstance(a, ast.Name) for a in args): continue
            vs = [defs.get(a.id) for a in args]
            if any(v is None or v[1].func.id != "Pt" for v in vs): continue
            if len({a.id for a in args}) != 3: continue
            if any(u < i for a in args for u in used.get(a.id, [])): continue   # the corners are used before the incentre
            self.tri[i] = tuple(v[0] for v in vs)

class Figure:
    """Evaluate a Program in an arithmetic at given slot values. `values` maps slot index -> number (or None = base)."""
    def __init__(self, prog, A, values=None, record=False, incircle=False):
        self.prog, self.A, self.values, self.record = prog, A, values or {}, record
        self.incircle = incircle and bool(prog.tri)
        self.P, self.nums = {}, {}
        self.tri_done = {}
        for si, (name, node) in enumerate(prog.stmts):
            self.si = si
            if si in self._tri_vertices():
                continue
            if self._is_point(node):
                self.P[name] = self.ev(node, (si,))
            else:
                self.nums[name] = self.num_node(node, (si,), "const")
            if si in prog.tri and self.incircle:
                self.P[name] = self.tri_done[si]

    def _tri_vertices(self):
        if not self.incircle: return set()
        out = set()
        for si, vs in self.prog.tri.items(): out.update(vs)
        return out

    def _is_point(self, node):
        if isinstance(node, ast.Name): return node.id in self.P or self._tri_name(node.id)
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name): return node.func.id in HELPER_NAMES
        if isinstance(node, ast.BinOp): return self._is_point(node.left) or self._is_point(node.right)
        if isinstance(node, ast.UnaryOp): return self._is_point(node.operand)
        return False

    def _tri_name(self, n):
        if not self.incircle: return False
        for si, vs in self.prog.tri.items():
            if any(self.prog.stmts[v][0] == n for v in vs): return True
        return False

    # -- free numbers
    def slot(self, key, kind, base):
        prog = self.prog
        if key not in prog.slot_at:
            if not self.record: raise ValueError("unknown slot %r" % (key,))
            prog.slots.append([kind, base, [key], None])
            prog.slot_at[key] = len(prog.slots) - 1
        j = prog.slot_at[key]
        v = self.values.get(j)
        return base if v is None else v

    @staticmethod
    def _literal(node):
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool): return float(node.value)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub) and isinstance(node.operand, ast.Constant) and isinstance(node.operand.value, (int, float)):
            return -float(node.operand.value)
        return None

    def num_node(self, node, key, kind):
        """A number: a literal is a free slot (its value may move), anything else is computed as written, exactly
        (fractions) or with 60 digits."""
        lit = self._literal(node)
        if lit is not None and kind != "fixed":
            return self.slot(key, kind, lit)
        return self.numval(node)

    def numval(self, node):
        A = self.A
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
            return Fraction(repr(node.value)) if isinstance(node.value, float) else Fraction(node.value)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
            v = self.numval(node.operand); return -v if isinstance(node.op, ast.USub) else v
        if isinstance(node, ast.BinOp):
            x, y = self.numval(node.left), self.numval(node.right)
            op = type(node.op)
            if op is ast.Add: return x + y
            if op is ast.Sub: return x - y
            if op is ast.Mult: return x * y
            if op is ast.Div:
                if isinstance(x, Fraction) and isinstance(y, Fraction): return x / y
                return self._const(x) / self._const(y)
            if op is ast.Pow and isinstance(y, Fraction) and y.denominator == 1: return x ** int(y)
            if op is ast.Pow and isinstance(y, Fraction) and y == Fraction(1, 2): return A.sqrt(self._const(x))
        if isinstance(node, ast.Name):
            if node.id in self.nums: return self.nums[node.id]
            if node.id == "pi":
                if A.kind != "real": raise NeedReal("pi")
                return mpmath.pi
        if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Name) and node.value.id in self.P:
            i = self.numval(node.slice)
            return self.P[node.value.id][int(i)]
        if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == "math" and node.attr == "pi":
            if A.kind != "real": raise NeedReal("pi")
            return mpmath.pi
        if isinstance(node, ast.Call) and not node.keywords:
            f = node.func
            fname = f.id if isinstance(f, ast.Name) else (f.attr if isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name) and f.value.id == "math" else None)
            args = [self.numval(a) for a in node.args]
            if fname == "sqrt" and len(args) == 1:
                x = args[0]
                if isinstance(x, Fraction):
                    rn, rd = math.isqrt(x.numerator) if x >= 0 else -1, math.isqrt(x.denominator)
                    if x >= 0 and rn * rn == x.numerator and rd * rd == x.denominator: return Fraction(rn, rd)
                return A.sqrt(self._const(x))
            if fname in ("sin", "cos", "tan") and isinstance(f, ast.Name) and len(args) == 1:      # degrees
                c, s_ = A.cs(args[0] if isinstance(args[0], Fraction) else args[0])
                return {"sin": s_, "cos": c, "tan": s_ / c if A.kind == "real" else None}[fname] if fname != "tan" or A.kind == "real" else _need("tan")
            if fname in ("float", "abs") and len(args) == 1:
                if fname == "float": return args[0]
                if A.kind == "real" or isinstance(args[0], Fraction): return abs(args[0])
            if A.kind == "real" and isinstance(f, ast.Attribute) and fname and hasattr(mpmath, fname):
                return getattr(mpmath, fname)(*[self._const(a) for a in args])
        raise ValueError("can't read the number " + ast.unparse(node)[:60])

    def _const(self, x):
        return self.A.num(x)

    # -- points
    def ev(self, node, key):
        A = self.A
        if isinstance(node, ast.Name):
            if node.id not in self.P: raise ValueError("unknown point " + node.id)
            return self.P[node.id]
        if isinstance(node, ast.BinOp):
            l, r = node.left, node.right
            lp, rp = self._is_point(l), self._is_point(r)
            L = self.ev(l, key + ("l",)) if lp else self._const(self.num_node(l, key + ("l",), "fixed"))
            R = self.ev(r, key + ("r",)) if rp else self._const(self.num_node(r, key + ("r",), "fixed"))
            op = type(node.op)
            if lp and rp and op is ast.Add: return (L[0] + R[0], L[1] + R[1])
            if lp and rp and op is ast.Sub: return (L[0] - R[0], L[1] - R[1])
            if lp and op is ast.Mult: return (L[0] * R, L[1] * R)
            if rp and op is ast.Mult: return (R[0] * L, R[1] * L)
            if lp and op is ast.Div: return (L[0] / R, L[1] / R)
            raise ValueError("can't read " + ast.unparse(node)[:60])
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            p = self.ev(node.operand, key + ("u",)); return (-p[0], -p[1])
        if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in HELPER_NAMES and not node.keywords):
            raise ValueError("can't read " + ast.unparse(node)[:60])
        fn, args = node.func.id, node.args
        if fn in ("Incenter", "Excenter") and self.incircle and self.si in self.prog.tri and key == (self.si,):
            return self._incircle_first(fn)
        if fn == "Pt" and len(args) == 2:
            lits = [self._literal(a) for a in args]
            if None not in lits:      # Pt(x, y) written twice with the same numbers is one point
                key = ("pt", lits[0], lits[1])
        numpos = _NUMARG.get(fn, ())
        bi = _BRANCH_IDX.get(fn)
        P, X = [], []
        for k, a in enumerate(args):
            if k in numpos:
                kind = {"Pt": "ptx" if k == 0 else "pty", "OnLine": "t", "Rotate": "deg", "OnCircle": "circ"}[fn]
                X.append(self.num_node(a, key + (k,), kind))
            elif bi is not None and k >= bi:
                X.append(self.num_node(a, key + (k,), "fixed"))
            else:
                P.append(self.ev(a, key + (k,)))
        return self.apply(fn, P, X, key, node)

    def apply(self, fn, P, X, key, node):
        A = self.A; C = self._const
        if fn == "Pt": return (C(X[0]), C(X[1]))
        if fn == "Mid": a, b = P; return ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        if fn == "OnLine":
            a, b = P; t = C(X[0]); return (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
        if fn == "Foot": return _foot(*P)
        if fn == "Reflect":
            q, a, b = P; f = _foot(q, a, b); return (2 * f[0] - q[0], 2 * f[1] - q[1])
        if fn == "ReflectPoint": q, c = P; return (2 * c[0] - q[0], 2 * c[1] - q[1])
        if fn == "Rotate":
            q, o = P; c, s = A.cs(X[0]); x, y = q[0] - o[0], q[1] - o[1]
            return (o[0] + c * x - s * y, o[1] + s * x + c * y)
        if fn == "Translate": q, a, b = P; return (q[0] + b[0] - a[0], q[1] + b[1] - a[1])
        if fn == "PerpPoint": q, a, b = P; d = _v(a, b); return (q[0] - d[1], q[1] + d[0])
        if fn == "LL": return _ll(*P)
        if fn == "Circumcenter": return _circumcenter(*P)
        if fn == "Orthocenter":
            a, b, c = P; o = _circumcenter(a, b, c); return (a[0] + b[0] + c[0] - 2 * o[0], a[1] + b[1] + c[1] - 2 * o[1])
        if fn == "Centroid": a, b, c = P; return ((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3)
        if fn in ("Incenter", "Excenter"):
            a, b, c = P; la, lb, lc = A.sqrt(_d2(b, c)), A.sqrt(_d2(c, a)), A.sqrt(_d2(a, b))
            sg = 1 if fn == "Incenter" else -1; s_ = sg * la + lb + lc
            return ((sg * la * a[0] + lb * b[0] + lc * c[0]) / s_, (sg * la * a[1] + lb * b[1] + lc * c[1]) / s_)
        if fn == "Bisector":
            a, b, c = P; u1, u2 = _v(b, a), _v(b, c); n1, n2 = A.sqrt(_dot(u1, u1)), A.sqrt(_dot(u2, u2))
            return (b[0] + u1[0] / n1 + u2[0] / n2, b[1] + u1[1] / n1 + u2[1] / n2)
        if fn == "OnCircle":
            o, r = P
            if A.kind == "real" and self.record:
                # the drawing: the point at `deg` degrees from o; its slot becomes a rational rotation of r about o
                deg = X[0]
                rad = mpmath.sqrt(_d2(o, r)); th = mpmath.pi * mpmath.mpf(deg) / 180
                phi = float(th) - math.atan2(float(r[1] - o[1]), float(r[0] - o[0]))
                half = (phi / 2) % math.pi
                flip = abs(math.cos(half)) < 0.2
                t = math.tan(half - math.pi / 2) if flip else math.tan(half)
                j = self.prog.slot_at[key + (2,)]
                self.prog.slots[j][0] = "circ_flip" if flip else "circ"
                self.prog.slots[j][1] = t
                return (o[0] + rad * mpmath.cos(th), o[1] + rad * mpmath.sin(th))
            j = self.prog.slot_at[key + (2,)]
            t = C(X[0]); c, s = _rot_t(A, t, self.prog.slots[j][0] == "circ_flip")
            x, y = r[0] - o[0], r[1] - o[1]
            return (o[0] + c * x - s * y, o[1] + s * x + c * y)
        if fn == "LC":
            if A.kind != "real": raise NeedReal("line-circle intersection")
            return _lc_roots(A, *P[:4])[int(round(float(X[0]))) if X else 0]
        if fn == "CC":
            if A.kind != "real": raise NeedReal("circle-circle intersection")
            return _cc_roots(A, *P[:4])[int(round(float(X[0]))) if X else 0]
        if fn == "Tangent":
            if A.kind != "real": raise NeedReal("tangent")
            q, o, r = P; m = ((q[0] + o[0]) / 2, (q[1] + o[1]) / 2)
            return _cc_roots(A, o, r, m, q)[int(round(float(X[0]))) if X else 0]
        if fn == "LCOther":
            a, b, o, r, kn = P
            if A.kind == "real": return _farther(A, _lc_roots(A, a, b, o, r), kn)
            d = _v(a, b); f = _v(o, a)
            if not (_is0(A, _cr(_v(a, kn), d)) and _is0(A, _d2(o, kn) - _d2(o, r))): raise NeedReal("LCOther: the known point is not on both")
            A2, B2 = _dot(d, d), 2 * _dot(f, d)
            t1 = _dot(_v(a, kn), d) / A2; t2 = -B2 / A2 - t1
            return (a[0] + t2 * d[0], a[1] + t2 * d[1])
        if fn == "CCOther":
            o1, r1, o2, r2, kn = P
            if A.kind == "real": return _farther(A, _cc_roots(A, o1, r1, o2, r2), kn)
            if not (_is0(A, _d2(o1, kn) - _d2(o1, r1)) and _is0(A, _d2(o2, kn) - _d2(o2, r2))): raise NeedReal("CCOther: the known point is not on both")
            d = _v(o1, o2); k = _dot(_v(o1, kn), d) / _dot(d, d)
            f = (o1[0] + k * d[0], o1[1] + k * d[1]); return (2 * f[0] - kn[0], 2 * f[1] - kn[1])
        raise ValueError("helper %s isn't supported" % fn)

    def _incircle_first(self, fn):
        """Exact arithmetic: the free triangle rebuilt from a circle (centre, radius) and three touch points. The circle is
        tangent to the three sides, so it is the incircle or an excircle: as algebraic identities these are the same
        statement (the sign changes of the three side lengths are automorphisms), so the check is sound."""
        prog, si = self.prog, self.si
        C = self._const
        key = ("tri", si)
        cx, cy = self.slot(key + ("cx",), "tri_x", 0.0), self.slot(key + ("cy",), "tri_y", 0.0)
        r = self.slot(key + ("r",), "tri_r", 1.0)
        ts = [self.slot(key + ("t%d" % k,), "tri_t", 0.0) for k in range(3)]
        I = (C(cx), C(cy)); R = C(r)
        T = []
        for t in ts:
            c, s = _rot_t(self.A, C(t)); T.append((I[0] + R * c, I[1] + R * s))
        # tangent at T: (X - I).(T - I) = R^2 ; vertex a = tangents at T[1] (on ca) and T[2] (on ab)
        def meet(t1, t2):
            u1, u2 = _v(I, t1), _v(I, t2)
            k1, k2 = R * R + _dot(u1, I), R * R + _dot(u2, I)
            det = u1[0] * u2[1] - u1[1] * u2[0]
            return ((k1 * u2[1] - k2 * u1[1]) / det, (u1[0] * k2 - u2[0] * k1) / det)
        verts = [meet(T[1], T[2]), meet(T[2], T[0]), meet(T[0], T[1])]
        for v_si, v in zip(prog.tri[si], verts):
            self.P[prog.stmts[v_si][0]] = v
        self.tri_done[si] = I
        return I

# ------------------------------------------------------------------ predicates as sums of terms
def _terms_cross(u, v): return [u[0] * v[1], -(u[1] * v[0])]
def _terms_dot(u, v): return [u[0] * v[0], u[1] * v[1]]
def _terms_d2(a, b): return [(b[0] - a[0]) ** 2, (b[1] - a[1]) ** 2]

def pred_terms(name, pts, consts, F, A):
    """List of conditions, each a list of terms whose sum vanishes exactly when the predicate holds."""
    P = [F[p] for p in pts]
    if name == "coll":
        return [_terms_cross(_v(P[0], P[1]), _v(P[0], P[i])) for i in range(2, len(P))]
    if name == "para": return [_terms_cross(_v(P[0], P[1]), _v(P[2], P[3]))]
    if name == "perp": return [_terms_dot(_v(P[0], P[1]), _v(P[2], P[3]))]
    if name == "cong": return [_terms_d2(P[0], P[1]) + [-x for x in _terms_d2(P[2], P[3])]]
    if name == "overlap": return [_terms_d2(P[0], P[1])]
    if name in ("eqratio", "rconst"):
        if name == "rconst":
            r = Fraction(consts[0])
            L = [x * A.num(r.denominator ** 2) for x in _terms_d2(P[0], P[1])]
            Rr = [x * A.num(r.numerator ** 2) for x in _terms_d2(P[2], P[3])]
            return [L + [-x for x in Rr]]
        a, b = _terms_d2(P[0], P[1]), _terms_d2(P[6], P[7])
        c, d = _terms_d2(P[2], P[3]), _terms_d2(P[4], P[5])
        return [[x * y for x in a for y in b] + [-(x * y) for x in c for y in d]]
    if name == "eqangle":
        u1, v1, u2, v2 = _v(P[0], P[1]), _v(P[2], P[3]), _v(P[4], P[5]), _v(P[6], P[7])
        return [[x * y for x in _terms_cross(u1, v1) for y in _terms_dot(u2, v2)] + [-(x * y) for x in _terms_dot(u1, v1) for y in _terms_cross(u2, v2)]]
    if name in ("aconst", "s_angle"):
        c, s = A.cs(consts[0])
        u, v = _v(P[0], P[1]), _v(P[2], P[3])
        return [[x * c for x in _terms_cross(v, u)] + [-(x * s) for x in _terms_dot(u, v)]]
    if name == "cyclic":
        out = []
        a = P[0]
        def row(q):
            x, y = q[0] - a[0], q[1] - a[1]; return ([x * x, y * y], x, y)
        r1, r2 = row(P[1]), row(P[2])
        for i in range(3, len(P)):
            r3 = row(P[i]); terms = []
            for (s0, s1, s2, sign) in ((r1, r2, r3, 1),):
                pass
            # det [[|r1|, x1, y1], [|r2|, x2, y2], [|r3|, x3, y3]] expanded along the first column
            for sq, (b, c), sign in ((r1[0], (r2, r3), 1), (r2[0], (r1, r3), -1), (r3[0], (r1, r2), 1)):
                minor = [b[1] * c[2], -(b[2] * c[1])]
                for q in sq:
                    for m in minor: terms.append(q * m if sign > 0 else -(q * m))
            out.append(terms)
        return out
    if name == "cyclic_with_centers":
        k = int(consts[0]); cs, on = P[:k], P[k:]
        return [_terms_d2(o, q) + [-x for x in _terms_d2(o, on[0])] for o in cs for q in on[1:]]
    raise ValueError("predicate %s isn't supported" % name)

def _hom_degree(name):
    return {"coll": 2, "para": 2, "perp": 2, "cong": 2, "overlap": 2, "eqratio": 4, "rconst": 2, "eqangle": 4, "aconst": 2,
            "s_angle": 2, "cyclic": 4, "cyclic_with_centers": 2}.get(name, 2)

def parse_pred(txt):
    from parse import AGPredicate
    pr = AGPredicate.parse(txt.strip())
    return pr.name, [str(x) for x in pr.points], list(pr.constants)

def residual(txt_or_parsed, F, A, scale=1.0):
    """Exact: (True if every condition vanishes, None). Real: (largest relative residual, degenerate?)."""
    name, pts, consts = parse_pred(txt_or_parsed) if isinstance(txt_or_parsed, str) else txt_or_parsed
    for p in pts:
        if p not in F: raise ValueError("unknown point " + p)
    conds = pred_terms(name, pts, consts, F, A)
    if A.kind != "real":
        return all(sum(t[1:], t[0]).is_zero() for t in conds), False
    worst, degen = mpmath.mpf(0), False
    floor = mpmath.mpf(10) ** (-30) * mpmath.mpf(scale) ** _hom_degree(name)
    for t in conds:
        mag = sum(abs(x) for x in t)
        if mag <= floor: degen = True; continue
        worst = max(worst, abs(sum(t)) / mag)
    return worst, degen

def angle_deg(F, a, b, c, d):
    """Directed angle from line cd to line ab, in degrees mod 180 (mpmath)."""
    u, v = _v(F[a], F[b]), _v(F[c], F[d])
    t = mpmath.degrees(mpmath.atan2(u[1], u[0]) - mpmath.atan2(v[1], v[0]))
    return t % 180

# ------------------------------------------------------------------ sampling
class Sampler:
    """Random figures of one construction: the drawing (real, 60 digits), figures near it (real), and, when every step is
    rational, exact figures modulo p at uniformly random parameters."""
    def __init__(self, construction, names, facts, seed=7):
        self.names = list(names)
        self.facts = [f for f in facts if f.strip()]
        self.prog = Program(construction, names)
        self.rnd = random.Random(seed)
        mpmath.mp.dps = DPS
        self.base = Figure(self.prog, RealA(), record=True)
        for n in self.names:
            if n not in self.base.P: raise ValueError("point %s is not defined in the construction" % n)
        xs = [float(self.base.P[n][0]) for n in self.names] + [float(self.base.P[n][1]) for n in self.names]
        self.scale = max(1e-9, max(xs) - min(xs))
        # facts that hold only to the drawing's double precision: a figure typed as numbers (no free numbers then)
        self.fact_level = max([self._fact_res(f, self.base.P) for f in self.facts] or [0.0])
        self.frozen, self.free = [], []
        self.exact, self.why_real = False, ""

    def _fact_res(self, f, F):
        try:
            r, _ = residual(f, F, RealA(), self.scale); return float(r)
        except Exception:
            return 1.0

    def prepare(self):
        self.freeze()
        self.exact = self._exact_ok()
        return self

    def _exact_ok(self):
        try:
            Figure(self.prog, FpA(), self._uniform_values(), incircle=True)
            return True
        except NeedReal as e:
            self.why_real = str(e); return False
        except (Degenerate, ZeroDivisionError):
            return True
        except ValueError as e:
            self.why_real = str(e); return False

    def _uniform_values(self):
        """Slot values for an exact figure: uniformly random in F_p; frozen numbers keep their drawn value exactly."""
        if self.prog.tri and not any(s_[0].startswith("tri") for s_ in self.prog.slots):
            Figure(self.prog, DegA(), {}, record=True, incircle=True)       # creates the incircle-first slots
        vals = {}
        for j, s_ in enumerate(self.prog.slots):
            if j in self.frozen: vals[j] = Fraction(repr(float(s_[1]))) if not isinstance(s_[1], Fraction) else s_[1]
            else: vals[j] = Fp(self.rnd.getrandbits(126))
        return vals

    def near_values(self, delta, only=None):
        """Slot values near the drawing (real figures)."""
        vals = {}
        for j, (kind, base, keys, _) in enumerate(self.prog.slots):
            if kind.startswith("tri") or j in self.frozen: continue
            if only is not None and j not in only: continue
            if kind in ("ptx", "pty"): v = base + self.rnd.uniform(-delta, delta) * self.scale
            elif kind == "deg": v = base + self.rnd.uniform(-delta, delta) * 60
            else: v = base + self.rnd.uniform(-delta, delta) * (1 + abs(base))
            vals[j] = v
        return vals

    def real_figure(self, vals):
        mpmath.mp.dps = DPS
        return Figure(self.prog, RealA(), {j: mpmath.mpf(v) for j, v in vals.items()}).P

    def exact_figure(self, vals):
        return Figure(self.prog, FpA(), vals, incircle=True).P

    def facts_hold(self, F, A):
        for f in self.facts:
            try:
                r, degen = residual(f, F, A, self.scale)
            except (Degenerate, ZeroDivisionError, NeedReal):
                return False
            if A.kind == "real":
                if r > ZERO_REAL: return False
            elif not r:
                return False
        return True

    def freeze(self):
        """Free numbers are those whose move keeps every fact true; the others (a 90 in Rotate that a perp fact relies
        on, coordinates of a figure that only fits at the drawn numbers) stay as drawn."""
        frozen = []
        if self.fact_level > ZERO_REAL:
            frozen = [j for j in range(len(self.prog.slots))]
        else:
            for j, s_ in enumerate(self.prog.slots):
                if s_[0].startswith("tri"): continue
                ok = 0
                for _ in range(2):
                    try:
                        F = self.real_figure(self.near_values(0.06, only={j}))
                        if self.facts_hold(F, RealA()): ok += 1
                    except (Degenerate, ZeroDivisionError, ValueError):
                        pass
                if ok < 2: frozen.append(j)
        self.frozen = frozen
        self.free = [j for j in range(len(self.prog.slots)) if j not in frozen and not self.prog.slots[j][0].startswith("tri")]
        # an incircle-first triangle needs its corners free
        for si, vs in list(self.prog.tri.items()):
            ks = [self.prog.slot_at.get(("pt",) + tuple(self._pt_lits(v)) + (c,)) for v in vs for c in (0, 1)]
            if any(k is None or k in frozen for k in ks): self.prog.tri.pop(si)
        return frozen

    def _pt_lits(self, si):
        node = self.prog.stmts[si][1]
        return [Figure._literal(a) for a in node.args]

    def real_samples(self, n, deltas=(0.03, 0.06, 0.1, 0.04, 0.08, 0.05, 0.12, 0.02)):
        out, tries = [], 0
        if not self.free: return out
        while len(out) < n and tries < 4 * n + 4:
            d = deltas[tries % len(deltas)]; tries += 1
            try:
                F = self.real_figure(self.near_values(d))
            except (Degenerate, ZeroDivisionError):
                continue
            if self.facts_hold(F, RealA()): out.append(F)
        return out

    def exact_samples(self, n):
        out, tries = [], 0
        while len(out) < n and tries < 3 * n + 3:
            tries += 1
            try:
                F = self.exact_figure(self._uniform_values())
            except (Degenerate, ZeroDivisionError):
                continue
            except NeedReal as e:
                self.why_real = str(e); return []
            if self.facts_hold(F, FpA()): out.append(F)
            else:
                self.why_real = "a fact is not an identity of the construction"; return []
        return out

    def degree(self, pred):
        """Degree bound D of the polynomial behind an exact check of `pred` (for the Schwartz-Zippel bound D/p)."""
        try:
            vals = {j: Deg(1, 0) for j in range(len(self.prog.slots)) if j not in self.frozen}
            F = Figure(self.prog, DegA(), vals, incircle=True).P
            name, pts, consts = parse_pred(pred)
            conds = pred_terms(name, pts, consts, F, DegA())
            return max(sum(t[1:], t[0]).n for t in conds)
        except Exception:
            return None

# ------------------------------------------------------------------ the job
def _sz_log10(D, k):
    """log10 of the Schwartz-Zippel error bound (D/|S|)^k: each parameter is uniform in S = [0, 2^126)."""
    if not D: return None
    return round(k * (math.log10(D) - 126 * math.log10(2)), 1)

def check(job):
    """Decide every goal: true / false / degenerate / unsure (and acompute values)."""
    t0 = time.time()
    names = list(job["points"])
    cons = job["construction"]
    facts = [f.strip() for f in (job.get("facts") or "").replace(";", ",").split(",") if f.strip()]
    for ax in job.get("aux") or []:
        cons += "\n" + ax["construction"]
        names += [n for n in ax["points"] if n not in names]
        facts += [f.strip() for f in (ax.get("facts") or "").split(",") if f.strip()]
    try:
        S = Sampler(cons, names, facts, seed=int(job.get("seed", 7)))
    except Exception as e:
        return {"status": "bad_construction", "message": ("%s: %s" % (type(e).__name__, e))[:200]}
    bad = [f for f in facts if S._fact_res(f, S.base.P) > 1e-7]
    if bad:
        return {"status": "facts_false", "message": "false in the figure: " + "; ".join(bad[:6])}
    S.prepare()
    n_real = int(job.get("samples", 6))
    reals = S.real_samples(n_real)
    exacts = S.exact_samples(int(job.get("exact_samples", 3))) if S.exact else []
    results = []
    for g in job.get("goals", []):
        results.append(_decide(S, g, reals, exacts))
    return {"status": "checked", "results": results, "mode": "exact" if exacts else "real", "free": len(S.free), "frozen": len(S.frozen),
            "samples": len(reals), "exact_samples": len(exacts), "rigid": not S.free, "seconds": round(time.time() - t0, 3)}

def _decide(S, g, reals, exacts):
    out = {"pred": g}
    try:
        name, pts, consts = parse_pred(g)
        for p in pts:
            if p not in S.base.P: raise ValueError("unknown point " + p)
    except Exception as e:
        out.update(status="unsupported", message=str(e)[:120]); return out
    figs = [S.base.P] + reals
    if name == "acompute":
        vals = []
        for F in figs:
            if _d2(F[pts[0]], F[pts[1]]) == 0 or _d2(F[pts[2]], F[pts[3]]) == 0: out.update(status="degenerate"); return out
            vals.append(angle_deg(F, *pts))
        spread = max(min(abs(v - vals[0]), 180 - abs(v - vals[0])) for v in vals)
        if spread < mpmath.mpf(10) ** (-35) and len(vals) >= 3:
            f = Fraction(float(vals[0]) / 180).limit_denominator(720)
            ok = abs(mpmath.mpf(f.numerator) / f.denominator * 180 - vals[0]) < mpmath.mpf(10) ** (-30)
            out.update(status="true", value_deg=str(f * 180) if ok else None, value=float(vals[0]))
        else:
            out.update(status="varies", value=float(vals[0]))
        return out
    worst, degen = mpmath.mpf(0), True
    try:
        for F in figs:
            r, d = residual((name, pts, consts), F, RealA(), S.scale)
            worst = max(worst, r); degen = degen and d        # degenerate in every figure (a point used twice)
    except (Degenerate, ZeroDivisionError):
        out.update(status="degenerate"); return out
    out["worst"] = float(worst)
    if degen and worst <= ZERO_REAL:
        out.update(status="degenerate"); return out
    if exacts:
        try:
            ok = all(residual((name, pts, consts), F, FpA())[0] for F in exacts)
            if not ok:
                out.update(status="false", exact=True); return out
            if worst <= ZERO_REAL:
                D = S.degree(g)
                out.update(status="true", exact=True, degree=D, error_log10=_sz_log10(D, len(exacts)))
                return out
        except NeedReal:
            pass
    if not reals:
        # no free number: only the drawing itself (a figure typed as numbers)
        tol = max(1e3 * S.fact_level, ZERO_REAL)
        out["status"] = "true_rigid" if worst <= max(tol, 1e-9 if S.fact_level > ZERO_REAL else ZERO_REAL) else "false"
    elif worst <= ZERO_REAL: out["status"] = "true"
    elif worst >= NONZERO_REAL: out["status"] = "false"
    else: out["status"] = "unsure"
    return out

def run_json(s):
    import json
    try:
        return json.dumps(check(json.loads(s)))
    except Exception as e:
        return json.dumps({"status": "error", "message": "%s: %s" % (type(e).__name__, e)})
