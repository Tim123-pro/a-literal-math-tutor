# Algebraic "bash" for AlphaGeometry 2 constructions: the same figure with symbolic coordinates.
# Goals are polynomial conditions; each is first checked at random points with 30 digits
# (Schwartz-Zippel style evidence), then proved exactly by alg_runner._zero_algebraic when possible.
import re, time, math, random
import sympy as sp
from alg_runner import _zero_algebraic

def _vec(a, b): return (b[0] - a[0], b[1] - a[1])
def _dot(u, v): return u[0] * v[0] + u[1] * v[1]
def _cross(u, v): return u[0] * v[1] - u[1] * v[0]
def _d2(a, b): return (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2

class Model:
    def __init__(self, coords):
        self.coords = coords          # numeric positions (for choosing branches), after the similarity map
        self.P = {}                   # name -> (x, y) sympy
        self.free = []                # (symbol, initial value)
        self.k = 0
    def sym(self, init, prefix="u"):
        s = sp.Symbol("%s%d" % (prefix, self.k), real=True); self.k += 1
        self.free.append((s, float(init)))
        return s
    def num(self, e):
        return complex(sp.N(e.subs({s: v for s, v in self.free}), 20))
    def pick(self, name, cands):
        """Choose the branch matching the numeric figure."""
        tgt = self.coords.get(name)
        if tgt is None: return cands[0]
        best, bd = None, None
        for c in cands:
            try:
                x, y = self.num(c[0]), self.num(c[1])
                d = abs(x.real - tgt[0]) + abs(y.real - tgt[1]) + abs(x.imag) + abs(y.imag)
            except Exception:
                continue
            if bd is None or d < bd: best, bd = c, d
        if best is None: raise ValueError("no branch fits")
        return best

def _lc(a, b, o, r):
    R2 = _d2(o, r); d = _vec(a, b); f = _vec(o, a)
    A, B, C = _dot(d, d), 2 * _dot(f, d), _dot(f, f) - R2
    s = sp.sqrt(B * B - 4 * A * C)
    return [(a[0] + (-B - s) / (2 * A) * d[0], a[1] + (-B - s) / (2 * A) * d[1]),
            (a[0] + (-B + s) / (2 * A) * d[0], a[1] + (-B + s) / (2 * A) * d[1])]
def _cc(o1, r1, o2, r2):
    R1, R2 = _d2(o1, r1), _d2(o2, r2); v = _vec(o1, o2); D = _dot(v, v)
    a = (R1 - R2 + D) / (2 * D)                 # fraction of the way along o1o2
    h = sp.sqrt(R1 / D - a * a)                 # half-chord / |o1o2|
    m = (o1[0] + a * v[0], o1[1] + a * v[1]); pp = (-v[1], v[0])
    return [(m[0] + h * pp[0], m[1] + h * pp[1]), (m[0] - h * pp[0], m[1] - h * pp[1])]

def build(construction, coords):
    """Rebuild the construction symbolically. Free points and free parameters become symbols."""
    lines = [l.split("#")[0].strip() for l in re.split(r"[\n;]+", construction)]
    lines = [l for l in lines if l]
    pts_free = [re.match(r"(\w+)\s*=\s*Pt\(", l) for l in lines]
    free_names = [m.group(1) for m in pts_free if m]
    # similarity map: first free point -> 0, second -> 1 (complex numbers); keeps orientation
    z = {n: complex(*coords[n]) for n in coords}
    z0 = z.get(free_names[0], 0) if free_names else 0
    z1 = z.get(free_names[1], 1) if len(free_names) > 1 else z0 + 1
    if abs(z1 - z0) < 1e-12: z1 = z0 + 1
    tc = {n: [((v - z0) / (z1 - z0)).real, ((v - z0) / (z1 - z0)).imag] for n, v in z.items()}
    M = Model(tc)
    nfree = 0
    for l in lines:
        m = re.match(r"^(\w+)\s*=\s*(\w+)\s*\((.*)\)\s*$", l)
        if not m: raise ValueError("can't read: " + l)
        name, fn, argtxt = m.group(1), m.group(2), m.group(3)
        args = [a.strip() for a in argtxt.split(",")] if argtxt.strip() else []
        def A(i): return M.P[args[i]]
        def N(i): return sp.nsimplify(float(eval(args[i], {"__builtins__": {}}, {"sqrt": math.sqrt, "pi": math.pi})))
        if fn == "Pt":
            nfree += 1
            if nfree == 1: p = (sp.Integer(0), sp.Integer(0))
            elif nfree == 2: p = (sp.Integer(1), sp.Integer(0))
            else: p = (M.sym(tc[name][0], "x"), M.sym(tc[name][1], "y"))
        elif fn == "Mid": p = ((A(0)[0] + A(1)[0]) / 2, (A(0)[1] + A(1)[1]) / 2)
        elif fn == "OnLine":
            t = M.sym(float(eval(args[2], {"__builtins__": {}}, {})), "t"); a, b = A(0), A(1)
            p = (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
        elif fn == "Foot":
            q, a, b = A(0), A(1), A(2); d = _vec(a, b); k = _dot(_vec(a, q), d) / _dot(d, d)
            p = (a[0] + k * d[0], a[1] + k * d[1])
        elif fn == "Reflect":
            q, a, b = A(0), A(1), A(2); d = _vec(a, b); k = _dot(_vec(a, q), d) / _dot(d, d)
            f = (a[0] + k * d[0], a[1] + k * d[1]); p = (2 * f[0] - q[0], 2 * f[1] - q[1])
        elif fn == "ReflectPoint": q, c = A(0), A(1); p = (2 * c[0] - q[0], 2 * c[1] - q[1])
        elif fn == "Rotate":
            q, o, deg = A(0), A(1), N(2); c, s = sp.cos(sp.pi * deg / 180), sp.sin(sp.pi * deg / 180)
            x, y = q[0] - o[0], q[1] - o[1]; p = (o[0] + c * x - s * y, o[1] + s * x + c * y)
        elif fn == "Translate": q, a, b = A(0), A(1), A(2); p = (q[0] + b[0] - a[0], q[1] + b[1] - a[1])
        elif fn == "PerpPoint": q, a, b = A(0), A(1), A(2); d = _vec(a, b); p = (q[0] - d[1], q[1] + d[0])
        elif fn == "LL":
            a, b, c, d = A(0), A(1), A(2), A(3); u, v, w = _vec(a, b), _vec(c, d), _vec(a, c)
            k = _cross(w, v) / _cross(u, v); p = (a[0] + k * u[0], a[1] + k * u[1])
        elif fn == "Circumcenter":
            a, b, c = A(0), A(1), A(2)
            d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
            sa, sb, sc = _dot(a, a), _dot(b, b), _dot(c, c)
            p = ((sa * (b[1] - c[1]) + sb * (c[1] - a[1]) + sc * (a[1] - b[1])) / d, (sa * (c[0] - b[0]) + sb * (a[0] - c[0]) + sc * (b[0] - a[0])) / d)
        elif fn == "Orthocenter":
            a, b, c = A(0), A(1), A(2)
            d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
            sa, sb, sc = _dot(a, a), _dot(b, b), _dot(c, c)
            o = ((sa * (b[1] - c[1]) + sb * (c[1] - a[1]) + sc * (a[1] - b[1])) / d, (sa * (c[0] - b[0]) + sb * (a[0] - c[0]) + sc * (b[0] - a[0])) / d)
            p = (a[0] + b[0] + c[0] - 2 * o[0], a[1] + b[1] + c[1] - 2 * o[1])
        elif fn == "Centroid": a, b, c = A(0), A(1), A(2); p = ((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3)
        elif fn in ("Incenter", "Excenter"):
            a, b, c = A(0), A(1), A(2); la, lb, lc = sp.sqrt(_d2(b, c)), sp.sqrt(_d2(c, a)), sp.sqrt(_d2(a, b))
            sg = 1 if fn == "Incenter" else -1; s_ = sg * la + lb + lc
            p = ((sg * la * a[0] + lb * b[0] + lc * c[0]) / s_, (sg * la * a[1] + lb * b[1] + lc * c[1]) / s_)
        elif fn == "Bisector":
            a, b, c = A(0), A(1), A(2); u1 = _vec(b, a); u2 = _vec(b, c); n1 = sp.sqrt(_dot(u1, u1)); n2 = sp.sqrt(_dot(u2, u2))
            p = (b[0] + u1[0] / n1 + u2[0] / n2, b[1] + u1[1] / n1 + u2[1] / n2)
        elif fn == "OnCircle":
            o, r = A(0), A(1); deg = float(eval(args[2], {"__builtins__": {}}, {}))
            t = M.sym(math.tan(math.radians(deg) / 2), "t"); R = sp.sqrt(_d2(o, r))
            p = (o[0] + R * (1 - t ** 2) / (1 + t ** 2), o[1] + R * 2 * t / (1 + t ** 2))
        elif fn == "LC": p = M.pick(name, _lc(A(0), A(1), A(2), A(3)))
        elif fn == "LCOther":
            a, b, o, r, kn = A(0), A(1), A(2), A(3), A(4)
            d = _vec(a, b); f = _vec(o, a); A2, B2 = _dot(d, d), 2 * _dot(f, d)
            t1 = _dot(_vec(a, kn), d) / A2; t2 = -B2 / A2 - t1      # Vieta: rational, no root
            p = (a[0] + t2 * d[0], a[1] + t2 * d[1])
        elif fn == "CC": p = M.pick(name, _cc(A(0), A(1), A(2), A(3)))
        elif fn == "CCOther":
            o1, o2, kn = A(0), A(2), A(4); d = _vec(o1, o2); k = _dot(_vec(o1, kn), d) / _dot(d, d)
            f = (o1[0] + k * d[0], o1[1] + k * d[1]); p = (2 * f[0] - kn[0], 2 * f[1] - kn[1])
        elif fn == "Tangent":
            q, o, r = A(0), A(1), A(2); m = ((q[0] + o[0]) / 2, (q[1] + o[1]) / 2)
            p = M.pick(name, _cc(o, r, m, q))
        else:
            raise ValueError("helper %s isn't supported by the algebra engine" % fn)
        M.P[name] = (sp.together(p[0]), sp.together(p[1]))
    return M

def pred_expr(M, txt):
    """Polynomial (or rational) condition that is 0 exactly when the predicate holds."""
    parts = txt.replace(",", " ").split()
    name, pts = parts[0], parts[1:]
    if name in ("aconst", "s_angle"):
        val = pts[-1]; pts = pts[:-1]
    P = [M.P[p] for p in pts]
    if name == "coll":
        return [_cross(_vec(P[0], P[1]), _vec(P[0], P[i])) for i in range(2, len(P))]
    if name == "para": return [_cross(_vec(P[0], P[1]), _vec(P[2], P[3]))]
    if name == "perp": return [_dot(_vec(P[0], P[1]), _vec(P[2], P[3]))]
    if name == "cong": return [_d2(P[0], P[1]) - _d2(P[2], P[3])]
    if name == "eqratio": return [_d2(P[0], P[1]) * _d2(P[6], P[7]) - _d2(P[2], P[3]) * _d2(P[4], P[5])]
    if name == "eqangle":
        u1, v1, u2, v2 = _vec(P[0], P[1]), _vec(P[2], P[3]), _vec(P[4], P[5]), _vec(P[6], P[7])
        return [_cross(u1, v1) * _dot(u2, v2) - _dot(u1, v1) * _cross(u2, v2)]
    if name == "cyclic":
        out = []
        def det4(a, b, c, d):
            m = sp.Matrix([[q[0] ** 2 + q[1] ** 2, q[0], q[1], 1] for q in (a, b, c, d)])
            return m.det(method="berkowitz")
        for i in range(3, len(P)): out.append(det4(P[0], P[1], P[2], P[i]))
        return out
    if name in ("aconst", "s_angle"):
        m = re.match(r"(-?\d+)pi/(\d+)", val)
        if not m: raise ValueError("angle constant " + val)
        th = sp.pi * int(m.group(1)) / int(m.group(2))
        u, v = _vec(P[0], P[1]), _vec(P[2], P[3])
        return [_cross(u, v) * sp.cos(th) - _dot(u, v) * sp.sin(th)]
    raise ValueError("predicate %s isn't supported by the algebra engine" % name)

def _hp_zero(M, exprs, rnd, n=5, dps=30):
    """True if every expression vanishes (to ~22 digits) at n random points near the figure."""
    worst = 0
    for _ in range(n):
        sub = {s: sp.Rational(round((v + rnd.uniform(-0.05, 0.05) * (1 + abs(v))) * 10 ** 6), 10 ** 6) for s, v in M.free}
        for e in exprs:
            try:
                v = complex(sp.N(e.subs(sub), dps))
            except Exception:
                return None
            worst = max(worst, abs(v))
    return worst

def run_bash(job):
    t0 = time.time()
    budget = float(job.get("seconds", 40))
    try:
        M = build(job["construction"], job["coords"])
    except Exception as e:
        return {"status": "not_applicable", "message": str(e)[:200]}
    rnd = random.Random(11)
    # the facts must hold identically, or the construction relies on numeric coincidences
    for f in [x.strip() for x in job.get("facts", "").split(",") if x.strip()]:
        try:
            ex = pred_expr(M, f)
        except Exception:
            continue
        w = _hp_zero(M, ex, rnd, n=3)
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
        w = _hp_zero(M, ex, rnd)
        if w is None:
            results.append({"pred": g, "status": "unknown"}); continue
        if w > 1e-15:
            results.append({"pred": g, "status": "false", "value": float(w)}); continue
        left = budget - (time.time() - t0)
        proved = True
        for e in ex:
            from guard import attempt
            sl = max(1.0, min(left, 20))
            z = attempt(_zero_algebraic, sl, None, e, time.time() + sl)
            if not z: proved = False; break
        results.append({"pred": g, "status": "proven" if proved else "verified", "free": len(M.free)})
    return {"status": "done", "results": results, "free": len(M.free), "seconds": round(time.time() - t0, 2)}
