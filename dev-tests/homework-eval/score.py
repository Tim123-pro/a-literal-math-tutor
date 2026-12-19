"""Homework & lesson evaluation metrics (Job 10).

Usage:
  python3 score.py predictions.json [other_predictions.json ...]
  python3 score.py --check          # validate cases.json (12 profiles, schema, coverage)
  python3 score.py --self-test      # verify wrong-answer, duplicate, and knowledge-bound detectors
  python3 score.py --verify-engine predictions.json  # also re-verify every engine task with solver.py

Prediction JSON schema:
{
  "S01": {
    "lesson": {
      "method": "...",
      "sections": ["why", "statement", "proof", "recognise", "examples", "mistakes", "mini_check"],
      "examples": [{"q": "...", "answer": "...", "solution": "...", "engine": {...}, "keyCheck": "checked"}],
      "mini_check": [...],
      "calls": 1, "tin": 2100, "tout": 1800, "seconds": 12.4
    },
    "homework": {
      "items": [{"level": "know|understand|apply|hard", "q": "...", "answer": "...", "solution": "...", "engine": {...}, "keyCheck": "checked"}],
      "calls": 1, "tin": 1900, "tout": 1500, "seconds": 9.8
    }
  }, ...
}
"""
import json
import os
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "engine-src"))

CASES_DATA = json.load(open(os.path.join(HERE, "cases.json"), encoding="utf-8"))
CASES = {c["id"]: c for c in CASES_DATA["cases"]}

try:
    import theorem_kb as _kb
    KB_THEOREMS = list(getattr(_kb, "THEOREMS", []) or [])
except Exception:
    KB_THEOREMS = []


def norm_text(s):
    s = unicodedata.normalize("NFD", str(s or ""))
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = s.replace("đ", "d").replace("Đ", "D").lower()
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    return s


# Curated distinctive theorem phrases (id -> aliases) supplemented by theorem_kb.THEOREMS
_EXTRA_ALIASES = {
    "ineq_amgm_2": ["am-gm", "am gm", "co-si", "cauchy inequality", "bat dang thuc co si"],
    "ineq_amgm_3": ["am-gm 3", "co-si 3"],
    "ineq_cs_2": ["cauchy-schwarz", "cauchy schwarz", "bunyakovsky", "bunhiacopxki"],
    "ineq_cs_3": ["cauchy-schwarz", "cauchy schwarz", "bunyakovsky"],
    "ineq_engel_2": ["engel", "titu's lemma", "titu lemma", "cong mau so", "schwarz dang phan thuc"],
    "ineq_schur_3": ["schur's inequality", "schur inequality", "bat dang thuc schur", "dinh li schur"],
    "ineq_nesbitt_3": ["nesbitt"],
    "ineq_bernoulli": ["bernoulli"],
    "ineq_minkowski_2": ["minkowski"],
    "ineq_holder": ["holder's inequality", "holder inequality", "bat dang thuc holder"],
    "ineq_jensen": ["jensen's inequality", "jensen inequality", "bat dang thuc jensen"],
    "ineq_chebyshev": ["chebyshev"],
    "ineq_tangent_exp": ["tangent-line", "tiep tuyen", "phuong phap tiep tuyen"],
    "ineq_vasc": ["vasc"],
    "geom_pythagoras": ["pythagor", "py-ta-go", "pitago"],
    "geom_stewart": ["stewart"],
    "geom_apollonius": ["apollonius"],
    "geom_power_of_point": ["power of a point", "phuong tich"],
    "geom_ptolemy": ["ptolemy", "pto-le-me"],
    "geom_ceva": ["ceva"],
    "geom_menelaus": ["menelaus", "me-ne-la-uyt"],
    "geom_inversion": ["inversion", "phep nghich dao"],
    "geom_law_of_cosines": ["law of cosines", "dinh li co-sin", "dinh li cosin"],
    "geom_law_of_sines": ["law of sines", "dinh li sin"],
    "nt_fermat_little": ["fermat's little", "fermat little", "fermat nho"],
    "nt_euler": ["euler's totient", "euler theorem", "dinh li euler"],
    "nt_wilson": ["wilson"],
    "nt_lte_odd": ["lifting the exponent", "lte", "nang luy thua"],
    "nt_bezout": ["bezout", "be-du"],
    "nt_vieta_jumping": ["vieta jumping", "buoc nhay vi-et"],
    "alg_vieta_2": ["vieta", "vi-et", "viet"],
    "alg_sophie_germain": ["sophie germain"],
    "calc_lhopital": ["l'hopital", "lhopital", "lo-pi-tan"],
    "calc_derivative": ["derivative", "dao ham", "l'hopital"],
}


def _build_theorem_patterns():
    """Return list of (tid, normalized_phrase) sorted longest-first for reliable solution scanning."""
    pairs = []
    seen = set()
    for tid, aliases in _EXTRA_ALIASES.items():
        for a in aliases:
            na = norm_text(a)
            if len(na) >= 4 and (tid, na) not in seen:
                seen.add((tid, na))
                pairs.append((tid, na))
    for th in KB_THEOREMS:
        tid = th.get("id", "")
        names = th.get("names") or {}
        for lang in ("en", "vi"):
            raw = names.get(lang) or ""
            # Strip parenthetical suffixes for matching
            base = re.sub(r"\([^)]*\)", "", raw).strip()
            for cand in (raw, base):
                nc = norm_text(cand)
                if len(nc) >= 8 and (tid, nc) not in seen:
                    seen.add((tid, nc))
                    pairs.append((tid, nc))
    pairs.sort(key=lambda x: -len(x[1]))
    return pairs


THEOREM_PATTERNS = _build_theorem_patterns()


def detect_theorems_in_text(text):
    """Return set of theorem IDs referenced in a model solution text."""
    nt = " " + norm_text(text) + " "
    found = set()
    for tid, pat in THEOREM_PATTERNS:
        if (" " + pat + " ") in nt:
            found.add(tid)
    return found


def known_set_for_case(case, lesson_method=None):
    """Set of allowed theorem IDs = known_theorems ∪ {target_lesson} ∪ prerequisites of known."""
    allowed = set(case.get("known_theorems") or [])
    # Map any hub mechanic names and bg text to known IDs too
    for m in case.get("hub_mechanics") or []:
        allowed |= detect_theorems_in_text(m.get("name", ""))
    if case.get("bg"):
        allowed |= detect_theorems_in_text(case["bg"])
    tl = case.get("target_lesson") or {}
    if tl.get("id"):
        allowed.add(tl["id"])
    if tl.get("name"):
        allowed |= detect_theorems_in_text(tl["name"])
    if lesson_method:
        allowed |= detect_theorems_in_text(lesson_method)
    # Include KB prerequisites of allowed theorems
    by_id = {th["id"]: th for th in KB_THEOREMS}
    stack = list(allowed)
    while stack:
        u = stack.pop()
        for dep in (by_id.get(u) or {}).get("uses") or []:
            if dep not in allowed:
                allowed.add(dep)
                stack.append(dep)
    return allowed


def canonical_engine_sig(task):
    if not isinstance(task, dict) or not task.get("kind"):
        return None
    fields = (
        str(task.get("kind") or "").lower(),
        re.sub(r"\s+", "", str(task.get("goal") or "")),
        tuple(re.sub(r"\s+", "", str(e)) for e in (task.get("equations") or [])),
        tuple(str(v) for v in (task.get("vars") or [])),
        tuple(re.sub(r"\s+", "", str(g)) for g in (task.get("given") or [])),
        str(task.get("want") or ""),
        str(task.get("param") or ""),
    )
    return json.dumps(fields, sort_keys=True)


def verify_item_with_solver(item):
    """Independently verify an item's engine task + answer using engine-src/solver.py.
    Returns ('checked'|'wrong'|'unchecked')."""
    eng = item.get("engine")
    if not isinstance(eng, dict) or not eng.get("kind"):
        return "unchecked"
    try:
        import solver
        t = dict(eng)
        ans = item.get("answer")
        if item.get("type") == "mcq" and isinstance(item.get("choices"), list) and isinstance(ans, int):
            ans = item["choices"][ans] if 0 <= ans < len(item["choices"]) else ""
        if t.get("kind") in ("equation", "system", "integer", "evaluate") and ans not in (None, ""):
            t["claim"] = str(ans).replace("$", "").strip()
        out = solver.run_solve({"tasks": [t], "seconds": 8})
        r = (out.get("results") or [None])[0]
        if not r:
            return "unchecked"
        cc = r.get("claim_check") or {}
        if (r.get("status") == "false" and t.get("kind") == "prove") or cc.get("matches") is False or cc.get("count_matches") is False or cc.get("invalid"):
            return "wrong"
        if r.get("status") in ("solved_exact", "proven", "value_exact", "value_proven", "value_recognised", "solved_recognised", "proven_none", "solved_search", "computed"):
            return "checked"
    except Exception:
        return "unchecked"
    return "unchecked"


def metrics(pred, verify_engine=False):
    cases_seen = 0
    missing = []
    total_items = 0
    verified_items = 0
    wrong_shown = 0
    dup_count = 0
    kb_violations = 0
    levels = {"know": 0, "understand": 0, "apply": 0, "hard": 0}
    lesson_calls, lesson_tin, lesson_tout, lesson_secs = [], [], [], []
    set_calls, set_tin, set_tout, set_secs = [], [], [], []

    for cid, case in CASES.items():
        p = pred.get(cid)
        if p is None:
            missing.append(cid)
            continue
        cases_seen += 1
        has_bound = bool(str(case.get("bg") or "").strip())
        lesson = p.get("lesson") or {}
        hw = p.get("homework") or {}
        allowed = known_set_for_case(case, lesson.get("method"))

        if lesson:
            if "calls" in lesson: lesson_calls.append(float(lesson["calls"]))
            if "tin" in lesson: lesson_tin.append(float(lesson["tin"]))
            if "tout" in lesson: lesson_tout.append(float(lesson["tout"]))
            if "seconds" in lesson: lesson_secs.append(float(lesson["seconds"]))
        if hw:
            if "calls" in hw: set_calls.append(float(hw["calls"]))
            if "tin" in hw: set_tin.append(float(hw["tin"]))
            if "tout" in hw: set_tout.append(float(hw["tout"]))
            if "seconds" in hw: set_secs.append(float(hw["seconds"]))

        seen_q = set()
        seen_eng = set()
        all_items = []
        for ex in (lesson.get("examples") or []):
            all_items.append(("example", ex))
        for mc in (lesson.get("mini_check") or []):
            all_items.append(("mini_check", mc))
        for it in (hw.get("items") or []):
            all_items.append(("homework", it))

        for bucket, it in all_items:
            if not isinstance(it, dict):
                continue
            total_items += 1
            kc = it.get("keyCheck")
            if verify_engine and it.get("engine"):
                kc = verify_item_with_solver(it)
            if kc == "checked":
                verified_items += 1
            elif kc == "wrong":
                wrong_shown += 1

            nq = norm_text(it.get("q", ""))
            esig = canonical_engine_sig(it.get("engine"))
            is_dup = False
            if nq and nq in seen_q:
                is_dup = True
            elif esig and esig in seen_eng:
                is_dup = True
            if is_dup:
                dup_count += 1
            if nq:
                seen_q.add(nq)
            if esig:
                seen_eng.add(esig)

            if has_bound:
                sol_txt = str(it.get("solution") or "") + " " + str(it.get("why") or "")
                used = detect_theorems_in_text(sol_txt)
                extra = used - allowed
                if extra:
                    kb_violations += 1

            lv = str(it.get("level") or "").lower()
            if lv in levels:
                levels[lv] += 1

    lv_total = sum(levels.values()) or 1
    spread = "/".join("%s:%d%%" % (k[0].upper(), round(100 * levels[k] / lv_total)) for k in ("know", "understand", "apply", "hard"))
    mean = lambda xs, nd=1: round(sum(xs) / len(xs), nd) if xs else "-"

    return {
        "cases evaluated": "%d/%d" % (cases_seen, len(CASES)),
        "items total": total_items,
        "items engine-verified": "%d%% (%d/%d)" % (round(100 * verified_items / (total_items or 1)), verified_items, total_items),
        "wrong answers shown": wrong_shown,
        "duplicates": dup_count,
        "knowledge-bound violations": kb_violations,
        "level spread (K/U/A/H)": spread,
        "lesson calls (mean)": mean(lesson_calls),
        "lesson tokens in/out (mean)": "%s / %s" % (mean(lesson_tin, 0), mean(lesson_tout, 0)) if lesson_tin else "-",
        "lesson wall-clock s (mean)": mean(lesson_secs),
        "homework calls (mean)": mean(set_calls),
        "homework tokens in/out (mean)": "%s / %s" % (mean(set_tin, 0), mean(set_tout, 0)) if set_tin else "-",
        "homework wall-clock s (mean)": mean(set_secs),
        "missing": ", ".join(missing) or "none",
    }


def check_cases():
    fails = 0
    def ok(cond, msg):
        nonlocal fails
        print(("PASS " if cond else "FAIL ") + msg)
        if not cond:
            fails += 1
    cs = CASES_DATA.get("cases") or []
    ok(len(cs) == 12, "12 student profiles in cases.json (got %d)" % len(cs))
    tiers = {c["tier"] for c in cs}
    langs = {c["lang"] for c in cs}
    has_bg = sum(1 for c in cs if c.get("bg"))
    no_bg = sum(1 for c in cs if not c.get("bg"))
    ok({"grade9", "grade10_12", "olympiad"} <= tiers, "covers grade9, grade10_12, olympiad (%s)" % sorted(tiers))
    ok({"vi", "en"} <= langs, "covers both vi and en (%s)" % sorted(langs))
    ok(has_bg >= 6 and no_bg >= 2, "covers with-bg (%d) and without-bg (%d)" % (has_bg, no_bg))
    bad_mechs = [c["id"] for c in cs if not (3 <= len(c.get("hub_mechanics") or []) <= 5)]
    ok(not bad_mechs, "every profile has 3-5 Hub mechanics (bad: %s)" % bad_mechs)
    bad_hist = [c["id"] for c in cs if not (c.get("mistake_history") or [])]
    ok(not bad_hist, "every profile has a mistake history (bad: %s)" % bad_hist)
    bad_target = [c["id"] for c in cs if (c.get("target_lesson") or {}).get("id") in set(c.get("known_theorems") or [])]
    ok(not bad_target, "every target_lesson is outside known_theorems (bad: %s)" % bad_target)
    return fails == 0


def self_test():
    fails = 0
    def ok(cond, msg):
        nonlocal fails
        print(("PASS " if cond else "FAIL ") + msg)
        if not cond:
            fails += 1
    sample_pred = {
        "S01": {
            "lesson": {
                "method": "Cauchy-Schwarz",
                "examples": [
                    {"q": "Solve $x^2 - 5x + 6 = 0$", "answer": "x = 2; x = 3", "solution": "Factor $(x-2)(x-3)=0$ using Vieta.", "engine": {"kind": "equation", "vars": ["x"], "goal": "x**2 - 5*x + 6 = 0"}, "keyCheck": "checked"},
                    {"q": "Solve $x^2 - 5x + 6 = 0$", "answer": "x = 2; x = 3", "solution": "Duplicate question.", "engine": {"kind": "equation", "vars": ["x"], "goal": "x**2 - 5*x + 6 = 0"}, "keyCheck": "checked"},
                ],
                "calls": 1, "tin": 2000, "tout": 1500, "seconds": 10.0,
            },
            "homework": {
                "items": [
                    {"level": "know", "q": "Check wrong answer", "answer": "99", "solution": "Plain arithmetic.", "engine": {"kind": "evaluate", "goal": "2 + 3"}, "keyCheck": "checked"},
                    {"level": "hard", "q": "Use forbidden theorem", "answer": "ok", "solution": "Apply Schur's inequality and L'Hopital directly.", "engine": None, "keyCheck": "unchecked"},
                ],
                "calls": 1, "tin": 1800, "tout": 1200, "seconds": 8.0,
            },
        }
    }
    m = metrics(sample_pred, verify_engine=True)
    ok(m["wrong answers shown"] == 1, "verify_engine catches seeded wrong answer (got %s)" % m["wrong answers shown"])
    ok(m["duplicates"] == 1, "duplicate detector catches repeated question/engine task (got %s)" % m["duplicates"])
    ok(m["knowledge-bound violations"] == 1, "knowledge-bound detector catches Schur/L'Hopital for grade-9 S01 (got %s)" % m["knowledge-bound violations"])
    return fails == 0


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args:
        print(__doc__); sys.exit(1)
    if "--check" in args:
        sys.exit(0 if check_cases() else 1)
    if "--self-test" in args:
        sys.exit(0 if (check_cases() and self_test()) else 1)
    verify = "--verify-engine" in args
    files = [a for a in args if not a.startswith("--")]
    results = [metrics(json.load(open(f, encoding="utf-8")), verify_engine=verify) for f in files]
    width = max(len(k) for k in results[0])
    print(" " * width + "  " + "  ".join("%-22s" % os.path.basename(f)[:22] for f in files))
    for k in results[0]:
        print(k.ljust(width) + "  " + "  ".join("%-22s" % str(r[k]) for r in results))
