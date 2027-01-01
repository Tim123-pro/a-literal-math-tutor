"""Routine problems written by the engine (engine-src/routine.py). Run from the repo root:
    python3 dev-tests/test_routine.py [random cases per type, default 60]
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
rnd = random.Random(11); R = lambda lo, hi: rnd.randint(lo, hi); nz = lambda lo, hi: rnd.choice([k for k in range(lo, hi + 1) if k])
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
print("answered by type:", {k: "%d/%d" % (v[1], v[0]) for k, v in count.items()})
check(audited > 500, "text audit", "%d equalities evaluated" % audited)

E = os.path.join(H, "routine-eval"); tmp = os.path.join(tempfile.mkdtemp(), "jobs.json")
for f in ("problems.json", "holdout.json"):
    if not os.path.exists(os.path.join(E, f)): continue
    subprocess.run(["node", os.path.join(E, "read.js"), os.path.join(E, f), tmp], check=True)
    r = subprocess.run([sys.executable, os.path.join(E, "run.py"), os.path.join(E, f), tmp], capture_output=True, text=True); check(r.returncode == 0, "routine-eval " + f, r.stdout.strip().splitlines()[-1])
print("ALL PASS" if not fails else "%d FAILED" % fails); sys.exit(1 if fails else 0)
