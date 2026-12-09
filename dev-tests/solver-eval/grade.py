"""Grade the algebra solver's results on problems.json.

Each result gets one verdict:
  right    the answer matches and the engine marked it settled (exact / proven / computed)
  unsure   the answer matches but the engine only gave numeric evidence (or it is a pattern)
  open     no answer (timeout, error, not settled, nothing found)
  wrong    the answer does not match, but the engine flagged it as numeric evidence
  WRONG    the answer does not match and the engine marked it settled: the worst case,
           because Claude is told an EXACT result is certain

Usage: python3 grade.py results.json [more.json ...]   (prints a table; --check verifies problems.json itself)
"""
import json, sys, math, os
import sympy as sp

HERE = os.path.dirname(os.path.abspath(__file__))
SETTLED = {"pattern_verified", "pattern_found", "solved_exact", "solved_recognised", "proven", "proven_none", "value_exact",
           "value_proven", "value_recognised", "computed", "candidates", "solved_search", "false"}
NUMERIC = {"holds_numerically", "solved_numeric", "value_numeric", "partial", "no_solution_in_range", "no_real_solution_found"}
LOC = {"cbrt": lambda v: sp.real_root(v, 3), "sqrt": sp.sqrt, "pi": sp.pi, "cos": sp.cos}


def num(s):
    return complex(sp.N(sp.sympify(s, locals=LOC), 30)).real


def _sol_values(r, names):
    out = []
    for d in r.get("solutions") or []:
        if isinstance(d, dict) and all(n in d for n in names):
            row = []
            for n in names:
                v = d[n]
                row.append(float(v["approx"]) if isinstance(v, dict) else float(v))
            out.append(row)
    return out


def _same_sets(got, want, tol=1e-6):
    if len(got) != len(want): return False
    used = [False] * len(got)
    for w in want:
        hit = False
        for i, g in enumerate(got):
            if not used[i] and all(abs(a - b) <= tol * (1 + abs(b)) for a, b in zip(g, w)):
                used[i] = hit = True; break
        if not hit: return False
    return True


def _set_of(s):
    return sp.sympify(s, locals={"Interval": sp.Interval, "Union": sp.Union, "FiniteSet": sp.FiniteSet, "oo": sp.oo})


def _set_matches(got, want, numeric, window=None):
    """Compare two real sets at many test points: around every boundary of either set and on a grid."""
    pts = set()
    for S in (got, want):
        for b in S.boundary if not isinstance(S, sp.FiniteSet) else S:
            if b.is_finite:
                bf = float(b)
                pts.update([bf - 1e-3, bf + 1e-3])
                if not numeric: pts.add(b)
    pts.update([i * 0.37 - 25 for i in range(136)])
    for p in pts:
        pv = float(p)
        if window and not (window[0] < pv < window[1]): continue
        if numeric and any(abs(pv - float(b)) < 1e-4 for S in (got, want) for b in (S.boundary if not isinstance(S, sp.FiniteSet) else S) if b.is_finite):
            continue
        x = p if isinstance(p, sp.Basic) else sp.Float(p)
        if bool(got.contains(x)) != bool(want.contains(x)):
            return False, pv
    return True, None


def verdict(p, r):
    st = (r or {}).get("status", "missing")
    exp, t = p["expect"], p["task"]
    kind = t["kind"]
    if st in ("timeout", "error", "bad_input", "unknown", "unsupported", "missing", "engine_unavailable", "none_in_families") or st not in SETTLED | NUMERIC:
        return "open", st
    settled = st in SETTLED and st not in ("pattern_found", "pattern_verified")
    def res(ok, why=""):
        if ok: return ("right" if settled else "unsure"), st
        return ("WRONG" if settled else "wrong"), st + (" — " + why if why else "")
    if "sols" in exp:
        names = [v.split(":")[0] for v in t.get("vars", [])]
        want = [[num(v) for v in row] for row in exp["sols"]]
        if kind == "integer" or st == "solved_search":
            got = [[float(d[n]) for n in names] for d in r.get("solutions") or []]
        else:
            got = _sol_values(r, names)
        ok = _same_sets(got, want, 1e-6 if exp.get("approx") else 1e-9)
        if ok and st == "partial": return "unsure", st
        return res(ok, "got %s" % [[round(x, 6) for x in g] for g in got][:6])
    if exp.get("none"):
        return res(not (r.get("solutions") or []), "found %d" % len(r.get("solutions") or []))
    if "set" in exp:
        want = _set_of(exp["set"])
        try:
            got = sp.sympify(r.get("set") or "EmptySet", locals={"m": sp.Symbol("m"), "x": sp.Symbol("x")})
        except Exception:
            return res(False, "unreadable set")
        if isinstance(got, (set, frozenset)): got = sp.FiniteSet(*got)
        if st == "solved_numeric" and r.get("intervals") is not None:
            got = sp.Union(*[sp.Interval(a, b) for a, b in r["intervals"]]) if r["intervals"] else sp.EmptySet
            return res(_set_matches(got, want, True, (-59, 59))[0], "intervals " + str(r["intervals"])[:80])
        # parameter scans run on a window; the engine reports when the set continues past it
        window = None
        if kind == "parameter" and "continues" in str(r.get("evidence", "")):
            lat = r.get("answer_latex", "")
            if "\\infty" in lat:
                ext = sp.EmptySet
                if "-\\infty" in lat: ext = ext.union(sp.Interval(-sp.oo, -30))
                if lat.rstrip("\\right)").rstrip().endswith("\\infty") or "\\infty\\right)" in lat: ext = ext.union(sp.Interval(30, sp.oo))
                got = got.union(ext)
        ok, at = _set_matches(got, want, st in NUMERIC, window)
        return res(ok, "differs at %s (got %s)" % (at, r.get("set")))
    if "truth" in exp:
        if exp["truth"]:
            if st == "proven": return "right", st
            if st == "holds_numerically": return "unsure", st
            return res(False, "said false")
        return ("right", st) if st == "false" else ("WRONG" if st == "proven" else "open", st)
    if "value" in exp:
        want = num(exp["value"])
        if kind == "code":
            try: got = float(sp.sympify(r.get("answer")))
            except Exception: return res(False, "answer %r" % r.get("answer"))
        elif kind == "sequence":
            try: got = float(sp.sympify(r.get("value") or sp.parse_expr(str(r.get("answer_latex", "")).replace("\\frac{", "(").replace("}{", ")/(").replace("}", ")"))))
            except Exception: return res(False, "answer %r" % r.get("answer_latex"))
        else:
            got = r.get("value_float")
            if got is None: return res(False, "no value")
        ok = abs(float(got) - want) <= 1e-6 * (1 + abs(want))
        if ok and kind == "extremum" and st == "value_recognised":
            return "right", st
        return res(ok, "got %.10g" % float(got))
    if "recurrence" in exp:
        return res(r.get("recurrence") == exp["recurrence"], "got %s" % r.get("answer_latex"))
    if "latex_has" in exp:
        return res(exp["latex_has"] in str(r.get("answer_latex", "")), "got %s" % r.get("answer_latex"))
    if exp.get("verified"):
        return ("unsure" if st == "pattern_verified" else "wrong"), st
    if "f" in exp:
        x = sp.Symbol("x")
        want = sp.latex(sp.simplify(sp.sympify(exp["f"], locals={"x": x})))
        return res(want in (r.get("candidates") or []), "got %s" % r.get("candidates"))
    return "open", "no rule"


def check_problems():
    """Independent check of the expected answers: plug every expected solution into the original equation at 40 digits."""
    P = json.load(open(os.path.join(HERE, "problems.json")))
    bad = 0
    for p in P:
        t, e = p["task"], p["expect"]
        if "sols" not in e or t["kind"] == "integer": continue
        names = [v.split(":")[0] for v in t["vars"]]
        syms = {n: sp.Symbol(n) for n in names}
        loc = dict(LOC, Abs=sp.Abs, log=sp.log, **syms)
        for eq in t.get("equations") or [t["goal"]]:
            a, b = eq.split("=")
            f = sp.sympify(a, locals=loc) - sp.sympify(b, locals=loc)
            for row in e["sols"]:
                v = f.subs({syms[n]: sp.sympify(s, locals=LOC) for n, s in zip(names, row)})
                val = abs(complex(sp.N(v, 40)))
                if val > (1e-9 if e.get("approx") else 1e-25):
                    bad += 1; print("FAILS", p["id"], eq, row, val)
    print("expected answers checked;", bad, "failures")


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        check_problems(); sys.exit()
    P = {p["id"]: p for p in json.load(open(os.path.join(HERE, "problems.json")))}
    for path in sys.argv[1:]:
        R = json.load(open(path))
        rows, tally, tot = [], {}, 0.0
        for pid, p in P.items():
            r = R["results"].get(pid)
            v, why = verdict(p, r)
            sec = (r or {}).get("wall", (r or {}).get("seconds", 0)) or 0
            tot += sec
            tally[v] = tally.get(v, 0) + 1
            rows.append((pid, p["level"], v, sec, why))
        print("\n== %s (%s)" % (path, R.get("label", "")))
        for pid, lv, v, sec, why in rows:
            print("%-5s %-9s %-6s %6.2fs  %s" % (pid, lv, v, sec, why[:110]))
        print("TOTAL: " + ", ".join("%s %d" % (k, tally.get(k, 0)) for k in ("right", "unsure", "open", "wrong", "WRONG")) + "  |  time %.1f s, median %.2f s" % (tot, sorted(x[3] for x in rows)[len(rows) // 2]))
