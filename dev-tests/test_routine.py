"""Routine problems written by the engine (engine-src/routine.py). Run from the repo root:
    python3 dev-tests/test_routine.py [random cases per type, default 60] [seed]
1. The set dev-tests/routine-eval must have 0 WRONG (needs node for the reader).
2. Random problems of every type: whatever is answered is compared with an independent calculation here.
3. Text audit: every chain "A = B = C" in the written lines is evaluated number by number, so a wrong formula in a
   template is caught even when the final answer is right."""
import json, os, random, re, subprocess, sys, tempfile
H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(H, "..", "engine-src"))
import mpmath as mp, sympy as sp
import routine
mp.mp.dps = 30
N = int(sys.argv[1]) if len(sys.argv) > 1 else 60
fails = 0
def check(ok, name, info=""):
    global fails; fails += not ok; print("%-5s %s %s" % ("ok" if ok else "FAIL", name, info))

# ---- a small LaTeX calculator (its own code: nothing shared with routine.py)
class Skip(Exception): pass
def tokens(s):
    s = re.sub(r"\\(?:left|right)(?=[^a-zA-Z])", "", s); s = s.replace("\\ ", " ").replace("\\dfrac", "\\frac").replace("\\cdot", "*")
    out = re.findall(r"x_\{?[12]\}?|\\Delta'?|\\[a-zA-Z]+|\d+(?:\.\d+)?|[a-zA-Z]'?|[-+*/^(){}|\[\]]", s)
    if re.sub(r"\s", "", "".join(out)) != re.sub(r"\s", "", s): raise Skip(s)
    return out
def value(s, env):
    t = tokens(s); i = [0]
    def peek(): return t[i[0]] if i[0] < len(t) else None
    def take(x=None):
        v = peek()
        if v is None or (x and v != x): raise Skip(s)
        i[0] += 1; return v
    def group(): take("{"); v = add(); take("}"); return v
    def atom():
        v = take()
        if v == "(": r = add(); take(")"); return r
        if v == "{": r = add(); take("}"); return r
        if v == "|": r = add(); take("|"); return abs(r)
        if v == "\\frac": a = group(); b = group(); return a / b
        if v == "\\sqrt": return mp.sqrt(group())
        if v[0].isdigit(): return mp.mpf(v)
        k = v.replace("{", "").replace("}", "")
        if k in env: return env[k]
        raise Skip(v)
    def power():
        b = atom()
        while peek() == "^":
            take(); e = group() if peek() == "{" else mp.mpf(take()); b = b ** e
        return b
    def mul(inabs=False):
        r = power()
        while peek() is not None and peek() not in ("+", "-", ")", "}", "|"):
            if peek() == "*": take(); r *= power()
            elif peek() == "/": take(); r /= power()
            else: r *= power()
        return r
    def add():
        r = 0; sg = 1
        if peek() == "-": take(); sg = -1
        r = sg * mul()
        while peek() in ("+", "-"): r = r + mul() if take() == "+" else r - mul()
        return r
    r = add()
    if peek() is not None: raise Skip(s)
    return r
audited = 0
def audit(lines, env, title):
    """Every chain of equalities whose letters are all known must hold."""
    global audited, fails
    for l in lines:
        for f in re.findall(r"\$\$?(.+?)\$\$?", l["text"]):
            for piece in re.split(r"\\Leftrightarrow|\\\\|\\begin\{aligned\}|\\end\{aligned\}|,\\ |\\left\\\{|\\right\.|&", f):
                sides = re.split(r"=|<|>|\\ge(?!q)|\\le(?!ft)|\\ne", piece); ops = re.findall(r"=|<|>|\\ge(?!q)|\\le(?!ft)|\\ne", piece)
                for a, op, b in zip(sides, ops, sides[1:]):
                    try: u, v = value(a, env), value(b, env)
                    except (Skip, ZeroDivisionError): continue
                    e = mp.mpf("1e-20") * (1 + abs(u)); d = mp.re(u - v)
                    ok = {"=": abs(u - v) < e, "<": d < 0, ">": d > 0, "\\ge": d > -e, "\\le": d < e, "\\ne": abs(u - v) > e}[op]; audited += 1
                    if not ok: fails += 1; print("FAIL text:", title, "|", a, op, b)

def run(part, lang="vi"):
    r = routine.run({"parts": [part], "lang": lang}); return r["parts"][0] if r["status"] == "solved" else None
rnd = random.Random(int(sys.argv[2]) if len(sys.argv) > 2 else 11); R = lambda lo, hi: rnd.randint(lo, hi); nz = lambda lo, hi: rnd.choice([k for k in range(lo, hi + 1) if k])
def q(a, b, c, v="x"): return "%d*%s**2 + (%s)*%s + (%s)" % (a, v, b, v, c)
def n(v): return mp.mpf(sp.N(sp.sympify(v), 30))
count = {}
def tick(k, r): c = count.setdefault(k, [0, 0]); c[0] += 1; c[1] += r is not None

# ---- quadratic equations, and expressions in the roots
EXPR = ["p**2 + q**2", "p**3 + q**3", "1/p + 1/q", "p/q + q/p", "p**2*q + p*q**2", "(p - q)**2", "p**3*q + p*q**3", "Abs(p - q)", "(p - 1)/(q + 1) + (q - 1)/(p + 1)", "p**2*q**2 + p + q", "p**4 + q**4", "(p + 2)*(q + 2)", "1/p**2 + 1/q**2", "sqrt(p) + sqrt(q)", "p**2 - q"]
for k in range(N * 2):
    a, b, c = nz(-4, 5), R(-9, 9), R(-9, 9); r = run({"type": "equation", "var": "x", "eq": q(a, b, c) + " = 0", "tex": "E"}, rnd.choice(["vi", "en"])); tick("quadratic", r)
    D = b * b - 4 * a * c; true = [] if D < 0 else sorted({round(float((-b + s * mp.sqrt(D)) / (2 * a)), 12) for s in (1, -1)})
    if r:
        if [round(float(n(v[0])), 12) for v in r["answer"]["value"]] != true: check(False, "quadratic", (a, b, c))
        P = sp.Poly([a, b, c], sp.Symbol("x")); P = P.primitive()[1]; P = -P if P.LC() < 0 else P; ac = [mp.mpf(int(t)) for t in P.all_coeffs()]
        if D >= 0 and "Delta" in str(r["lines"]):
            env = {"a": ac[0], "b": ac[1], "c": ac[2], "b'": ac[1] / 2, "\\Delta'": ac[1] ** 2 / 4 - ac[0] * ac[2], "\\Delta": ac[1] ** 2 - 4 * ac[0] * ac[2]}; w = [(-ac[1] + s * mp.sqrt(env["\\Delta"])) / (2 * ac[0]) for s in (1, -1)]; env["x_1"], env["x_2"] = w
        else: env = {"a": ac[0], "b": ac[1], "c": ac[2]}
        audit(r["lines"], env, "quadratic %s" % ((a, b, c),))
    if D > 0:
        e = rnd.choice(EXPR); r = run({"type": "vieta", "var": "x", "eq": q(a, b, c) + " = 0", "target": e, "name": rnd.choice(["A", ""])}); tick("vieta", r)
        if r:
            w = [(-b + s * mp.sqrt(D)) / (2 * a) for s in (1, -1)]; f = sp.lambdify(sp.symbols("p q"), sp.sympify(e), "mpmath"); v = n(r["answer"]["value"])
            if any(abs(f(*t) - v) > 1e-15 for t in (w, w[::-1])): check(False, "vieta value", (a, b, c, e))
            for t in (w, w[::-1]): audit(r["lines"], {"x_1": t[0], "x_2": t[1], "A": v, "a": mp.mpf(a), "b": mp.mpf(b), "c": mp.mpf(c), "\\Delta": mp.mpf(D), "\\Delta'": mp.mpf(D) / 4}, "vieta %s %s" % ((a, b, c), e))
# ---- radical, absolute-value, rational, biquadratic
xs = [mp.mpf(k) / 7 for k in range(-400, 401)]
for k in range(N):
    a, b, c, d = nz(-3, 4), R(-8, 8), nz(-2, 3), R(-6, 6)
    for kind, L_, R_ in (("radical", "sqrt(%d*x + (%d))" % (a, b), "%d*x + (%d)" % (c, d)), ("two radicals", "sqrt(x**2 + (%d)*x + (%d))" % (b, d), "sqrt(%d*x + (%d))" % (a, abs(b))), ("abs", "Abs(%d*x + (%d))" % (a, b), "%d*x + (%d)" % (c, d)),
                         ("rational", "%d/(x - (%d)) + %d/(x - (%d))" % (a, b, c, d), "%d" % R(-2, 2)), ("biquadratic", "%d*x**4 + (%d)*x**2 + (%d)" % (abs(a), b, d), "0")):
        r = run({"type": "equation", "var": "x", "eq": L_ + " = " + R_, "tex": "E"}); tick(kind, r)
        if not r: continue
        f = sp.lambdify(sp.Symbol("x"), sp.sympify(L_) - sp.sympify(R_), "mpmath"); got = [n(v[0]) for v in r["answer"]["value"]]
        for v in got:
            if abs(f(v)) > 1e-18: check(False, kind + ": not a root", (L_, R_, v))
        def g(x):
            try: y = f(x); return None if abs(mp.im(y)) > 1e-20 else mp.re(y)
            except ZeroDivisionError: return None
        ys = [g(x) for x in xs]
        for x0, x1, y0, y1 in zip(xs, xs[1:], ys, ys[1:]):          # a sign change that is no pole must be next to an answer
            if y0 is not None and y1 is not None and (y0 * y1 < 0 and abs(y0) + abs(y1) < 50 or y0 == 0):
                ym = None
                lo, hi, yl = x0, x1, y0
                if y0 != 0:
                    for _ in range(70):
                        mi = (lo + hi) / 2; ym = g(mi)
                        if ym is None: break
                        if yl * ym <= 0: hi = mi
                        else: lo, yl = mi, ym
                    if ym is None or abs(ym) > 1e-6: continue
                if not any(abs(v - lo) < 1e-9 for v in got): check(False, kind + ": root missed", (L_, R_, float(lo)))
# ---- systems
for k in range(N):
    a, b, c, d, e, f = nz(-5, 5), nz(-5, 5), R(-9, 9), nz(-5, 5), nz(-5, 5), R(-9, 9)
    r = run({"type": "system", "vars": ["x", "y"], "eqs": ["%d*x + (%d)*y = %d" % (a, b, c), "%d*x + (%d)*y = %d" % (d, e, f)], "tex": "E"}); tick("linear system", r); D = a * e - b * d
    if r:
        want = [] if D == 0 else [(sp.Rational(c * e - b * f, D), sp.Rational(a * f - c * d, D))]
        if [tuple(sp.sympify(v) for v in s) for s in r["answer"]["value"]] != want: check(False, "linear system", (a, b, c, d, e, f))
    s, p = R(-6, 6), R(-12, 12); r = run({"type": "system", "vars": ["x", "y"], "eqs": ["x + y = %d" % s, rnd.choice(["x*y = %d" % p, "x**2 + y**2 = %d" % (s * s - 2 * p)])], "tex": "E"}); tick("symmetric system", r)
    if r:
        D = s * s - 4 * p; nsol = 0 if D < 0 else 1 if D == 0 else 2; V = r["answer"]["value"]
        if len(V) != nsol or any(sp.simplify(sp.sympify(u) + sp.sympify(v) - s) != 0 or sp.simplify(sp.sympify(u) * sp.sympify(v) - p) != 0 for u, v in V): check(False, "symmetric system", (s, p))
# ---- a parameter: decide the property from numeric roots at many m
M = sp.Symbol("m", real=True)
RELS = ["p**2 + q**2 = %d", "p = %d*q", "1/p + 1/q = %d", "p*q + p + q = %d", "(p - q)**2 = %d", "p - q = %d", "p**2*q + p*q**2 = %d", "p + 2*q = %d"]
for k in range(N):
    B, C = "%d*m + (%d)" % (rnd.choice([-2, 2, -4, 0, 1, -1]), R(-4, 4)), rnd.choice(["m + (%d)" % R(-5, 5), "m**2 + (%d)" % R(-5, 5), "%d*m + (%d)" % (nz(-3, 3), R(-5, 5))]); eq = "x**2 + (%s)*x + (%s) = 0" % (B, C)
    for cond in ("distinct", "double", "none", "real", "opposite", "pos2", "neg2", "rel", "rel_distinct", "always"):
        rel = rnd.choice(RELS) % R(-4, 12) if cond.startswith("rel") else None
        r = run(dict({"type": "always_two" if cond == "always" else "param", "var": "x", "param": "m", "eq": eq, "cond": cond}, **({"rel": rel} if rel else {}))); tick("param " + cond, r)
        if not r: continue
        S = None if cond == "always" else sp.sympify(r["answer"]["value"], locals={"m": M}); fb, fc = (sp.lambdify(sp.Symbol("m"), sp.sympify(t), "mpmath") for t in (B, C))
        g = sp.lambdify(sp.symbols("p q"), sp.sympify(rel.split("=")[0]) - sp.sympify(rel.split("=")[1]), "mpmath") if rel else None
        for j in range(25):
            mv = sp.Rational(R(-300, 300), 13); b, c = fb(mp.mpf(mv.p) / mv.q), fc(mp.mpf(mv.p) / mv.q); D = b * b - 4 * c
            w = [(-b + s * mp.sqrt(D)) / 2 for s in (1, -1)] if D >= 0 else None
            truth = {"always": D > 0, "distinct": D > 0, "double": D == 0, "none": D < 0, "real": D >= 0, "opposite": c < 0, "pos2": D > 0 and c > 0 and -b > 0, "neg2": D > 0 and c > 0 and -b < 0}.get(cond)
            if rel:
                truth = False
                for t in ((w, w[::-1]) if w else ()):
                    try: truth = truth or abs(g(*t)) < 1e-15
                    except ZeroDivisionError: pass
            if truth != (True if S is None else bool(S.contains(mv))): check(False, "param " + cond, (eq, rel, str(S), str(mv)))
            if j < 4 and D > 0: audit([l for l in r["lines"] if re.search(r"(Ta có: |Phương trình có )\$\\Delta'? =", l["text"])], {"m": mp.mpf(mv.p) / mv.q, "\\Delta": D, "\\Delta'": D / 4}, "param " + eq)
        if rel and isinstance(S, sp.FiniteSet):
            for v in S:                                           # the answers themselves must satisfy it
                b, c = fb(n(v)), fc(n(v)); D = b * b - 4 * c; D = mp.mpf(0) if abs(D) < 1e-20 else D
                w = [(-b + s * mp.sqrt(D)) / 2 for s in (1, -1)]
                if D < 0 or min(abs(g(*w)), abs(g(*w[::-1]))) > 1e-12 or (cond == "rel_distinct" and D == 0): check(False, "param answer", (eq, rel, str(v)))
# ---- sums of square roots
for k in range(N):
    ts = ["%d*sqrt(%d)" % (nz(-4, 4), R(2, 80)) for _ in range(3)] + rnd.choice([[], ["%d/(%d + sqrt(%d))" % (nz(-3, 3), R(1, 5), rnd.choice([2, 3, 5, 7]))], ["sqrt((%d - sqrt(%d))**2)" % (R(1, 5), rnd.choice([2, 3, 5, 7]))]]); e = " + ".join(ts); tex = re.sub(r"sqrt\((\d+)\)", r"\\sqrt{\1}", e) if "/" not in e and "**" not in e else "A"
    r = run({"type": "evaluate", "expr": e, "tex": tex, "name": ""}); tick("evaluate", r)
    if r:
        if abs(n(e) - n(r["answer"]["value"])) > 1e-15: check(False, "evaluate", e)
        audit(r["lines"], {"A": n(e)}, "evaluate " + e)
N4 = max(8, N // 3)                                       # the checks below are slower per problem
# ---- step E4b: conditions on the roots, decided from numeric roots at many m and next to every end of the answer
from fractions import Fraction as Fr
KINDS = ["between", "gt2", "lt2", "root", "legs", "p**2 + q**2 %s K", "p*q - p - q %s K", "(p - q)**2 %s K", "Abs(p - q) %s K", "Abs(p) + Abs(q) = K", "sqrt(p) + sqrt(q) = K", "p**2 + (S)*q %s K", "p**2 - 2*p*q + 3*q = K", "p**2 + q**2 %s m + K", "Abs(p - q) = m + K", "1/p + 1/q = K"]
for k in range(N4 * 6):
    kind = KINDS[k % len(KINDS)]; cf = [nz(-3, 3), R(-4, 4), rnd.choice([0, 0, 1]), nz(-3, 3), R(-6, 6)]; A_ = rnd.choice([1, 1, 1, 2, -1]); B, C = "%d*m + (%d)" % (cf[0] if k % 3 else 0, cf[1]), "%d*m**2 + (%d)*m + (%d)" % tuple(cf[2:]); eq = "%d*x**2 + (%s)*x + (%s) = 0" % (A_, B, C); K = R(1, 6) if kind in ("legs",) or "= K" in kind else R(-3, 8)
    op = rnd.choice(["=", "<", ">", "<=", ">="]); distinct = k % 2 == 0; part = {"type": "param", "var": "x", "param": "m", "eq": eq}
    if " " in kind: rl = kind.replace("%s", op).replace("K", str(K)).replace("(S)", "-(%s)/(%d)" % (B, A_)); part.update(cond="rel_distinct" if distinct else "rel", rel=rl)
    else: rl = None; part.update(cond=kind, at=str(K))
    r = run(part, rnd.choice(["vi", "en"])); tick("E4b " + kind, r)
    if not r: continue
    S = sp.sympify(r["answer"]["value"], locals={"m": M}); fb, fc = (sp.lambdify(sp.Symbol("m"), sp.sympify(t), "mpmath") for t in (B, C))
    if rl: o = re.search(r"<=|>=|<|>|=", rl).group(0); l_, r_ = rl.split(o); g = sp.lambdify(sp.symbols("p q m"), sp.sympify(l_) - sp.sympify(r_), "mpmath")
    def holds(mv):
        b, c = fb(mv), fc(mv); D = b * b - 4 * A_ * c; D = mp.mpf(0) if abs(D) < 1e-22 else D
        if D < 0: return False
        w = [(-b + s * mp.sqrt(D)) / (2 * A_) for s in (1, -1)]; lo, hi = sorted(w); e = mp.mpf("1e-11")
        if kind == "between": return lo < K - e and hi > K + e
        if kind == "gt2": return D > 0 and lo > K + e
        if kind == "lt2": return D > 0 and hi < K - e
        if kind == "root": return min(abs(lo - K), abs(hi - K)) < e
        if kind == "legs": return lo > e and abs(lo ** 2 + hi ** 2 - K * K) < e
        if distinct and D == 0: return False
        for t in (w, w[::-1]):
            try: z = g(t[0], t[1], mv)
            except ZeroDivisionError: continue
            if abs(mp.im(z)) > e: continue
            z = mp.re(z); eqv = abs(z) < e
            if {"=": eqv, "<": z < 0 and not eqv, ">": z > 0 and not eqv, "<=": z < 0 or eqv, ">=": z > 0 or eqv}[o]: return True
        return False
    ends = [v for v in (S if isinstance(S, sp.FiniteSet) else [] if S == sp.S.EmptySet else S.boundary) if v.is_finite]
    for mv in [sp.Rational(R(-300, 300), 13) for _ in range(40)] + [sp.Integer(j) for j in range(-8, 9)] + ends + [sp.Rational(str(sp.N(v, 25))) + d for v in ends for d in (sp.Rational(1, 10 ** 4), -sp.Rational(1, 10 ** 4))]:
        if holds(n(mv)) != bool(S.contains(mv)): check(False, "E4b " + kind, (part, str(S), str(mv))); break
    if kind.endswith("= K") or op == "=" and rl:                # an equation in m: no solution may be missing (sign changes of the relation)
        zs = [mp.mpf(j) / 23 for j in range(-460, 461)]
        def h(z):
            b, c = fb(z), fc(z); D = b * b - 4 * A_ * c
            if D < 0: return None
            w = [(-b + s * mp.sqrt(D)) / (2 * A_) for s in (1, -1)]
            try: t = [g(w[0], w[1], z), g(w[1], w[0], z)]
            except ZeroDivisionError: return None
            return None if any(abs(mp.im(u)) > 1e-20 for u in t) else [mp.re(u) for u in t]
        hs = [h(z) for z in zs]
        for z0, z1, h0, h1 in zip(zs, zs[1:], hs, hs[1:]):
            if h0 and h1 and any(a * b < 0 and abs(a) + abs(b) < 20 for a, b in zip(h0, h1)) and not any(z0 - 1e-9 <= n(v) <= z1 + 1e-9 for v in ends): check(False, "E4b missed m", (part, str(S), float(z0)))
    for mv in [mp.mpf(j) / 3 for j in (-7, 2, 5, 11)]:             # the written lines, at a few m where the roots exist
        b, c = fb(mv), fc(mv); D = b * b - 4 * A_ * c
        if D > 0 and A_ == 1: audit([{"text": re.sub(r"\\Leftrightarrow.*|=[^=$]*(?:<|>|\\ge|\\le)[^=$]*", "", f)} for l in r["lines"] for f in re.findall(r"\$[^$]*Delta'? = [^$]*\$|\$\$.*?\$\$|\$\\left\(x_1 [-+] \d+\\right\)[^$]*\$", l["text"]) if "a + b" not in f] if cf[0] else [], {"m": mv, "a": mp.mpf(1), "b": b, "c": c, "x_1": (-b + mp.sqrt(D)) / 2, "x_2": (-b - mp.sqrt(D)) / 2, "\\Delta": D, "\\Delta'": D / 4}, "E4b " + str(part))
# ---- systems of E4b, built from a known solution, every solution found again by Newton's method from many starts
XS, YS = sp.symbols("x y")
def newton(F, x, y):                                           # (mpmath's own version can loop for ever next to the end of a square root)
    h = mp.mpf("1e-12")
    for _ in range(25):
        try:
            f, g = F[0](x, y), F[1](x, y)
            if max(abs(f), abs(g)) < mp.mpf("1e-17"): return x, y
            a, b, c, d = (F[0](x + h, y) - f) / h, (F[0](x, y + h) - f) / h, (F[1](x + h, y) - g) / h, (F[1](x, y + h) - g) / h; D = a * d - b * c
            x, y = x - (f * d - b * g) / D, y - (a * g - c * f) / D
        except ZeroDivisionError: return None
        if max(abs(x), abs(y)) > 1e6 or abs(mp.im(x)) + abs(mp.im(y)) > 1e-9: return None
    return None
def sysrun(eqs, name):
    r = run({"type": "system", "vars": ["x", "y"], "eqs": eqs, "tex": "E"}, rnd.choice(["vi", "en"])); tick(name, r)
    if not r: return
    F = [sp.lambdify((XS, YS), sp.sympify(e.split("=")[0]) - sp.sympify(e.split("=")[1]), "mpmath") for e in eqs]; V = [tuple(n(v) for v in s) for s in r["answer"]["value"]]
    for s in V:
        if any(abs(f(*s)) > 1e-18 for f in F): check(False, name + ": not a solution", (eqs, s))
    for _ in range(25):
        t = newton(F, mp.mpf(R(-60, 60)) / 7 + mp.mpf(1) / 97, mp.mpf(R(-60, 60)) / 7 + mp.mpf(1) / 89)
        if t is None: continue
        if any(abs(mp.im(v)) > 1e-12 for v in t): continue
        try:
            if any(abs(f(mp.re(t[0]), mp.re(t[1]))) > 1e-15 for f in F): continue
        except ZeroDivisionError: continue
        if not any(abs(t[0] - s[0]) + abs(t[1] - s[1]) < 1e-5 for s in V): check(False, name + ": solution missed", (eqs, [mp.nstr(v, 12) for v in t]))
for k in range(N4):
    a, b, c, d = nz(-4, 4), nz(-4, 4), nz(-4, 4), nz(-4, 4); h1, h2 = R(-3, 3), R(-3, 3); X0, Y0 = R(-5, 5), R(-5, 5); sq = lambda v: v * v
    BL = {"1/(x + (%d))" % h1: None if X0 + h1 == 0 else Fr(1, X0 + h1), "sqrt(x + (%d))" % h1: None, "Abs(x + (%d))" % h1: Fr(abs(X0 + h1)), "x**2": Fr(X0 * X0), "1/(x + y)": None if X0 + Y0 == 0 else Fr(1, X0 + Y0)}
    BR = {"1/(y + (%d))" % h2: None if Y0 + h2 == 0 else Fr(1, Y0 + h2), "Abs(y + (%d))" % h2: Fr(abs(Y0 + h2)), "y**2": Fr(Y0 * Y0), "y": Fr(Y0), "1/(x - y)": None if X0 == Y0 else Fr(1, X0 - Y0)}
    g1, g2 = rnd.choice(list(BL)), rnd.choice(list(BR)); u, v = BL[g1], BR[g2]
    if u is None and g1.startswith("sqrt"): u = Fr(R(-1, 4))
    if u is not None and v is not None: sysrun(["%d*%s + (%d)*%s = (%s)" % (a, g1, b, g2, a * u + b * v), "%d*%s + (%d)*%s = (%s)" % (c, g1, d, g2, c * u + d * v)], "two blocks")
    S0, P0 = X0 + Y0, X0 * Y0; e1, e2 = rnd.sample([("x + y + x*y", S0 + P0), ("x**2 + y**2", S0 ** 2 - 2 * P0), ("x*y", P0), ("x**2 + y**2 + x*y", S0 ** 2 - P0), ("x**2 + y**2 + x + y", S0 ** 2 - 2 * P0 + S0), ("x**2*y + x*y**2", S0 * P0), ("x**2 + y**2 - 3*x*y", S0 ** 2 - 5 * P0)], 2)
    sysrun(["%s = %d" % (e1[0], e1[1]), "%s = %d" % (e2[0], e2[1])], "symmetric")
    sysrun(["x**2 = (%d)*x + (%d)*y + (%d)" % (a, b, h1), "y**2 = (%d)*y + (%d)*x + (%d)" % (a, b, h1)], "swapped")
    sysrun(["(x - (%d)*y)*(x + (%d)*y) = 0" % (a, h1), "x**2 + (%d)*x*y + (%d)*y = %d" % (b, c, R(-5, 9))], "product")
    sysrun(["x**2 + (%d)*x*y = %d" % (a, X0 * X0 + a * X0 * Y0), "y**2 + (%d)*x*y = %d" % (b, Y0 * Y0 + b * X0 * Y0)], "homogeneous")
    if X0 and Y0: sysrun(["x + (%d)*y = %d" % (a, X0 + a * Y0), "%d/x + (%d)/y = (%s)" % (b, c, Fr(b, X0) + Fr(c, Y0))], "line and fractions")
# ---- a linear system with a parameter, by Cramer's rule in exact fractions
for k in range(N4 * 2):
    lin = lambda: (R(-2, 2) if rnd.random() < .5 else 0, R(-4, 4)); co = [lin() for _ in range(6)]; co[rnd.choice([0, 1, 3, 4])] = (0, rnd.choice([1, -1, 1, 2]))
    eqs = ["(%d*m + (%d))*x + (%d*m + (%d))*y = %d*m + (%d)" % sum((co[i] for i in t), ()) for t in ((0, 1, 2), (3, 4, 5))]; cond = rnd.choice(["unique", "none", "rel", "rel"]); rl = rnd.choice(["x + y = %d", "x**2 + y**2 = %d", "x - 2*y = %d", "x > %d", "x*y = %d", "x + y <= %d", "y < x + %d"]) % R(-3, 6)
    r = run({"type": "sys_param", "vars": ["x", "y"], "param": "m", "eqs": eqs, "cond": cond, "rels": [rl] if cond == "rel" else []}, rnd.choice(["vi", "en"])); tick("system with m: " + cond, r)
    if not r: continue
    S = sp.sympify(r["answer"]["value"], locals={"m": M}); ends = [v for v in (S if isinstance(S, sp.FiniteSet) else [] if S == sp.S.EmptySet else S.boundary) if v.is_finite]; o = re.search(r"<=|<|>|=", rl).group(0); g = sp.lambdify((XS, YS), sp.sympify(rl.split(o)[0]) - sp.sympify(rl.split(o)[1]), "mpmath")
    for mv in [sp.Rational(R(-200, 200), 11) for _ in range(20)] + [sp.Rational(j, 2) for j in range(-16, 17)] + ends:
        z = n(mv); a, b, c, d, e, f = [p * z + q_ for p, q_ in co]; D = a * e - b * d; small = mp.mpf("1e-18")
        if abs(D) < small:
            t = cond == "none" and (any(abs(w) > small for w in (c * e - b * f, a * f - c * d)) or (abs(a) < small and abs(b) < small and abs(c) > small) or (abs(d) < small and abs(e) < small and abs(f) > small))
        elif cond == "rel": w = g((c * e - b * f) / D, (a * f - c * d) / D); t = {"=": abs(w) < 1e-12, "<": w < -1e-12, ">": w > 1e-12, "<=": w < 1e-12}[o]
        else: t = cond == "unique"
        if t != bool(S.contains(mv)): check(False, "system with m: " + cond, (eqs, rl, str(S), str(mv))); break
# ---- smallest / largest value
for k in range(N4):
    B, C = "%d*m + (%d)" % (rnd.choice([-2, 2, -4, 1]), R(-4, 4)), rnd.choice(["%d*m + (%d)" % (nz(-4, 4), R(-6, 6)), "m**2 + (%d)*m + (%d)" % (R(-3, 3), R(-6, 6))]); e, w_ = rnd.choice([("p**2 + q**2", "min"), ("p*q", "min"), ("p**2 + q**2 - 6*p*q", "max"), ("(p - 1)**2 + (q - 1)**2", "min"), ("p**2 + q**2 - p - q", "min")])
    r = run({"type": "optimum", "var": "x", "param": "m", "eq": "x**2 + (%s)*x + (%s) = 0" % (B, C), "target": e, "want": w_, "ask": "value", "name": "A", "distinct": False}); tick("optimum", r)
    if not r: continue
    v = n(r["answer"]["value"]); fb, fc = (sp.lambdify(sp.Symbol("m"), sp.sympify(t), "mpmath") for t in (B, C)); g = sp.lambdify(sp.symbols("p q"), sp.sympify(e), "mpmath"); best = None
    edge = [n(t) for t in sp.real_roots(sp.Poly(sp.expand(sp.sympify(B) ** 2 - 4 * sp.sympify(C)), sp.Symbol("m")))] if sp.expand(sp.sympify(B) ** 2 - 4 * sp.sympify(C)).free_symbols else []
    for z in [mp.mpf(j) / 200 for j in range(-6000, 6001)] + edge:         # the ends of the range of m too
        b, c = fb(z), fc(z); D = b * b - 4 * c; D = mp.mpf(0) if abs(D) < 1e-20 else D
        if D >= 0: t = g((-b + mp.sqrt(D)) / 2, (-b - mp.sqrt(D)) / 2); best = t if best is None else min(best, t) if w_ == "min" else max(best, t)
    if (best - v) * (1 if w_ == "min" else -1) < -1e-9 or abs(best - v) > 0.001: check(False, "optimum", (B, C, e, w_, str(v), str(best)))
print("answered by type:", {k: "%d/%d" % (v[1], v[0]) for k, v in count.items()})
check(audited > 500, "text audit", "%d equalities evaluated" % audited)

E = os.path.join(H, "routine-eval"); tmp = os.path.join(tempfile.mkdtemp(), "jobs.json")
for f in ("problems.json", "holdout.json", "blind1.json", "blind2.json", "e4b1.json", "e4b2.json", "e4b3.json"):
    if not os.path.exists(os.path.join(E, f)): continue
    subprocess.run(["node", os.path.join(E, "read.js"), os.path.join(E, f), tmp], check=True)
    r = subprocess.run([sys.executable, os.path.join(E, "run.py"), os.path.join(E, f), tmp], capture_output=True, text=True); check(r.returncode == 0, "routine-eval " + f, r.stdout.strip().splitlines()[-1])
print("ALL PASS" if not fails else "%d FAILED" % fails); sys.exit(1 if fails else 0)
