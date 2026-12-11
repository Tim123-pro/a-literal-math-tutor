# Lemma mining: every relation among the named points that holds in all random figures of the construction
# (exact_check.py: integers mod a 127-bit prime, or 60-digit reals), minus what the facts give directly and what
# DDAR derives from them, ranked. Then the lemmas are used:
#   run_mine   the ranked lemmas (for Claude's prompts, as private facts) and auxiliary points ranked by how many
#              relations they create (midpoints, feet, second intersections with mined circles, ...)
#   run_chain  a synthetic proof through the lemmas: which of them make DDAR prove the goal, and which of those DDAR
#              proves from the givens (possibly with an auxiliary point). Every lemma is true (checked exactly), so
#              "goal from the givens and lemmas L1..Lk" is a certified plan even when some Li stays open.
import time, itertools
from decimal import Decimal
import exact_check as X

# ------------------------------------------------------------------ arithmetic on one sample
class _Num:
    """Field operations for one sample: integers mod p, or Decimals (keys rounded to 32 digits)."""
    def __init__(self, p): self.p = p
    def val(self, x): return x.v if self.p else x
    def inv(self, x):
        if self.p:
            x %= self.p
            if x == 0: raise ZeroDivisionError
            return pow(x, -1, self.p)
        if x == 0: raise ZeroDivisionError
        return 1 / x
    def key(self, x):
        if self.p: return x % self.p
        if abs(x) < Decimal(10) ** -40: return "0"
        return format(x, ".32e")
    def zero(self, x): return self.key(x) in (0, "0")

def _samples(S):
    """[(num, {name: (x, y)})] with plain values."""
    out = []
    if S.mod:
        for p, P in S.mod[:3]:
            out.append((_Num(p), {k: (v[0].v, v[1].v) for k, v in P.items()}))
    else:
        for P in S.real[1:3] or S.real[:1]:
            out.append((_Num(None), dict(P)))
    return out

def _U(s): return s.upper()

# ------------------------------------------------------------------ mining
def mine(S, names, goal_pts, facts, seconds=4.0):
    t0 = time.time()
    SM = _samples(S)
    # identical points (in every sample) are merged
    rep, uniq = {}, []
    for n in names:
        k = tuple((num.key(P[n][0]), num.key(P[n][1])) for num, P in SM)
        if k in rep: continue
        rep[k] = n; uniq.append(n)
    names = uniq
    pkey = {tuple((num.key(P[n][0]), num.key(P[n][1])) for num, P in SM): n for n in names}
    L = []        # lemma dicts
    def add(kind, pred, text, pts, extra=0):
        L.append({"kind": kind, "pred": pred, "text": text, "points": sorted(set(pts)), "w": extra})
    # --- lines through two named points
    lines = {}
    for a, b in itertools.combinations(names, 2):
        key = []
        for num, P in SM:
            (x1, y1), (x2, y2) = P[a], P[b]
            A, B, C = y1 - y2, x2 - x1, x1 * y2 - x2 * y1
            if not num.zero(A): i = num.inv(A); key.append((1, num.key(B * i), num.key(C * i)))
            else: i = num.inv(B); key.append((0, 1, num.key(C * i)))
        lines.setdefault(tuple(key), set()).update((a, b))
    lines = [(k, frozenset(v)) for k, v in lines.items()]
    for k, pts in lines:
        if len(pts) >= 3:
            ps = sorted(pts, key=names.index)
            add("coll", "coll " + " ".join(ps), "%s are collinear" % ", ".join(map(_U, ps)), ps)
    def two(pts):
        ps = sorted(pts, key=names.index); return ps[0], ps[1]
    # --- directions: parallel and perpendicular lines
    def slope(k):
        return tuple(("inf" if a == 0 else b) for a, b, c in k)   # line a x + b y + c = 0 normalised: direction by b
    def perp_slope(k, SMx=SM):
        out = []
        for (num, _), (a, b, c) in zip(SMx, k):
            # normal (a, b) = (1, b) or (0, 1); direction (-b, a). Perpendicular direction is the normal.
            if a == 0: out.append(0 if not num.p else 0)        # horizontal normal... direction of (0,1)-normal line is (1,0): perp lines have b'=0
            else:
                # line with normal (1, b): its perpendiculars have normal (-b, 1) ~ (1, -1/b) or (0, 1) when b = 0
                out.append("inf" if (b == 0 or b == "0") else num.key(-num.inv(b) if num.p else -1 / Decimal(b)))
        return tuple(out)
    by_dir = {}
    for k, pts in lines: by_dir.setdefault(slope(k), []).append(pts)
    for d, ls in by_dir.items():
        if len(ls) >= 2:
            for l1, l2 in itertools.combinations(ls, 2):
                a, b = two(l1); c, d_ = two(l2)
                add("para", "para %s %s %s %s" % (a, b, c, d_), "%s%s ∥ %s%s" % (_U(a), _U(b), _U(c), _U(d_)), [a, b, c, d_])
    if SM[0][0].p:      # perpendiculars (exact samples only: the slope keys are residues)
        seen = set()
        for k, pts in lines:
            pk = perp_slope(k)
            for l2 in by_dir.get(pk, []):
                pair = frozenset([pts, l2])
                if pair in seen: continue
                seen.add(pair)
                a, b = two(pts); c, d_ = two(l2)
                add("perp", "perp %s %s %s %s" % (a, b, c, d_), "%s%s ⊥ %s%s" % (_U(a), _U(b), _U(c), _U(d_)), [a, b, c, d_])
    # --- circles: through three named points, or centred at a named point
    circles = {}
    def ckey(num, ox, oy, r2): return (num.key(ox), num.key(oy), num.key(r2))
    for a, b, c in itertools.combinations(names, 3):
        if time.time() - t0 > seconds: break
        key = []
        try:
            for num, P in SM:
                A, B, C = P[a], P[b], P[c]
                d = 2 * (A[0] * (B[1] - C[1]) + B[0] * (C[1] - A[1]) + C[0] * (A[1] - B[1]))
                i = num.inv(d)
                sa, sb, sc = A[0] * A[0] + A[1] * A[1], B[0] * B[0] + B[1] * B[1], C[0] * C[0] + C[1] * C[1]
                ox = (sa * (B[1] - C[1]) + sb * (C[1] - A[1]) + sc * (A[1] - B[1])) * i
                oy = (sa * (C[0] - B[0]) + sb * (A[0] - C[0]) + sc * (B[0] - A[0])) * i
                key.append(ckey(num, ox, oy, (A[0] - ox) * (A[0] - ox) + (A[1] - oy) * (A[1] - oy)))
        except ZeroDivisionError:
            continue
        circles.setdefault(tuple(key), {"on": set(), "center": None})["on"].update((a, b, c))
    for o in names:
        for a in names:
            if a == o: continue
            key = tuple(ckey(num, P[o][0], P[o][1], (P[a][0] - P[o][0]) ** 2 + (P[a][1] - P[o][1]) ** 2) for num, P in SM)
            c = circles.setdefault(key, {"on": set(), "center": None})
            c["on"].add(a); c["center"] = o
    for key, c in circles.items():
        on = sorted(c["on"], key=names.index)
        if c["center"] and len(on) >= 2:
            o = c["center"]
            for x, y in zip(on, on[1:]):
                add("cong", "cong %s %s %s %s" % (o, x, o, y), "%s%s = %s%s" % (_U(o), _U(x), _U(o), _U(y)), [o, x, y])
        if len(on) >= 4:
            add("cyclic", "cyclic " + " ".join(on), "%s are concyclic" % ", ".join(map(_U, on)), on, 1)
        if not c["center"] and len(on) >= 3:
            # the centre of a mined circle is a named point? (then it was found above) otherwise remember for aux points
            pass
    circ_list = [(k, c) for k, c in circles.items() if len(c["on"]) >= 4 or (c["center"] and len(c["on"]) >= 2) or len(c["on"]) == 3]
    # --- equal lengths (not from a common centre: those are above)
    seg_len = {}
    for a, b in itertools.combinations(names, 2):
        key = tuple(num.key((P[a][0] - P[b][0]) ** 2 + (P[a][1] - P[b][1]) ** 2) for num, P in SM)
        seg_len.setdefault(key, []).append((a, b))
    for key, segs in seg_len.items():
        if len(segs) < 2 or len(segs) > 8: continue
        for (a, b), (c, d) in itertools.combinations(segs, 2):
            if len({a, b, c, d}) == 3: continue          # shares an endpoint: the centre case above
            add("cong", "cong %s %s %s %s" % (a, b, c, d), "%s%s = %s%s" % (_U(a), _U(b), _U(c), _U(d)), [a, b, c, d])
    # --- midpoints
    for a, b in itertools.combinations(names, 2):
        k = []
        for num, P in SM:
            h = num.inv(2) if num.p else Decimal("0.5")
            k.append((num.key((P[a][0] + P[b][0]) * h), num.key((P[a][1] + P[b][1]) * h)))
        m = pkey.get(tuple(k))
        if m and m not in (a, b):
            add("midp", "coll %s %s %s, cong %s %s %s %s" % (a, m, b, a, m, m, b), "%s is the midpoint of %s%s" % (_U(m), _U(a), _U(b)), [a, b, m], 1)
    # --- angles between lines (eqangle), only among lines that meet the goal's points (else far too many)
    gl = [(k, pts) for k, pts in lines if pts & set(goal_pts)][:40]
    ang = {}
    for (k1, l1), (k2, l2) in itertools.permutations(gl, 2):
        if slope(k1) == slope(k2): continue
        a, b = two(l1); c, d = two(l2)
        key = []
        for num, P in SM:
            u = (P[b][0] - P[a][0], P[b][1] - P[a][1]); v = (P[d][0] - P[c][0], P[d][1] - P[c][1])
            cr, dt = v[0] * u[1] - v[1] * u[0], u[0] * v[0] + u[1] * v[1]
            key.append("inf" if num.zero(dt) else num.key(cr * num.inv(dt)))
        if all(x == "inf" for x in key): continue     # perpendicular: listed above
        ang.setdefault(tuple(key), []).append((a, b, c, d))
    lid = {}
    for k, pts in lines: lid[two(pts)] = k
    seen_eq = set()
    for key, prs in ang.items():
        if len(prs) < 2: continue
        for (a, b, c, d), (e, f, g, h) in list(itertools.combinations(prs, 2))[:6]:
            if {frozenset((a, b)), frozenset((c, d))} == {frozenset((e, f)), frozenset((g, h))}: continue
            # one angle equality has 8 spellings (swap the sides, swap the angles, exchange the middle lines)
            l1, l2, l3, l4 = lid.get((a, b)), lid.get((c, d)), lid.get((e, f)), lid.get((g, h))
            forms = [(l1, l2, l3, l4), (l3, l4, l1, l2), (l2, l1, l4, l3), (l4, l3, l2, l1),
                     (l1, l3, l2, l4), (l2, l4, l1, l3), (l3, l1, l4, l2), (l4, l2, l3, l1)]
            canon = min(repr(f_) for f_ in forms)
            if canon in seen_eq: continue
            seen_eq.add(canon)
            add("eqangle", "eqangle %s %s %s %s %s %s %s %s" % (a, b, c, d, e, f, g, h),
                "∠(%s%s, %s%s) = ∠(%s%s, %s%s)" % tuple(map(_U, (a, b, c, d, e, f, g, h))), [a, b, c, d, e, f, g, h])
    # --- tangency: line-circle and circle-circle, among the circles with 4+ points or a named centre
    big = []
    for key, c in circles.items():
        if len(c["on"]) >= 4 or (c["center"] and len(c["on"]) >= 2) or set(c["on"]) <= set(goal_pts) | set(c["on"]) and len(c["on"]) == 3 and len(set(c["on"]) & set(goal_pts)) >= 2:
            big.append((key, c))
    big = big[:40]
    def cname(c):
        on = sorted(c["on"], key=names.index)
        return ("(%s; %s)" % (_U(c["center"]), _U(on[0]))) if c["center"] else "(%s)" % "".join(map(_U, on[:3]))
    for (k, pts) in lines:
        if time.time() - t0 > seconds: break
        for ck, c in big:
            if len(pts & c["on"]) >= 2: continue
            ok = True
            for (num, P), (a, b, cc), (ox, oy, r2) in zip(SM, k, ck):
                if not num.p: ok = False; break
                a, b = (1, b) if a == 1 else (0, 1)
                v = (a * ox + b * oy + cc) ** 2 - r2 * (a * a + b * b)
                if v % num.p: ok = False; break
            if ok:
                x, y = two(pts)
                touch = [t for t in pts if t in c["on"]]
                pred = ("perp %s %s %s %s" % (c["center"], touch[0], x, y)) if (c["center"] and touch) else None
                add("tangent", pred, "line %s%s is tangent to circle %s" % (_U(x), _U(y), cname(c)), list(pts) + sorted(c["on"]), 2)
    for (k1, c1), (k2, c2) in itertools.combinations(big, 2):
        if len(c1["on"] & c2["on"]) >= 2: continue
        ok = True
        for (num, P), (x1, y1, r1), (x2, y2, r2) in zip(SM, k1, k2):
            if not num.p: ok = False; break
            d2 = (x1 - x2) ** 2 + (y1 - y2) ** 2
            if ((d2 - r1 - r2) ** 2 - 4 * r1 * r2) % num.p or d2 % num.p == 0: ok = False; break
        if ok:
            add("tangent", None, "circles %s and %s are tangent" % (cname(c1), cname(c2)), sorted(c1["on"]) + sorted(c2["on"]), 2)
    # --- concurrency: three named lines through one point that is not named
    meet = {}
    gl2 = [(k, pts) for k, pts in lines][:80]
    for (k1, l1), (k2, l2) in itertools.combinations(gl2, 2):
        if l1 & l2 or time.time() - t0 > seconds: continue
        key = []
        try:
            for (num, P), (a1, b1, c1), (a2, b2, c2) in zip(SM, k1, k2):
                if not num.p: raise ZeroDivisionError
                a1, b1 = (1, b1) if a1 == 1 else (0, 1); a2, b2 = (1, b2) if a2 == 1 else (0, 1)
                det = a1 * b2 - a2 * b1; i = num.inv(det)
                key.append((num.key((b1 * c2 - b2 * c1) * i), num.key((a2 * c1 - a1 * c2) * i)))
        except ZeroDivisionError:
            continue
        key = tuple(key)
        if key in pkey: continue
        meet.setdefault(key, set()).update([l1, l2])
    for key, ls in meet.items():
        if len(ls) >= 3:
            ls = sorted(ls, key=lambda l: sorted(names.index(x) for x in l))
            txt = ", ".join("%s%s" % tuple(map(_U, two(l))) for l in ls[:4])
            add("concur", None, "lines %s are concurrent" % txt, [x for l in ls[:4] for x in two(l)], 2)
    return L, {"lines": lines, "circles": circles, "names": names, "pkey": pkey, "SM": SM}

# ------------------------------------------------------------------ ranking and filtering
KIND_W = {"cyclic": 5, "perp": 4, "coll": 4, "tangent": 4, "concur": 4, "para": 3, "cong": 3, "midp": 3, "eqangle": 2, "eqratio": 1}

def _norm(pred):
    """A canonical form of an AG predicate string (for comparing with the facts)."""
    parts = pred.replace(",", " ").split()
    n, pts = parts[0], parts[1:]
    if n in ("coll", "cyclic"): return (n, frozenset(pts))
    if n in ("para", "perp", "cong"):
        return (n, frozenset([frozenset(pts[:2]), frozenset(pts[2:4])]))
    return (n, tuple(pts))

def rank(L, goal_pts, facts, known, from_goal=lambda p: False):
    fset = set()
    for f in facts:
        try: fset.add(_norm(f))
        except Exception: pass
    out = []
    for l in L:
        if l["pred"] and all(_norm(x.strip()) in fset for x in l["pred"].split(",")): continue
        g = len(set(l["points"]) & set(goal_pts))
        st = "unknown" if not l["pred"] else ("known" if known(l["pred"]) else "goal" if from_goal(l["pred"]) else "new")
        npts = len(set(l["points"]))
        score = KIND_W.get(l["kind"], 1) + 1.5 * min(g, 3) - 0.5 * npts + l["w"] + (6 if st == "new" else 3 if st == "unknown" else 0)
        out.append(dict(l, status=st, score=round(score, 2)))
    out.sort(key=lambda x: -x["score"])
    # not too many angle equalities: they come in families
    res, neq = [], 0
    for x in out:
        if x["kind"] == "eqangle":
            neq += 1
            if neq > 8: continue
        res.append(x)
    return res

def _job_names(job):
    import re
    names = list(job.get("points") or [])
    for line in job["construction"].splitlines():
        m = re.match(r"\s*(\w+)\s*=", line)
        if m and m.group(1) not in names and m.group(1) in (job.get("points") or [m.group(1)]): names.append(m.group(1))
    return names

def _closure_for(job, extra_facts=(), seconds=8):
    import ag_runner as ag
    j = dict(job); j["facts"] = ", ".join([x for x in [job.get("facts", "")] + list(extra_facts) if x])
    ctx, err = ag._prepare(j)
    if err: return None, None, err
    ddar, n2p, _ = ag._closure(ctx["names"], ctx["P"], ctx["preds"], seconds)
    return ddar, n2p, None

def _follows(ddar, n2p, pred):
    import ag_runner as ag
    try:
        return all(bool(ag._check(ddar, n2p, x.strip())[0]) for x in pred.split(",") if x.strip())
    except Exception:
        return False

def run_mine(job):
    """job: construction, points, facts, goals (or goal) [, aux, seconds, max_lemmas]."""
    t0 = time.time()
    goals = job.get("goals") or ([job["goal"]] if job.get("goal") else [])
    cons = job["construction"]
    facts = [x.strip() for x in (job.get("facts") or "").replace(";", ",").split(",") if x.strip()]
    pts = list(job.get("points") or [])
    for ax in job.get("aux") or []:
        cons += "\n" + ax["construction"]; facts += [x.strip() for x in (ax.get("facts") or "").split(",") if x.strip()]
        pts += [p for p in ax.get("points", []) if p not in pts]
    try:
        S, fixed, rigid = X.settle(cons, facts, 4, 3.0)
    except Exception as e:
        return {"status": "not_applicable", "message": "%s" % e}
    if not S.real or rigid:
        return {"status": "not_applicable", "message": "the facts hold only in the drawn figure" if rigid else "no figure"}
    goal_pts = sorted({p for g in goals for p in X.parse_pred(g)[1]})
    names = [p for p in pts if p in S.real[0]]
    L, geo = mine(S, names, goal_pts, facts, float(job.get("seconds", 4)))
    t1 = time.time()
    base = dict(job, construction=cons, points=pts, facts=", ".join(facts))
    ddar, n2p, err = _closure_for(base, seconds=float(job.get("closure_seconds", 8)))
    known = (lambda p: _follows(ddar, n2p, p)) if ddar else (lambda p: False)
    # relations that follow from the givens and the goal(s) restate the goal: not stepping stones
    gd, gn, _ = _closure_for(base, goals, seconds=float(job.get("closure_seconds", 8))) if goals else (None, None, None)
    from_goal = (lambda p: _follows(gd, gn, p)) if gd else (lambda p: False)
    R = rank(L, goal_pts, facts, known, from_goal)
    new = [x for x in R if x["status"] not in ("known", "goal")]
    mx = int(job.get("max_lemmas", 40))
    aux = aux_candidates(geo, goal_pts, new[:mx], int(job.get("max_aux", 12)))
    return {"status": "done", "exact": bool(S.mod), "lemmas": new[:mx], "known": len(R) - len(new), "total": len(R),
            "aux": aux, "seconds": round(time.time() - t0, 2), "mine_seconds": round(t1 - t0, 2)}

# ------------------------------------------------------------------ auxiliary points from the mined structure
def aux_candidates(geo, goal_pts, lemmas, limit=12):
    """Standard points (midpoints, feet, second intersections with the mined circles, intersections of mined lines,
    centres of mined circles, concurrency points), ranked by how many new relations they create with the figure
    and how many of them involve the points of the goal and of the hard lemmas."""
    names, SM, lines, circles, pkey = geo["names"], geo["SM"], geo["lines"], geo["circles"], geo["pkey"]
    hot = set(goal_pts)
    for l in lemmas[:10]: hot.update(l["points"])
    cands = []
    def c(kind, cons, facts, why, base):
        cands.append({"kind": kind, "construction": cons, "facts": facts, "why": why, "base": base})
    def two(pts):
        ps = sorted(pts, key=names.index); return ps[0], ps[1]
    seglist = [(a, b) for a, b in itertools.combinations([n for n in names if n in hot], 2)]
    for a, b in seglist:
        c("mid", "X = Mid(%s, %s)" % (a, b), "coll %s X %s, cong %s X X %s" % (a, b, a, b), "midpoint of %s%s" % (_U(a), _U(b)), [a, b])
    for p in names:
        if p not in hot: continue
        for k, pts in lines:
            if p in pts or not (pts & hot): continue
            a, b = two(pts)
            c("foot", "X = Foot(%s, %s, %s)" % (p, a, b), "coll %s %s X, perp %s X %s %s" % (a, b, p, a, b), "foot of the perpendicular from %s to %s%s" % (_U(p), _U(a), _U(b)), [p, a, b])
    for key, cc in circles.items():
        on = sorted(cc["on"], key=names.index)
        if len(on) < 3 and not cc["center"]: continue
        if not (set(on) & hot): continue
        ctr = cc["center"] or "Circumcenter(%s, %s, %s)" % tuple(on[:3])
        if not cc["center"] and len(on) >= 4:
            c("center", "X = Circumcenter(%s, %s, %s)" % tuple(on[:3]), "cong X %s X %s, cong X %s X %s" % (on[0], on[1], on[0], on[2]), "centre of circle (%s)" % "".join(map(_U, on[:3])), on[:3])
        for k, pts in lines:
            inter = pts & set(on)
            if len(inter) != 1 or not (pts & hot): continue
            p = next(iter(inter)); q = next(x for x in sorted(pts, key=names.index) if x != p)
            cf = ("cyclic %s %s %s X" % tuple(on[:3])) if not cc["center"] else "cong %s X %s %s" % (cc["center"], cc["center"], p)
            c("lc", "X = LCOther(%s, %s, %s, %s, %s)" % (p, q, ctr, p, p), "coll %s %s X, %s" % (p, q, cf),
              "second intersection of line %s%s with circle %s" % (_U(p), _U(q), "(%s)" % "".join(map(_U, on[:3])) if not cc["center"] else "(%s)" % _U(cc["center"])), [p, q] + on[:3])
    hl = [(k, pts) for k, pts in lines if pts & hot]
    for (k1, l1), (k2, l2) in itertools.combinations(hl[:30], 2):
        if l1 & l2: continue
        a, b = two(l1); cc_, d = two(l2)
        c("inter", "X = LL(%s, %s, %s, %s)" % (a, b, cc_, d), "coll %s %s X, coll %s %s X" % (a, b, cc_, d), "intersection of %s%s and %s%s" % (_U(a), _U(b), _U(cc_), _U(d)), [a, b, cc_, d])
    for p in [n for n in names if n in hot][:6]:
        for q in names:
            if q != p:
                c("refl", "X = ReflectPoint(%s, %s)" % (p, q), "coll %s %s X, cong %s %s %s X" % (p, q, p, q, q), "reflection of %s in %s" % (_U(p), _U(q)), [p, q])
    # score: relations of X with the figure, evaluated on the exact samples
    import exact_check as E
    out = []
    seen = set()
    for cd in cands[:900]:
        try:
            score, why = _aux_score(cd, geo, hot)
        except Exception:
            continue
        if score is None or score[1] in seen: continue
        seen.add(score[1])
        out.append(dict(cd, score=score[0], relations=why))
    out.sort(key=lambda x: -x["score"])
    return [{k: v for k, v in x.items() if k != "base"} for x in out[:limit]]

def _aux_score(cd, geo, hot):
    names, SM, lines, circles, pkey = geo["names"], geo["SM"], geo["lines"], geo["circles"], geo["pkey"]
    import ast as _a
    import exact_check as E
    # evaluate X in each sample from the named points
    node = _a.parse(cd["construction"]).body[0].value
    xs = []
    for num, P in SM:
        if num.p:
            E.M.P = num.p
            B = E.ModB(num.p, None, {})
            F = object.__new__(E.Figure); F.B = B; F.P = {k: (E.M(v[0], 1, 0), E.M(v[1], 1, 0)) for k, v in P.items()}; F.nums = {}; F.pts = {}
            try: x = F.ev(node)
            except E.Missing: return None, None
            xs.append((x[0].v, x[1].v))
        else:
            B = E.DecB(None, 0)
            F = object.__new__(E.Figure); F.B = B; F.P = dict(P); F.nums = {}; F.pts = {}
            x = F.ev(node); xs.append(x)
    key = tuple((num.key(x[0]), num.key(x[1])) for (num, _), x in zip(SM, xs))
    if key in pkey: return None, None            # an existing point
    rel = []
    sc = 0.0
    # on lines through two named points (other than its defining ones)
    base = set(cd["base"])
    for k, pts in lines:
        if len(pts & base) >= 2: continue
        ok = True
        for (num, P), (a, b, c), x in zip(SM, k, xs):
            a, b = (1, b) if a == 1 else (0, 1)
            if not num.zero(a * x[0] + b * x[1] + c): ok = False; break
        if ok:
            w = 2 + (1 if pts & hot else 0); sc += w; rel.append("on line " + "".join(map(_U, sorted(pts)[:3])))
    for k, cc in circles.items():
        if len(cc["on"]) < 3 and not cc["center"]: continue
        if len(cc["on"] & base) >= 3 or (cc["center"] and cc["center"] in base): continue
        ok = True
        for (num, P), (ox, oy, r2), x in zip(SM, k, xs):
            if not num.zero((x[0] - (ox if num.p is None else ox)) ** 2 + (x[1] - oy) ** 2 - r2): ok = False; break
        if ok:
            w = 3 + (1 if cc["on"] & hot else 0); sc += w; rel.append("on circle " + "".join(map(_U, sorted(cc["on"])[:4])))
    return (sc, key), rel[:6]

# ------------------------------------------------------------------ a synthetic proof through the lemmas
def run_chain(job):
    """For one goal: mine, then find lemmas that let DDAR prove the goal, and prove those from the givens.
    Returns steps [{lemma, by: ddar | aux | open}] and status: synthetic (every step by DDAR, maybe with an auxiliary
    point), lemmas (the goal follows from exactly-verified lemmas, some still open), none."""
    t0 = time.time()
    budget = float(job.get("seconds", 30))
    goal = job.get("goal") or (job.get("goals") or [None])[0]
    m = run_mine(dict(job, goals=[goal]))
    if m.get("status") != "done": return m
    lem = [l for l in m["lemmas"] if l["pred"] and l["status"] == "new"]
    base = dict(job)
    def proves(extra, sec=6):
        d, n2p, err = _closure_for(base, extra, seconds=sec)
        return bool(d) and _follows(d, n2p, goal)
    out = {"status": "none", "goal": goal, "lemmas": m["lemmas"][:20], "aux": m["aux"][:8], "steps": [], "mine_seconds": m["seconds"]}
    if proves([]):
        out.update(status="synthetic", steps=[], seconds=round(time.time() - t0, 2)); return out
    # the shortest prefix of the ranked lemmas that proves the goal (doubling, then bisection)
    preds = [l["pred"] for l in lem][:48]
    k, hit = 1, None
    while k <= len(preds) and time.time() - t0 < budget * 0.5:
        if proves(preds[:k]): hit = k; break
        k *= 2
    if hit is None and preds and time.time() - t0 < budget * 0.5 and proves(preds): hit = len(preds)
    if hit is None:
        out["seconds"] = round(time.time() - t0, 2); return out
    lo = hit // 2 if hit > 1 else 0
    while hit - lo > 1 and time.time() - t0 < budget * 0.6:
        mid = (lo + hit) // 2
        if proves(preds[:mid]): hit = mid
        else: lo = mid
    used = preds[:hit]
    for p in list(used):                      # drop the ones not needed
        if time.time() - t0 > budget * 0.75: break
        rest = [x for x in used if x != p]
        if rest and proves(rest): used = rest
    # prove the lemmas in order from the givens and the lemmas before them; open ones may need an auxiliary point
    steps, have = [], []
    for p in used:
        if time.time() - t0 > budget: steps.append({"lemma": p, "by": "open"}); have.append(p); continue
        d, n2p, err = _closure_for(base, have, seconds=6)
        if d and _follows(d, n2p, p):
            steps.append({"lemma": p, "by": "ddar"}); have.append(p); continue
        got = None
        for a in m["aux"][:6]:
            if time.time() - t0 > budget: break
            nm = next(n for n in ("x1", "x2", "x3", "x4", "x5") if n not in (job.get("points") or []))
            ax = {"construction": a["construction"].replace("X", nm),
                  "points": [nm], "facts": a["facts"].replace("X", nm)}
            d, n2p, err = _closure_for(dict(base, aux=list(base.get("aux") or []) + [ax]), have, seconds=5)
            if d and _follows(d, n2p, p): got = dict(ax, why=a["why"]); break
        if not got and time.time() - t0 < budget - 3:
            # the general auxiliary-point search of ag_runner, on this lemma as its goal
            import ag_runner as ag
            j = dict(base, goal=p.split(",")[0].strip(), facts=", ".join([base.get("facts", "")] + have), mode="auto",
                     seconds=min(10.0, budget - (time.time() - t0)), max_candidates=120)
            try:
                r = ag.run_auto(j)
                if r.get("status") == "proven" and all(_follows(*_closure_for(dict(base, aux=list(base.get("aux") or []) + r["aux"]), have, seconds=5)[:2], q)
                                                       for q in [p]):
                    got = dict(r["aux"][0])
            except Exception:
                pass
        steps.append({"lemma": p, "by": "aux", "aux": got} if got else {"lemma": p, "by": "open"})
        have.append(p)
    txt = {l["pred"]: l["text"] for l in lem}
    for s_ in steps: s_["text"] = txt.get(s_["lemma"], s_["lemma"])
    out["steps"] = steps
    out["status"] = "synthetic" if all(s_["by"] != "open" for s_ in steps) else "lemmas"
    out["seconds"] = round(time.time() - t0, 2)
    return out
