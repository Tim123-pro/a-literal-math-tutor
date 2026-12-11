# Lemma mining: relations among the points of a figure that hold in EVERY random figure of the construction
# (exact_check.Sampler), found by screening with floats and confirmed exactly (modulo p) or to 40 digits.
# The relations are written in the AlphaGeometry 2 language, so DDAR can use them as intermediate goals
# (lemma-by-lemma proofs, ag_runner mode "chain"), and they are given to Claude as private facts.
# Also: auxiliary points ranked by how many new relations they create.
import itertools, math, time
import numpy as np
import exact_check as ec

KIND_WEIGHT = {"perp": 3.0, "para": 2.0, "coll": 3.0, "cyclic": 4.0, "cong": 2.0, "midp": 3.0, "tangent": 4.0, "concur": 4.0,
               "eqratio": 1.0, "eqangle": 1.0, "center": 2.5}

def _key(v, tol):
    return tuple(int(round(x / tol)) for x in v)

class Lemmas:
    def __init__(self, S, figs, goal_pts, facts_canon, goals_canon):
        self.S, self.figs = S, figs
        self.names = list(S.names)
        self.idx = {n: i for i, n in enumerate(self.names)}
        self.X = np.array([[[float(F[n][0]), float(F[n][1])] for n in self.names] for F in figs])     # (f, n, 2)
        self.X = self.X / S.scale
        self.goal_pts = set(goal_pts)
        self.facts_canon, self.goals_canon = facts_canon, goals_canon
        self.out, self.seen = [], set()
        self.tol = 1e-8

    # -- bookkeeping
    def add(self, kind, pred, pts, say=None):
        c = canon(pred)
        if c is None or c in self.seen: return
        self.seen.add(c)
        self.out.append({"kind": kind, "pred": pred, "points": sorted(set(pts)), "say": say, "canon": c,
                         "in_facts": c in self.facts_canon, "is_goal": c in self.goals_canon})

    # -- families
    def lines(self):
        X, n = self.X, len(self.names)
        sets = []
        for i in range(n):
            for j in range(i + 1, n):
                d = X[:, j] - X[:, i]
                if np.min(np.linalg.norm(d, axis=1)) < 1e-9: continue
                rel = X - X[:, i][:, None, :]
                cr = np.abs(d[:, None, 0] * rel[:, :, 1] - d[:, None, 1] * rel[:, :, 0]) / np.linalg.norm(d, axis=1)[:, None]
                on = set(np.nonzero(np.all(cr < self.tol, axis=0))[0].tolist())
                s = frozenset(on | {i, j})
                if s not in sets: sets.append(s)
        self.line_sets = sets
        for s in sets:
            if len(s) >= 3:
                pts = [self.names[k] for k in sorted(s)]
                for tri in itertools.combinations(pts, 3):
                    self.add("coll", "coll %s %s %s" % tri, tri)

    def directions(self):
        X = self.X
        L = [sorted(s)[:2] for s in self.line_sets]
        self.line_of = [s for s in self.line_sets]
        ang = []
        for a, b in L:
            d = X[:, b] - X[:, a]
            ang.append(np.mod(np.arctan2(d[:, 1], d[:, 0]), np.pi))
        ang = np.array(ang)                    # (lines, f)
        self.line_dirs = (L, ang)
        nm = lambda k: (self.names[L[k][0]], self.names[L[k][1]])
        def same(k1, k2, off):
            d = np.mod(ang[k1] - ang[k2] - off + np.pi / 2, np.pi) - np.pi / 2
            return np.all(np.abs(d) < 1e-7)
        nL = len(L)
        for k1 in range(nL):
            for k2 in range(k1 + 1, nL):
                if same(k1, k2, 0):
                    a, b = nm(k1); c, d = nm(k2)
                    self.add("para", "para %s %s %s %s" % (a, b, c, d), (a, b, c, d))
                elif same(k1, k2, np.pi / 2):
                    a, b = nm(k1); c, d = nm(k2)
                    self.add("perp", "perp %s %s %s %s" % (a, b, c, d), (a, b, c, d))

    def lengths(self):
        X, n = self.X, len(self.names)
        segs = [(i, j) for i in range(n) for j in range(i + 1, n)]
        L = np.array([np.linalg.norm(X[:, j] - X[:, i], axis=1) for i, j in segs])      # (segs, f)
        self.segs, self.seglen = segs, L
        groups = {}
        for k, v in enumerate(L):
            if np.min(v) < 1e-9: continue
            groups.setdefault(_key(v, 1e-8), []).append(k)
        nm = lambda k: (self.names[segs[k][0]], self.names[segs[k][1]])
        for g in groups.values():
            for k1, k2 in itertools.combinations(g, 2):
                a, b = nm(k1); c, d = nm(k2)
                if not np.allclose(L[k1], L[k2], rtol=1e-8, atol=0): continue
                self.add("cong", "cong %s %s %s %s" % (a, b, c, d), (a, b, c, d))
        # midpoints
        for m in range(n):
            for i, j in segs:
                if m in (i, j): continue
                if np.all(np.linalg.norm(X[:, m] - (X[:, i] + X[:, j]) / 2, axis=1) < 1e-8):
                    a, b, c = self.names[i], self.names[m], self.names[j]
                    self.add("midp", "cong %s %s %s %s" % (a, b, b, c), (a, b, c), say="%s is the midpoint of %s%s" % (b.upper(), a.upper(), c.upper()))
        # centres: a point equidistant from 3 or more points
        self.centers = {}
        for o in range(n):
            ds = {}
            for p in range(n):
                if p == o: continue
                v = np.linalg.norm(X[:, p] - X[:, o], axis=1)
                if np.min(v) < 1e-9: continue
                ds.setdefault(_key(v, 1e-8), []).append(p)
            for g in ds.values():
                if len(g) >= 2:
                    self.centers.setdefault(o, []).append(g)

    def ratios(self, limit=4000):
        """Equal ratios of two segments with a common point (similar triangles, power of a point)."""
        X, segs, L = self.X, self.segs, self.seglen
        n = len(self.names)
        by_pt = {}
        for k, (i, j) in enumerate(segs):
            by_pt.setdefault(i, []).append(k); by_pt.setdefault(j, []).append(k)
        groups = {}
        cnt = 0
        for p, ks in by_pt.items():
            for k1, k2 in itertools.permutations(ks, 2):
                if np.min(L[k1]) < 1e-9 or np.min(L[k2]) < 1e-9: continue
                r = L[k1] / L[k2]
                if np.allclose(r, r[0], rtol=1e-9): continue          # a constant ratio: from the drawing, not a relation
                groups.setdefault(_key(np.log(r), 1e-8), []).append((k1, k2))
                cnt += 1
                if cnt > limit: break
        nm = lambda k: (self.names[segs[k][0]], self.names[segs[k][1]])
        made = 0
        for g in groups.values():
            if len(g) < 2: continue
            for (k1, k2), (k3, k4) in itertools.combinations(g, 2):
                if {k1, k2} == {k3, k4} or k1 == k3 or k2 == k4: continue
                a, b = nm(k1); c, d = nm(k2); e, f = nm(k3); g_, h = nm(k4)
                if not np.allclose(L[k1] * L[k4], L[k2] * L[k3], rtol=1e-8): continue
                self.add("eqratio", "eqratio %s %s %s %s %s %s %s %s" % (a, b, c, d, e, f, g_, h), (a, b, c, d, e, f, g_, h))
                made += 1
                if made > 400: return

    def angles(self):
        """Equal angles between lines that meet at a point of the figure."""
        L, ang = self.line_dirs
        n = len(self.names)
        groups = {}
        for k1 in range(len(L)):
            for k2 in range(len(L)):
                if k1 == k2: continue
                if not (set(L[k1]) & set(L[k2])): continue
                d = np.mod(ang[k1] - ang[k2], np.pi)
                if np.allclose(d, d[0], atol=1e-9): continue            # a fixed angle: from the drawing (or a right angle)
                groups.setdefault(_key(d, 1e-8), []).append((k1, k2))
        made = 0
        nm = lambda k: (self.names[L[k][0]], self.names[L[k][1]])
        for g in groups.values():
            for (k1, k2), (k3, k4) in itertools.combinations(g, 2):
                if len({k1, k2, k3, k4}) < 4: continue
                a, b = nm(k1); c, d = nm(k2); e, f = nm(k3); g_, h = nm(k4)
                self.add("eqangle", "eqangle %s %s %s %s %s %s %s %s" % (a, b, c, d, e, f, g_, h), (a, b, c, d, e, f, g_, h))
                made += 1
                if made > 300: return

    def circles(self):
        X, n = self.X, len(self.names)
        sets = []
        for i, j, k in itertools.combinations(range(n), 3):
            A, B, C = X[:, i], X[:, j], X[:, k]
            d = 2 * (A[:, 0] * (B[:, 1] - C[:, 1]) + B[:, 0] * (C[:, 1] - A[:, 1]) + C[:, 0] * (A[:, 1] - B[:, 1]))
            if np.min(np.abs(d)) < 1e-9: continue
            sa, sb, sc = (A ** 2).sum(1), (B ** 2).sum(1), (C ** 2).sum(1)
            O = np.stack([(sa * (B[:, 1] - C[:, 1]) + sb * (C[:, 1] - A[:, 1]) + sc * (A[:, 1] - B[:, 1])) / d,
                          (sa * (C[:, 0] - B[:, 0]) + sb * (A[:, 0] - C[:, 0]) + sc * (B[:, 0] - A[:, 0])) / d], axis=1)
            R = np.linalg.norm(A - O, axis=1)
            if np.max(R) > 50: continue
            dist = np.abs(np.linalg.norm(X - O[:, None, :], axis=2) - R[:, None]) / np.maximum(R[:, None], 1e-12)
            on = frozenset(np.nonzero(np.all(dist < 1e-8, axis=0))[0].tolist()) | {i, j, k}
            if not any(on == s_[0] for s_ in sets): sets.append((on, O, R))
        self.circle_sets = sets
        for on, O, R in sets:
            if len(on) >= 4:
                pts = [self.names[q] for q in sorted(on)]
                for quad in itertools.combinations(pts, 4):
                    self.add("cyclic", "cyclic %s %s %s %s" % quad, quad)

    def tangency(self):
        """A line of the figure tangent to a circle of the figure (circles through 4+ points, or with a centre)."""
        X = self.X
        circ = [(on, O, R) for on, O, R in self.circle_sets if len(on) >= 4]
        for o, groups in self.centers.items():
            for g in groups:
                R = np.linalg.norm(X[:, g[0]] - X[:, o], axis=1)
                circ.append((frozenset(g), X[:, o], R))
        L, _ = self.line_dirs
        for on, O, R in circ[:60]:
            for (a, b), whole in zip(L, self.line_of):
                if whole & on: continue          # a tangent at a named point is a right angle (perp lemmas)
                d = X[:, b] - X[:, a]
                dist = np.abs(d[:, 0] * (O[:, 1] - X[:, a, 1]) - d[:, 1] * (O[:, 0] - X[:, a, 0])) / np.linalg.norm(d, axis=1)
                if np.all(np.abs(dist - R) < 1e-8 * np.maximum(R, 1e-9)):
                    pts = [self.names[q] for q in sorted(on)][:3]
                    nm = (self.names[a], self.names[b])
                    self.text.append({"kind": "tangent", "say": "line %s%s is tangent to the circle (%s)" % (nm[0].upper(), nm[1].upper(), "".join(p.upper() for p in pts)), "points": sorted(set(pts) | set(nm))})

    def concurrency(self):
        """Three lines of the figure through one point that is not a named point."""
        X = self.X
        L = [sorted(s)[:2] for s in self.line_sets if len(s) >= 3]
        if len(L) < 3: return
        pts = {}
        for i, j in itertools.combinations(range(len(L)), 2):
            (a, b), (c, d) = L[i], L[j]
            u, v, w = X[:, b] - X[:, a], X[:, d] - X[:, c], X[:, c] - X[:, a]
            den = u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]
            if np.min(np.abs(den)) < 1e-9: continue
            k = (w[:, 0] * v[:, 1] - w[:, 1] * v[:, 0]) / den
            Pq = X[:, a] + k[:, None] * u
            if np.min(np.min(np.linalg.norm(X - Pq[:, None, :], axis=2), axis=1)) < 1e-7: continue
            pts.setdefault(_key(Pq.ravel(), 1e-7), set()).update([i, j])
        for ls in pts.values():
            if len(ls) >= 3:
                names = ["%s%s" % (self.names[L[q][0]].upper(), self.names[L[q][1]].upper()) for q in sorted(ls)]
                self.text.append({"kind": "concur", "say": "lines %s are concurrent" % ", ".join(names), "points": sorted({self.names[x] for q in ls for x in L[q]})})

def canon(pred):
    if not pred: return None
    parts = pred.split()
    n, p = parts[0], parts[1:]
    seg = lambda a, b: tuple(sorted((a, b)))
    if n in ("coll", "cyclic"): return (n, tuple(sorted(p)))
    if n in ("para", "perp"): return (n, tuple(sorted([seg(p[0], p[1]), seg(p[2], p[3])])))
    if n == "cong": return (n, tuple(sorted([seg(p[0], p[1]), seg(p[2], p[3])])))
    if n in ("eqratio", "eqangle"):
        a, b, c, d = seg(p[0], p[1]), seg(p[2], p[3]), seg(p[4], p[5]), seg(p[6], p[7])
        if n == "eqangle":
            return (n, tuple(sorted([(a, b), (c, d)])))
        # ab/cd = ef/gh  <=>  ab/ef = cd/gh  <=>  cd/ab = gh/ef ...
        forms = [((a, b), (c, d)), ((a, c), (b, d)), ((c, a), (d, b)), ((b, a), (d, c))]
        return (n, min(tuple(sorted(f)) for f in forms))
    return (n, tuple(p))

def _score(lm, goal_pts):
    s = KIND_WEIGHT.get(lm["kind"], 1.0)
    pts = set(lm["points"])
    s += 2.0 * len(pts & goal_pts)
    s -= 0.6 * max(0, len(pts) - 4)
    if lm["in_facts"]: s -= 100
    if lm["is_goal"]: s -= 50
    return s

def mine(job):
    t0 = time.time()
    names = list(job["points"])
    cons = job["construction"]
    facts = [f.strip() for f in (job.get("facts") or "").replace(";", ",").split(",") if f.strip()]
    for ax in job.get("aux") or []:
        cons += "\n" + ax["construction"]
        names += [n for n in ax["points"] if n not in names]
        facts += [f.strip() for f in (ax.get("facts") or "").split(",") if f.strip()]
    goals = list(job.get("goals") or [])
    try:
        S = ec.Sampler(cons, names, facts, seed=int(job.get("seed", 3))).prepare()
    except Exception as e:
        return {"status": "bad_construction", "message": ("%s: %s" % (type(e).__name__, e))[:200]}
    reals = S.real_samples(4)
    figs = [S.base.P] + reals
    goal_pts = set()
    for g in goals:
        try: goal_pts |= set(ec.parse_pred(g)[1])
        except Exception: pass
    M = Lemmas(S, figs, goal_pts, {canon(f) for f in facts}, {canon(g) for g in goals})
    M.text = []
    budget = float(job.get("seconds", 8))
    for step in ("lines", "directions", "lengths", "circles", "ratios", "angles", "tangency", "concurrency"):
        if time.time() - t0 > budget: break
        getattr(M, step)()
    # confirm exactly (or to 40 digits) and rank
    exacts = S.exact_samples(2) if S.exact else []
    kept = []
    for lm in M.out:
        lm["score"] = _score(lm, goal_pts)
    M.out.sort(key=lambda x: -x["score"])
    limit = int(job.get("max", 60))
    cap = {"eqangle": 10, "eqratio": 10, "cyclic": 14, "cong": 12, "perp": 14, "para": 10, "coll": 10, "midp": 6}
    per = {}
    for lm in M.out:
        if len(kept) >= limit: break
        if lm["in_facts"]: continue
        if per.get(lm["kind"], 0) >= cap.get(lm["kind"], 8): continue
        if not _confirm(S, lm["pred"], reals, exacts): continue
        per[lm["kind"]] = per.get(lm["kind"], 0) + 1
        lm["exact"] = bool(exacts)
        kept.append(lm)
        if time.time() - t0 > budget * 1.5: break
    for lm in kept: lm.pop("canon", None)
    return {"status": "mined", "lemmas": kept, "text": M.text[:12], "centers": {S.names[o]: [[S.names[q] for q in g] for g in gs] for o, gs in M.centers.items()},
            "samples": len(reals), "exact": bool(exacts), "rigid": not reals, "candidates": len(M.out), "seconds": round(time.time() - t0, 3)}

def _confirm(S, pred, reals, exacts):
    try:
        if exacts:
            return all(ec.residual(pred, F, ec.FpA())[0] for F in exacts)
        A = ec.RealA()
        for F in [S.base.P] + reals:
            r, _ = ec.residual(pred, F, A, S.scale)
            if r > ec.ZERO_REAL: return False
        return True
    except Exception:
        return False

# ------------------------------------------------------------------ auxiliary points ranked by what they unlock
def suggest_aux(job, centers, goal, k=8, pool=1500):
    """Standard auxiliary points (midpoints, feet, intersections, second intersections with circles whose centre is
    known or mined, reflections, parallelograms), ranked by the relations they create with the goal's points: new
    concyclic points, equal lengths from a goal point, collinearities. Returns [{construction, points, facts, why,
    unlocks}]."""
    import ag_runner as ag
    sub = dict(job, goal=goal, centers=centers)
    ctx, err = ag._prepare(sub)
    if err: return []
    P = ctx["P"]; names = list(P.keys())
    gp = set(ec.parse_pred(goal)[1])
    X = np.array([P[n] for n in names], float)
    ctr = X.mean(0); sc = max(float(np.max(np.linalg.norm(X - ctr, axis=1))), 1e-9)
    X = (X - ctr) / sc
    n = len(names)
    gw = np.array([1.0 if names[i] in gp else 0.0 for i in range(n)])
    # circles through three named points (at least one goal point among all the points they pass through)
    circ = []
    for i, j, l in itertools.combinations(range(n), 3):
        A, B, C = X[i], X[j], X[l]
        d = 2 * (A[0] * (B[1] - C[1]) + B[0] * (C[1] - A[1]) + C[0] * (A[1] - B[1]))
        if abs(d) < 1e-9: continue
        sa, sb, scc = A @ A, B @ B, C @ C
        O = np.array([(sa * (B[1] - C[1]) + sb * (C[1] - A[1]) + scc * (A[1] - B[1])) / d, (sa * (C[0] - B[0]) + sb * (A[0] - C[0]) + scc * (B[0] - A[0])) / d])
        R = float(np.linalg.norm(A - O))
        if R > 30: continue
        on = np.abs(np.linalg.norm(X - O, axis=1) - R) < 1e-8
        key = tuple(np.nonzero(on)[0])
        circ.append((key, O, R, float(gw[on].sum())))
    seen = set(); C2 = []
    for c in circ:
        if c[0] not in seen: seen.add(c[0]); C2.append(c)
    CO = np.array([c[1] for c in C2]) if C2 else np.zeros((0, 2)); CR = np.array([c[2] for c in C2]) if C2 else np.zeros(0)
    CG = np.array([c[3] for c in C2]) if C2 else np.zeros(0)
    D = np.linalg.norm(X[:, None, :] - X[None, :, :], axis=2)
    cands = ag.candidates(sub, P, ctx["preds"])[:pool]
    env0 = dict(ag.HELPERS); env0.update({nm: P[nm] for nm in names})
    out, pos = [], []
    for c in cands:
        env = dict(env0)
        try:
            exec(c["construction"], env); h = (np.array(env[c["name"]], float) - ctr) / sc
        except Exception:
            continue
        if not np.all(np.isfinite(h)) or np.linalg.norm(h) > 4: continue
        if np.min(np.linalg.norm(X - h, axis=1)) < 1e-6 or any(np.linalg.norm(h - q) < 1e-6 for q in pos): continue
        pos.append(h)
        defining = set(c["facts"].replace(",", " ").split()) & set(names)
        dm = np.array([names[i] in defining for i in range(n)])
        score, why = 0.0, []
        if len(CO):
            hit = np.abs(np.linalg.norm(CO - h, axis=1) - CR) < 1e-8
            for q in np.nonzero(hit)[0]:
                pts = [names[x] for x in C2[q][0]]
                if set(pts) <= defining: continue
                score += 1 + 2 * CG[q]; why.append("on the circle (%s)" % "".join(p.upper() for p in pts))
        dh = np.linalg.norm(X - h, axis=1)
        for x in range(n):
            if dm[x]: continue
            eq = np.nonzero((np.abs(D[x] - dh[x]) < 1e-8) & (np.arange(n) != x))[0]
            if len(eq):
                score += (3 if gw[x] else 1); why.append("%s%s = %s%s" % (names[x].upper(), "*", names[x].upper(), names[eq[0]].upper()))
        U = X - h
        cr = np.abs(np.outer(U[:, 0], U[:, 1]) - np.outer(U[:, 1], U[:, 0]))
        hit = np.triu(cr < 1e-8, 1) & ~np.outer(dm, dm)
        for a, b in zip(*np.nonzero(hit)):
            score += 1 + gw[a] + gw[b]; why.append("on line %s%s" % (names[a].upper(), names[b].upper()))
        out.append((score, c, why))
    out.sort(key=lambda t: -t[0])
    res = []
    for score, c, why in out[:k]:
        nice = c["name"]
        res.append({"construction": c["construction"], "points": c["points"], "facts": c["facts"], "why": c["why"], "unlocks": why[:6], "score": round(score, 1)})
    return res

def general(job):
    """One call for the geometry stage: exact check of every goal, mined lemmas, auxiliary points for the open goals."""
    t0 = time.time()
    chk = ec.check(job)
    if chk.get("status") != "checked":
        return {"status": chk.get("status"), "message": chk.get("message"), "check": chk}
    m = mine(dict(job, max=int(job.get("max_lemmas", 40))))
    aux = {}
    if m.get("status") == "mined":
        for g in job.get("open") or []:
            if time.time() - t0 > float(job.get("seconds", 20)): break
            try: aux[g] = suggest_aux(job, m.get("centers") or {}, g, k=int(job.get("max_aux", 10)))
            except Exception: aux[g] = []
    return {"status": "done", "check": chk, "mine": m, "aux": aux, "seconds": round(time.time() - t0, 2)}
