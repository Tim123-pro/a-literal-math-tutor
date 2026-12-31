"""Proven-fact cache (Job 7): never prove the same claim twice.

Two-level cache shared by solver.py, theorem_kb.py, step checks, and engine tools:
  1. Per-worker in-memory LRU cache (max 2,000 entries) keyed by canonical normal form
     (SymPy canonical form with variables renamed in order of appearance + proof_bank
     numeric fingerprint for inequalities).
  2. Cross-run persistent store (exported/imported by JS via Store KV "fact-cache"),
     restricted to statuses "proven" and "false" (with counterexample), versioned by
     CACHE_VERSION so an engine upgrade drops stale entries. Stored hits with cheap
     certificates (< 50 ms) are re-verified on first use in a worker; heavier certificates
     are trusted by certificate name + CACHE_VERSION.

Soundness rules:
  - A cached "proven" entry is returned ONLY when the query's assumptions are the same
    or stronger than the cached entry's assumptions (variable domains, givens, strictness).
  - A cached "false" entry is NEVER returned as "proven", and is returned as "false"
    ONLY when the cached assumptions imply the query's assumptions (so the counterexample
    is guaranteed to lie inside the query's domain).
  - "holds_numerically" / "unknown" are NEVER stored across runs and NEVER returned as proven.
"""

from collections import OrderedDict
import hashlib
import time
import sympy as sp

try:
    import proof_bank as _pb
except Exception:
    _pb = None

CACHE_VERSION = 2    # 2: strict goals need more than a certificate for >= (step E3), older entries are dropped
MAX_ENTRIES = 2000

# Cheap certificates re-verified on first cross-run hit (must stay < 50 ms)
CHEAP_CERTS = frozenset({"exact", "positive_coefficients", "sturm"})
# Trusted certificates accepted from cross-run cache by name + CACHE_VERSION
TRUSTED_CERTS = frozenset({
    "exact", "positive_coefficients", "sturm", "sos", "buffalo_way",
    "buffalo_amgm", "lemma_chain", "theorem_chain", "proof_bank",
    "sos_radical", "substitution", "interval",
})

# Domain strength lattice: a query with domain `q` satisfies a cached requirement `c` iff `c in DOM_IMPLIES[q]`
DOM_IMPLIES = {
    "prime": {"prime", "natural", "integer", "positive", "nonnegative", "real"},
    "natural": {"natural", "integer", "positive", "nonnegative", "real"},
    "integer": {"integer", "real"},
    "positive": {"positive", "nonnegative", "real"},
    "nonnegative": {"nonnegative", "real"},
    "real": {"real"},
}

_LOC_BASE = {
    "sqrt": sp.sqrt,
    "cbrt": lambda x: sp.real_root(x, 3),
    "root": lambda x, n: sp.real_root(x, n),
    "Abs": sp.Abs, "abs": sp.Abs,
    "Rational": sp.Rational,
    "sin": sp.sin, "cos": sp.cos, "tan": sp.tan,
    "exp": sp.exp, "log": sp.log, "ln": sp.log,
    "pi": sp.pi, "E": sp.E, "e": sp.E,
    "Mod": sp.Mod, "gcd": sp.gcd, "lcm": sp.lcm,
    "factorial": sp.factorial, "floor": sp.floor,
}


def _norm_dom(raw):
    d = str(raw or "").strip().lower()
    if d in ("positive", "pos"):
        return "positive"
    if d.startswith("nonneg"):
        return "nonnegative"
    if d in ("natural", "nat"):
        return "natural"
    if d in ("integer", "int"):
        return "integer"
    if d == "prime":
        return "prime"
    return "real"


def _dom_from_sym(sym):
    if getattr(sym, "is_prime", None) is True:
        return "prime"
    if getattr(sym, "is_integer", None) is True:
        if getattr(sym, "is_positive", None) is True:
            return "natural"
        return "integer"
    if getattr(sym, "is_positive", None) is True:
        return "positive"
    if getattr(sym, "is_nonnegative", None) is True:
        return "nonnegative"
    return "real"


def _make_canon_sym(idx, dom):
    nm = "_v%d" % idx
    if dom == "prime":
        return sp.Symbol(nm, integer=True, positive=True, prime=True)
    if dom == "natural":
        return sp.Symbol(nm, integer=True, positive=True)
    if dom == "integer":
        return sp.Symbol(nm, integer=True)
    if dom == "positive":
        return sp.Symbol(nm, positive=True)
    if dom == "nonnegative":
        return sp.Symbol(nm, nonnegative=True)
    return sp.Symbol(nm, real=True)


def _split_rel(s):
    s = str(s or "").strip()
    depth = 0
    for i, ch in enumerate(s):
        if ch in "([{":
            depth += 1
        elif ch in ")]}":
            depth -= 1
        elif depth == 0:
            for op in (">=", "<=", "==", "!=", "≥", "≤", "≠", ">", "<", "="):
                if s.startswith(op, i):
                    norm = {"≥": ">=", "≤": "<=", "≠": "!=", "=": "=="}.get(op, op)
                    return s[:i].strip(), norm, s[i + len(op):].strip()
    return s, None, None


def _parse_expr(text, loc):
    s = str(text or "").strip().replace("^", "**")
    return sp.sympify(s, locals=loc)


def _norm_side_rel(L, op, R):
    """Canonicalize relation into (kind, strict, A, B) where ineq is A >= B (or >), eq is A - B == 0."""
    if op in (">=", ">"):
        return "ineq", (op == ">"), L, R
    if op in ("<=", "<"):
        return "ineq", (op == "<"), R, L
    if op == "==":
        return "eq", False, L, R
    if op == "!=":
        return "neq", False, L, R
    return None, False, L, R


def _ordered_free_syms(exprs):
    seen = set()
    out = []
    for e in exprs:
        for node in sp.preorder_traversal(e):
            if node.is_Symbol and node not in seen:
                seen.add(node)
                out.append(node)
    return out


def _canon_diff_str(A, B):
    """Canonical string representation of A - B (polynomial/rational normal form when cheap)."""
    d = A - B
    try:
        if sp.count_ops(d) <= 80 and not d.has(sp.sin, sp.cos, sp.tan, sp.exp, sp.log, sp.Mod, sp.factorial):
            nd = sp.expand(d)
            if sp.count_ops(nd) <= 120:
                d = nd
    except Exception:
        pass
    return sp.srepr(d)


def _canonicalize_pair(kind, strict, A, B, given_rels, dom_map):
    """Build canonical key, domains, givens, and optional proof_bank numeric fingerprint."""
    # For eq/neq, order (A, B) vs (B, A) symmetrically using variable-renamed diff
    def _build_for(X, Y, flip_eq=False):
        syms = _ordered_free_syms([X, Y] + [g for rel in given_rels for g in (rel[0], rel[2])])
        doms = tuple(dom_map.get(s, _dom_from_sym(s)) for s in syms)
        csyms = [_make_canon_sym(i, doms[i]) for i in range(len(syms))]
        ren = dict(zip(syms, csyms))
        cX = X.xreplace(ren)
        cY = Y.xreplace(ren)
        if kind in ("eq", "neq"):
            d1 = _canon_diff_str(cX, cY)
            d2 = _canon_diff_str(cY, cX)
            body = min(d1, d2) if flip_eq else d1
        else:
            # Keep both (cX, cY) and canonical difference so A >= B and A - B >= 0 collide!
            body = _canon_diff_str(cX, cY)
        cgivens = []
        for gL, gop, gR in given_rels:
            gk, gs, gA, gB = _norm_side_rel(gL.xreplace(ren), gop, gR.xreplace(ren))
            if gk is None:
                continue
            gb = min(_canon_diff_str(gA, gB), _canon_diff_str(gB, gA)) if gk in ("eq", "neq") else _canon_diff_str(gA, gB)
            cgivens.append("%s:%d:%s" % (gk, 1 if gs else 0, gb))
        cgivens.sort()
        return body, doms, tuple(cgivens), cX, cY, csyms

    if kind in ("eq", "neq"):
        r1 = _build_for(A, B, flip_eq=True)
        r2 = _build_for(B, A, flip_eq=True)
        body, doms, cgivens, cX, cY, csyms = r1 if r1[0] <= r2[0] else r2
    else:
        body, doms, cgivens, cX, cY, csyms = _build_for(A, B, flip_eq=False)

    raw_key = "%s|%d|%s" % (kind, 1 if strict else 0, body)
    key = hashlib.sha256(raw_key.encode("utf-8")).hexdigest()[:24]

    # Numeric fingerprint from proof_bank for 1..4 variable inequalities without equality givens
    fp = None
    fp_bucket = None
    if (
        _pb is not None
        and kind == "ineq"
        and 1 <= len(csyms) <= 4
        and not any(g.startswith("eq:") for g in cgivens)
        and all(d in ("positive", "nonnegative", "real") for d in doms)
    ):
        pts = _pb.POINTS.get(len(csyms))
        if pts:
            try:
                D, Q = _pb._vectors(cX, cY, csyms, pts)
                if D is not None:
                    fp = {"D": D, "Q": Q}
                    # Quantize D (or Q) to 3 decimals for O(1) bucket lookup
                    qvec = Q if Q is not None else D
                    fp_bucket = "%d:%s:%s" % (
                        len(csyms),
                        "Q" if Q is not None else "D",
                        ",".join("%.3f" % round(x, 3) for x in qvec),
                    )
            except Exception:
                fp = None

    return {
        "key": key,
        "kind": kind,
        "strict": bool(strict),
        "domains": list(doms),
        "givens": list(cgivens),
        "fp": fp,
        "fp_bucket": fp_bucket,
        "cX": cX,
        "cY": cY,
        "csyms": csyms,
    }


def canonicalize_task(task):
    """Canonicalize a solver `prove` task dict into a cache descriptor, or None if unsupported."""
    if not isinstance(task, dict) or task.get("kind") != "prove":
        return None
    goal = task.get("goal")
    if not goal:
        return None
    a_s, op, b_s = _split_rel(goal)
    if op is None:
        return None
    dom_default = _norm_dom(task.get("domain") or "")
    loc = dict(_LOC_BASE)
    dom_map = {}
    for raw_v in (task.get("vars") or []):
        nm, _, d = str(raw_v).partition(":")
        nm = nm.strip()
        if not nm:
            continue
        dom = _norm_dom(d) if d.strip() else dom_default
        sym = _make_canon_sym(0, dom)  # temp for assumptions
        s = sp.Symbol(nm, **sym.assumptions0)
        loc[nm] = s
        dom_map[s] = dom
    try:
        L = _parse_expr(a_s, loc)
        R = _parse_expr(b_s, loc)
    except Exception:
        return None
    for s in sorted((L.free_symbols | R.free_symbols) - set(dom_map), key=str):
        dom_map[s] = _dom_from_sym(s)
    given_rels = []
    for gs in (task.get("given") or []):
        ga, gop, gb = _split_rel(gs)
        if gop is None:
            continue
        try:
            gL, gR = _parse_expr(ga, loc), _parse_expr(gb, loc)
            for s in (gL.free_symbols | gR.free_symbols) - set(dom_map):
                dom_map[s] = _dom_from_sym(s)
            given_rels.append((gL, gop, gR))
        except Exception:
            return None  # If a given couldn't be parsed, don't risk unsound cache hit
    kind, strict, A, B = _norm_side_rel(L, op, R)
    if kind is None:
        return None
    return _canonicalize_pair(kind, strict, A, B, given_rels, dom_map)


def canonicalize_expr(L, op, R, given_rels=None):
    """Canonicalize SymPy expressions (L, op, R) + given_rels for theorem_kb sub-goal lookups."""
    kind, strict, A, B = _norm_side_rel(L, op, R)
    if kind is None:
        return None
    grels = list(given_rels or [])
    dom_map = {}
    for e in [A, B] + [x for r in grels for x in (r[0], r[2])]:
        for s in e.free_symbols:
            if s not in dom_map:
                dom_map[s] = _dom_from_sym(s)
    return _canonicalize_pair(kind, strict, A, B, grels, dom_map)


def _domains_imply(stronger, weaker):
    """Return True iff every variable domain in `stronger` implies the corresponding domain in `weaker`."""
    if len(stronger) != len(weaker):
        return False
    for ds, dw in zip(stronger, weaker):
        if dw not in DOM_IMPLIES.get(ds, {"real"}):
            return False
    return True


def _proven_applicable(query, entry):
    """Return True iff a cached PROVEN entry soundly proves `query`."""
    if entry.get("status") != "proven":
        return False
    if entry.get("kind") != query["kind"]:
        return False
    # A proven strict inequality implies both > and >=; a proven >= does NOT imply >
    if query["strict"] and not entry.get("strict", False):
        return False
    if not _domains_imply(query["domains"], entry["domains"]):
        return False
    if not set(entry.get("givens") or []).issubset(set(query["givens"])):
        return False
    return True


def _false_applicable(query, entry):
    """Return True iff a cached FALSE entry (with counterexample) soundly refutes `query`.
    A counterexample found under STRONGER assumptions also refutes a query under WEAKER assumptions."""
    if entry.get("status") != "false":
        return False
    if entry.get("kind") != query["kind"]:
        return False
    # If cached refutes >= (so LHS < RHS at counterexample), it also refutes >;
    # if cached only refutes > (e.g. equality attained), it does NOT refute >=!
    if entry.get("strict", False) and not query["strict"]:
        return False
    # Cached assumptions must imply query assumptions (counterexample satisfies cached => satisfies query)
    if not _domains_imply(entry["domains"], query["domains"]):
        return False
    if not set(query["givens"]).issubset(set(entry.get("givens") or [])):
        return False
    return True


def _reverify_cheap(query, entry, budget_s=0.045):
    """Re-verify a cross-run stored hit with a cheap certificate (< 50 ms). Returns True iff verified."""
    cert = entry.get("certificate") or ""
    if cert not in CHEAP_CERTS:
        return cert in TRUSTED_CERTS
    t0 = time.perf_counter()
    try:
        cX, cY, csyms = query["cX"], query["cY"], query["csyms"]
        diff = cX - cY
        if cert == "exact":
            if query["kind"] == "eq":
                if diff == 0 or sp.expand(diff) == 0:
                    return (time.perf_counter() - t0) < budget_s
                if diff.has(sp.sin, sp.cos, sp.tan, sp.exp, sp.log) and sp.simplify(diff) == 0:
                    return True
            return False
        if cert == "positive_coefficients":
            num, den = sp.fraction(sp.together(diff))
            num = sp.expand(num)
            if time.perf_counter() - t0 > budget_s:
                return False
            if not csyms:
                return bool(sp.N(diff) >= 0)
            if not all(d in ("positive", "nonnegative", "natural", "prime") for d in query["domains"]):
                return False
            if num.is_polynomial(*csyms) and (den.is_positive or (den.is_polynomial(*csyms) and all(c > 0 for c in sp.Poly(sp.expand(den), *csyms).coeffs()))):
                P = sp.Poly(num, *csyms)
                return all(c >= 0 for c in P.coeffs())
            return False
        if cert == "sturm":
            if len(csyms) != 1 or query["givens"]:
                return False
            s = csyms[0]
            num, den = sp.fraction(sp.together(diff))
            num = sp.expand(num)
            if not num.is_polynomial(s):
                return False
            # Quick check: non-negative at test points and no odd-multiplicity real roots in domain
            lo = 0 if query["domains"][0] in ("positive", "nonnegative", "natural", "prime") else None
            sqf = sp.sqf_list(num, s)[1]
            odd = sp.Integer(1)
            for fac, mult in sqf:
                if mult % 2 == 1:
                    odd *= fac
            Podd = sp.Poly(odd, s)
            if Podd.degree() > 0:
                nroots = Podd.count_roots(lo, None) if lo is not None else Podd.count_roots()
                if nroots > 0:
                    return False
            pt = sp.Rational(7, 3)
            val = float(sp.N(num.subs(s, pt) / den.subs(s, pt)))
            return val >= 0
    except Exception:
        return False
    return False


class FactCache:
    """LRU cache of proven and refuted claims with assumption-aware sound matching."""

    def __init__(self, max_entries=MAX_ENTRIES):
        self.max_entries = int(max_entries)
        self._items = OrderedDict()     # entry_id -> record dict
        self._by_key = {}               # canon_key -> list of entry_ids
        self._by_fp = {}                # fp_bucket -> list of entry_ids
        self._session_new = []          # entry_ids newly added in this call (for JS persistence)
        self._exact_tasks = OrderedDict()  # worker-only exact task cache (never persisted across runs)
        self.stats = {"hits": 0, "misses": 0, "reverified": 0, "rejected": 0}

    def __len__(self):
        return len(self._items)

    def clear(self):
        self._items.clear()
        self._by_key.clear()
        self._by_fp.clear()
        self._session_new.clear()
        self._exact_tasks.clear()
        self.stats = {"hits": 0, "misses": 0, "reverified": 0, "rejected": 0}

    def _entry_id(self, desc, status):
        raw = "%s|%s|%s|%s" % (desc["key"], status, ",".join(desc["domains"]), ";".join(desc["givens"]))
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:20]

    def _remove_id(self, eid):
        rec = self._items.pop(eid, None)
        if not rec:
            return
        lst = self._by_key.get(rec["key"])
        if lst and eid in lst:
            lst.remove(eid)
            if not lst:
                self._by_key.pop(rec["key"], None)
        fb = rec.get("fp_bucket")
        if fb:
            flst = self._by_fp.get(fb)
            if flst and eid in flst:
                flst.remove(eid)
                if not flst:
                    self._by_fp.pop(fb, None)

    def _evict_if_needed(self):
        while len(self._items) > self.max_entries:
            old_id = next(iter(self._items))
            self._remove_id(old_id)

    def _insert_record(self, rec, mark_new=False):
        eid = rec["id"]
        if eid in self._items:
            self._items.move_to_end(eid)
            self._items[eid].update(rec)
        else:
            self._items[eid] = rec
            self._by_key.setdefault(rec["key"], []).append(eid)
            if rec.get("fp_bucket"):
                self._by_fp.setdefault(rec["fp_bucket"], []).append(eid)
            self._evict_if_needed()
        if mark_new and eid not in self._session_new:
            self._session_new.append(eid)

    def _check_hit(self, desc, rec):
        st = rec.get("status")
        if st == "proven":
            if not _proven_applicable(desc, rec):
                return None
            if rec.get("from_store"):
                cert = rec.get("certificate") or ""
                if cert in CHEAP_CERTS:
                    if not _reverify_cheap(desc, rec):
                        self.stats["rejected"] += 1
                        self._remove_id(rec["id"])
                        return None
                    self.stats["reverified"] += 1
                elif cert not in TRUSTED_CERTS:
                    self.stats["rejected"] += 1
                    self._remove_id(rec["id"])
                    return None
                rec["from_store"] = False
            return rec
        if st == "false":
            if not _false_applicable(desc, rec):
                return None
            return rec
        return None

    def _exact_fp_confirm(self, desc, rec):
        """Confirm that a fingerprint-matched inequality is an exact positive scalar/rational rewrite
        of the cached claim (only used when canonical keys differ, keeping 0 WRONG)."""
        if desc["kind"] != "ineq" or rec.get("status") != "proven":
            return False
        fp_q = desc.get("fp")
        fp_r = rec.get("fp")
        if not fp_q or not fp_r or _pb is None:
            return False
        if not (_pb._close(fp_q.get("D"), fp_r.get("D")) or _pb._close(fp_q.get("Q"), fp_r.get("Q"))):
            return False
        # Require exact algebraic verification using stored canonical diff expression
        diff_s = rec.get("canon_diff")
        if not diff_s:
            return False
        try:
            loc = dict(_LOC_BASE)
            for s in desc["csyms"]:
                loc[str(s)] = s
            r_diff = sp.sympify(diff_s, locals=loc)
            q_diff = desc["cX"] - desc["cY"]
            if r_diff == 0:
                return False
            rat = sp.cancel(sp.together(q_diff) / sp.together(r_diff))
            if rat.is_Number and rat > 0:
                return True
            num, den = sp.fraction(rat)
            if (num.is_positive and den.is_positive):
                return True
            if all(d in ("positive", "natural", "prime") for d in desc["domains"]):
                if _pb._pos_factor(sp.expand(num), desc["csyms"]) and _pb._pos_factor(sp.expand(den), desc["csyms"]):
                    return True
        except Exception:
            return False
        return False

    def lookup_desc(self, desc):
        if not desc:
            self.stats["misses"] += 1
            return None
        # 1. Direct canonical-key lookup (O(1))
        for eid in list(self._by_key.get(desc["key"], [])):
            rec = self._items.get(eid)
            if not rec:
                continue
            hit = self._check_hit(desc, rec)
            if hit is not None:
                self._items.move_to_end(eid)
                self.stats["hits"] += 1
                return dict(hit)
        # 2. Secondary proof_bank numeric-fingerprint lookup for rewritten inequalities
        fb = desc.get("fp_bucket")
        if fb:
            for eid in list(self._by_fp.get(fb, [])):
                rec = self._items.get(eid)
                if not rec or rec["key"] == desc["key"]:
                    continue
                if _proven_applicable(desc, rec) and self._exact_fp_confirm(desc, rec):
                    hit = self._check_hit(desc, rec)
                    if hit is not None:
                        self._items.move_to_end(eid)
                        self.stats["hits"] += 1
                        return dict(hit)
        self.stats["misses"] += 1
        return None

    def lookup_task(self, task):
        return self.lookup_desc(canonicalize_task(task))

    def lookup_expr(self, L, op, R, given_rels=None):
        return self.lookup_desc(canonicalize_expr(L, op, R, given_rels))

    def _exact_task_key(self, task):
        if not isinstance(task, dict) or task.get("escalate"):
            return None
        kind = str(task.get("kind") or "").lower()
        if kind in ("prove", "inequality", "identity", "code", "count", "pattern", "combinatorics"):
            return None
        import json
        fields = (
            kind,
            task.get("goal"),
            task.get("equations"),
            task.get("vars"),
            task.get("domain"),
            task.get("given"),
            task.get("want"),
            task.get("param"),
            task.get("count"),
            task.get("range"),
            task.get("recurrence"),
            task.get("initial"),
            task.get("claim"),
        )
        try:
            raw = json.dumps(fields, sort_keys=True, default=str)
        except Exception:
            return None
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]

    def lookup_exact_task(self, task):
        k = self._exact_task_key(task)
        if not k or k not in self._exact_tasks:
            return None
        self._exact_tasks.move_to_end(k)
        self.stats["hits"] += 1
        return dict(self._exact_tasks[k])

    def store_exact_task(self, task, res):
        if not isinstance(res, dict):
            return False
        if res.get("status") not in (
            "solved_exact", "solved_recognised", "value_exact", "value_proven",
            "value_recognised", "proven_none", "solved_search", "computed", "candidates", "false",
        ):
            return False
        k = self._exact_task_key(task)
        if not k:
            return False
        snap = {kk: vv for kk, vv in res.items() if kk not in ("id", "part", "plain", "seconds", "from_cache")}
        self._exact_tasks[k] = snap
        self._exact_tasks.move_to_end(k)
        while len(self._exact_tasks) > self.max_entries:
            self._exact_tasks.popitem(last=False)
        return True

    def store_task(self, task, res):
        """Cache a proven or false (with counterexample) result from solver.prove / prove_identity."""
        if not isinstance(res, dict):
            return False
        status = res.get("status")
        if status not in ("proven", "false"):
            return False
        if status == "false" and not (res.get("counterexample") or res.get("argmin") or res.get("evidence")):
            return False
        desc = canonicalize_task(task)
        if not desc:
            return False
        cert = str(res.get("certificate") or ("exact" if desc["kind"] == "eq" and status == "proven" else ""))
        if status == "proven" and not cert:
            cert = "exact"
        eid = self._entry_id(desc, status)
        rec = {
            "id": eid,
            "v": CACHE_VERSION,
            "key": desc["key"],
            "kind": desc["kind"],
            "strict": desc["strict"],
            "domains": desc["domains"],
            "givens": desc["givens"],
            "status": status,
            "certificate": cert,
            "evidence": str(res.get("evidence") or "")[:240],
            "goal": str(task.get("goal") or "")[:160],
            "from_store": False,
        }
        if status == "false":
            if res.get("counterexample"):
                rec["counterexample"] = res["counterexample"]
            if res.get("argmin"):
                rec["argmin"] = res["argmin"]
        if desc["fp"] is not None:
            rec["fp"] = desc["fp"]
            rec["fp_bucket"] = desc["fp_bucket"]
            try:
                cd = sp.sstr(desc["cX"] - desc["cY"])
                if len(cd) <= 220:
                    rec["canon_diff"] = cd
            except Exception:
                pass
        if res.get("theorem_chain") and isinstance(res["theorem_chain"], dict):
            rec["theorem_name"] = str(res["theorem_chain"].get("theorem_name") or "")[:120]
        self._insert_record(rec, mark_new=True)
        return True

    def pop_new_entries(self):
        """Return compact serializable records added since the last pop (for JS cross-run Store)."""
        out = []
        for eid in self._session_new:
            rec = self._items.get(eid)
            if rec and rec.get("status") in ("proven", "false"):
                out.append(self._pack(rec))
        self._session_new.clear()
        return out

    def _pack(self, rec):
        keep = {
            "id": rec["id"], "v": CACHE_VERSION, "key": rec["key"],
            "kind": rec["kind"], "strict": bool(rec.get("strict")),
            "domains": list(rec["domains"]), "givens": list(rec["givens"]),
            "status": rec["status"], "certificate": rec.get("certificate", ""),
            "evidence": rec.get("evidence", ""), "goal": rec.get("goal", ""),
        }
        if rec.get("counterexample"):
            keep["counterexample"] = rec["counterexample"]
        if rec.get("argmin"):
            keep["argmin"] = rec["argmin"]
        if rec.get("fp") and rec.get("fp_bucket"):
            keep["fp"] = rec["fp"]
            keep["fp_bucket"] = rec["fp_bucket"]
            if rec.get("canon_diff"):
                keep["canon_diff"] = rec["canon_diff"]
        if rec.get("theorem_name"):
            keep["theorem_name"] = rec["theorem_name"]
        return keep

    def export_entries(self):
        return {"version": CACHE_VERSION, "entries": [self._pack(r) for r in self._items.values()]}

    def import_entries(self, payload):
        """Load cross-run entries; drops payload if version does not match CACHE_VERSION."""
        if not isinstance(payload, dict):
            return 0
        if payload.get("version") != CACHE_VERSION:
            return 0
        n = 0
        for raw in (payload.get("entries") or [])[-self.max_entries:]:
            if not isinstance(raw, dict):
                continue
            if raw.get("v") != CACHE_VERSION or raw.get("status") not in ("proven", "false"):
                continue
            if not (raw.get("id") and raw.get("key") and isinstance(raw.get("domains"), list)):
                continue
            rec = dict(raw)
            rec["from_store"] = True
            self._insert_record(rec, mark_new=False)
            n += 1
        return n


# Global worker-level singleton shared by solver, theorem_kb, step checks, and engine tools
_GLOBAL = FactCache()


def get_cache():
    return _GLOBAL


def lookup_task(task):
    return _GLOBAL.lookup_task(task)


def lookup_exact_task(task):
    return _GLOBAL.lookup_exact_task(task)


def store_exact_task(task, res):
    return _GLOBAL.store_exact_task(task, res)


def lookup_expr(L, op, R, given_rels=None):
    return _GLOBAL.lookup_expr(L, op, R, given_rels)


def store_task(task, res):
    return _GLOBAL.store_task(task, res)


def pop_new_entries():
    return _GLOBAL.pop_new_entries()


def export_entries():
    return _GLOBAL.export_entries()


def import_entries(payload):
    return _GLOBAL.import_entries(payload)


def clear():
    _GLOBAL.clear()
