"""Polynomial inequalities on simple regions, proved in exact integer arithmetic (step E3).

Two classical methods, one engine:
* successive difference substitution, for positive variables: the region x1, ..., xn >= 0 is cut again and again along
  xi = xj; in the half xi >= xj write xi = xj + d, d >= 0. When every coefficient is non-negative the piece is done.
* Bernstein form with subdivision, for variables in intervals: x in [lo, hi] is x = (lo*v + hi*u)/(u + v) with
  u, v >= 0, and the coefficients in u, v are (up to positive binomials) the Bernstein coefficients. The cut u = v and
  its repetitions subdivide the interval at rational points.
So both are: a polynomial F, homogeneous in each BLOCK of non-negative variables, and a binary tree of cuts inside blocks.

prove(num, syms, cons) finds the region (positive cone, simplex, ordered variables, box), searches a tree, and has the
finished certificate re-checked by check(), which shares no code with the search: every leaf is compared with the
original polynomial by one exact big-integer evaluation (Kronecker substitution).
Returns {"status": "proven", ...}, {"status": "false", "point": {symbol: Rational}} (exact point) or None.
The idea of using these two methods comes from IneqAgent (arXiv 2610.20681); the code is written from the mathematics."""
import itertools, math, time
from fractions import Fraction as Fr
import sympy as sp

MAX_LEAVES = 1500
MAX_DEPTH = 40
MAX_TERMS = 4000


# ------------------------------------------------------------------------------------------------ the region
def _row(e, syms):
    """Linear expression -> [coefficients..., constant] as Fractions, or None."""
    try: P = sp.Poly(sp.expand(e), *syms)
    except Exception: return None
    if P.total_degree() != 1: return None
    row = [Fr(0)] * (len(syms) + 1)
    for m, c in P.terms():
        if not c.is_Rational: return None
        row[m.index(1) if any(m) else -1] = Fr(int(c.p), int(c.q))
    return row

def _inverse(A):
    n = len(A)
    M = [list(r) + [Fr(int(i == j)) for j in range(n)] for i, r in enumerate(A)]
    for c in range(n):
        p = next((r for r in range(c, n) if M[r][c]), None)
        if p is None: return None
        M[c], M[p] = M[p], M[c]
        d = M[c][c]; M[c] = [v / d for v in M[c]]
        for r in range(n):
            if r != c and M[r][c]:
                k = M[r][c]; M[r] = [a - k * b for a, b in zip(M[r], M[c])]
    return [r[n:] for r in M]

def _ints(rows):
    """Scale a list of rational rows by one common positive factor to coprime integers."""
    L = math.lcm(*[v.denominator for r in rows for v in r])
    R = [[int(v * L) for v in r] for r in rows]
    g = math.gcd(*[v for r in R for v in r]) or 1
    return [[v // g for v in r] for r in R]

def regions(syms, cons, homogeneous):
    """Parametrisations of the region (or of a larger one) by blocks of non-negative variables.
    Each: {blocks: [size...], num: {i: (block, int row)}, den: [int row or None per block], exact: bool,
    open: [for each u: is u > 0 at every point of the region]}."""
    n = len(syms); rows = []; every = True; pos = set()          # pos: the rows known to be > 0
    for i, s in enumerate(syms):
        if s.is_positive or s.is_nonnegative: rows.append([Fr(int(i == j)) for j in range(n)] + [Fr(0)])
        if s.is_positive: pos.add(tuple(rows[-1]))
    for e, op in cons:
        r = _row(e, syms) if op in (">", ">=", "<", "<=") else None
        if r is None: every = False; continue
        if op in ("<", "<="): r = [-v for v in r]
        if op in (">", "<"): pos.add(tuple(r))
        if r not in rows: rows.append(r)
    if any(s.is_integer for s in syms): every = False
    out = []
    # a box: every constraint has one variable
    single = [r for r in rows if sum(1 for v in r[:n] if v) == 1]
    lo, hi = [None] * n, [None] * n
    def is_open(i, bound, sign): return any(r[i] * sign > 0 and -r[n] / r[i] == bound and tuple(r) in pos for r in single if r[i])
    for r in single:
        i = next(j for j in range(n) if r[j]); b = -r[n] / r[i]
        if r[i] > 0: lo[i] = b if lo[i] is None else max(lo[i], b)
        else: hi[i] = b if hi[i] is None else min(hi[i], b)
    if any(a is not None and b is not None and a >= b for a, b in zip(lo, hi)): return []
    # one block: as many independent linear constraints as dimensions, the others follow from them
    def cone(R, m):
        found = []
        for sub in itertools.islice(itertools.combinations(R, m), 300):
            inv = _inverse(sub)
            if inv is None: continue
            implied = all(sum(a * b for a, b in zip(r, col)) >= 0 for r in R for col in zip(*inv))
            found.append((not implied, inv, sub))
        found.sort(key=lambda t: t[0])
        return found[:1] if found and not found[0][0] else found[:2]
    use = [r for r in rows if any(r[:n])]
    if homogeneous and len(use) >= n and all(r[n] == 0 for r in use):
        for bad, inv, sub in cone([r[:n] for r in use], n):
            M = _ints(inv)
            out.append({"blocks": [n], "num": {i: (0, M[i]) for i in range(n)}, "den": [None], "exact": every and not bad,
                        "open": [tuple(r + [Fr(0)]) in pos for r in sub]})
    elif len(use) >= n:
        T = [Fr(0)] * n + [Fr(1)]
        pos.add(tuple(T))
        for bad, inv, sub in cone(use + [T], n + 1):
            M = _ints(inv)
            if not all(v >= 0 for v in M[n]): continue
            out.append({"blocks": [n + 1], "num": {i: (0, M[i]) for i in range(n)}, "den": [M[n]], "exact": every and not bad,
                        "open": [tuple(r) in pos for r in sub]})
    if n >= 1 and all(a is not None or b is not None for a, b in zip(lo, hi)) and any(a is not None and b is not None for a, b in zip(lo, hi)):
        num, den, opn = {}, [], []
        for i in range(n):
            if lo[i] is None: a, b, d = [-Fr(1), hi[i]], None, [Fr(0), Fr(1)]; opn += [is_open(i, hi[i], -1), True]
            elif hi[i] is None: a, b, d = [Fr(1), lo[i]], None, [Fr(0), Fr(1)]; opn += [is_open(i, lo[i], 1), True]
            else: a, b, d = [hi[i], lo[i]], None, [Fr(1), Fr(1)]; opn += [is_open(i, lo[i], 1), is_open(i, hi[i], -1)]
            M = _ints([a, d]); num[i] = (i, M[0]); den.append(M[1])
        out.append({"blocks": [2] * n, "num": num, "den": den, "exact": every and len(single) == len(rows), "open": opn})
    out.sort(key=lambda g: not g["exact"])
    return out


# ------------------------------------------------------------------------------------------------ search
def _mul(p, q):
    r = {}
    for a, c in p.items():
        for b, d in q.items():
            k = tuple(x + y for x, y in zip(a, b)); r[k] = r.get(k, 0) + c * d
    return {k: v for k, v in r.items() if v}

def _pull_back(terms, reg):
    """F(u) = P(x(u)) * (denominators): an integer form, homogeneous of degree deg[b] in block b."""
    N = sum(reg["blocks"]); off = [sum(reg["blocks"][:b]) for b in range(len(reg["blocks"]))]
    def form(b, row):
        return {tuple(int(k == off[b] + j) for k in range(N)): v for j, v in enumerate(row) if v}
    one = {(0,) * N: 1}; pows = {}
    def power(key, base, e):
        got = pows.setdefault(key, [one])
        while len(got) <= e: got.append(_mul(got[-1], base))
        return got[e]
    nums = {i: form(b, r) for i, (b, r) in reg["num"].items()}
    dens = [form(b, r) if r else None for b, r in enumerate(reg["den"])]
    inb = [[i for i, (b, _r) in reg["num"].items() if b == k] for k in range(len(reg["blocks"]))]
    deg = [max(sum(m[i] for i in I) for m, _c in terms) for I in inb]
    F = {}
    for m, c in terms:
        t = {(0,) * N: c}
        for i, e in enumerate(m):
            if e: t = _mul(t, power(("n", i), nums[i], e))
        for b, d in enumerate(dens):
            k = deg[b] - sum(m[i] for i in inb[b])
            if k:
                if d is None: return None, None
                t = _mul(t, power(("d", b), d, k))
        for k, v in t.items(): F[k] = F.get(k, 0) + v
    F = {k: v for k, v in F.items() if v}
    return F, deg

def _shift(F, i, j):
    """x_i -> x_i + x_j (the half x_i >= x_j, x_i = x_j + d)."""
    out = {}
    for m, c in F.items():
        e = m[i]
        if not e:
            out[m] = out.get(m, 0) + c; continue
        L = list(m); f = m[j]
        for k in range(e + 1):
            L[i] = e - k; L[j] = f + k
            t = tuple(L); out[t] = out.get(t, 0) + c * math.comb(e, k)
    return {k: v for k, v in out.items() if v}

def _search(F, reg, deg, deadline, max_leaves, rule=0):
    """Tree: ("leaf", F) or (i, j, tree for x_i >= x_j, tree for x_j >= x_i). Returns ("proof", tree, leaves),
    ("negative", path, vertex) or None (a cap)."""
    N = sum(reg["blocks"]); pairs = []; o = 0
    for b in reg["blocks"]:
        pairs += list(itertools.combinations(range(o, o + b), 2)); o += b
    verts = []; o = 0; choice = []
    for b in reg["blocks"]: choice.append(range(o, o + b)); o += b
    for pick in itertools.product(*choice):
        m = [0] * N
        for b, i in enumerate(pick): m[i] = deg[b]
        verts.append((tuple(m), pick))
    leaves = [0]; fact = [math.factorial(k) for k in range(max(deg) + 1)]
    class Cap(Exception): pass
    class Neg(Exception): pass
    def go(F, depth, path):
        neg = [(m, c) for m, c in F.items() if c < 0]
        if not neg:
            leaves[0] += 1; return ("leaf", F)
        for m, pick in verts:
            if F.get(m, 0) < 0: raise Neg(path, pick)
        if depth >= MAX_DEPTH or leaves[0] + 1 >= max_leaves or len(F) > MAX_TERMS or time.perf_counter() > deadline: raise Cap()
        # cut the pair of variables that carries the most negative weight; the weight of a coefficient is its Bernstein
        # coefficient (coefficient / multinomial), so large multinomials don't mislead the choice. Rule 1, tried when rule 0
        # hits a cap, goes by the size of the exponents and prefers terms on an edge (only a cut of that edge repairs them)
        score = {}
        for m, c in neg:
            w = -c
            if rule: w = (1 + math.log2(w)) * (8 if sum(1 for e in m if e) <= len(deg) + 1 else 1)
            else:
                for e in m: w *= fact[e]
            for i, j in pairs:
                if m[i] and m[j]: score[(i, j)] = score.get((i, j), 0) + (w * m[i] * m[j] if rule else w)
        if not score: raise Cap()
        i, j = max(score, key=lambda p: (score[p], -p[0], -p[1]))
        return (i, j, go(_shift(F, i, j), depth + 1, path + [(i, j)]), go(_shift(F, j, i), depth + 1, path + [(j, i)]))
    try:
        T = go(F, 0, [])
    except Cap: return None
    except Neg as e: return ("negative", e.args[0], e.args[1])
    return ("proof", T, leaves[0])


# ------------------------------------------------------------------------------------------------ independent check
def _matrix(path, N):
    """Columns: where the unit vectors of the piece go. x_i -> x_i + x_j means column j += column i."""
    cols = [[int(r == c) for r in range(N)] for c in range(N)]
    for i, j in path: cols[j] = [a + b for a, b in zip(cols[j], cols[i])]
    return cols

def check(terms, reg, tree, deadline=None, want_strict=False):
    """Re-check a certificate from the ORIGINAL polynomial: (1) the tree cuts a block into x_i >= x_j and x_j >= x_i
    each time, so the leaves cover everything; (2) each leaf form equals the original polynomial on its piece (both
    sides at one big-integer point that separates all coefficients); (3) no leaf coefficient is negative.
    Returns (number of leaves, strict) or None; strict (only looked at when want_strict): F > 0 on the whole region. For that, each
    set S of piece variables that can be the non-zero ones at a point of the region needs a positive term inside S."""
    blocks = reg["blocks"]; N = sum(blocks); which = [b for b, k in enumerate(blocks) for _ in range(k)]
    start = [sum(blocks[:b]) for b in range(len(blocks))]
    inb = [[i for i in reg["num"] if reg["num"][i][0] == b] for b in range(len(blocks))]
    deg = [max(sum(m[i] for i in I) for m, _c in terms) for I in inb]
    if any(d is not None and min(d) < 0 for d in reg["den"]): return None
    count, strict = 0, want_strict
    keep = [k for k in range(N) if k not in start]            # one variable of each block is set to 1
    stack = [(tree, [])]
    while stack:
        node, path = stack.pop()
        if deadline and time.perf_counter() > deadline: return None
        if node[0] != "leaf":
            i, j, A, B = node
            if not (0 <= i < N and 0 <= j < N and i != j and which[i] == which[j]): return None
            stack.append((A, path + [(i, j)])); stack.append((B, path + [(j, i)])); continue
        Q = node[1]; count += 1
        for m, c in Q.items():
            if c < 0 or len(m) != N or min(m) < 0: return None
            for b, k in enumerate(blocks):
                if sum(m[start[b]:start[b] + k]) != deg[b]: return None
        cols = _matrix(path, N)
        def value(z, absolute):
            y = [sum(cols[c][r] * z[c] for c in range(N)) for r in range(N)]
            f = abs if absolute else (lambda v: v)
            def lin(b, row): return sum(f(a) * y[start[b] + q] for q, a in enumerate(row))
            xs = {i: lin(b, row) for i, (b, row) in reg["num"].items()}
            ds = [None if d is None else lin(b, d) for b, d in enumerate(reg["den"])]
            tot = 0
            for m, c in terms:
                t = f(c)
                for i, e in enumerate(m):
                    if e: t *= xs[i] ** e
                for b in range(len(blocks)):
                    k = deg[b] - sum(m[i] for i in inb[b])
                    if k:
                        if ds[b] is None: return None
                        t *= ds[b] ** k
                tot += t
            return tot
        bound = value([1] * N, True)
        if bound is None: return None
        bits = (2 * (bound + max(Q.values(), default=0)) + 1).bit_length() + 1
        z = [1] * N; expo = [0] * N; w = 1
        for k in keep:
            expo[k] = w; z[k] = 1 << (bits * w); w *= max(deg) + 1
        if value(z, False) != sum(c << (bits * sum(e * x for e, x in zip(m, expo))) for m, c in Q.items()): return None
        if strict:
            supp = {frozenset(k for k in range(N) if m[k]) for m, c in Q.items() if c > 0}
            for k in range(1, 2 ** N):
                S = frozenset(c for c in range(N) if k >> c & 1)
                if any(not S & set(range(q, q + w_)) for q, w_ in zip(start, blocks)): continue
                if any(o and not any(cols[c][r] for c in S) for r, o in enumerate(reg["open"])): continue
                if not any(t <= S for t in supp): strict = False; break
    return count, strict


# ------------------------------------------------------------------------------------------------ front end
def _point(reg, path, pick, terms, syms, positive):
    """The exact point of a negative vertex; moved slightly inside when a variable has to be > 0."""
    N = sum(reg["blocks"]); cols = _matrix(path, N); start = [sum(reg["blocks"][:b]) for b in range(len(reg["blocks"]))]
    base = [sum(cols[i][r] for i in pick) for r in range(N)]; inner = [sum(c[r] for c in cols) for r in range(N)]
    for k in [None] + list(range(3, 200, 4)):
        y = [Fr(v) for v in base] if k is None else [v + Fr(w, 2 ** k) for v, w in zip(base, inner)]
        def lin(b, row): return sum(a * y[start[b] + q] for q, a in enumerate(row))
        ds = [Fr(1) if d is None else lin(b, d) for b, d in enumerate(reg["den"])]
        if any(d <= 0 for d in ds): continue
        x = [Fr(lin(b, row)) / ds[b] for _i, (b, row) in sorted(reg["num"].items())]
        if any(p and v <= 0 for p, v in zip(positive, x)): continue
        if sum(c * math.prod(v ** e for v, e in zip(x, m) if e) for m, c in terms) < 0:
            return {s: sp.Rational(v.numerator, v.denominator) for s, v in zip(syms, x)}
    return None

def _factors(P, syms):
    """Drop factors that cannot change the sign (even powers; polynomials with only non-negative coefficients when all
    variables are non-negative). Returns (rest, dropped)."""
    nonneg = all(s.is_positive or s.is_nonnegative for s in syms)
    try: c, fs = sp.factor_list(P)
    except Exception: return P, []
    rest, dropped = sp.Poly(sp.sign(c), *syms, domain="QQ"), []
    for f, e in fs:
        if e >= 2: dropped.append((f.as_expr(), e - e % 2))
        if e % 2:
            if nonneg and (all(a > 0 for a in f.coeffs()) or all(a < 0 for a in f.coeffs())):
                dropped.append((f.as_expr(), 1))
                if f.coeffs()[0] < 0: rest = -rest
            else: rest = rest * f
    return rest, dropped

def _text(reg, res, terms, syms, dropped, tree):
    names = [str(s) for s in syms]; N = sum(reg["blocks"]); leaves = res[0]
    P = sum(sp.Integer(c) * sp.prod([s ** e for s, e in zip(syms, m)]) for m, c in terms)
    out = ["It is enough to show P >= 0 for P = %s." % sp.sstr(P)]
    if dropped: out.append("(Factors that are never negative were left out: %s.)" % ", ".join("(%s)^%d" % (sp.sstr(f), e) if e > 1 else sp.sstr(f) for f, e in dropped))
    box = len(reg["blocks"]) > 1 or (len(syms) == 1 and reg["den"][0])
    us = sp.symbols("u1:%d" % (N + 1), nonnegative=True); start = [sum(reg["blocks"][:b]) for b in range(len(reg["blocks"]))]
    def lin(b, row): return sum(a * us[start[b] + q] for q, a in enumerate(row))
    par = ["%s = %s" % (names[i], sp.sstr(lin(b, r) / lin(b, reg["den"][b]) if reg["den"][b] else lin(b, r))) for i, (b, r) in sorted(reg["num"].items())]
    out.append("Write %s with all u >= 0; every point of the region has this form. After multiplying by the positive denominators P becomes a polynomial in the u's." % ", ".join(par))
    if leaves == 1: out.append("All its coefficients are non-negative, so P >= 0.")
    else:
        out.append("Cut into %d cases by comparing two variables at a time (if ui >= uj put ui = uj + d with d >= 0, and so on): in every case all coefficients are non-negative, so P >= 0." % leaves)
        if leaves <= 8:
            cases = []
            def walk(t, path):
                if t[0] == "leaf":
                    cols = _matrix(path, N); d = sp.symbols("d1:%d" % (N + 1), nonnegative=True)
                    cases.append(", ".join("u%d = %s" % (r + 1, sp.sstr(sum(cols[c][r] * d[c] for c in range(N)))) for r in range(N)))
                else: walk(t[2], path + [(t[0], t[1])]); walk(t[3], path + [(t[1], t[0])])
            walk(tree, [])
            out.append("The cases (all d >= 0): " + " | ".join(cases) + ".")
    return " ".join(out), ("bernstein" if box else "difference_substitution")

def prove(num, syms, cons=(), deadline=None, max_leaves=MAX_LEAVES, strict=False):
    """num >= 0 (> 0 when strict) for all syms in the region given by their signs and cons [(expr, op) meaning expr op 0].
    Constraints that are not linear are left out: that can only make the region larger, so a proof stays a proof;
    a counterexample is only reported when the region is described exactly."""
    deadline = deadline or time.perf_counter() + 2.0
    syms = list(syms)
    if not syms or len(syms) > 5: return None
    try: P = sp.Poly(num, *syms, domain="QQ")
    except Exception: return None
    if P.is_zero or P.total_degree() == 0 or P.total_degree() > 40 or len(P.terms()) > 400: return None
    dropped = []
    if not strict and P.total_degree() <= 24: P, dropped = _factors(P, syms)
    if P.total_degree() == 0: return None                    # constant sign: the cheap certificates do that
    P = P.clear_denoms(convert=True)[1]
    terms = [(m, int(c)) for m, c in P.terms()]
    regs = regions(syms, [c for c in cons if c[1] != "=="], P.is_homogeneous)
    if any(op == "==" or op == "!=" for _e, op in cons):
        for g in regs: g["exact"] = False
    for k, reg in enumerate(regs):
        if time.perf_counter() > deadline: return None
        F, deg = _pull_back(terms, reg)
        if not F: continue
        end = deadline if k == len(regs) - 1 else time.perf_counter() + (deadline - time.perf_counter()) / 2
        got = None
        for rule in (0, 1):
            if not got: got = _search(F, reg, deg, time.perf_counter() + 0.4 * (end - time.perf_counter()), max_leaves, rule)
        if not got: continue
        if got[0] == "negative":
            if not reg["exact"]: continue
            pt = _point(reg, got[1], got[2], terms, syms, [bool(s.is_positive) for s in syms])
            if pt: return {"status": "false", "point": pt}
            continue
        res = check(terms, reg, got[1], deadline, strict)
        if res is None or res[0] != got[2] or (strict and not res[1]): continue
        text, kind = _text(reg, res, terms, syms, dropped, got[1])
        return {"status": "proven", "certificate": kind, "leaves": res[0], "strict": res[1], "text": text,
                "terms": terms, "region": reg, "tree": got[1]}
    return None
