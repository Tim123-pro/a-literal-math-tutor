"""Verified proof bank (2.11.0): problems the app has solved before, with a full answer-key solution and machine-checkable
certificates. `lookup(task)` recognises a goal (or a lemma of a stored proof, e.g. a step of Claude's solution) by a
numeric fingerprint, then RE-VERIFIES every certificate of the entry in this run before the solver reports the goal as
proven. Nothing is trusted without that check: a certificate that fails turns the entry off (reported, never used).

Fingerprint of a statement L >= R (the bigger side minus the smaller side, whatever way it was written): its values at
8 fixed rational points, in two forms that survive the usual rewritings,
  D = L - R                (adding the same term to both sides, multiplying by a constant)
  Q = log(L / R)           (multiplying both sides by the same positive expression, raising both to a power)
each divided by its largest absolute value. A goal matches when D or Q agrees with the entry's to 1e-6 for some
renaming of the variables, and the match is confirmed at 12 fresh random points with 30 digits.
The entry's hypotheses must hold for the goal: its variables are at least as restricted (positive) and it has every
given of the entry; a strict goal never matches a statement with an equality case.

Data: proof_bank_data.py. Command line: python3 proof_bank.py --check   (re-check every entry, print fingerprints)
"""
import math, itertools, random, time
from fractions import Fraction as Fr
import sympy as sp
import mpmath

try:
    import proof_bank_data as _data
except Exception:            # the page may not ship the data file
    _data = None

POINTS = {   # fixed, generic (no two coordinates equal, no equality case)
    1: [(Fr(1, 3),), (Fr(1, 2),), (Fr(2),), (Fr(3),), (Fr(5, 2),), (Fr(7),), (Fr(2, 7),), (Fr(11, 3),)],
    2: [(1, 2), (3, 1), (2, 5), (Fr(1, 2), 3), (4, Fr(3, 2)), (7, 2), (Fr(2, 3), Fr(5, 4)), (5, 9)],
    3: [(1, 2, 3), (2, 1, 5), (3, 7, 2), (1, Fr(3, 2), 4), (5, 3, 1), (2, 9, 4), (7, 2, 6), (Fr(1, 2), 5, 8)],
    4: [(1, 2, 3, 4), (2, 1, 5, 3), (3, 7, 2, 1), (1, Fr(3, 2), 4, 2), (5, 3, 1, 7), (2, 9, 4, 6), (7, 2, 6, 3), (Fr(1, 2), 5, 8, 2)],
}
TOL = 1e-6
_VERIFIED = {}     # entry id -> (ok, report) for this process (the worker keeps it between runs)
_FP = {}           # (entry id, statement id) -> fingerprint


def entries():
    return list(getattr(_data, "ENTRIES", []) or [])


# ---------------------------------------------------------------- parsing
def _syms(vars_):
    out = {}
    for raw in vars_:
        name, _, d = str(raw).partition(":")
        d = d.strip().lower() or "positive"
        kw = {"positive": True} if d in ("positive", "pos") else {"nonnegative": True} if d.startswith("nonneg") else {"real": True}
        out[name.strip()] = sp.Symbol(name.strip(), **kw)
    return out


def _loc(syms):
    loc = {"sqrt": sp.sqrt, "cbrt": lambda x: sp.real_root(x, 3), "root": lambda x, n: sp.real_root(x, n), "Rational": sp.Rational}
    loc.update(syms)
    return loc


def _split(goal):
    """'L op R' -> (big, small, strict) as strings, so that the claim is big >= small (or >)."""
    s = str(goal)
    depth = 0
    for i, ch in enumerate(s):
        if ch in "([{": depth += 1
        elif ch in ")]}": depth -= 1
        elif depth == 0:
            for op in (">=", "<=", ">", "<", "≥", "≤"):
                if s.startswith(op, i):
                    a, b = s[:i], s[i + len(op):]
                    if op in (">=", ">", "≥"): return a, b, op == ">"
                    return b, a, op == "<"
    return None


# ---------------------------------------------------------------- fingerprints
def _compile(big, small, syms, mp=False):
    mod = "mpmath" if mp else "math"
    return sp.lambdify(syms, big, mod), sp.lambdify(syms, small, mod)


def _vectors(big, small, syms, points, fns=None, mp=False):
    """D and Q at the points; None where undefined. Floats for the fingerprint (fast in Pyodide), mpmath with 30
    digits for the confirmation."""
    fb, fs = fns or _compile(big, small, syms, mp)
    D, Q = [], []
    with mpmath.workdps(30):
        for p in points:
            try:
                if mp:
                    x = [mpmath.mpf(Fr(v).numerator) / Fr(v).denominator for v in p]
                    L, R = fb(*x), fs(*x)
                    if isinstance(L, mpmath.mpc) or isinstance(R, mpmath.mpc):
                        if abs(mpmath.im(L)) > 1e-25 or abs(mpmath.im(R)) > 1e-25: return None, None
                        L, R = mpmath.re(L), mpmath.re(R)
                    L, R = mpmath.mpf(L), mpmath.mpf(R)
                    if not (mpmath.isfinite(L) and mpmath.isfinite(R)): return None, None
                    D.append(L - R); Q.append(mpmath.log(L / R) if L > 0 and R > 0 else None)
                else:
                    x = [float(Fr(v)) for v in p]
                    L, R = fb(*x), fs(*x)
                    if isinstance(L, complex) or isinstance(R, complex): return None, None
                    L, R = float(L), float(R)
                    if not (math.isfinite(L) and math.isfinite(R)): return None, None
                    D.append(L - R); Q.append(math.log(L / R) if L > 0 and R > 0 else None)
            except Exception:
                return None, None
    return _norm(D), (_norm(Q) if all(q is not None for q in Q) else None)


def _norm(v):
    m = max(abs(x) for x in v)
    if m < 1e-13: return None                          # identically 0 there: not an inequality worth matching
    return [float(x / m) for x in v]


def _close(u, v):
    return u is not None and v is not None and len(u) == len(v) and max(abs(x - y) for x, y in zip(u, v)) < TOL


def _statement(entry, st):
    syms = _syms(entry["vars"])
    sp_ = _split(st["goal"])
    loc = _loc(syms)
    return syms, sp.sympify(sp_[0], locals=loc), sp.sympify(sp_[1], locals=loc), sp_[2]


def fingerprint(entry, st):
    key = (entry["id"], st["id"])
    if key not in _FP:
        syms, big, small, strict = _statement(entry, st)
        names = [str(v).partition(":")[0].strip() for v in entry["vars"]]
        sl = [syms[n] for n in names]
        _FP[key] = _vectors(big, small, sl, POINTS.get(len(sl), []))
    return _FP[key]


# ---------------------------------------------------------------- exact checks
def _pos_factor(f, syms):
    """f is positive for positive syms: every coefficient >= 0 (and f is not 0)."""
    try:
        P = sp.Poly(f, *syms)
        return P.is_zero is False and all(c >= 0 for c in P.coeffs())
    except Exception:
        return False


def radical_zero(expr, syms):
    """Exact zero test for an expression built from rational functions and rational powers of POSITIVE
    polynomials in positive syms. Each radicand is factored; every irreducible factor f (and every prime) gets one
    symbol r_f = f^(1/D_f); the numerator is reduced with r_f^D_f = f. Sound (only true relations are used) and
    complete for distinct irreducible factors (Kummer). Returns True, False, or None (outside this class)."""
    expr = sp.sympify(expr)
    pows = [p for p in expr.atoms(sp.Pow) if p.exp.is_Rational and not p.exp.is_Integer]
    if any(pp.exp.is_Rational and not pp.exp.is_Integer for q in pows for pp in q.base.atoms(sp.Pow)):
        return None                                                     # nested radicals
    parts = {}
    for p in pows:
        c, fl = sp.factor_list(sp.together(p.base))
        num, den = sp.fraction(sp.nsimplify(c))
        if not (num.is_Integer and den.is_Integer) or num <= 0: return None
        fs = [(sp.Integer(q), m) for q, m in sp.factorint(int(num)).items()] + [(sp.Integer(q), -m) for q, m in sp.factorint(int(den)).items()]
        for f, m in fl:
            if not _pos_factor(f, syms):
                if f.free_symbols and sp.Poly(f, *syms).is_zero is False and all(cc <= 0 for cc in sp.Poly(f, *syms).coeffs()) and m % 2 == 0:
                    f = -f
                else:
                    return None
            fs.append((f, m))
        parts[p] = fs
    den_of = {}
    for p, fs in parts.items():
        for f, m in fs:
            r = sp.Rational(m) * p.exp
            den_of[f] = sp.ilcm(den_of.get(f, 1), r.q)
    rs = {f: sp.Symbol("r%d" % i, positive=True) for i, f in enumerate(den_of)}
    rep = {}
    for p, fs in parts.items():
        val = sp.Integer(1)
        for f, m in fs:
            r = sp.Rational(m) * p.exp
            k = sp.floor(r)
            val *= f ** k * rs[f] ** int((r - k) * den_of[f])
        rep[p] = val
    e = expr.xreplace(rep)
    num = sp.expand(sp.fraction(sp.together(e))[0])
    gens = list(rs.values())
    for _ in range(12):
        if num == 0: return True
        try:
            P = sp.Poly(num, *gens) if gens else None
        except Exception:
            return None
        if P is None: return sp.expand(num) == 0
        changed = False; out = 0
        for mono, cf in P.terms():
            term = cf
            for (f, r), e_ in zip(rs.items(), mono):
                D = den_of[f]
                if e_ >= D: changed = True; term *= f ** (e_ // D) * r ** (e_ % D)
                else: term *= r ** e_
            out += term
        num = sp.expand(out)
        if not changed: break
    return num == 0


def _cert_identity(c, syms):
    loc = _loc(syms)
    d = sp.sympify(c["lhs"], locals=loc) - sp.sympify(c["rhs"], locals=loc)
    if d.atoms(sp.Pow) and any(p.exp.is_Rational and not p.exp.is_Integer for p in d.atoms(sp.Pow)):
        return radical_zero(d, list(syms.values())) is True
    return sp.simplify(sp.together(sp.expand(d))) == 0


def _fr(x): return Fr(str(x))


def _cert_poly(c, syms):
    loc = _loc(syms)
    P = sp.sympify(c["poly"], locals=loc)
    sub = {syms[k]: sp.sympify(v, locals=loc) for k, v in (c.get("sub") or {}).items()}
    gaps = [syms[g] for g in c["gaps"]]
    E = sp.Poly(sp.expand(P.xreplace(sub)), *gaps)
    rest = {m: _fr(cf) for m, cf in E.terms()}
    for w, l1, m1, l2, m2, n in c.get("amgm") or []:
        w, l1, l2 = _fr(w), _fr(l1), _fr(l2)
        if w < 0 or l1 < 0 or l2 < 0 or l1 + l2 != 1: return False
        e1, e2, en = [sp.Poly(sp.sympify(m, locals=loc), *gaps).monoms()[0] for m in (m1, m2, n)]
        if any(l1 * x + l2 * y != z for x, y, z in zip(e1, e2, en)): return False
        for mono, cf in ((e1, -w * l1), (e2, -w * l2), (en, w)):
            rest[mono] = rest.get(mono, Fr(0)) + cf
    if any(v < 0 for v in rest.values()): return False
    if c.get("search"):
        import ineq_lib
        names = [s for s in ("a", "b", "c") if s in syms]
        if len(names) != 3: return False
        a, b, c_ = (syms[n] for n in names)
        ab = sp.symbols("a b c", nonnegative=True)
        Pn = sp.expand(P.xreplace(dict(zip((a, b, c_), ab))))
        if not ineq_lib.cert_amgm(Pn, list(ab), perms=[tuple(ab)]): return False
    return True


def verify(entry, deadline=None):
    """Re-check every certificate of the entry. (ok, report)."""
    if entry["id"] in _VERIFIED: return _VERIFIED[entry["id"]]
    t0 = time.perf_counter()
    base = list(entry["vars"]) + ["s:nonnegative", "t:nonnegative"]
    lines, ok = [], True
    for c in entry.get("certs") or []:
        if deadline and time.perf_counter() > deadline: return False, "not finished in time"
        syms = _syms(base + list(c.get("vars") or []))
        try:
            good = _cert_identity(c, syms) if c["kind"] == "identity" else _cert_poly(c, syms) if c["kind"] == "poly_nonneg" else False
        except Exception as e:
            good = False
        lines.append(("ok  " if good else "FAIL ") + c.get("claim", c["kind"]))
        ok = ok and good
        if not good: break
    rep = "%d certificates re-checked in %.2f s" % (len(lines), time.perf_counter() - t0) if ok else "certificate failed: " + lines[-1][5:]
    _VERIFIED[entry["id"]] = (ok, rep)
    return ok, rep


# ---------------------------------------------------------------- lookup
def _domain_ok(goal_syms, given_pos, entry):
    """Every entry variable's domain must contain the goal variable's."""
    for raw, s in zip(entry["vars"], goal_syms):
        d = (str(raw).partition(":")[2].strip().lower() or "positive")
        pos = bool(s.is_positive) or str(s) in given_pos
        nonneg = pos or bool(s.is_nonnegative)
        if d in ("positive", "pos") and not pos: return False
        if d.startswith("nonneg") and not nonneg: return False
    return True


def _confirm(entry, st, big, small, goal_syms, perm):
    """The same fingerprint relation (D or Q proportional) at 12 fresh random points, 30 digits."""
    esyms, ebig, esmall, _ = _statement(entry, st)
    names = [str(v).partition(":")[0].strip() for v in entry["vars"]]
    el = [esyms[n] for n in names]
    rnd = random.Random(20261219)
    pts = []
    for _ in range(12):
        pts.append(tuple(Fr(rnd.randint(1, 4000), rnd.randint(1, 1000)) for _ in el))
    gpts = [tuple(p[perm[i]] for i in range(len(goal_syms))) for p in pts]
    eD, eQ = _vectors(ebig, esmall, el, pts, mp=True)
    gD, gQ = _vectors(big, small, list(goal_syms), gpts, mp=True)
    return _close(eD, gD) or _close(eQ, gQ)


def lookup(task, goal_syms, loc, deadline=None):
    """Find a bank statement equal to the task's goal. Returns a dict for the solver result, or None."""
    if not entries(): return None
    sp_ = _split(task.get("goal") or "")
    if not sp_: return None
    try:
        big, small = sp.sympify(sp_[0], locals=loc), sp.sympify(sp_[1], locals=loc)
    except Exception:
        return None
    strict = sp_[2]
    n = len(goal_syms)
    if n not in POINTS or (big - small).free_symbols - set(goal_syms): return None
    given = task.get("given") or []
    given_pos = set()
    for g in given:
        m = str(g).replace(" ", "")
        for op in (">0", ">=0"):
            if m.endswith(op) and m[:-len(op)].isidentifier(): given_pos.add(m[:-len(op)])
    fns = None
    for e in entries():
        if len(e["vars"]) != n or e.get("given"): continue
        cand = []
        for st in e["statements"]:
            if strict and e.get("equality"): continue
            fp = fingerprint(e, st)
            if fp == (None, None): continue
            cand.append((st, fp))
        if not cand: continue
        if fns is None: fns = _compile(big, small, list(goal_syms))
        for perm in itertools.permutations(range(n)):
            gs = [goal_syms[perm.index(i)] for i in range(n)]          # entry variable i <- goal variable gs[i]
            if not _domain_ok(gs, given_pos, e): continue
            pts = [tuple(p[perm[i]] for i in range(n)) for p in POINTS[n]]
            gD, gQ = _vectors(big, small, list(goal_syms), pts, fns)
            if gD is None and gQ is None: continue                    # undefined at these points
            for st, (eD, eQ) in cand:
                if not (_close(gD, eD) or _close(gQ, eQ)): continue
                if not _confirm(e, st, big, small, goal_syms, perm): continue
                ok, rep = verify(e, deadline)
                if not ok: return {"failed": True, "entry": e["id"], "report": rep}
                k = int(st.get("from", 0))
                rename = {str(goal_syms[perm.index(i)]) for i in range(n)}
                return {"entry": e["id"], "statement": st["id"], "title": e["title"], "report": rep,
                        "equality": e.get("equality", ""),
                        "renamed": ", ".join("%s → %s" % (str(v).partition(":")[0].strip(), str(gs[i])) for i, v in enumerate(e["vars"]) if str(v).partition(":")[0].strip() != str(gs[i])),
                        "vi": _solution(e, k, "vi"), "en": _solution(e, k, "en")}
    return None


def _solution(e, k, lang):
    intro = (e.get("intro") or {}).get(lang, "")
    steps = [s.get(lang, "") for s in e.get("steps", [])][k:]
    return "\n\n".join([intro] + steps).strip()


if __name__ == "__main__":
    import sys
    if "--check" in sys.argv:
        bad = 0
        for e in entries():
            _VERIFIED.pop(e["id"], None)
            ok, rep = verify(e)
            print("%-24s %s  %s" % (e["id"], "OK  " if ok else "FAIL", rep)); bad += not ok
            for st in e["statements"]:
                D, Q = fingerprint(e, st)
                print("   %-8s D %s" % (st["id"], "none" if D is None else " ".join("%.4f" % x for x in D)))
        sys.exit(1 if bad else 0)
