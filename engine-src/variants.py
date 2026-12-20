"""Engine-made problem variants (Job 13): generate verified new problems with 0 Claude calls.

Given a cached template (written once by Claude with {a}, {b}, ... placeholders) and an engine task,
samples new parameter values, solves each candidate with solver.py (<= 1.0 s budget per variant),
and accepts ONLY variants that:
  1. Have a "nice" answer (integer, simple fraction, simple quadratic radical, or proven),
  2. Preserve the seed problem's solution structure (same root count & uniqueness, discriminant sign,
     active domain / extraneous-root behavior, equality case type),
  3. Are not duplicates (distinct canonical question, task signature, and parameter tuple),
  4. Re-verify cleanly when substituted into the solution template (else marked answer_only=True).

Also provides an optional geometry numeric variant helper (`generate_geo_variants`) using ag_runner.
Pyodide-safe: pure Python + SymPy + solver.py.
"""

import hashlib
import itertools
import json
import math
import random
import re
import time
import sympy as sp

import solver

_PLACEHOLDER_RE = re.compile(r"\{([A-Za-z0-9_(][A-Za-z0-9_+\-*/().\s]*)\}")

_SAFE_LOCALS = {
    "abs": abs,
    "min": min,
    "max": max,
    "sqrt": sp.sqrt,
    "Rational": sp.Rational,
    "gcd": sp.gcd,
    "lcm": sp.lcm,
}


def _eval_placeholder(expr_str, values):
    """Safely evaluate a template placeholder like 'a', '2*b + 1', 'b**2 - a', or 'ans'."""
    key = expr_str.strip()
    if key in values:
        return values[key]
    loc = dict(_SAFE_LOCALS)
    for k, v in values.items():
        if isinstance(v, (int, float, sp.Basic)):
            loc[k] = sp.sympify(v)
    try:
        val = sp.sympify(key, locals=loc)
        if val.free_symbols:
            return None
        val = sp.simplify(val)
        if val.is_Integer:
            return int(val)
        return val
    except Exception:
        return None


_LATEX_CMD_ARG_RE = re.compile(r"\\(?:d|t)?(?:frac|sqrt|text|mathrm|mathbf|binom|overline|widehat)\s*(?:\{(?:[^{}]|\{[^{}]*\})*\})?$")


def render_str(template_str, values):
    """Substitute {a}, {2*b+1}, {ans}, ... into template_str while preserving LaTeX braces like \\frac{a}{b}."""
    if not template_str:
        return "", True
    ok = [True]

    def repl(m):
        raw = m.group(1).strip()
        # Pure integer/number inside braces (e.g. \frac{1}{2}, x^{2}) is LaTeX, not a placeholder
        if re.fullmatch(r"\d+(?:\.\d+)?", raw):
            return m.group(0)
        start = m.start()
        prefix = template_str[max(0, start - 30):start]
        if start > 0 and template_str[start - 1] in ("\\", "^", "_"):
            return m.group(0)
        # If directly an argument to a LaTeX command like \frac{a}{b} or \sqrt{x}, only substitute if
        # it is an explicit compound expression in values (not a plain single math variable like {x}, {a}, {b})
        if _LATEX_CMD_ARG_RE.search(prefix):
            if raw not in values and not any(op in raw for op in "+-*/"):
                return m.group(0)
            # Also skip if it's a single variable name that happens to be a math variable in \frac{a}{b}
            if re.fullmatch(r"[a-zA-Z]", raw) and raw not in values:
                return m.group(0)
        # a brace group naming no parameter is LaTeX grouping, e.g. {(x+1)}: keep it as it is; a lone unknown
        # name of 2+ letters ({unknown_var}) is a broken placeholder
        if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]+", raw) and raw not in values:
            ok[0] = False
            return m.group(0)
        if raw not in values and not any(re.search(r"(?<![A-Za-z0-9_])" + re.escape(str(k)) + r"(?![A-Za-z0-9_])", raw) for k in values):
            return m.group(0)
        val = _eval_placeholder(raw, values)
        if val is None:
            ok[0] = False
            return m.group(0)
        if isinstance(val, sp.Basic):
            return sp.sstr(val)
        return str(val)

    out = _PLACEHOLDER_RE.sub(repl, str(template_str))
    return out, ok[0]


def render_task(task_tpl, values):
    """Substitute parameter values into a solver task dict."""
    t = {}
    for k, v in task_tpl.items():
        if isinstance(v, str):
            r, ok = render_str(v, values)
            if not ok:
                return None
            t[k] = r
        elif isinstance(v, list):
            lst = []
            for item in v:
                if isinstance(item, str):
                    r, ok = render_str(item, values)
                    if not ok:
                        return None
                    lst.append(r)
                else:
                    lst.append(item)
            t[k] = lst
        else:
            t[k] = v
    return t


# ================================================================ NICE ANSWER & STRUCTURE CLASSIFIER
def _latex_to_sympy_str(s):
    """Convert simple SymPy LaTeX like \\frac{3}{2}, \\sqrt{5}, -\\frac{\\sqrt{2}}{2} to parseable SymPy string."""
    t = str(s or "").strip().replace("$", "").replace("\\left", "").replace("\\right", "")
    # Repeatedly replace \frac{a}{b} (non-nested)
    for _ in range(3):
        nt = re.sub(r"\\(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}", r"((\1)/(\2))", t)
        if nt == t:
            break
        t = nt
    t = re.sub(r"\\sqrt\{([^{}]+)\}", r"sqrt(\1)", t)
    t = t.replace("\\cdot", "*").replace("\\times", "*").replace("^", "**").replace("{", "(").replace("}", ")")
    return t


def _sol_val(v):
    """Unwrap solver.py's {'latex': ..., 'approx': ...} solution dict into (sympy_str, display_str)."""
    if isinstance(v, dict):
        lx = v.get("latex")
        if lx is not None:
            return _latex_to_sympy_str(lx), str(lx)
        if v.get("approx") is not None:
            return str(v["approx"]), str(v["approx"])
    return _latex_to_sympy_str(v), str(v)


def _is_nice_sympy(expr):
    """True iff expr is an integer (|v|<=250), simple fraction (den<=12, |num|<=120),
    or simple quadratic radical (a + b*sqrt(d) with small integers)."""
    try:
        s_expr, _ = _sol_val(expr) if isinstance(expr, (dict, str)) else (expr, str(expr))
        e = sp.simplify(sp.sympify(s_expr))
    except Exception:
        return False
    if e.has(sp.I, sp.oo, -sp.oo, sp.zoo, sp.nan, sp.CRootOf):
        return False
    if e.is_Integer:
        return abs(int(e)) <= 250
    if e.is_Rational:
        return abs(int(e.p)) <= 120 and int(e.q) <= 12
    # Check quadratic radical / simple algebraic number
    pows = [p for p in e.atoms(sp.Pow) if p.exp.is_Rational and not p.exp.is_Integer]
    if pows:
        if len(pows) > 2:
            return False
        for p in pows:
            if p.exp.q != 2 or not p.base.is_Rational or p.base <= 0 or p.base > 80:
                return False
        try:
            fv = float(sp.N(e))
            if not math.isfinite(fv) or abs(fv) > 250:
                return False
        except Exception:
            return False
        return len(sp.sstr(e)) <= 28
    # Finite numeric expression (e.g. simple rational in pi)
    if not e.free_symbols:
        try:
            fv = float(sp.N(e))
            return math.isfinite(fv) and abs(fv) <= 250 and len(sp.sstr(e)) <= 24
        except Exception:
            return False
    return len(sp.sstr(e)) <= 32


def is_nice_answer(task, res):
    """Verify the solver result is exact/proven and all numeric answers are clean for homework."""
    if not isinstance(res, dict):
        return False
    st = res.get("status")
    kind = str(task.get("kind") or "").lower()
    if kind in ("prove", "inequality", "identity"):
        return st == "proven"
    if kind in ("equation", "system", "integer", "diophantine"):
        if st not in ("solved_exact", "solved_search", "proven_none"):
            return False
        sols = res.get("solutions")
        if sols is None:
            return False
        if len(sols) == 0:
            return st == "proven_none"
        if len(sols) > 8:
            return False
        for sol in sols:
            vals = sol.values() if isinstance(sol, dict) else [sol]
            for v in vals:
                if not _is_nice_sympy(v):
                    return False
        return True
    if kind in ("evaluate", "value", "compute"):
        if st != "value_exact":
            return False
        val = res.get("exact") or res.get("value") or res.get("answer_latex")
        if val is None:
            return False
        # Parse exact or float fallback
        if res.get("exact") is not None:
            return _is_nice_sympy(res["exact"])
        vf = res.get("value_float")
        if vf is not None and math.isfinite(vf):
            r = sp.nsimplify(vf, tolerance=1e-9, rational=True)
            return _is_nice_sympy(r) and abs(float(r) - float(vf)) < 1e-8
        return len(str(val)) <= 28
    if kind in ("extremum", "min", "max", "optimize"):
        if st not in ("value_proven", "value_recognised"):
            return False
        vf = res.get("value_float")
        if vf is None or not math.isfinite(vf):
            return False
        r = sp.nsimplify(vf, tolerance=1e-7, rational=True)
        if not _is_nice_sympy(r) or abs(float(r) - float(vf)) > 1e-6:
            return False
        # Also require nice attainment point(s)
        at = res.get("at") or {}
        if at:
            for v in at.values():
                s = str(v).replace("\\frac", "").strip()
                if len(s) > 24:
                    return False
        return True
    if kind in ("inequality_solve", "solve_inequality", "parameter", "param"):
        if st != "solved_exact":
            return False
        set_s = res.get("set") or res.get("answer_latex") or ""
        if not set_s or len(str(set_s)) > 80:
            return False
        # Reject messy decimal approximations or CRootOf in parameter/inequality sets
        if "CRootOf" in str(set_s) or re.search(r"\d+\.\d{4,}", str(set_s)):
            return False
        return True
    return False


def _disc_and_domain(task, res):
    """Extract polynomial discriminant sign and active radical/domain structure for 1-var equations."""
    kind = str(task.get("kind") or "").lower()
    if kind != "equation":
        return None, 0, 0
    goal = str(task.get("goal") or "")
    vars_ = [str(v).partition(":")[0].strip() for v in (task.get("vars") or [])]
    if len(vars_) != 1 or "=" not in goal:
        return None, 0, 0
    x = sp.Symbol(vars_[0], real=True)
    loc = {vars_[0]: x, "sqrt": sp.sqrt, "Abs": sp.Abs, "log": sp.log, "Rational": sp.Rational}
    L_s, _, R_s = goal.partition("=")
    try:
        L = sp.sympify(L_s.replace("^", "**"), locals=loc)
        R = sp.sympify(R_s.replace("^", "**"), locals=loc)
    except Exception:
        return None, 0, 0
    diff = L - R
    radicals = [p for p in diff.atoms(sp.Pow) if p.exp.is_Rational and p.exp.q == 2]
    denoms = 1 if sp.fraction(sp.together(diff))[1] != 1 else 0
    has_log = 1 if diff.has(sp.log) else 0
    dom_count = len(radicals) + denoms + has_log

    disc_sign = None
    extra_roots = 0
    if not radicals and not denoms and not has_log and diff.is_polynomial(x):
        P = sp.Poly(sp.expand(diff), x)
        if P.degree() == 2:
            a, b, c = P.all_coeffs()
            d = b * b - 4 * a * c
            disc_sign = 1 if d > 0 else (-1 if d < 0 else 0)
    elif len(radicals) == 1 and L == radicals[0] and R.is_polynomial(x):
        # Single isolated radical sqrt(A) = B -> squared polynomial B^2 - A = 0
        sq = sp.expand(R ** 2 - radicals[0].base)
        if sq.is_polynomial(x):
            P = sp.Poly(sq, x)
            if P.degree() == 2:
                a, b, c = P.all_coeffs()
                d = b * b - 4 * a * c
                disc_sign = 1 if d > 0 else (-1 if d < 0 else 0)
            all_real = [r for r in sp.real_roots(P)]
            valid_n = len(res.get("solutions") or [])
            extra_roots = max(0, len(all_real) - valid_n)
    return disc_sign, dom_count, extra_roots


def classify_structure(task, res):
    """Structural fingerprint that variants MUST preserve (same root count, uniqueness,
    discriminant sign, active domain / extraneous-root count, equality-case type)."""
    kind = str(task.get("kind") or "").lower()
    st = res.get("status")
    sols = res.get("solutions")
    n_sols = len(sols) if isinstance(sols, list) else None
    disc_sign, dom_count, extra_roots = _disc_and_domain(task, res)

    eq_type = None
    if kind in ("extremum", "min", "max", "optimize", "prove"):
        at = res.get("at") or res.get("equality_case") or {}
        if at:
            eq_type = "boundary" if res.get("on_box_edge") else "interior"
        else:
            eq_type = "none"

    set_pieces = None
    if kind in ("inequality_solve", "solve_inequality", "parameter", "param") and res.get("set"):
        try:
            S = sp.sympify(res["set"], locals={"oo": sp.oo, "Union": sp.Union, "Interval": sp.Interval, "FiniteSet": sp.FiniteSet})
            set_pieces = len(S.args) if isinstance(S, sp.Union) else (0 if S == sp.EmptySet else 1)
        except Exception:
            set_pieces = None

    return {
        "kind": kind,
        "status_group": "proven" if st == "proven" else ("solved" if st in ("solved_exact", "solved_search", "value_exact", "value_proven", "value_recognised") else st),
        "n_solutions": n_sols,
        "unique": (n_sols == 1) if n_sols is not None else None,
        "discriminant_sign": disc_sign,
        "domain_constraints": dom_count,
        "extraneous_roots": extra_roots,
        "equality_case_type": eq_type,
        "set_pieces": set_pieces,
    }


def _tidy(txt):
    """'m = - ((11)/(2))' -> 'm = -11/2': each value re-printed by SymPy when it parses."""
    out = []
    for piece in str(txt).split(", "):
        name, eq, val = piece.partition(" = ")
        tgt = val if eq else name
        try:
            nice = sp.sstr(sp.sympify(tgt))
        except Exception:
            nice = tgt
        out.append(name + eq + nice if eq else nice)
    return ", ".join(out)


def _answer_text(task, res):
    kind = str(task.get("kind") or "").lower()
    if kind in ("prove", "inequality", "identity"):
        return "proof"
    if kind in ("equation", "system", "integer", "diophantine") and isinstance(res.get("solutions"), list):
        sols = res["solutions"]
        if not sols:
            return "no solution"
        parts = []
        for s in sols:
            if isinstance(s, dict):
                parts.append(", ".join("%s = %s" % (k, _sol_val(v)[0]) for k, v in s.items()))
            else:
                parts.append(_sol_val(s)[0])
        return "; ".join(_tidy(p_) for p_ in parts)
    if res.get("exact") is not None:
        return str(res["exact"])
    if res.get("answer_latex"):
        return _latex_to_sympy_str(res["answer_latex"])
    return str(res.get("value_float", ""))


def _canonical_sig(q, task):
    qn = re.sub(r"\s+", " ", str(q or "")).strip().lower()
    tn = json.dumps({
        "kind": task.get("kind"),
        "goal": re.sub(r"\s+", "", str(task.get("goal") or "")),
        "equations": [re.sub(r"\s+", "", str(e)) for e in (task.get("equations") or [])],
        "given": [re.sub(r"\s+", "", str(g)) for g in (task.get("given") or [])],
    }, sort_keys=True)
    return hashlib.sha256((qn + "|" + tn).encode("utf-8")).hexdigest()[:20]


def _param_candidates(params_spec, rng, limit=400):
    """Yield candidate parameter dicts from params_spec ({name: {range:[lo,hi], type:'int'|'pos_int'|'even'|'sq', values:[...]}})."""
    names = list(params_spec.keys())
    pools = []
    for nm in names:
        sp_ = params_spec[nm] or {}
        if isinstance(sp_.get("values"), list) and sp_["values"]:
            pool = list(sp_["values"])
        else:
            lo, hi = sp_.get("range", [1, 12])
            lo, hi = int(lo), int(hi)
            tp = str(sp_.get("type") or "int").lower()
            if tp == "sq":
                pool = [k * k for k in range(max(1, int(math.sqrt(max(1, lo)))), int(math.sqrt(max(1, hi))) + 1) if lo <= k * k <= hi]
            elif tp == "even":
                pool = [k for k in range(lo, hi + 1) if k % 2 == 0 and (not sp_.get("nonzero") or k != 0)]
            else:
                pool = [k for k in range(lo, hi + 1) if not (sp_.get("nonzero") and k == 0)]
        rng.shuffle(pool)
        pools.append(pool)
    total = 1
    for p in pools:
        total *= max(1, len(p))
    seen = set()
    if total <= limit * 2:
        all_combos = list(itertools.product(*pools))
        rng.shuffle(all_combos)
        for tup in all_combos[:limit]:
            yield dict(zip(names, tup))
    else:
        for _ in range(limit * 3):
            if len(seen) >= limit:
                break
            tup = tuple(rng.choice(p) for p in pools)
            if tup in seen:
                continue
            seen.add(tup)
            yield dict(zip(names, tup))


def _reverify_variant(task, ans_str):
    """Independent solver check of the generated variant + its claimed answer."""
    t = dict(task)
    kind = str(t.get("kind") or "").lower()
    if kind in ("equation", "system", "integer", "evaluate") and ans_str and ans_str != "proof":
        t["claim"] = ans_str.replace("$", "").strip()
    out = solver.run_solve({"tasks": [t], "seconds": 2.0})
    r = (out.get("results") or [None])[0]
    if not r:
        return False
    cc = r.get("claim_check") or {}
    if cc.get("matches") is False or cc.get("count_matches") is False or cc.get("invalid"):
        return False
    if kind in ("prove", "inequality", "identity"):
        return r.get("status") == "proven"
    return r.get("status") in ("solved_exact", "solved_search", "proven_none", "value_exact", "value_proven", "value_recognised")


def generate_variants(job):
    """Main entry point: produce `count` structure-preserving, engine-verified variants with 0 Claude calls."""
    t_start = time.perf_counter()
    tpl = job.get("template") or {}
    count = max(1, min(25, int(job.get("count") or 5)))
    per_var_s = min(1.5, max(0.3, float(job.get("per_variant_s") or 1.0)))
    max_s = min(60.0, max(2.0, float(job.get("max_seconds") or max(10.0, count * 1.8))))
    rng = random.Random(int(job.get("seed") or 20261219))
    exclude = set(job.get("exclude") or [])

    task_tpl = tpl.get("task")
    params_spec = tpl.get("params") or {}
    q_tpl = tpl.get("q_template") or ""
    sol_tpl = tpl.get("solution_template") or ""
    if not task_tpl or not params_spec:
        return {"status": "error", "message": "template needs task and params"}

    # 1. Solve seed task to lock in the baseline solution structure
    seed_vals = tpl.get("seed_values")
    if seed_vals:
        seed_task = render_task(task_tpl, seed_vals)
        seed_q, _ = render_str(q_tpl, seed_vals)
        if seed_task:
            exclude.add(_canonical_sig(seed_q, seed_task))
    else:
        seed_task = tpl.get("seed_task")
    base_struct = None
    if seed_task:
        sr = (solver.run_solve({"tasks": [seed_task], "seconds": 3.0}).get("results") or [None])[0]
        if sr and is_nice_answer(seed_task, sr):
            base_struct = classify_structure(seed_task, sr)

    variants = []
    tried = 0
    seen_sigs = set(exclude)
    seen_params = set()
    if seed_vals:
        seen_params.add(tuple(sorted(seed_vals.items())))

    for vals in _param_candidates(params_spec, rng, limit=max(300, count * 60)):
        if len(variants) >= count or (time.perf_counter() - t_start) >= max_s:
            break
        pkey = tuple(sorted(vals.items()))
        if pkey in seen_params:
            continue
        seen_params.add(pkey)

        cand_task = render_task(task_tpl, vals)
        if not cand_task:
            continue
        cand_q, q_ok = render_str(q_tpl, vals)
        if not q_ok or not cand_q.strip():
            continue
        sig = _canonical_sig(cand_q, cand_task)
        if sig in seen_sigs:
            continue

        tried += 1
        tv0 = time.perf_counter()
        out = solver.run_solve({"tasks": [cand_task], "seconds": per_var_s})
        dt = time.perf_counter() - tv0
        if dt > per_var_s + 0.25:
            continue
        r = (out.get("results") or [None])[0]
        if not r or not is_nice_answer(cand_task, r):
            continue

        st_cls = classify_structure(cand_task, r)
        if base_struct is None:
            base_struct = st_cls
        elif st_cls != base_struct:
            continue

        ans = _answer_text(cand_task, r)
        if not _reverify_variant(cand_task, ans):
            continue

        sol_vals = dict(vals)
        sol_vals["ans"] = ans
        if r.get("answer_latex"):
            sol_vals["ans_latex"] = r["answer_latex"]
        rendered_sol, sol_ok = render_str(sol_tpl, sol_vals) if sol_tpl else ("", False)
        answer_only = not (sol_ok and rendered_sol.strip())

        seen_sigs.add(sig)
        variants.append({
            "q": cand_q,
            "answer": ans,
            "answer_latex": r.get("answer_latex") or ans,
            "solution": "" if answer_only else rendered_sol,
            "answer_only": answer_only,
            "engine": cand_task,
            "params": vals,
            "structure": st_cls,
            "sig": sig,
            "keyCheck": "checked",
            "seconds": round(dt, 3),
        })

    return {
        "status": "done",
        "variants": variants,
        "base_structure": base_struct,
        "tried": tried,
        "seconds": round(time.perf_counter() - t_start, 3),
    }


def generate_geo_variants(job):
    """Optional geometry numeric variant generator: perturb free points in a construction,
    confirm goal holds with ag_runner.numeric_holds, and recompute the asked numeric length/angle."""
    import ag_runner
    t0 = time.perf_counter()
    construction = str(job.get("construction") or "")
    raw_pts = job.get("points") or []
    points = raw_pts.split() if isinstance(raw_pts, str) else list(raw_pts)
    goal = str(job.get("goal") or "").strip()
    goal_pred = ag_runner._parse_checked(goal, points) if goal else None
    ask = job.get("ask") or {}   # {"kind": "dist"|"angle", "pts": ["a","b"] or ["a","b","c"]}
    count = max(1, min(10, int(job.get("count") or 3)))
    rng = random.Random(int(job.get("seed") or 7))
    pt_re = re.compile(r"^([a-zA-Z]\w*)\s*=\s*Pt\(\s*([^,]+),\s*([^)]+)\)", re.M)
    base_matches = list(pt_re.finditer(construction))
    if not base_matches:
        return {"status": "error", "message": "no free Pt(x, y) definitions to vary"}

    def _xy(pt):
        if hasattr(pt, "x") and hasattr(pt, "y"):
            return float(pt.x), float(pt.y)
        return float(pt[0]), float(pt[1])

    out = []
    seen = set()
    for _ in range(count * 12):
        if len(out) >= count:
            break
        def jitter(m):
            x = round(float(m.group(2)) + rng.uniform(-0.6, 0.6), 2)
            y = round(float(m.group(3)) + rng.uniform(-0.6, 0.6), 2)
            return "%s = Pt(%.2f, %.2f)" % (m.group(1), x, y)
        new_c = pt_re.sub(jitter, construction)
        try:
            coords = ag_runner.build_points(new_c, points)
            if goal_pred is not None and not ag_runner.numeric_holds(goal_pred, coords):
                continue
            val = None
            pts_ask = ask.get("pts") or []
            if ask.get("kind") == "dist" and len(pts_ask) == 2:
                x1, y1 = _xy(coords[pts_ask[0]])
                x2, y2 = _xy(coords[pts_ask[1]])
                val = round(math.hypot(x1 - x2, y1 - y2), 4)
            elif ask.get("kind") == "angle" and len(pts_ask) == 3:
                ax, ay = _xy(coords[pts_ask[0]])
                bx, by = _xy(coords[pts_ask[1]])
                cx, cy = _xy(coords[pts_ask[2]])
                ux, uy = ax - bx, ay - by
                vx, vy = cx - bx, cy - by
                cosv = max(-1.0, min(1.0, (ux * vx + uy * vy) / (math.hypot(ux, uy) * math.hypot(vx, vy) or 1.0)))
                val = round(math.degrees(math.acos(cosv)), 2)
            key = (val, new_c)
            if key in seen:
                continue
            seen.add(key)
            out.append({"construction": new_c, "value": val, "goal_holds": True})
        except Exception:
            continue
    return {"status": "done", "variants": out, "seconds": round(time.perf_counter() - t0, 3)}


def run(job):
    if job.get("geo"):
        return generate_geo_variants(job)
    return generate_variants(job)
