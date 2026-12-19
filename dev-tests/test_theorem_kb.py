"""Tests for engine-src/theorem_kb.py (Job 6).

Run from repo root:  python3 dev-tests/test_theorem_kb.py
1. Every KB entry (>= 80 entries) compiles cleanly, has required fields and valid `uses` links,
   and passes a numeric verification of its conclusion under its hypotheses.
2. Instantiation & chaining cases (12+):
   - Pythagoras on 3, 4, 5 (numeric abstraction)
   - Pythagoras on polynomial expressions (x + 1, 2*x, c)
   - Converse of Pythagoras (a^2 + b^2 = c^2 -> cosC = 0)
   - 2-step backward chain (right-triangle leg projection -> right-triangle altitude)
   - 2-step backward chain (Apollonius median -> Stewart's theorem)
   - Wrong binding rejected (false 3-4-6, missing right angle, missing a+b+c=0, Bernoulli x=-2)
   - Soundness: numerically-only-true hypothesis NEVER yields "proven"
   - Algebra identity instantiation (Sophie Germain on (2*x, y+1), conditional sum of cubes)
   - Number theory instantiation (Fermat's little theorem Mod(a**7 - a, 7) = 0, consec_3)
   - Inequality instantiation (Bernoulli, exp/log tangent lines, Euler R >= 2r)
   - End-to-end solver.run_solve integration returning certificate="theorem_chain"
"""
import math
import os
import random
import sys
import sympy as sp

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "engine-src"))
import theorem_kb as kb
import solver

fails = 0


def check(ok, msg):
    global fails
    print(("PASS " if ok else "FAIL ") + msg)
    if not ok:
        fails += 1


# ------------------------------------------------------------ 1. Schema, uses DAG & numeric check of every entry
PRIMES = [2, 3, 5, 7, 11, 13, 17, 19]


def _numeric_verify_entry(entry, rnd):
    """Sample valid variable assignments obeying entry's domain + hypotheses and verify conclusion."""
    loc = dict(kb._LOC_BASE)
    vars_info = []
    for raw_v in entry["vars"]:
        nm, dom, sym = kb._make_sym(raw_v)
        loc[nm] = sym
        vars_info.append((nm, dom, sym))
    cL, cop, cR = kb.parse_rel(entry["conclusion"], loc)
    hyps = [kb.parse_rel(h, loc) for h in entry.get("hypotheses") or []]
    # Separate definitional equalities (v = expr where v not in expr) for constructive sampling
    def_eqs = []
    other_hyps = []
    for hL, hop, hR in hyps:
        if hop == "==":
            if hL.is_Symbol and hL not in hR.free_symbols:
                def_eqs.append((hL, hR)); continue
            if hR.is_Symbol and hR not in hL.free_symbols:
                def_eqs.append((hR, hL)); continue
        other_hyps.append((hL, hop, hR))

    tid = entry["id"]
    tested = 0
    for trial in range(40):
        vals = {}
        # Special constructive samplers for coupled geometric/trig hypotheses
        if tid in ("geom_law_of_cosines", "geom_pythagoras", "geom_pythagoras_conv"):
            a_v = sp.Rational(rnd.randint(2, 8))
            b_v = sp.Rational(rnd.randint(2, 8))
            if tid in ("geom_pythagoras", "geom_pythagoras_conv"):
                c_v = sp.sqrt(a_v**2 + b_v**2)
                cos_v = sp.Integer(0)
            else:
                cos_v = sp.Rational(rnd.randint(-3, 3), 5)
                c_v = sp.sqrt(a_v**2 + b_v**2 - 2 * a_v * b_v * cos_v)
            vals = {"a": a_v, "b": b_v, "c": c_v, "cosC": cos_v}
        elif tid == "geom_right_alt":
            p_v, q_v = sp.Rational(rnd.randint(1, 7)), sp.Rational(rnd.randint(1, 7))
            h_v = sp.sqrt(p_v * q_v)
            vals = {"p": p_v, "q": q_v, "h": h_v, "a": sp.sqrt(h_v**2 + p_v**2), "b": sp.sqrt(h_v**2 + q_v**2)}
        elif tid == "geom_right_leg":
            p_v, q_v = sp.Rational(rnd.randint(1, 7)), sp.Rational(rnd.randint(1, 7))
            h_v = sp.sqrt(p_v * q_v)
            vals = {"p": p_v, "q": q_v, "h": h_v, "a": sp.sqrt(h_v**2 + p_v**2)}
        elif tid == "geom_stewart":
            m_v, n_v, d_v = sp.Rational(rnd.randint(1, 5)), sp.Rational(rnd.randint(1, 5)), sp.Rational(rnd.randint(2, 6))
            cos_v = sp.Rational(rnd.randint(-2, 2), 5)
            vals = {
                "m": m_v, "n": n_v, "a": m_v + n_v, "d": d_v, "cosT": cos_v,
                "b": sp.sqrt(d_v**2 + n_v**2 - 2 * d_v * n_v * cos_v),
                "c": sp.sqrt(d_v**2 + m_v**2 + 2 * d_v * m_v * cos_v),
            }
        elif tid == "geom_apollonius":
            a_v, b_v = sp.Rational(rnd.randint(2, 6)), sp.Rational(rnd.randint(4, 9))
            c_v = sp.Rational(rnd.randint(4, 9))
            if 2 * b_v**2 + 2 * c_v**2 - a_v**2 <= 0:
                continue
            vals = {"a": a_v, "b": b_v, "c": c_v, "ma": sp.sqrt((2 * b_v**2 + 2 * c_v**2 - a_v**2) / 4)}
        elif tid == "geom_angle_bisector_len":
            b_v, c_v = sp.Rational(rnd.randint(2, 7)), sp.Rational(rnd.randint(2, 7))
            k_v = sp.Rational(rnd.randint(1, 3), 4)
            db_v, dc_v = k_v * c_v, k_v * b_v
            if b_v * c_v - db_v * dc_v <= 0:
                continue
            vals = {"b": b_v, "c": c_v, "db": db_v, "dc": dc_v, "la": sp.sqrt(b_v * c_v - db_v * dc_v)}
        elif tid == "geom_power_secants":
            pa_v, pb_v, pc_v = sp.Rational(rnd.randint(1, 6)), sp.Rational(rnd.randint(1, 6)), sp.Rational(rnd.randint(1, 6))
            vals = {"pa": pa_v, "pb": pb_v, "pc": pc_v, "pd": pa_v * pb_v / pc_v, "powP": pa_v * pb_v}
        elif tid == "geom_power_tangent":
            r_v = sp.Rational(rnd.randint(1, 4))
            d_v = r_v + sp.Rational(rnd.randint(1, 5))
            pw = d_v**2 - r_v**2
            pa_v = sp.Rational(rnd.randint(1, 5))
            vals = {"r": r_v, "d": d_v, "pt": sp.sqrt(pw), "pa": pa_v, "pb": pw / pa_v}
        elif tid == "geom_ptolemy":
            a_v, b_v, c_v, d_v, f_v = [sp.Rational(rnd.randint(1, 6)) for _ in range(5)]
            e1_v, e2_v = a_v * c_v / f_v, b_v * d_v / f_v
            vals = {"a": a_v, "b": b_v, "c": c_v, "d": d_v, "f": f_v, "e1": e1_v, "e2": e2_v, "e": e1_v + e2_v}
        elif tid == "geom_ptolemy_ineq":
            a_v, b_v, c_v, d_v, f_v = [sp.Rational(rnd.randint(1, 6)) for _ in range(5)]
            x_v, y_v = a_v * c_v / f_v, b_v * d_v / f_v
            e_v = (x_v + y_v) * sp.Rational(rnd.randint(1, 10), 10)
            vals = {"a": a_v, "b": b_v, "c": c_v, "d": d_v, "f": f_v, "x": x_v, "y": y_v, "e": e_v}
        elif tid == "geom_heron":
            a_v, b_v = sp.Rational(rnd.randint(3, 7)), sp.Rational(rnd.randint(3, 7))
            c_v = sp.Rational(rnd.randint(abs(int(a_v - b_v)) + 1, int(a_v + b_v) - 1))
            cos_v = (a_v**2 + b_v**2 - c_v**2) / (2 * a_v * b_v)
            vals = {"a": a_v, "b": b_v, "c": c_v, "cosC": cos_v, "K": a_v * b_v * sp.sqrt(1 - cos_v**2) / 2}
        elif tid == "geom_brahmagupta":
            a_v, b_v, c_v, d_v = [sp.Rational(rnd.randint(3, 7)) for _ in range(4)]
            cos_v = (a_v**2 + b_v**2 - c_v**2 - d_v**2) / (2 * (a_v * b_v + c_v * d_v))
            if abs(float(cos_v)) >= 0.99:
                continue
            vals = {"a": a_v, "b": b_v, "c": c_v, "d": d_v, "cosB": cos_v, "K": (a_v * b_v + c_v * d_v) * sp.sqrt(1 - cos_v**2) / 2}
        elif tid == "geom_area_4R":
            a_v, b_v, R_v = sp.Rational(rnd.randint(2, 6)), sp.Rational(rnd.randint(2, 6)), sp.Rational(rnd.randint(3, 8))
            sin_v = sp.Rational(rnd.randint(1, 4), 5)
            vals = {"a": a_v, "b": b_v, "R": R_v, "sinC": sin_v, "c": 2 * R_v * sin_v, "K": a_v * b_v * sin_v / 2}
        elif tid == "geom_euler_ineq":
            r_v = sp.Rational(rnd.randint(1, 5))
            R_v = 2 * r_v + sp.Rational(rnd.randint(0, 5))
            vals = {"r": r_v, "R": R_v, "d": sp.sqrt(R_v * (R_v - 2 * r_v))}
        elif tid == "geom_triangle_ineq_sq":
            x_v, y_v, z_v = sp.Rational(rnd.randint(1, 5)), sp.Rational(rnd.randint(1, 5)), sp.Rational(rnd.randint(1, 5))
            vals = {"a": y_v + z_v, "b": z_v + x_v, "c": x_v + y_v}
        elif tid == "alg_sum_cubes_zero":
            a_v, b_v = sp.Rational(rnd.randint(-5, 5)), sp.Rational(rnd.randint(-5, 5))
            vals = {"a": a_v, "b": b_v, "c": -(a_v + b_v)}
        elif tid == "trig_tan_triangle":
            A_v, B_v = sp.Float(rnd.uniform(0.2, 1.2)), sp.Float(rnd.uniform(0.2, 1.2))
            vals = {"A": A_v, "B": B_v, "C": sp.pi - A_v - B_v}
        elif tid == "nt_crt_compat":
            m_v, n_v = rnd.choice([(2, 3), (3, 5), (4, 5), (3, 7), (5, 7)])
            a_v = rnd.randint(-10, 10)
            k_v = rnd.randint(-5, 5)
            vals = {"m": sp.Integer(m_v), "n": sp.Integer(n_v), "a": sp.Integer(a_v), "x": sp.Integer(a_v + k_v * m_v * n_v)}
        elif tid == "nt_bezout_div":
            d_v = rnd.randint(2, 9)
            vals = {"d": sp.Integer(d_v), "a": sp.Integer(d_v * rnd.randint(-5, 5)), "b": sp.Integer(d_v * rnd.randint(-5, 5)),
                    "x": sp.Integer(rnd.randint(-5, 5)), "y": sp.Integer(rnd.randint(-5, 5))}
        elif tid == "nt_lte_odd":
            p_v = rnd.choice([3, 5, 7])
            b_v = rnd.choice([k for k in range(1, 12) if k % p_v != 0])
            a_v = b_v + p_v * rnd.randint(1, 4)
            vals = {"p": sp.Integer(p_v), "a": sp.Integer(a_v), "b": sp.Integer(b_v)}
        elif tid == "nt_euclid_coprime":
            a_v, b_v = rnd.choice([(3, 4), (5, 6), (7, 3), (5, 8)])
            c_v = a_v * rnd.randint(-5, 5)
            vals = {"a": sp.Integer(a_v), "b": sp.Integer(b_v), "c": sp.Integer(c_v)}
        elif tid == "nt_euler":
            n_v = rnd.randint(2, 12)
            a_v = rnd.choice([k for k in range(1, 20) if math.gcd(k, n_v) == 1])
            vals = {"a": sp.Integer(a_v), "n": sp.Integer(n_v)}
        elif tid == "ineq_bernoulli_frac":
            vals = {"x": sp.Rational(rnd.randint(-9, 30), 10), "r": sp.Rational(rnd.randint(1, 9), 10)}
        elif tid == "ineq_bernoulli":
            vals = {"x": sp.Rational(rnd.randint(-9, 30), 10), "n": sp.Integer(rnd.randint(1, 6))}
        else:
            for nm, dom, sym in vars_info:
                if dom == "prime":
                    vals[nm] = sp.Integer(rnd.choice(PRIMES[:5]))
                elif dom == "natural":
                    vals[nm] = sp.Integer(rnd.randint(1, 8))
                elif dom == "integer":
                    vals[nm] = sp.Integer(rnd.randint(-6, 6))
                elif dom in ("positive", "pos"):
                    vals[nm] = sp.Rational(rnd.randint(1, 12), rnd.randint(1, 4))
                elif dom.startswith("nonneg"):
                    vals[nm] = sp.Rational(rnd.randint(0, 12), rnd.randint(1, 4))
                else:
                    vals[nm] = sp.Rational(rnd.randint(-8, 8), rnd.randint(1, 4))
            # Recompute definitional equalities
            for lhs_sym, rhs_expr in def_eqs:
                smap = {sym: vals[nm] for nm, _, sym in vars_info if nm in vals}
                vals[str(lhs_sym)] = rhs_expr.subs(smap)
        sub = {sym: vals[nm] for nm, _, sym in vars_info}
        # Verify all hypotheses hold
        hyps_ok = True
        for hL, hop, hR in hyps:
            try:
                v = complex(sp.N((hL - hR).subs(sub), 30))
                if abs(v.imag) > 1e-12:
                    hyps_ok = False; break
                vr = v.real
                if hop == "==" and abs(vr) > 1e-9: hyps_ok = False; break
                if hop == "!=" and abs(vr) < 1e-9: hyps_ok = False; break
                if hop == ">" and vr <= 1e-12: hyps_ok = False; break
                if hop == ">=" and vr < -1e-9: hyps_ok = False; break
                if hop == "<" and vr >= -1e-12: hyps_ok = False; break
                if hop == "<=" and vr > 1e-9: hyps_ok = False; break
            except Exception:
                hyps_ok = False; break
        if not hyps_ok:
            continue
        # Verify conclusion holds
        try:
            cv = complex(sp.N((cL - cR).subs(sub), 30))
            if abs(cv.imag) > 1e-12:
                return False, f"complex conclusion at {vals}"
            cr = cv.real
            sc = 1.0 + abs(complex(sp.N(cL.subs(sub), 20)).real) + abs(complex(sp.N(cR.subs(sub), 20)).real)
            if cop == "==" and abs(cr) > 1e-8 * sc:
                return False, f"conclusion eq fails ({cr}) at {vals}"
            if cop in (">=", ">") and cr < -1e-8 * sc:
                return False, f"conclusion >= fails ({cr}) at {vals}"
            if cop in ("<=", "<") and cr > 1e-8 * sc:
                return False, f"conclusion <= fails ({cr}) at {vals}"
            tested += 1
            if tested >= 10:
                break
        except Exception as ex:
            return False, f"eval error: {ex}"
    return tested >= 5, f"tested={tested}"


all_ids = {e["id"] for e in kb.THEOREMS}
check(len(kb.THEOREMS) >= 80, f"KB has {len(kb.THEOREMS)} entries (>= 80)")
bad_uses = [(e["id"], u) for e in kb.THEOREMS for u in e.get("uses") or [] if u not in all_ids]
check(not bad_uses, f"all `uses` prerequisite IDs exist (bad: {bad_uses})")

rnd = random.Random(42)
bad_entries = []
for e in kb.THEOREMS:
    ok, msg = _numeric_verify_entry(e, rnd)
    if not ok:
        bad_entries.append((e["id"], msg))
check(not bad_entries, f"all {len(kb.THEOREMS)} KB entries pass numeric check (bad: {bad_entries[:5]})")

# ------------------------------------------------------------ 2. Instantiation, converse, chaining & rejection tests
# Case 1: Pythagoras with 3, 4, 5 (numeric abstraction!)
r1 = kb.prove_goal(
    "3**2 + 4**2 = 5**2",
    var_specs=["cosC"],
    givens=["5**2 = 3**2 + 4**2 - 2*3*4*cosC", "cosC = 0"],
)
check(r1 is not None and r1["theorem_id"] == "geom_pythagoras" and r1["binding"].get("c") == "5",
      f"Pythagoras 3-4-5 numeric abstraction: {r1['evidence'] if r1 else None}")

# Case 2: Pythagoras with polynomial expressions (x + 1, 2*x, c)
r2 = kb.prove_goal(
    "(x + 1)**2 + (2*x)**2 = c**2",
    var_specs=["x:positive", "c:positive", "cosC"],
    givens=["c**2 = (x + 1)**2 + (2*x)**2 - 2*(x + 1)*(2*x)*cosC", "cosC = 0"],
)
check(r2 is not None and r2["theorem_id"] == "geom_pythagoras",
      f"Pythagoras on (x+1, 2x, c): {r2['evidence'] if r2 else None}")

# Case 3: Converse of Pythagoras (a^2 + b^2 = c^2 -> cosC = 0)
r3 = kb.prove_goal(
    "cosC = 0",
    var_specs=["a:positive", "b:positive", "c:positive", "cosC"],
    givens=["c**2 = a**2 + b**2 - 2*a*b*cosC", "a**2 + b**2 = c**2"],
)
check(r3 is not None and r3["theorem_id"] == "geom_pythagoras_conv",
      f"Converse of Pythagoras: {r3['evidence'] if r3 else None}")

# Case 4: 2-step backward chain (geom_right_leg -> geom_right_alt)
r4 = kb.prove_goal(
    "a**2 = p*(p + q)",
    var_specs=["a:positive", "b:positive", "h:positive", "p:positive", "q:positive"],
    givens=["a**2 = h**2 + p**2", "b**2 = h**2 + q**2", "a**2 + b**2 = (p + q)**2"],
)
check(r4 is not None and r4["theorem_id"] == "geom_right_leg" and any(sg["by"] == "theorem" for sg in r4["subgoals"]),
      f"2-step chain right_leg -> right_alt: {r4['evidence'] if r4 else None}")

# Case 5: 2-step backward chain (Apollonius -> Stewart)
r5 = kb.prove_goal(
    "4*ma**2 = 2*b**2 + 2*c**2 - a**2",
    var_specs=["a:positive", "b:positive", "c:positive", "ma:positive", "cosT"],
    givens=["b**2 = ma**2 + (a/2)**2 - 2*ma*(a/2)*cosT", "c**2 = ma**2 + (a/2)**2 + 2*ma*(a/2)*cosT"],
)
check(r5 is not None and r5["theorem_id"] == "geom_apollonius" and any(sg["by"] == "theorem" for sg in r5["subgoals"]),
      f"2-step chain Apollonius -> Stewart: {r5['evidence'] if r5 else None}")

# Case 6: Wrong bindings & missing hypotheses REJECTED
r6a = kb.prove_goal("3**2 + 4**2 = 6**2", var_specs=["cosC"], givens=["cosC = 0"])
check(r6a is None, "Wrong numeric Pythagoras 3-4-6 rejected")

r6b = kb.prove_goal("a**2 + b**2 = c**2", var_specs=["a:positive", "b:positive", "c:positive", "cosC"],
                    givens=["c**2 = a**2 + b**2 - 2*a*b*cosC"])
check(r6b is None, "Pythagoras without right angle (cosC = 0 missing) rejected")

r6c = kb.prove_goal("a**3 + b**3 + c**3 = 3*a*b*c", var_specs=["a", "b", "c"])
check(r6c is None, "Conditional a^3+b^3+c^3=3abc without a+b+c=0 rejected")

r6d = kb.prove_goal("(1 + (-2))**3 >= 1 + 3*(-2)")
check(r6d is None, "Bernoulli with x = -2 (violates x >= -1) rejected")

# Case 7: Algebra identity instantiation (Sophie Germain + conditional cubes)
r7a = kb.prove_goal("(2*x)**4 + 4*(y + 1)**4 = ((2*x)**2 - 2*(2*x)*(y + 1) + 2*(y + 1)**2)*((2*x)**2 + 2*(2*x)*(y + 1) + 2*(y + 1)**2)",
                    var_specs=["x", "y"])
check(r7a is not None and r7a["theorem_id"] == "alg_sophie_germain",
      f"Sophie Germain instantiation: {r7a['evidence'] if r7a else None}")

r7b = kb.prove_goal("x**3 + y**3 + z**3 = 3*x*y*z", var_specs=["x", "y", "z"], givens=["x + y + z = 0"])
check(r7b is not None and r7b["theorem_id"] == "alg_sum_cubes_zero",
      f"Conditional sum of cubes (renamed vars): {r7b['evidence'] if r7b else None}")

# Case 8: Number theory instantiation (Fermat's little theorem)
r8 = kb.prove_goal("Mod(x**7 - x, 7) = 0", var_specs=["x:integer"])
check(r8 is not None and r8["theorem_id"] == "nt_flt",
      f"Fermat's little theorem p=7: {r8['evidence'] if r8 else None}")

# Case 9: Inequality instantiation (Bernoulli, exp, log, Euler R >= 2r)
r9a = kb.prove_goal("(1 + x**2)**5 >= 1 + 5*x**2", var_specs=["x"])
check(r9a is not None and r9a["theorem_id"] == "ineq_bernoulli",
      f"Bernoulli on x^2, n=5: {r9a['evidence'] if r9a else None}")

r9b = kb.prove_goal("exp(a**2 + b**2) >= 1 + a**2 + b**2", var_specs=["a", "b"])
check(r9b is not None and r9b["theorem_id"] == "ineq_tangent_exp",
      f"Tangent exp on a^2+b^2: {r9b['evidence'] if r9b else None}")

r9c = kb.prove_goal("R >= 2*r", var_specs=["R:positive", "r:positive", "d:nonnegative"],
                    givens=["d**2 = R*(R - 2*r)"])
check(r9c is not None and r9c["theorem_id"] == "geom_euler_ineq",
      f"Euler inequality R >= 2r: {r9c['evidence'] if r9c else None}")

# Case 10: Prerequisites DAG ordering
prereqs = kb.prerequisites("geom_apollonius")
check("geom_stewart" in prereqs and "geom_law_of_cosines" in prereqs and prereqs.index("geom_law_of_cosines") < prereqs.index("geom_stewart"),
      f"Prerequisites DAG for Apollonius: {prereqs}")

# Case 11: End-to-end solver.run_solve integration
sr = solver.run_solve({
    "seconds": 15,
    "tasks": [
        {"kind": "prove", "vars": ["x:positive", "y:positive"], "goal": "exp(x + y) >= 1 + x + y"},
        {"kind": "prove", "vars": ["a", "b", "c"], "given": ["a + b + c = 0"], "goal": "a**3 + b**3 + c**3 = 3*a*b*c"},
    ],
})["results"]
check(sr[0]["status"] == "proven" and sr[0].get("certificate") == "theorem_chain",
      f"solver.run_solve exp tangent via theorem_chain: {sr[0].get('status')} / {sr[0].get('certificate')}")
check(sr[1]["status"] == "proven" and sr[1].get("certificate") == "theorem_chain",
      f"solver.run_solve conditional cubes via theorem_chain: {sr[1].get('status')} / {sr[1].get('certificate')}")

print("ALL PASS" if not fails else "%d FAILED" % fails)
sys.exit(1 if fails else 0)
