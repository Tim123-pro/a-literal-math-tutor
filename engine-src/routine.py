"""Routine exam problems solved and WRITTEN by the engine, without a Claude call (step E4).

run(job): job["parts"] = tasks read from the problem text by src/js/03c-routine.js (every word of the text accounted for).
Each part gives lines of an answer-key solution in Vietnamese or English, and an answer. Three rules keep it honest:
* a form that no template covers exactly raises No -> the whole problem goes to Claude as before;
* every answer is checked again by a different route (check_*: the general solver, or exact / 40-digit substitution);
* if one part fails, nothing is shown from the others.
Line format: (text, graded) with graded = True where a graded step ends."""
import random, re, time
import sympy as sp

class No(Exception):
    """Not a routine form."""

T = {}
def _say(vi, en, *a): return (vi if T["vi"] else en) % a
def L(e): return sp.latex(e)
def num(v): return sp.radsimp(sp.sqrtdenest(sp.simplify(v)))
def m(s): return "$" + s + "$"
IFF = "\\Leftrightarrow "
def signed(v): return "\\left(" + L(v) + "\\right)" if v.is_Add or v.could_extract_minus_sign() else L(v)
def total(vals):
    """a + b - c, without brackets around negative terms."""
    out = L(vals[0])
    for v in vals[1:]: out += " - " + L(-v) if v.could_extract_minus_sign() and not v.is_Add else " + " + (L(v) if not v.could_extract_minus_sign() else "\\left(" + L(v) + "\\right)")
    return out

def parse(s, names):
    loc = {n: sp.Symbol(n, real=True) for n in names}
    loc.update(root=lambda a, n: sp.real_root(a, n), sqrt=sp.sqrt, Abs=sp.Abs, pi=sp.pi)
    e = sp.sympify(s, locals=loc)
    if not isinstance(e, sp.Expr) or not {str(q) for q in e.free_symbols} <= set(names): raise No("unknown symbol")
    return e

def raw(s, names):
    """The expression as written, nothing simplified (for its denominators and for showing it)."""
    loc = {n: sp.Symbol(n, real=True) for n in names}
    return sp.parse_expr(s, local_dict=loc, evaluate=False)

def rational_poly(e, x):
    try: P = sp.Poly(sp.expand(e), x)
    except Exception: raise No("not a polynomial")
    if any(c.has(sp.zoo, sp.nan) for c in P.all_coeffs()): raise No("bad")
    return P

def clear(P, x):
    """Integer coefficients, positive leading one (only when they are rational)."""
    if all(c.is_Rational for c in P.all_coeffs()):
        P = P.clear_denoms(convert=True)[1].primitive()[1]
        P = sp.Poly(P.as_expr(), x)
        if P.LC() < 0: P = -P
    return P

def set_line(vals, what=None):
    what = what or _say("Vậy tập nghiệm của phương trình là ", "Therefore the solution set is ")
    return (what + m("S = " + ("\\varnothing" if not vals else "\\left\\{" + ";\\ ".join(L(v) for v in vals) + "\\right\\}")) + ".", True)

# ------------------------------------------------------------------------------------------------ one unknown
def quadratic(P, x, name=None):
    """Lines and real roots (distinct) of a polynomial of degree 1 or 2."""
    X = L(x); out = []
    if P.degree() == 1:
        a, b = P.all_coeffs(); r = num(-b / a)
        return [(m(IFF + X + " = " + L(r)), True)], [r]
    a, b, c = P.all_coeffs(); eq = L(P.as_expr()) + " = 0"
    if c == 0 and b != 0:
        r = num(-b / a)
        return [(m(IFF + L(sp.Mul(x, a * x + b, evaluate=False)) + " = 0"), False), (m(IFF + X + " = 0") + _say(" hoặc ", " or ") + m(X + " = " + L(r)), True)], [sp.Integer(0), r]
    if b == 0:
        q = num(-c / a)
        if q < 0: return [(m(IFF + X + "^2 = " + L(q) + " < 0") + _say(" (vô lí)", " (impossible)"), True)], []
        if q == 0: return [(m(IFF + X + " = 0"), True)], [sp.Integer(0)]
        r = num(sp.sqrt(q)); return [(m(IFF + X + "^2 = " + L(q) + " " + IFF + X + " = \\pm " + L(r)), True)], [r, -r]
    if sp.expand(a + b + c) == 0:
        r = num(c / a); out = [(_say("Phương trình %s có ", "The equation %s has ", m(eq)) + m("a + b + c = %s + %s + %s = 0" % (L(a), signed(b), signed(c))), False)]
        roots = [sp.Integer(1)] + ([r] if r != 1 else [])
        return out + [(_say("nên có nghiệm ", "so its roots are ") + m(X + " = 1") + _say(" và ", " and ") + m(X + " = \\dfrac{c}{a} = " + L(r)), True)], roots
    if sp.expand(a - b + c) == 0:
        r = num(-c / a); out = [(_say("Phương trình %s có ", "The equation %s has ", m(eq)) + m("a - b + c = %s - %s + %s = 0" % (L(a), signed(b), signed(c))), False)]
        roots = [sp.Integer(-1)] + ([r] if r != -1 else [])
        return out + [(_say("nên có nghiệm ", "so its roots are ") + m(X + " = -1") + _say(" và ", " and ") + m(X + " = -\\dfrac{c}{a} = " + L(r)), True)], roots
    h = sp.expand(b / 2); half = all(q.is_Rational for q in (a, b, c)) and h.is_Integer or not b.is_Rational
    D = num(h ** 2 - a * c) if half else num(b ** 2 - 4 * a * c)
    dn = "\\Delta'" if half else "\\Delta"
    if x == T.get("param"): dn = dn.replace("\\Delta", "\\Delta_{%s}" % X)     # not the discriminant of the equation in x
    form = "%s^2 - %s \\cdot %s" % (signed(h), signed(a), signed(c)) if half else "%s^2 - 4 \\cdot %s \\cdot %s" % (signed(b), signed(a), signed(c))
    head = _say("Phương trình %s có ", "The equation %s has ", m(eq)) + m("%s = %s = %s" % (dn, form, L(D)))
    if D < 0: return [(head[:-1] + " < 0$" + _say(" nên vô nghiệm", " so it has no real root"), True)], []
    if D == 0:
        r = num(-b / (2 * a)); return [(head + _say(" nên có nghiệm kép ", " so it has the double root ") + m(X + " = " + L(r)), True)], [r]
    s = num(sp.sqrt(D)); r1, r2 = (num((-h + e * s) / a) for e in (1, -1)) if half else (num((-b + e * s) / (2 * a)) for e in (1, -1))
    out = [(head[:-1] + " > 0$" + _say(" nên có hai nghiệm phân biệt:", " so it has two distinct roots:"), True)]
    top = "%s %s \\sqrt{%s}" % (L(-h if half else -b), "%s", dn); bot = "a" if half else "2a"
    out.append((m("%s_1 = \\dfrac{%s + \\sqrt{%s}}{%s} = %s" % (X, "-b'" if half else "-b", dn, bot, L(r1))) + "; " + m("%s_2 = \\dfrac{%s - \\sqrt{%s}}{%s} = %s" % (X, "-b'" if half else "-b", dn, bot, L(r2))), True))
    return out, [r1, r2]

def poly_roots(P, x):
    """Lines and real roots of P = 0: degree 1, 2, biquadratic, or a product of rational factors of degree <= 2."""
    P = clear(P, x); d = P.degree()
    if d < 1: raise No("no unknown left")
    if d <= 2: return quadratic(P, x)
    co = {e[0]: c for e, c in P.terms()}
    if d == 4 and set(co) <= {4, 2, 0} and co.get(0) and co.get(2):
        t = sp.Symbol("t", real=True); Q = sp.Poly(co[4] * t ** 2 + co[2] * t + co[0], t)
        out = [(_say("Đặt ", "Let ") + m("t = %s^2" % L(x)) + " (" + m("t \\ge 0") + "). " + _say("Phương trình trở thành: ", "The equation becomes: ") + m(L(Q.as_expr()) + " = 0"), True)]
        more, ts = quadratic(Q, t); out += more; roots = []
        for v in ts:
            if v < 0: out.append((m("t = " + L(v)) + _say(" (loại vì ", " (rejected, ") + m("t \\ge 0") + ")", False)); continue
            r = num(sp.sqrt(v)); rs = [r, -r] if r != 0 else [r]; roots += rs
            out.append((_say("Với ", "For ") + m("t = " + L(v)) + ": " + m("%s^2 = %s %s %s = %s" % (L(x), L(v), IFF, L(x), "\\pm " + L(r) if r != 0 else "0")), True))
        return out, roots
    if not all(c.is_Rational for c in P.all_coeffs()): raise No("degree")
    _c, fs = sp.factor_list(P.as_expr(), x)
    if any(sp.degree(f, x) > 2 for f, _ in fs) or len(fs) < 2: raise No("degree")
    out = [(m(IFF + sp.latex(sp.factor(P.as_expr())) + " = 0"), True)]; roots = []
    for f, _e in fs:
        out.append((_say("Trường hợp ", "Case ") + m(L(f) + " = 0") + ":", False))
        more, rs = quadratic(clear(sp.Poly(f, x), x), x); out += more; roots += [r for r in rs if r not in roots]
    return out, roots

def _roots_in(e, x):
    return sorted({p for p in e.atoms(sp.Pow) if x in p.free_symbols and p.exp.is_Rational and not p.exp.is_Integer}, key=sp.default_sort_key)

def equation(lhs, rhs, x, tex, value_line=True):
    X = L(x); f = lhs - rhs; out = []; f_ = sp.sympify(f)
    if x not in f_.free_symbols: raise No("no unknown")
    rad, ab = _roots_in(f_, x), sorted((q for q in f_.atoms(sp.Abs) if x in q.free_symbols), key=sp.default_sort_key)
    if rad and ab: raise No("mixed")
    if rad:
        if any(r.exp != sp.Rational(1, 2) for r in rad) or len(rad) > 2: raise No("roots")
        d = [sp.Dummy(real=True) for _ in rad]; g = sp.expand(f_.xreplace(dict(zip(rad, d))))
        try: G = sp.Poly(g, *d)
        except Exception: raise No("roots")
        if G.total_degree() != 1: raise No("roots")
        cs = [G.coeff_monomial(q) for q in d]; rest = G.coeff_monomial(1)
        if any(x in c.free_symbols for c in cs): raise No("roots")
        if len(rad) == 1:
            B = sp.expand(-rest / cs[0]); A = rad[0].base; rational_poly(A, x); rational_poly(B, x)
            sq = sp.expand(B ** 2)
            if B.is_number:
                if B < 0: return [(m("%s %s %s = %s < 0" % (tex, IFF, L(rad[0]), L(B))) + _say(" (vô lí)", " (impossible)"), True), set_line([])], []
                out.append((m("%s %s %s = %s" % (tex, IFF, L(A), L(sq))) + _say(" (vì hai vế không âm)", " (both sides are non-negative)"), True))
                more, roots = poly_roots(rational_poly(A - sq, x), x); keep = roots; out += more
            else:
                out.append((_say("Phương trình đã cho tương đương với: ", "The equation is equivalent to: ") + "$$\\left\\{\\begin{aligned}&%s \\ge 0\\\\&%s = %s^2\\end{aligned}\\right.$$" % (L(B), L(A), _br(B)), True))
                out.append((_say("Ta có: ", "We have: ") + m("%s = %s^2 %s %s = 0" % (L(A), _br(B), IFF, L(clear(rational_poly(sq - A, x), x).as_expr()))), False))
                more, roots = poly_roots(rational_poly(sq - A, x), x); out += more
                keep = [r for r in roots if num(B.subs(x, r)) >= 0]
                out.append(_against(L(B) + " \\ge 0", X, roots, keep))
        else:
            if sp.expand(rest) != 0 or sp.expand(cs[0] + cs[1]) != 0: raise No("two roots")
            A, B = rad[0].base, rad[1].base; rational_poly(A, x); rational_poly(B, x)
            if sp.degree(A, x) < sp.degree(B, x): A, B = B, A
            out.append((_say("Phương trình đã cho tương đương với: ", "The equation is equivalent to: ") + "$$\\left\\{\\begin{aligned}&%s \\ge 0\\\\&%s = %s\\end{aligned}\\right.$$" % (L(B), L(A), L(B)), True))
            out.append((_say("Ta có: ", "We have: ") + m("%s = %s %s %s = 0" % (L(A), L(B), IFF, L(clear(rational_poly(A - B, x), x).as_expr()))), False))
            more, roots = poly_roots(rational_poly(A - B, x), x); out += more
            keep = [r for r in roots if num(B.subs(x, r)) >= 0]; out.append(_against(L(B) + " \\ge 0", X, roots, keep))
        return out + [set_line(sorted(keep, key=float))], keep
    if ab:
        if len(ab) > 1: raise No("abs")
        d = sp.Dummy(real=True); G = sp.Poly(sp.expand(f_.xreplace({ab[0]: d})), d)
        if G.degree() != 1 or x in G.LC().free_symbols: raise No("abs")
        A = ab[0].args[0]; B = sp.expand(-G.coeff_monomial(1) / G.LC()); rational_poly(A, x); rational_poly(B, x)
        if B.is_number and B < 0: return [(m("%s %s %s = %s < 0" % (tex, IFF, L(ab[0]), L(B))) + _say(" (vô lí)", " (impossible)"), True), set_line([])], []
        if not B.is_number: out.append((_say("Điều kiện: ", "Condition: ") + m(L(B) + " \\ge 0"), False))
        out.append((_say("Phương trình đã cho tương đương với: ", "The equation is equivalent to: ") + m("%s = %s" % (L(A), L(B))) + _say(" hoặc ", " or ") + m("%s = %s" % (L(A), L(sp.expand(-B)))), True)); roots = []
        for S_ in (B, -B):
            Q = rational_poly(A - S_, x)
            if Q.degree() < 1: raise No("abs")
            out.append((_say("Trường hợp ", "Case ") + m("%s = %s" % (L(A), L(sp.expand(S_)))) + ":", False)); more, rs = poly_roots(Q, x); out += more; roots += [r for r in rs if r not in roots]
        keep = [r for r in roots if num(B.subs(x, r)) >= 0]
        if not B.is_number: out.append(_against(L(B) + " \\ge 0", X, roots, keep))
        return out + [set_line(sorted(keep, key=float))], keep
    # the denominators as WRITTEN (sympify may already have cancelled one, as in x^2/x)
    dens = _denominators(f_ if T.get("raw") is None else T["raw"], x)
    n, de = sp.fraction(sp.together(f_)); n = sp.expand(n)
    if dens:
        bad = []
        for q in dens:
            Q = rational_poly(q, x)
            if Q.degree() > 2: raise No("denominator")
            bad += [r for r in sp.roots(Q, x) if r.is_real and r not in bad]
        out.append((_say("Điều kiện xác định: ", "Condition: ") + (m(", ".join("%s \\ne %s" % (X, L(num(r))) for r in sorted(bad, key=float))) if bad else m(X + " \\in \\mathbb{R}")), True))
        N = clear(rational_poly(n, x), x)
        if N.degree() < 1: raise No("constant")
        out.append((_say("Quy đồng và khử mẫu, ta được: ", "Clearing the denominators: ") + m(L(N.as_expr()) + " = 0"), True)); more, roots = poly_roots(N, x); out += more
        keep = [r for r in roots if not any(num(r - b) == 0 for b in bad)]; out.append(_against(None, X, roots, keep))
        return out + [set_line(sorted(keep, key=float))], keep
    P = rational_poly(n, x)
    if P.degree() < 1: raise No("constant")
    Pc = clear(P, x)
    if not (rhs == 0 and sp.expand(lhs - Pc.as_expr()) == 0 and sp.Poly(lhs, x).as_expr() == lhs):
        if Pc.degree() == 1:
            a, b = Pc.all_coeffs(); r = num(-b / a)
            if a == 1: return [(m("%s %s %s = %s" % (tex, IFF, X, L(r))), True), set_line([r])], [r]
            out.append((m("%s %s %s = %s" % (tex, IFF, L(a * x), L(-b))), True))
        elif rhs == 0 and lhs.is_Mul: pass
        else: out.append((m("%s %s %s = 0" % (tex, IFF, L(Pc.as_expr()))), True))
    more, roots = poly_roots(P, x)
    return out + more + [set_line(sorted(roots, key=float))], roots

def _against(cond, X, roots, keep):
    drop = [r for r in roots if r not in keep]
    s = _say("So với điều kiện%s, ", "Checking the condition%s: ", " " + m(cond) if cond else "")
    if not roots: return (_say("Do đó phương trình đã cho vô nghiệm", "So the equation has no solution"), False)
    if not drop: return (s + _say("nhận ", "accept ") + "; ".join(m(X + " = " + L(r)) for r in keep), True)
    return (s + ((_say("nhận ", "accept ") + "; ".join(m(X + " = " + L(r)) for r in keep) + ", ") if keep else "") + _say("loại ", "reject ") + "; ".join(m(X + " = " + L(r)) for r in drop), True)

def _denominators(e, x):
    out = []
    for p in sp.preorder_traversal(e):
        if p.is_Pow and p.exp.is_negative and x in p.base.free_symbols and p.base not in out: out.append(p.base)
    return out

# ------------------------------------------------------------------------------------------------ systems of two equations
def system(eqs, xy, written=None):
    x, y = xy; F = [sp.sympify(a - b) for a, b in eqs]; out = []; u, v = sp.symbols("u v", real=True)
    def linear(G, p, q):
        rows = []
        for g in G:
            n, d = sp.fraction(sp.together(g))
            if not d.is_number: return None
            P = sp.Poly(sp.expand(n), p, q) if n.is_polynomial(p, q) else None
            if P is None or P.total_degree() != 1: return None
            rows.append([P.coeff_monomial(p), P.coeff_monomial(q), -P.coeff_monomial(1)])
        return rows
    def brace(lines): return "$$\\left\\{\\begin{aligned}" + "\\\\".join("&" + s for s in lines) + "\\end{aligned}\\right.$$"
    def eqn(r, p, q): return L(r[0] * p + r[1] * q) + " = " + L(r[2])
    def solve_linear(rows, p, q):
        rows = [[k / sp.gcd_list([c for c in r if c != 0]) for k in r] if all(c.is_Rational for c in r) else r for r in rows]
        (a, b, c), (d, e, f) = rows; det = sp.expand(a * e - b * d); lines = [(_say("Hệ phương trình tương đương với: ", "The system is equivalent to: ") + brace([eqn(r, p, q) for r in rows]), False)]
        if 0 in (a, b, d, e):                                          # one equation already gives an unknown
            if det == 0: raise No("degenerate")
        elif abs(b) != abs(e):
            g = sp.ilcm(b, e) if b.is_Integer and e.is_Integer else None
            if g is None: raise No("coefficients")
            k1, k2 = abs(g / b), abs(g / e); rows = [[t * k1 for t in rows[0]], [t * k2 for t in rows[1]]]
            lines.append((_say("Cân bằng hệ số của %s: ", "Making the coefficients of %s equal: ", m(L(q))) + brace([eqn(r, p, q) for r in rows]), True))
        (a, b, c), (d, e, f) = rows
        if det == 0:
            s = 1 if b == -e else -1
            if a + s * d == 0 and c + s * f != 0: return lines + [((_say("Cộng", "Adding") if s == 1 else _say("Trừ", "Subtracting")) + _say(" từng vế hai phương trình, ta được ", " the two equations gives ") + m("0 = " + L(c + s * f)) + _say(" (vô lí)", " (impossible)"), True)], None
            raise No("infinitely many")
        D = a * e - b * d; px, qy = num((c * e - b * f) / D), num((a * f - c * d) / D)
        if 0 not in (a, b, d, e):
            s = 1 if b == -e else -1
            lines.append(((_say("Cộng", "Adding") if s == 1 else _say("Trừ", "Subtracting")) + _say(" từng vế hai phương trình: ", " the two equations: ") + m("%s = %s %s %s = %s" % (L((a + s * d) * p), L(c + s * f), IFF, L(p), L(px))), True))
            lines.append((_say("Thay vào phương trình thứ nhất: ", "Substituting into the first equation: ") + m("%s = %s" % (L(q), L(qy))), True))
        else: lines.append((_say("Suy ra ", "Hence ") + m("%s = %s" % (L(p), L(px))) + ", " + m("%s = %s" % (L(q), L(qy))), True))
        return lines, (px, qy)
    rows = linear(F, x, y)
    if rows:
        lines, s = solve_linear(rows, x, y); sols = [s] if s else []
        return lines + [_pairs(sols, x, y)], sols
    # new unknowns 1/x, 1/y or sqrt(x), sqrt(y)
    for gx in (1 / x, sp.sqrt(x), x):
        for gy in (1 / y, sp.sqrt(y), y):
            if (gx, gy) == (x, y): continue
            inv = {x: 1 / u if gx == 1 / x else u ** 2 if gx == sp.sqrt(x) else u, y: 1 / v if gy == 1 / y else v ** 2 if gy == sp.sqrt(y) else v}
            G = [sp.expand(sp.powdenest(g.subs(inv, simultaneous=True), force=True).replace(sp.Abs, lambda a: a)) for g in F]
            rows = linear(G, u, v)
            if not rows: continue
            cond = [L(w) + (" \\ne 0" if g == 1 / w else " \\ge 0") for w, g in ((x, gx), (y, gy)) if g != w]
            names = [(p, g) for p, g in ((u, gx), (v, gy))]
            out = [(_say("Điều kiện xác định: ", "Condition: ") + m(",\\ ".join(cond)), True), (_say("Đặt ", "Let ") + ", ".join(m("%s = %s" % (L(p), L(g))) for p, g in names) + ".", False)]
            lines, s = solve_linear(rows, u, v); out += lines
            if not s: return out + [_pairs([], x, y)], []
            back = []
            for val, w, g in ((s[0], x, gx), (s[1], y, gy)):
                if g == 1 / w:
                    if val == 0: return out + [(m("%s = 0" % L(g)) + _say(" (vô lí)", " (impossible)"), True), _pairs([], x, y)], []
                    back.append(num(1 / val))
                elif g == sp.sqrt(w):
                    if val < 0: return out + [(m("%s = %s < 0" % (L(g), L(val))) + _say(" (vô lí)", " (impossible)"), True), _pairs([], x, y)], []
                    back.append(num(val ** 2))
                else: back.append(val)
            out.append((_say("Suy ra ", "Hence ") + ", ".join(m("%s = %s %s %s = %s" % (L(g), L(val), IFF, L(w), L(b)) if g != w else "%s = %s" % (L(w), L(b))) for val, w, g, b in ((s[0], x, gx, back[0]), (s[1], y, gy, back[1]))) + _say(" (thỏa điều kiện)", " (condition satisfied)"), True))
            return out + [_pairs([tuple(back)], x, y)], [tuple(back)]
    # two blocks: 1/(x - 1) and sqrt(y + 2), |x - 1| and y, 1/(x + y) and 1/(x - y), x^2 and y^2, ...
    plain = not {str(x), str(y)} & {"u", "v", "S", "P", "t"}                             # the letters of the new unknowns
    B = _blocks(written, (x, y)) if written and plain else None
    if B and not all(g in (x, y) for g in B[0]): return _block_system(B, x, y, u, v, solve_linear)
    # one linear equation: substitution
    Ps = []; conds = []
    for g in F:
        n, d = sp.fraction(sp.together(g))
        if not (n.is_polynomial(x, y) and d.is_polynomial(x, y)): raise No("system")
        Ps.append(sp.Poly(sp.expand(n), x, y)); conds += [] if d.is_number else [f for f, _e in sp.factor_list(d, x, y)[1]]
    deg = [p.total_degree() for p in Ps]
    if 1 not in deg and not conds:
        r = (_symmetric(Ps, x, y) if plain else None) or _factored(F, x, y)
        if not r: raise No("system")
        return r
    if 1 not in deg or sum(deg) > 5: raise No("system")
    if conds: out.append((_say("Điều kiện xác định: ", "Condition: ") + m(",\\ ".join(L(w) + " \\ne 0" for w in sp.ordered(set(conds)))), True))
    i = deg.index(1); lin, qd = Ps[i], Ps[1 - i]; a, b = lin.coeff_monomial(x), lin.coeff_monomial(y); c = lin.coeff_monomial(1)
    p, q = (x, y) if b != 0 and (abs(b) == 1 or abs(a) != 1 or a == 0) else (y, x)            # q is expressed by p
    kq = b if q == y else a
    if kq == 0: raise No("system")
    ex = sp.expand((-(a * x + b * y + c) + kq * q) / kq)
    out.append((_say("Từ phương trình %s ta có: ", "From the %s equation: ", _say(["thứ nhất", "thứ hai"][i], ["first", "second"][i])) + m("%s = %s" % (L(q), L(ex))), True))
    R = rational_poly(qd.as_expr().subs(q, ex), p)
    if R.degree() < 1: raise No("system")
    other = eqs[1 - i]
    out.append((_say("Thay vào phương trình còn lại: ", "Substituting into the other equation: ") + m("%s = 0" % L(clear(R, p).as_expr())), True)); more, rs = poly_roots(R, p); out += more; sols = []
    for r in rs:
        w = num(ex.subs(p, r))
        if any(num(f.subs({p: r, q: w}, simultaneous=True)) == 0 for f in conds): out.append((_say("Với ", "For ") + m("%s = %s" % (L(p), L(r))) + _say(" thì ", ": ") + m("%s = %s" % (L(q), L(w))) + _say(" (loại)", " (rejected)"), True)); continue
        out.append((_say("Với ", "For ") + m("%s = %s" % (L(p), L(r))) + _say(" thì ", ": ") + m("%s = %s" % (L(q), L(w))), True)); sols.append((r, w) if p == x else (w, r))
    return out + [_pairs(sols, x, y)], sols

def _blocks(written, xy):
    """Every equation as written = a sum of numbers times blocks. Exactly two different blocks -> (blocks, rows of numbers)."""
    cores = []; rows = []; brackets = set()                                             # 2(x + y) in one equation: x + y is a block in both
    for e in (t for pair in written for side in pair for t in sp.preorder_traversal(side)):
        if e.is_Mul and sum(1 for t in e.args if t.free_symbols) == 1: brackets |= {t.doit() for t in e.args if t.is_Add and t.free_symbols}
    def walk(e, k, row):
        if not e.free_symbols: row[None] = row.get(None, 0) + k * e.doit(); return
        if e.is_Add and e.doit() in brackets: core = e.doit(); row[core] = row.get(core, 0) + k; cores.append(core) if core not in cores else None; return
        if e.is_Add:
            args = list(e.args); done = [t.doit() for t in args]
            for b in brackets:                                                            # (x + y) - 3 sqrt(x + 1): the parser dropped the bracket
                if set(b.args) <= set(done):
                    row[b] = row.get(b, 0) + k; cores.append(b) if b not in cores else None
                    for t in b.args: i = done.index(t); del args[i], done[i]
            for t in args: walk(t, k, row)
            return
        if e.is_Mul:
            c = sp.Mul(*[t for t in e.args if not t.free_symbols]).doit(); rest = [t for t in e.args if t.free_symbols]
            if len(rest) == 1 and rest[0].is_Add: core = rest[0].doit()                # 2(x + y): the bracket is one block
            elif len(rest) == 1: return walk(rest[0], k * c, row)
            else: core = sp.Mul(*rest, evaluate=False).doit()
        else: c = sp.Integer(1); core = e.doit()
        f, core = core.as_coeff_Mul(); c = c * f
        if core not in cores: cores.append(core)
        row[core] = row.get(core, 0) + k * c
    for a, b in written: row = {}; walk(a, sp.Integer(1), row); walk(b, sp.Integer(-1), row); rows.append(row)
    if any(c.is_Add for c in cores) and len(cores) > 2:        # (x + y) next to x + y written out
        return None
    if len(cores) != 2: return None
    return cores, [[r.get(cores[0], sp.Integer(0)), r.get(cores[1], sp.Integer(0)), -r.get(None, sp.Integer(0))] for r in rows]

def _block_back(g, val, xy):
    """(condition or None, the linear equations L = c that g = val splits into, lines); [] = impossible."""
    lin = lambda e: e.is_polynomial(*xy) and sp.Poly(e, *xy).total_degree() == 1
    if lin(g): return None, [(g, val)]
    if g.is_Pow and g.exp == -1 and lin(g.base): return L(g.base) + " \\ne 0", [] if val == 0 else [(g.base, num(1 / val))]
    if g.is_Pow and g.exp == sp.Rational(1, 2) and lin(g.base): return L(g.base) + " \\ge 0", [] if val < 0 else [(g.base, num(val ** 2))]
    if isinstance(g, sp.Abs) and lin(g.args[0]): return None, [] if val < 0 else [(g.args[0], e) for e in ([val, -val] if val != 0 else [val])]
    if g.is_Pow and g.exp == 2 and lin(g.base): r = num(sp.sqrt(val)) if val >= 0 else None; return None, [] if val < 0 else [(g.base, e) for e in ([r, -r] if r != 0 else [r])]
    n, d = sp.fraction(g)
    if len(g.free_symbols) == 1 and lin(d) and lin(n):                                 # x/(x + 1) = val
        w = list(g.free_symbols)[0]; e = sp.expand(n - val * d); k = e.coeff(w, 1)
        r = num(-e.coeff(w, 0) / k) if k != 0 else None
        return L(d) + " \\ne 0", [] if r is None or num(d.subs(w, r)) == 0 else [(w, r)]
    raise No("block")

def _block_system(B, x, y, u, v, solve_linear):
    (g1, g2), rows = B
    cond = [c for c in (_block_back(g, sp.Integer(1), (x, y))[0] for g in (g1, g2)) if c]; out = []
    if cond: out.append((_say("Điều kiện xác định: ", "Condition: ") + m(",\\ ".join(cond)), True))
    out.append((_say("Đặt ", "Let ") + m("u = " + L(g1)) + ", " + m("v = " + L(g2)) + ".", False)); lines, s = solve_linear(rows, u, v); out += lines
    if not s: return out + [_pairs([], x, y)], []
    alts = []
    for g, val in ((g1, s[0]), (g2, s[1])):
        _c, eqs = _block_back(g, val, (x, y))
        if not eqs: return out + [(m("%s = %s" % (L(g), L(val))) + _say(" (vô lí)", " (impossible)"), True), _pairs([], x, y)], []
        alts.append(eqs); t = _say(" hoặc ", " or ").join(m("%s = %s" % (L(a), L(c))) for a, c in eqs)
        plain = g.is_polynomial(x, y) and sp.Poly(g, x, y).total_degree() == 1
        if g not in (x, y): out.append((_say("Với ", "For ") + m("%s = %s" % (L(g), L(val))) + _say(" thì ", ": ") + t + ".", True) if not plain else (_say("Ta có ", "We have ") + t + ".", True))
    sols = []
    for a, c in alts[0]:
        for b, d in alts[1]:
            r = sp.Matrix([[a.coeff(x), a.coeff(y)], [b.coeff(x), b.coeff(y)]])
            if r.det() == 0: raise No("blocks")
            a0, b0 = (t.subs({x: 0, y: 0}) for t in (a, b)); w = r.LUsolve(sp.Matrix([c - a0, d - b0])); sols.append((num(w[0]), num(w[1])))
    for g in (g1, g2):                                                                  # a condition on the other unknown's block
        if g.is_Pow and g.exp == sp.Rational(1, 2): sols = [t for t in sols if num(g.base.subs({x: t[0], y: t[1]}, simultaneous=True)) >= 0]
    if cond: out.append((_say("Các giá trị này thỏa mãn điều kiện.", "These values satisfy the condition."), False))
    return out + [_pairs(sols, x, y)], sols

def _symmetric(Ps, x, y):
    """Both equations symmetric in x and y: S = x + y, P = xy."""
    G = []; S, P, t = sp.Symbol("S", real=True), sp.Symbol("P", real=True), sp.Symbol("t", real=True)
    for p in Ps:
        e = _in_sums(p.as_expr().subs({x: p_, y: q_}, simultaneous=True))
        if e is None: return None
        G.append(sp.expand(e.subs({s1: S, s2: P})))
    for i in (0, 1):
        k = G[i].coeff(P, 1)
        if sp.degree(G[i], P) == 1 and k.is_number: break
    else: return None
    if any(not sp.Poly(g, S, P).total_degree() for g in G): return None
    ex = sp.expand(-(G[i] - k * P) / k); R = sp.Poly(sp.expand(G[1 - i].subs(P, ex)), S)
    if R.degree() < 1: raise No("system")
    out = [(_say("Đặt ", "Let ") + m("S = %s + %s,\\ P = %s%s" % (L(x), L(y), L(x), L(y))) + _say(" (điều kiện ", " (condition ") + m("S^2 \\ge 4P") + _say("). Hệ trở thành: ", "). The system becomes: ") + "$$\\left\\{\\begin{aligned}" + "\\\\".join("&%s = 0" % L(g) for g in G) + "\\end{aligned}\\right.$$", True)]
    out.append((_say("Từ phương trình %s: ", "From the %s equation: ", _say(["thứ nhất", "thứ hai"][i], ["first", "second"][i])) + m("P = " + L(ex)) + _say(". Thay vào phương trình còn lại: ", ". Substituting into the other one: ") + m("%s = 0" % L(clear(R, S).as_expr())), True))
    more, rs = poly_roots(R, S); out += more; sols = []
    for r in rs:
        pv = num(ex.subs(S, r)); head = _say("Với ", "For ") + m("S = %s,\\ P = %s" % (L(r), L(pv))); D = num(r ** 2 - 4 * pv)
        if D < 0: out.append((head + ": " + m("S^2 - 4P = %s < 0" % L(D)) + _say(" (loại)", " (rejected)"), True)); continue
        w = num(sp.sqrt(D)); a, b = num((r + w) / 2), num((r - w) / 2); Q = sp.Poly(t ** 2 - r * t + pv, t)
        out.append((head + ": " + m("%s, %s" % (L(x), L(y))) + _say(" là hai nghiệm của phương trình ", " are the roots of ") + m(L(Q.as_expr()) + " = 0") + _say(", suy ra ", ", so ") + _say(" hoặc ", " or ").join(m("(%s; %s) = \\left(%s;\\ %s\\right)" % (L(x), L(y), L(c), L(d))) for c, d in ([(a, b), (b, a)] if D != 0 else [(a, a)])) + ".", True))
        sols += [(a, b), (b, a)] if D != 0 else [(a, a)]
    return out + [_pairs(sols, x, y)], sols

def _factored(F, x, y):
    """One equation, their difference or sum, or the combination without the constant term, is a product of linear factors."""
    F = [sp.expand(f) for f in F]; c = [f.subs({x: 0, y: 0}) for f in F]
    tries = [(F[0], 1, None), (F[1], 0, None), (sp.expand(F[0] - F[1]), 0, ("Trừ từng vế hai phương trình: ", "Subtracting the two equations: ")), (sp.expand(F[0] + F[1]), 0, ("Cộng từng vế hai phương trình: ", "Adding the two equations: "))]
    if all(k != 0 and k.is_Rational for k in c): tries.append((sp.expand(c[1] * F[0] - c[0] * F[1]), 0, ("Khử số hạng tự do từ hai phương trình: ", "Eliminating the constant term: ")))
    for G, keep, how in tries:
        if not all(k.is_Rational for k in sp.Poly(G, x, y).coeffs()) or G == 0: continue
        G = sp.Poly(G, x, y).clear_denoms(convert=True)[1].primitive()[1].as_expr(); _k, fs = sp.factor_list(G, x, y)
        if any(sp.Poly(f, x, y).total_degree() != 1 for f, _e in fs) or (len(fs) == 1 and fs[0][1] == 1 and not how): continue
        break
    else: return None
    out = [((_say(*how) if how else _say("Phương trình thứ %s: ", "The %s equation: ", _say(["hai", "nhất"][keep], ["second", "first"][keep]))) + m("%s = 0 %s %s = 0" % (L(G), IFF, L(sp.Mul(*[f ** e for f, e in fs])))), True)]; sols = []
    for f, _e in fs:
        q, p = (x, y) if f.coeff(x) != 0 and (abs(f.coeff(x)) == 1 or f.coeff(y) == 0 or abs(f.coeff(y)) != 1) else (y, x); ex = sp.expand(-(f - f.coeff(q) * q) / f.coeff(q)); R = sp.Poly(sp.expand(F[keep].subs(q, ex)), p)
        if R.degree() < 1:
            if R.as_expr() == 0: raise No("infinitely many")
            out.append((_say("Với ", "For ") + m("%s = %s" % (L(q), L(ex))) + _say(", thay vào phương trình thứ %s: ", ", the %s equation gives ", _say(["nhất", "hai"][keep], ["first", "second"][keep])) + m("%s = 0" % L(R.as_expr())) + _say(" (vô lí)", " (impossible)"), True)); continue
        out.append((_say("Trường hợp ", "Case ") + m("%s = %s" % (L(q), L(ex))) + _say(": thay vào phương trình thứ %s: ", ": substituting into the %s equation: ", _say(["nhất", "hai"][keep], ["first", "second"][keep])) + m("%s = 0" % L(clear(R, p).as_expr())), True)); more, rs = poly_roots(R, p); out += more
        for r in rs:
            w = num(ex.subs(p, r)); s = (r, w) if p == x else (w, r)
            out.append((_say("Với ", "For ") + m("%s = %s" % (L(p), L(r))) + _say(" thì ", ": ") + m("%s = %s" % (L(q), L(w))), True))
            if not any(num(s[0] - a) == 0 and num(s[1] - b) == 0 for a, b in sols): sols.append(s)
    return out + [_pairs(sols, x, y)], sols

def _pairs(sols, x, y):
    if not sols: return (_say("Vậy hệ phương trình vô nghiệm.", "Therefore the system has no solution."), True)
    pair = lambda s: "\\left(%s;\\ %s\\right)" % (L(s[0]), L(s[1])); xy = "(%s; %s)" % (L(x), L(y))
    if len(sols) == 1: return (_say("Vậy hệ phương trình có nghiệm duy nhất ", "Therefore the only solution is ") + m("%s = %s" % (xy, pair(sols[0]))) + ".", True)
    return (_say("Vậy hệ phương trình có các nghiệm ", "Therefore the solutions are ") + m("%s \\in \\left\\{%s\\right\\}" % (xy, ",\\ ".join(pair(s) for s in sols))) + ".", True)

# ------------------------------------------------------------------------------------------------ inequalities
FLIP = {">": "<", "<": ">", ">=": "<=", "<=": ">="}
TEX = {">": ">", "<": "<", ">=": "\\ge", "<=": "\\le"}
def _solve_sign(P, x, op):
    """{P op 0} for a polynomial of degree 1 or 2 with real numbers as coefficients."""
    return sp.solveset(sp.Rel(P.as_expr(), 0, op), x, sp.S.Reals)

def inequality(lhs, rhs, op, x, tex):
    f = lhs - rhs
    if _roots_in(f, x) or f.atoms(sp.Abs) or _denominators(f, x): raise No("inequality")
    P = rational_poly(f, x); X = L(x); out = []
    if not all(c.is_Rational for c in P.all_coeffs()): raise No("inequality")
    Q = P.clear_denoms(convert=True)[1].primitive()[1]; Q = sp.Poly(Q.as_expr(), x)
    if Q.degree() == 1:
        a, b = Q.all_coeffs(); r = -b / a; o = op if a > 0 else FLIP[op]
        out = [(m("%s %s %s %s %s" % (tex, IFF, L(a * x), TEX[op], L(-b))), True)]
        if a != 1: out.append((m("%s %s %s %s" % (IFF, X, TEX[o], L(r))) + (_say(" (chia hai vế cho %s nên đổi chiều)", " (dividing by %s reverses the sign)", m("%s < 0" % L(a))) if a < 0 else ""), True))
        s = _solve_sign(P, x, op)
        if a == 1: out = [(m("%s %s %s %s %s" % (tex, IFF, X, TEX[o], L(r))), True)]
        return out + [(_say("Vậy nghiệm của bất phương trình là ", "Therefore the solution is ") + m("%s %s %s" % (X, TEX[o], L(r))) + ".", True)], s
    if Q.degree() != 2: raise No("inequality")
    if Q.LC() < 0: Q, op = -Q, FLIP[op]
    if not (rhs == 0 and sp.expand(lhs - Q.as_expr()) == 0): out.append((m("%s %s %s %s 0" % (tex, IFF, L(Q.as_expr()), TEX[op])), True))
    s = _solve_sign(Q, x, op); fs = sp.factor_list(Q.as_expr(), x)[1]
    if len(fs) != 2 or any(sp.degree(g, x) != 1 for g, _ in fs): raise No("inequality")
    r1, r2 = sorted((sp.solve(g, x)[0] for g, _ in fs))
    out.append((m("%s %s %s 0" % (IFF, L(sp.factor(Q.as_expr())), TEX[op])), True)); strict = op in (">", "<")
    out.append((_say("Tam thức có hai nghiệm %s, %s và hệ số %s nên ", "The quadratic has the roots %s, %s and %s, so ", m(L(r1)), m(L(r2)), m("a = %s > 0" % L(Q.LC()))) + (m("%s %s %s %s %s" % (L(r1), "<" if strict else "\\le", X, "<" if strict else "\\le", L(r2))) if op in ("<", "<=") else m("%s %s %s" % (X, "<" if strict else "\\le", L(r1))) + _say(" hoặc ", " or ") + m("%s %s %s" % (X, ">" if strict else "\\ge", L(r2)))), True))
    return out + [(_say("Vậy nghiệm của bất phương trình là ", "Therefore the solution is ") + _cond_tex(s, x) + ".", True)], s

# ------------------------------------------------------------------------------------------------ Vi-ét
p_, q_ = sp.symbols("p q", real=True); s1, s2 = sp.symbols("s1 s2", real=True); X1, X2 = sp.Symbol("x_1"), sp.Symbol("x_2")
def shown(e): return L(e.subs({p_: X1, q_: X2}, simultaneous=True))
def _in_sums(e):
    """A symmetric polynomial in p, q as a polynomial in s1 = p + q, s2 = pq, or None."""
    s, r, mp_ = sp.symmetrize(sp.expand(e), [p_, q_], formal=True)
    if r != 0: return None
    names = {k: v for k, v in mp_}; return sp.expand(s.subs({k: (s1 if sp.expand(v - p_ - q_) == 0 else s2) for k, v in names.items()}))
def _numbers_tex(e, S, P):
    """The same expression in x1 + x2 and x1x2 with their values put in."""
    t = re.sub(r"(?<=[\d})]) (?=s_\{)", r" \\cdot ", L(e)); val = lambda v: L(v) if v.is_Integer and v >= 0 else "\\left(" + L(v) + "\\right)"
    return t.replace("s_{1}", val(S)).replace("s_{2}", val(P))
def _sums_tex(e): return L(e).replace("s_{2}^", "\\left(x_1x_2\\right)^").replace("s_{1}", "\\left(x_1 + x_2\\right)").replace("s_{2}", "x_1x_2")
def viet_brace(S, P, a=None, b=None, c=None):
    return "$$\\left\\{\\begin{aligned}&x_1 + x_2 = -\\dfrac{b}{a} = %s\\\\&x_1x_2 = \\dfrac{c}{a} = %s\\end{aligned}\\right.$$" % (L(S), L(P))

def _quad(e, x):
    P = rational_poly(e, x)
    if P.degree() != 2: raise No("not quadratic")
    return P.all_coeffs()

def _disc(a, b, c):
    """(name, value, how it is computed) of the discriminant; the reduced one when b/2 is as simple as b."""
    h = sp.expand(b / 2); h = -h if h.could_extract_minus_sign() and not h.is_number else h; fr = lambda e: any(not k.is_Integer for k in sp.Poly(e, *e.free_symbols).coeffs()) if e.free_symbols else not e.is_Integer
    if not fr(h) or fr(b): return "\\Delta'", sp.expand(h ** 2 - a * c), "%s^2 - %s \\cdot %s" % (_br(h), _br(a), _br(c)) if a != 1 else "%s^2 - %s" % (_br(h), _br(c))
    return "\\Delta", sp.expand(b ** 2 - 4 * a * c), "%s^2 - 4 \\cdot %s \\cdot %s" % (_br(b), _br(a), _br(c))
def _br(e): return "\\left(" + L(e) + "\\right)" if e.is_Add or e.could_extract_minus_sign() or (e.is_Mul and not e.is_number) else L(e)

def viet_value(eq, x, target, name):
    a, b, c = _quad(eq, x)
    if not all(k.is_Rational for k in (a, b, c)): raise No("coefficients")
    dn, D, how = _disc(a, b, c); out = []
    if a * c < 0: out.append((_say("Phương trình có ", "The equation has ") + m("a \\cdot c = %s < 0" % L(a * c)) + _say(" nên luôn có hai nghiệm phân biệt ", " so it has two distinct roots ") + m("x_1, x_2") + ".", True))
    elif D > 0: out.append((_say("Ta có ", "We have ") + m("%s = %s = %s > 0" % (dn, how, L(D))) + _say(" nên phương trình có hai nghiệm phân biệt ", " so the equation has two distinct roots ") + m("x_1, x_2") + ".", True))
    else: raise No("no two distinct roots")
    S, P = -b / a, c / a; out.append((_say("Theo định lí Vi-ét: ", "By Vieta's formulas: ") + viet_brace(S, P), True)); N = name or "A"
    e = target; d = (p_ - q_)
    if e.has(sp.Abs) or _roots_in(e, p_) or _roots_in(e, q_):
        if sp.simplify(e ** 2 - d ** 2) == 0:
            v2 = S ** 2 - 4 * P; val = num(sp.sqrt(v2))
            out.append((_say("Ta có: ", "We have: ") + m("\\left|x_1 - x_2\\right|^2 = \\left(x_1 + x_2\\right)^2 - 4x_1x_2 = %s" % L(v2)), True))
        elif e == sp.sqrt(p_) + sp.sqrt(q_) and S > 0 and P > 0:
            v2 = num(S + 2 * sp.sqrt(P)); val = num(sp.sqrt(v2))
            out.append((_say("Vì ", "Since ") + m("x_1 + x_2 > 0,\\ x_1x_2 > 0") + _say(" nên ", ", ") + m("x_1 > 0,\\ x_2 > 0") + ".", False))
            out.append((_say("Ta có: ", "We have: ") + m("%s^2 = x_1 + x_2 + 2\\sqrt{x_1x_2} = %s" % (N, L(v2))), True))
        else: raise No("expression")
        out.append((_say("Mà ", "Since ") + m("%s \\ge 0" % (N if name or not e.has(sp.Abs) else shown(e))) + _say(" nên ", ", ") + m("%s = %s" % (N if name or not e.has(sp.Abs) else shown(e), L(val))) + ".", True))
        out.append((_say("Vậy ", "Therefore ") + m("%s = %s" % (N if name else shown(e), L(val))) + ".", True)); return out, val
    n, de = sp.fraction(sp.together(e))
    if not (n.is_polynomial(p_, q_) and de.is_polynomial(p_, q_)): raise No("expression")
    n, de = sp.expand(n), sp.expand(de); sn, sd = _in_sums(n), _in_sums(de); lhs = "%s = %s" % (N, shown(e))
    if sn is None or sd is None:
        # not symmetric: lower the powers with x1^2 = -(b x1 + c)/a, then only a multiple of x1 + x2 may be left
        if not de.is_number: raise No("not symmetric")
        def low(t):
            for v in (p_, q_): t = sp.rem(sp.Poly(t, v), sp.Poly(a * v ** 2 + b * v + c, v)).as_expr()
            return sp.expand(t)
        r = low(n / de); sr = _in_sums(r)
        if sr is None: raise No("not symmetric")
        red = sp.expand(-(b * p_ + c) / a)
        out.append((_say("Vì %s là nghiệm của phương trình nên ", "Since %s is a root, ", m("x_1")) + m("x_1^2 = " + shown(red)) + _say("; tương tự ", "; similarly ") + m("x_2^2 = " + shown(red.subs(p_, q_))), True))
        val = num(sr.subs({s1: S, s2: P})); out.append((_say("Do đó: ", "Hence: ") + m("%s = %s = %s" % (lhs, shown(r), L(val))), True))
    else:
        dv = num(sd.subs({s1: S, s2: P}))
        if dv == 0: raise No("denominator")
        val = num(sn.subs({s1: S, s2: P}) / dv)
        mid = _sums_tex(sn) if sd == 1 else "\\dfrac{%s}{%s}" % (_sums_tex(sn), _sums_tex(sd))
        if sd != 1 and not de.is_number: mid = "\\dfrac{%s}{%s} = %s" % (shown(n), shown(sp.factor(de)), mid)
        out.append((_say("Ta có: ", "We have: ") + m("%s = %s" % (lhs, mid)), True)); out.append((_say("Thay số: ", "Substituting: ") + m("%s = %s = %s" % (N, _numbers_tex(sn, S, P) if sd == 1 else "\\dfrac{%s}{%s}" % (_numbers_tex(sn, S, P), _numbers_tex(sd, S, P)), L(val))), True))
    return out + [(_say("Vậy ", "Therefore ") + m("%s = %s" % (N if name else shown(e), L(val))) + ".", True)], val

# ------------------------------------------------------------------------------------------------ a parameter
def _msolve(e, op, mm):
    P = sp.Poly(sp.expand(e), mm)
    if P.degree() < 1: return sp.S.Reals if bool(sp.Rel(P.as_expr(), 0, op)) else sp.S.EmptySet
    if P.degree() > 2: raise No("degree in m")
    return _solve_sign(P, mm, op)

def _cond_tex(s, mm):
    """A solution set for m as school inequalities."""
    M = L(mm)
    if s == sp.S.Reals: return _say("mọi ", "every ") + m(M)
    if s == sp.S.EmptySet: return None
    if isinstance(s, sp.FiniteSet): return _say(" hoặc ", " or ").join(m("%s = %s" % (M, L(v))) for v in sorted(s, key=float))
    parts = []
    for i in (s.args if isinstance(s, sp.Union) else [s]):
        if isinstance(i, sp.FiniteSet): parts += [m("%s = %s" % (M, L(v))) for v in i]; continue
        if not isinstance(i, sp.Interval): raise No("set")
        lo = "" if i.start == -sp.oo else L(i.start) + (" < " if i.left_open else " \\le "); hi = "" if i.end == sp.oo else (" < " if i.right_open else " \\le ") + L(i.end)
        parts.append(m((M + (" > " if i.left_open else " \\ge ") + L(i.start)) if not hi else lo + M + hi))
    return _say(" hoặc ", " or ").join(parts)

def _set_str(s): return "FiniteSet(%s)" % ", ".join(str(v) for v in sorted(s, key=float)) if isinstance(s, sp.FiniteSet) else str(s)

def _final_m(s, mm, what):
    t = _cond_tex(s, mm)
    return ((_say("Vậy không có giá trị nào của %s thỏa mãn.", "Therefore no value of %s works.", m(L(mm))) if t is None else _say("Vậy ", "Therefore ") + t + "."), True)

def _signs(e, op, mm, tex):
    s = _msolve(e, op, mm); t = _cond_tex(s, mm)
    if t == m("%s %s 0" % (tex, TEX[op])): return s, t
    return s, m("%s %s 0" % (tex, TEX[op])) + (" " + m("\\Leftrightarrow") + " " + t if t and e.free_symbols and s != sp.S.Reals else _say(" (luôn đúng)", " (always true)") if s == sp.S.Reals else _say(" (vô lí)", " (impossible)") if t is None else "")

def always_two(eq, x, mm, real=False):
    a, b, c = _quad(eq, x)
    if not a.is_number: raise No("a depends on m")
    dn, D, how = _disc(a, b, c); P = sp.Poly(D, mm) if D.free_symbols else None
    out = [(_say("Phương trình có ", "The equation has ") + m("%s = %s = %s" % (dn, how, L(D))), True)]
    if P is None:
        if not D > 0: raise No("false")
        out.append((_say("Vì ", "Since ") + m("%s = %s > 0" % (dn, L(D))) + _say(" với mọi ", " for every ") + m(L(mm)), True))
    else:
        if P.degree() != 2 or P.LC() < 0: raise No("not always")
        A, B, C = P.all_coeffs(); k = sp.expand(B / (2 * A)); r = sp.expand(C - A * k ** 2)
        if not (r > 0 or (real and r == 0)): raise No("not always")
        sq = L(A * sp.Pow(mm + k, 2, evaluate=False)) if A != 1 else "\\left(%s\\right)^2" % L(mm + k) if k != 0 else L(mm) + "^2"
        out.append((_say("Ta có: ", "We have: ") + m("%s = %s \\ge 0" % (dn, sq) if r == 0 else "%s = %s + %s \\ge %s > 0" % (dn, sq, L(r), L(r))) + _say(" với mọi ", " for every ") + m(L(mm)), True))
    if real: out.append((_say("Vậy phương trình luôn có nghiệm với mọi %s (đpcm).", "Therefore the equation has a real root for every %s (QED).", m(L(mm))), True)); return out, True
    out.append((_say("Vậy phương trình luôn có hai nghiệm phân biệt với mọi %s (đpcm).", "Therefore the equation has two distinct roots for every %s (QED).", m(L(mm))), True))
    return out, True

def _lin_tex(S, P, v):
    """S v - P as a school line."""
    if sp.expand(-P).is_Add and all(t.could_extract_minus_sign() for t in sp.Add.make_args(sp.expand(-P))) and S != 0: return _lin_tex(S, sp.Integer(0), v) + " - \\left(" + L(sp.expand(P)) + "\\right)"
    a = "" if S == 1 else "-" if S == -1 else L(S) if S.is_number or (not S.is_Add) else "\\left(" + L(S) + "\\right)"; q = sp.expand(-P)
    return ((a + v) if S != 0 else "") + ("" if q == 0 else ((" - " + L(-q)) if q.could_extract_minus_sign() and not q.is_Add else (" + " if S != 0 else "") + ("\\left(" + L(q) + "\\right)" if q.is_Add and S != 0 else L(q))))
def _by_roots(r):
    """alpha x1 + beta x2 + gamma with alpha, beta, gamma in m."""
    E = sp.Poly(r, p_, q_); a, b, c = E.coeff_monomial(p_), E.coeff_monomial(q_), E.coeff_monomial(1); out = ""
    def term(k, v):
        neg = k.could_extract_minus_sign() and not k.is_Add; k = -k if neg else k; t = (("" if k == 1 else "\\left(" + L(k) + "\\right)" if k.is_Add else L(k)) + v) if v else L(k); return neg, t
    if sp.expand(a - b) == 0 and a != 0: pieces = [(a, "\\left(x_1 + x_2\\right)")]
    else: pieces = [(a, "x_1"), (b, "x_2")]
    for k, v in pieces + [(t, "") for t in sp.Add.make_args(c)]:
        if k == 0: continue
        neg, t = term(sp.expand(k), v); out += (" - " if out else "-") + t if neg else (" + " if out else "") + t
    return out or "0"
def _sym_m(e):
    """Symmetric in p, q of degree 1 (the coefficients may contain m): the same in s1, or None."""
    E = sp.Poly(e, p_, q_); a = E.coeff_monomial(p_)
    return sp.expand(a * s1 + E.coeff_monomial(1)) if sp.expand(a - E.coeff_monomial(q_)) == 0 else None

def _special_relation(lhs, rhs, sign, S, P, mm, ok):
    """|x1| + |x2| = k, sqrt(x1) + sqrt(x2) = k, |x1 - x2| against a number or = an expression in m; None = another relation."""
    out = []; val = sp.expand(rhs)
    def keep(rs, conds):
        good = [r for r in rs if ok.contains(r) == True and all(num(c.subs(mm, r)) >= 0 if o == ">=" else num(c.subs(mm, r)) < 0 for c, o in conds)]
        out.append(_against(None, L(mm), rs, good) if rs else (_say("Do đó không có ", "So there is no ") + m(L(mm)) + _say(" trong trường hợp này.", " in this case."), False)); return good
    def solve(G, what):
        if not G.free_symbols: raise No("relation without m")
        out.append((what + m("%s = 0" % L(clear(sp.Poly(G, mm), mm).as_expr())), True)); more, rs = poly_roots(sp.Poly(G, mm), mm); out.extend(more); return rs
    if val.has(p_, q_): return None
    if lhs == sp.Abs(p_) + sp.Abs(q_):
        if sign != "=" or not val.is_number or not val.is_positive: raise No("relation")
        k2 = num(val ** 2); sol = []
        out.append((_say("Vì hai vế không âm nên ", "Both sides are non-negative, so ") + m("%s = %s %s \\left(x_1 + x_2\\right)^2 - 2x_1x_2 + 2\\left|x_1x_2\\right| = %s" % (shown(lhs), L(val), IFF, L(k2))), True))
        for o, G, t in ((">=", S ** 2 - k2, "\\left(x_1 + x_2\\right)^2 = %s" % L(k2)), ("<", S ** 2 - 4 * P - k2, "\\left(x_1 + x_2\\right)^2 - 4x_1x_2 = %s" % L(k2))):
            G = sp.expand(G); case = _msolve(P, o, mm).intersect(ok)
            head = _say("Trường hợp ", "Case ") + m("x_1x_2 = %s %s 0" % (L(P), TEX[o])) + ": " + m(t)
            if case == sp.S.EmptySet: out.append((_say("Trường hợp ", "Case ") + m("x_1x_2 = %s %s 0" % (L(P), TEX[o])) + _say(": không xảy ra.", ": impossible."), False)); continue
            if not G.free_symbols:
                if G == 0: raise No("every m of a case")
                out.append((head + _say(" (vô lí vì ", " (impossible, since ") + m("x_1 + x_2 = " + L(S)) + ").", True)); continue
            out.append((head, False)); sol += [r for r in keep(solve(G, _say("Thay vào và rút gọn: ", "Simplifying: ")), [(P, o)]) if r not in sol]
        return out, sp.FiniteSet(*sol)
    if lhs == sp.sqrt(p_) + sp.sqrt(q_):
        if sign != "=" or not val.is_number or not val.is_positive: raise No("relation")
        k2 = num(val ** 2); R = sp.expand(k2 - S)
        u, t1 = _signs(S, ">=", mm, "x_1 + x_2 = " + L(S)); w, t2 = _signs(P, ">=", mm, "x_1x_2 = " + L(P))
        out.append((_say("Để có ", "For ") + m("\\sqrt{x_1},\\ \\sqrt{x_2}") + _say(" cần hai nghiệm không âm: ", " both roots must be non-negative: ") + t1 + "; " + t2 + ".", True))
        out.append((_say("Bình phương hai vế (hai vế không âm): ", "Squaring (both sides are non-negative): ") + m("x_1 + x_2 + 2\\sqrt{x_1x_2} = %s %s 2\\sqrt{%s} = %s" % (L(k2), IFF, L(P), L(R))), True))
        if P.is_number:
            if P < 0: out.append((_say("Điều này không xảy ra.", "This is impossible."), False)); return out, sp.S.EmptySet
            rs = solve(sp.expand(R - 2 * num(sp.sqrt(P))), _say("Suy ra: ", "Hence: "))
        else:
            if R.is_number and R < 0: out.append((_say("Điều này vô lí vì vế phải âm.", "Impossible: the right-hand side is negative."), False)); return out, sp.S.EmptySet
            if not R.is_number: out.append((_say("Điều kiện: ", "Condition: ") + m("%s \\ge 0" % L(R)), False))
            rs = solve(sp.expand(4 * P - R ** 2), _say("Bình phương lần nữa và rút gọn: ", "Squaring again and simplifying: "))
        return out, sp.FiniteSet(*keep(rs, [(S, ">="), (P, ">="), (R, ">=")]))
    if lhs == sp.Abs(p_ - q_) and not (val.is_number and sign == "="):
        d2 = sp.expand(S ** 2 - 4 * P)
        if sign == "=":
            out.append((_say("Điều kiện: ", "Condition: ") + m("%s \\ge 0" % L(val)) + _say(". Khi đó ", ". Then ") + m("%s = %s %s \\left(x_1 + x_2\\right)^2 - 4x_1x_2 = %s^2" % (shown(lhs), L(val), IFF, _br(val))), True))
            return out, sp.FiniteSet(*keep(solve(sp.expand(d2 - val ** 2), _say("Thay vào và rút gọn: ", "Simplifying: ")), [(val, ">=")]))
        if not val.is_number or not val.is_nonnegative: raise No("relation")
        k2 = num(val ** 2); s, t = _signs(sp.expand(d2 - k2), sign, mm, L(sp.expand(d2 - k2)))
        out.append((_say("Vì hai vế không âm nên ", "Both sides are non-negative, so ") + m("%s %s %s %s \\left(x_1 + x_2\\right)^2 - 4x_1x_2 %s %s" % (shown(lhs), TEX[sign], L(val), IFF, TEX[sign], L(k2))), True)); out.append((_say("Thay vào và rút gọn: ", "Simplifying: ") + t, True))
        return out, s.intersect(ok)
    return None

def optimum(eq, x, mm, target, name, want, strict, ask):
    """The smallest / largest value of a symmetric polynomial in the roots, over all m for which the roots exist."""
    a, b, c = _quad(eq, x)
    if not a.is_number or any(not t.is_polynomial(mm) for t in (b, c)): raise No("coefficients")
    dn, D, how = _disc(a, b, c); ok, t = _signs(D, ">" if strict else ">=", mm, dn); S, P = sp.cancel(-b / a), sp.cancel(c / a); e = sp.expand(target) if target.is_polynomial(p_, q_) else None
    if e is None or e.free_symbols - {p_, q_}: raise No("expression")
    sn = _in_sums(e)
    if sn is None: raise No("not symmetric")
    G = sp.expand(sn.subs({s1: S, s2: P})); Q = sp.Poly(G, mm); N = name or "A"; M = L(mm); low = want == "min"
    if Q.degree() != 2 or not all(k.is_Rational for k in Q.all_coeffs()) or (Q.LC() > 0) != low: raise No("no such value")
    if not isinstance(ok, sp.Interval) : raise No("domain")
    out = [(_say("Ta có: ", "We have: ") + m("%s = %s = %s" % (dn, how, L(D))), True), (_say("Phương trình có hai nghiệm%s khi và chỉ khi ", "The equation has two %sroots if and only if ", _say(" phân biệt", "distinct ") if strict else "") + t, True), (_say("Theo định lí Vi-ét: ", "By Vieta's formulas: ") + viet_brace(S, P), True)]
    if ok == sp.S.Reals: more, _ = always_two(eq, x, mm, not strict); out[:2] = more[:2] + [(_say("nên phương trình có hai nghiệm với mọi ", "so the equation has two roots for every ") + m(M) + ".", False)]
    out.append((_say("Ta có: ", "We have: ") + m("%s = %s = %s = %s" % (N, shown(target), _sums_tex(sn), L(G))), True))
    A, B_, C_ = Q.all_coeffs(); h = -B_ / (2 * A); k = num(C_ - A * h ** 2); sq = ("" if A == 1 else "-" if A == -1 else L(A)) + ("\\left(%s\\right)^2" % L(mm - h) if h != 0 else M + "^2"); form = sq + ((" + " if k > 0 else " - ") + L(abs(k)) if k != 0 else ""); rl = "\\ge" if low else "\\le"
    if ok.contains(h) == True:
        at, v = h, k; out.append((m("%s = %s %s %s" % (N, form, rl, L(k))) + _say(". Dấu bằng xảy ra khi ", ". Equality holds when ") + m("%s = %s" % (M, L(h))) + ("" if ok == sp.S.Reals else _say(" (thỏa điều kiện)", " (condition satisfied)")) + ".", True))
    else:
        at = ok.start if h < ok.start else ok.end
        if not at.is_finite or ok.contains(at) != True: raise No("not reached")
        v = num(G.subs(mm, at)); q1 = mm - h; r1 = at - h
        out.append((m("%s = %s" % (N, form)) + ". " + _say("Vì ", "Since ") + m("%s %s %s" % (M, "\\ge" if h < at else "\\le", L(at))) + _say(" nên ", ", ") + m("%s %s %s %s 0" % (L(q1), "\\ge" if h < at else "\\le", L(r1), ">" if r1 > 0 else "<")) + _say(", do đó ", ", so ") + m("\\left(%s\\right)^2 \\ge %s" % (L(q1), L(r1 ** 2))) + _say(" và ", " and ") + m("%s %s %s" % (N, rl, L(v))) + _say(". Dấu bằng xảy ra khi ", ". Equality holds when ") + m("%s = %s" % (M, L(at))) + ".", True))
    what = _say("nhỏ nhất" if low else "lớn nhất", "smallest" if low else "largest")
    out.append((_say("Vậy %s đạt giá trị %s bằng %s khi %s.", "Therefore %s has its %s value %s when %s.", m(N), what, m(L(v)), m("%s = %s" % (M, L(at)))), True))
    return out, at, v

def check_optimum(eq, x, mm, target, want, strict, at, v):
    """Values from the numeric roots at many m where the roots exist: none beats v, and v is reached at the answer."""
    a, b, c = _quad(eq, x); f = [sp.lambdify(mm, t, "mpmath") for t in (a, b, c)]; g = sp.lambdify((p_, q_), target, "mpmath"); import mpmath as mp; sg = 1 if want == "min" else -1; seen = 0
    with mp.workdps(40):
        def value(r):
            z = mp.mpf(r.p) / r.q if r.is_Rational else mp.mpf(str(sp.N(r, 45))); A, B, C = (t(z) for t in f); d = B * B - 4 * A * C
            if abs(d) < mp.mpf("1e-30"): d = mp.mpf(0)
            if d < 0 or (strict and d == 0): return None
            w = mp.sqrt(d); return g((-B + w) / (2 * A), (-B - w) / (2 * A))
        best = value(at); t = mp.mpf(str(sp.N(v, 45)))
        if best is None or abs(best - t) > mp.mpf("1e-25") * (1 + abs(t)): raise No("check: optimum")
        pts = [sp.Rational(k, 7) for k in range(-700, 701)] + [sp.nsimplify(at) + e for e in (sp.Rational(1, 1000), -sp.Rational(1, 1000), sp.Rational(1, 50), -sp.Rational(1, 50))]
        for r in pts:
            w = value(sp.Rational(r) if r.is_Rational else r)
            if w is not None:
                seen += 1
                if sg * (w - t) < -mp.mpf("1e-25"): raise No("check: optimum beaten")
    if seen < 50: raise No("check: optimum domain")

def param(eq, x, mm, cond, rel=None):
    a, b, c = _quad(eq, x)
    if (a.free_symbols | b.free_symbols | c.free_symbols) - {mm}: raise No("symbols")
    if any(not t.is_polynomial(mm) for t in (a, b, c)): raise No("coefficients")
    dn, D, how = _disc(a, b, c); out = []; ok = sp.S.Reals
    if not a.is_number:
        if cond not in ("distinct", "double", "opposite"): raise No("a depends on m")
        za = _msolve(a, ">", mm).union(_msolve(a, "<", mm)); zero = sp.solveset(a, mm, sp.S.Reals); ok = za
        out.append((_say("Phương trình là phương trình bậc hai khi ", "The equation is quadratic when ") + m("%s \\ne 0" % L(a)) + (" " + m(IFF + ",\\ ".join("%s \\ne %s" % (L(mm), L(v)) for v in zero)) if a != mm else ""), True))
    out.append((_say("Ta có: ", "We have: ") + m("%s = %s = %s" % (dn, how, L(D))), True))
    S, P = sp.cancel(-b / a), sp.cancel(c / a)
    if cond in ("distinct", "none", "real"):
        op = {"distinct": ">", "none": "<", "real": ">="}[cond]; say = {"distinct": ("có hai nghiệm phân biệt", "has two distinct roots"), "none": ("vô nghiệm", "has no real root"), "real": ("có nghiệm", "has a real root")}[cond]
        s, t = _signs(D, op, mm, dn); out.append((_say("Phương trình %s khi và chỉ khi ", "The equation %s if and only if ", _say(*say)) + t, True)); s = s.intersect(ok)
        return out + [_final_m(s, mm, "")], s
    if cond == "double":
        s = sp.solveset(D, mm, sp.S.Reals)
        if not isinstance(s, sp.FiniteSet) and s != sp.S.EmptySet: raise No("double")
        t = _cond_tex(s, mm); out.append((_say("Phương trình có nghiệm kép khi và chỉ khi ", "The equation has a double root if and only if ") + m("%s = 0" % dn) + (" " + m("\\Leftrightarrow") + " " + t if t else _say(" (vô lí)", " (impossible)")), True)); s = s.intersect(ok)
        return out + [_final_m(s, mm, "")], s
    if cond == "opposite":
        out.pop(); s, t = _signs(sp.expand(a * c), "<", mm, "a \\cdot c = " + L(sp.expand(a * c)))
        out.append((_say("Phương trình có hai nghiệm trái dấu khi và chỉ khi ", "The equation has roots of opposite signs if and only if ") + t, True))
        return out + [_final_m(s, mm, "")], s
    if cond in ("pos2", "neg2"):
        s, t1 = _signs(D, ">", mm, dn); u, t2 = _signs(S, ">" if cond == "pos2" else "<", mm, "x_1 + x_2 = " + L(S)); w, t3 = _signs(P, ">", mm, "x_1x_2 = " + L(P))
        out.append((_say("Phương trình có hai nghiệm %s phân biệt khi và chỉ khi các điều kiện sau cùng thỏa mãn:", "The equation has two distinct %s roots if and only if all of these hold:", _say(*(("dương", "positive") if cond == "pos2" else ("âm", "negative")))), False))
        out += [(t1, True), (t2, True), (t3, True)]; s = s.intersect(u).intersect(w)
        return out + [_final_m(s, mm, "")], s
    if cond == "same2":
        s, t1 = _signs(D, ">", mm, dn); w, t2 = _signs(P, ">", mm, "x_1x_2 = " + L(P))
        out += [(_say("Phương trình có hai nghiệm phân biệt cùng dấu khi và chỉ khi các điều kiện sau cùng thỏa mãn:", "The equation has two distinct roots of the same sign if and only if all of these hold:"), False), (t1, True), (t2, True)]; s = s.intersect(w)
        return out + [_final_m(s, mm, "")], s
    if cond in ("gt2", "lt2", "between"):                     # both roots > k, both < k, x1 < k < x2
        k = rel; s, t1 = _signs(D, ">", mm, dn); K = L(k); pr = "\\left(x_1 %s\\right)\\left(x_2 %s\\right)" % ((("- " + K) if k > 0 else "+ " + L(-k),) * 2) if k != 0 else "x_1x_2"
        pk = sp.expand(P - k * S + k ** 2); ptex = (pr + " = x_1x_2 %s\\left(x_1 + x_2\\right) + %s = " % (("- " if k > 0 else "+ ") + (L(abs(k)) if abs(k) != 1 else ""), L(k ** 2)) if k != 0 else pr + " = ") + L(pk)
        w, t2 = _signs(pk, "<" if cond == "between" else ">", mm, ptex)
        say = {"gt2": ("lớn hơn %s", "greater than %s"), "lt2": ("nhỏ hơn %s", "less than %s")}.get(cond)
        out.append(((_say("Phương trình có hai nghiệm phân biệt %s khi và chỉ khi các điều kiện sau cùng thỏa mãn:", "The equation has two distinct roots %s if and only if all of these hold:", (say[0] if T["vi"] else say[1]) % m(K)) if say else
            _say("Phương trình có hai nghiệm thỏa mãn %s khi và chỉ khi các điều kiện sau cùng thỏa mãn:", "The equation has two roots with %s if and only if all of these hold:", m("x_1 < %s < x_2" % K))), False))
        out.append((t1, True)); s = s.intersect(w)
        if say: u, t3 = _signs(sp.expand(S - 2 * k), ">" if cond == "gt2" else "<", mm, "x_1 + x_2 - %s = " % L(2 * k) + L(sp.expand(S - 2 * k)) if k > 0 else "x_1 + x_2 + %s = " % L(-2 * k) + L(sp.expand(S - 2 * k)) if k < 0 else "x_1 + x_2 = " + L(S)); out.append((t3, True)); s = s.intersect(u)
        out.append((t2, True)); return out + [_final_m(s, mm, "")], s
    if cond in ("root", "root_other"):                       # one root is k; the other one
        k = rel; e = sp.expand(eq.subs(x, k))
        if not e.free_symbols: raise No("root")
        out = [(_say("Vì %s là nghiệm của phương trình nên ", "Since %s is a root, ", m("x = " + L(k))) + m("%s = 0" % L(clear(sp.Poly(e, mm), mm).as_expr())), True)]; more, rs = poly_roots(sp.Poly(e, mm), mm); out += more; s = sp.FiniteSet(*rs); T["also"] = []
        if cond == "root_other":
            for r in rs:
                o = num(S.subs(mm, r) - k); T["also"].append((r, o))
                out.append((_say("Với ", "For ") + m("%s = %s" % (L(mm), L(r))) + _say(", theo định lí Vi-ét: ", ", by Vieta's formulas: ") + m("x_1 + x_2 = -\\dfrac{b}{a} = " + L(num(S.subs(mm, r)))) + _say(" nên nghiệm còn lại là ", " so the other root is ") + m("x = " + L(o)) + ".", True))
        return out + [_final_m(s, mm, "")], s
    if cond == "rel_both":                                   # "x1, x2 are the two roots", not said whether they may be equal
        r1, r2 = param(eq, x, mm, "rel", rel), param(eq, x, mm, "rel_distinct", rel)
        if r1[1] != r2[1]: raise No("distinct or not")
        return r2
    if cond not in ("rel", "rel_distinct", "legs", "legs2"): raise No("condition")
    # a relation between the roots
    op = ">" if cond in ("rel_distinct", "legs2") else ">="; ok, t = _signs(D, op, mm, dn); legs = cond in ("legs", "legs2")
    out.append((_say("Phương trình có hai nghiệm%s ", "The equation has two %sroots ", _say(" phân biệt", "distinct ") if op == ">" else "") + m("x_1, x_2") + _say(" khi và chỉ khi ", " if and only if ") + t, True))
    if ok == sp.S.EmptySet: return out + [_final_m(ok, mm, "")], ok
    out.append((_say("Theo định lí Vi-ét: ", "By Vieta's formulas: ") + viet_brace(S, P), True))
    if legs:
        h = rel; u, t1 = _signs(S, ">", mm, "x_1 + x_2 = " + L(S)); w, t2 = _signs(P, ">", mm, "x_1x_2 = " + L(P)); ok = ok.intersect(u).intersect(w)
        out.append((_say("Hai nghiệm là độ dài hai cạnh nên phải dương: ", "The roots are lengths, so they must be positive: ") + t1 + "; " + t2 + ".", True))
        out.append((_say("Theo định lí Pythagore: ", "By the Pythagorean theorem: ") + m("x_1^2 + x_2^2 = %s" % (L(h) + "^2" if h.is_Integer else L(num(h ** 2)))), True)); rel = (p_ ** 2 + q_ ** 2, num(h ** 2), "=")
    lhs, rhs, sign = rel; e = lhs - rhs; M_ = mm in e.free_symbols; extra = []          # extra = conditions on m that squaring needs
    special = _special_relation(lhs, rhs, sign, S, P, mm, ok)
    if special:
        more, s = special; out += more
        return out + [_final_m(s, mm, "")], s
    if lhs == sp.Abs(p_ - q_) and rhs.is_number and rhs.is_nonnegative and sign == "=":      # |x1 - x2| = k: both sides >= 0, so squaring is an equivalence
        sq = sp.expand(rhs ** 2); out.append((_say("Vì hai vế không âm nên ", "Both sides are non-negative, so ") + m("%s = %s %s \\left(x_1 - x_2\\right)^2 = %s" % (shown(lhs), L(rhs), IFF, L(sq))), True)); lhs, rhs = (p_ - q_) ** 2, sq; e = lhs - rhs
    if e.has(sp.Abs) or _roots_in(e, p_) or _roots_in(e, q_): raise No("relation")
    n, de = sp.fraction(sp.together(e)); n, de = sp.expand(n), sp.expand(de); sn, sd = _in_sums(n), _in_sums(de); sg = "=" if sign == "=" else TEX[sign]; shown_rel = "%s %s %s" % (shown(lhs), sg, shown(rhs)); excl = sp.S.EmptySet
    if sn is None and de.is_number and sp.Poly(n, p_, q_).total_degree() > 1:          # x1^2 = S x1 - P: lower the powers, x1 x2 = P
        r = n / de
        for v in (p_, q_): r = sp.rem(sp.Poly(r, v), sp.Poly(v ** 2 - S * v + P, v)).as_expr()
        r = sp.Poly(sp.expand(r), p_, q_); k11 = r.coeff_monomial(p_ * q_); r = sp.expand(r.as_expr() - k11 * p_ * q_ + k11 * P)
        if sp.Poly(r, p_, q_).total_degree() > 1: raise No("relation")
        sq = lambda v: "%s^2 = %s" % (v, _lin_tex(S, P, v))
        out.append((_say("Vì %s là nghiệm của phương trình nên ", "Since %s is a root, ", m("x_1" if n.has(p_ ** 2) or not n.has(q_ ** 2) else "x_2")) + m(sq("x_1" if n.has(p_ ** 2) or not n.has(q_ ** 2) else "x_2")) + (_say("; tương tự ", "; similarly ") + m(sq("x_2")) if sp.degree(n, p_) > 1 and sp.degree(n, q_) > 1 else "") + ".", True))
        out.append((_say("Do đó: ", "Hence: ") + m("%s %s %s %s 0" % (shown_rel, IFF, _by_roots(r), sg)), True)); n, de = r, sp.Integer(1); sn, sd = _sym_m(n), sp.Integer(1); shown_rel = "%s %s 0" % (_by_roots(r), sg)
        low = True
    else: low = False
    if sign != "=" and (sn is None or sd is None or not de.is_number): raise No("relation")      # which root is x1 would matter
    if sn is not None and sd is not None:
        G = sp.expand(sn.subs({s1: S, s2: P})); H = sp.expand(sd.subs({s1: S, s2: P}))
        if H.free_symbols: excl = sp.solveset(H, mm, sp.S.Reals); out.append((_say("Điều kiện: ", "Condition: ") + m("%s \\ne 0 %s %s \\ne 0" % (shown(de), IFF, L(H))), False))
        elif H == 0: raise No("denominator")
        if not low: out.append((_say("Ta có: ", "We have: ") + m("%s %s %s %s 0" % (shown_rel, IFF, _sums_tex(sn), sg)), True))
    else:
        E = sp.Poly(n, p_, q_)
        if sign != "=" or not de.is_number or E.total_degree() != 1: raise No("relation")
        k1, k2, k0 = E.coeff_monomial(p_), E.coeff_monomial(q_), E.coeff_monomial(1)
        if sp.expand(k1 - k2) == 0 or not (k1.is_number and k2.is_number): raise No("relation")
        sol = sp.solve([k1 * p_ + k2 * q_ + k0, p_ + q_ - S], [p_, q_], dict=True)[0]; pv, qv = sp.expand(sol[p_]), sp.expand(sol[q_]); G = sp.expand(pv * qv - P)
        out.append((_say("Từ %s và %s suy ra ", "From %s and %s: ", m(shown_rel), m("x_1 + x_2 = " + L(S))) + m("x_1 = %s,\\ x_2 = %s" % (L(pv), L(qv))), True))
        out.append((_say("Thay vào ", "Substituting into ") + m("x_1x_2 = " + L(P)) + ": " + m("%s \\cdot %s = %s" % (_br(pv), _br(qv), L(P))), True))
    if not G.free_symbols: raise No("relation without m")
    if sign != "=":
        Q = sp.Poly(G / de, mm); sg_ = sign
        if Q.degree() > 2: raise No("degree in m")
        if all(c.is_Rational for c in Q.all_coeffs()):
            Q = sp.Poly(Q.clear_denoms(convert=True)[1].primitive()[1].as_expr(), mm)
            if Q.LC() < 0: Q, sg_ = -Q, FLIP[sign]
        s, t = _signs(Q.as_expr(), sg_, mm, L(Q.as_expr())); out.append((_say("Thay vào và rút gọn: ", "Simplifying: ") + t, True)); s = s.intersect(ok)
        if ok != sp.S.Reals: out.append((_say("Kết hợp với điều kiện ở trên.", "Combined with the condition above."), False))
        return out + [_final_m(s, mm, "")], s
    more, rs = poly_roots(sp.Poly(G, mm), mm); out.append((_say("Thay vào và rút gọn: ", "Simplifying: ") + m("%s = 0" % L(clear(sp.Poly(G, mm), mm).as_expr())), True)); out += more
    keep = [r for r in rs if ok.contains(r) == True and excl.contains(r) != True]
    if not (rs and ok == sp.S.Reals and excl == sp.S.EmptySet): out.append(_against(None, L(mm), rs, keep) if rs else (_say("Do đó không có ", "So there is no ") + m(L(mm)), False))
    s = sp.FiniteSet(*keep)
    return out + [_final_m(s, mm, "")], s

# ------------------------------------------------------------------------------------------------ a linear system with a parameter
def system_param(E, xy, mm, cond, rels, unique=True):
    x, y = xy; rows = []
    for a, b in E:
        P = sp.Poly(sp.expand(a - b), x, y) if sp.expand(a - b).is_polynomial(x, y, mm) else None
        if P is None or P.total_degree() != 1: raise No("system")
        rows.append([P.coeff_monomial(x), P.coeff_monomial(y), sp.expand(-P.coeff_monomial(1))])
    pick = [(0 if abs(rows[i][j]) == 1 else 1, 1 - j, i, j) for i in (0, 1) for j in (0, 1) if rows[i][j].is_number and rows[i][j] != 0]
    if not pick: raise No("no number as a coefficient")
    _a, _b, i, j = min(pick); q, p = (x, y) if j == 0 else (y, x); k = rows[i][j]; o = rows[1 - i]; M = L(mm)
    al, be = sp.expand(rows[i][2] / k), sp.expand(-rows[i][1 - j] / k)                            # q = al + be p
    A, B = sp.expand(o[1 - j] + o[j] * be), sp.expand(o[2] - o[j] * al); ex = al + be * p; exs = L(sp.expand(ex)) if not be.is_Add else L(al) + " + " + _br(be) + L(p) if al != 0 else _br(be) + L(p)
    out = [(_say("Từ phương trình %s ta có: ", "From the %s equation: ", _say(["thứ nhất", "thứ hai"][i], ["first", "second"][i])) + m("%s = %s" % (L(q), exs)), True)]
    lead = lambda c: "" if c == 1 else "-" if c == -1 else _br(c) if c.is_Add else L(c)
    out.append((_say("Thay vào phương trình còn lại và rút gọn: ", "Substituting into the other equation: ") + (m("%s%s = %s" % (lead(A), L(p), L(B))) if A != 0 else m("0 = %s" % L(B))) + " (*)", True))
    if cond in ("unique", "rel") and A == 0: raise No("never unique")
    zero = sp.solveset(A, mm, sp.S.Reals) if A.free_symbols else sp.S.EmptySet if A != 0 else sp.S.Reals
    if not isinstance(zero, sp.FiniteSet) and zero not in (sp.S.EmptySet, sp.S.Reals): raise No("coefficient")
    if zero != sp.S.Reals and zero != sp.S.EmptySet and sp.degree(A, mm) > 2: raise No("degree in m")
    if cond == "rel" and not unique and zero != sp.S.EmptySet: raise No("infinitely many solutions for some m")
    uniq = sp.S.Reals - zero; ne = lambda: ",\\ ".join("%s \\ne %s" % (M, L(v)) for v in sorted(zero, key=float))
    if cond == "none":
        if zero == sp.S.Reals: raise No("none")
        s = sp.FiniteSet(*[v for v in zero if num(B.subs(mm, v)) != 0]) if zero != sp.S.EmptySet else sp.S.EmptySet
        out.append((_say("Hệ vô nghiệm khi và chỉ khi (*) vô nghiệm, tức là ", "The system has no solution if and only if (*) has none, that is ") + m("%s = 0" % L(A)) + _say(" và ", " and ") + m("%s \\ne 0" % L(B)) + ".", True))
        if zero == sp.S.EmptySet: out.append((_say("Điều này không xảy ra.", "This is impossible."), True))
        else:
            for v in sorted(zero, key=float): w = num(B.subs(mm, v)); out.append((_say("Với ", "For ") + m("%s = %s" % (M, L(v))) + ": " + m("%s = %s" % (L(B) if B.free_symbols else "0", L(w) if B.free_symbols else L(w))) + (_say(" (thỏa mãn)", " (satisfied)") if w != 0 else _say(" (loại, hệ có vô số nghiệm)", " (rejected: infinitely many solutions)")), True))
        return out + [_final_m(s, mm, "")], s
    if zero == sp.S.EmptySet: out.append((_say("Vì ", "Since ") + m("%s \\ne 0" % L(A)) + _say(" với mọi %s nên hệ luôn có nghiệm duy nhất.", " for every %s the system always has exactly one solution.", m(M)), True))
    else: out.append((_say("Hệ có nghiệm duy nhất khi và chỉ khi (*) có nghiệm duy nhất, tức là ", "The system has exactly one solution if and only if (*) has, that is ") + m("%s \\ne 0" % L(A) + ("" if A == mm else " %s %s" % (IFF, ne()))) + ".", True))
    if cond == "unique": return out + [(_say("Vậy ", "Therefore ") + (_say("mọi ", "every ") + m(M) if zero == sp.S.EmptySet else m(ne())) + ".", True)], uniq
    pv = sp.cancel(B / A); qv = sp.cancel(al + be * pv); val = {p: pv, q: qv}; s = uniq
    out.append((_say("Khi đó ", "Then ") + m("%s = %s,\\ %s = %s" % (L(x), L(val[x]), L(y), L(val[y]))) + ".", True))
    for lhs, rhs, sign in rels:
        e = lhs - rhs
        if not e.is_polynomial(x, y, mm): raise No("relation")
        n, d = sp.fraction(sp.together(e.subs(val, simultaneous=True))); n = sp.expand(n); sg = "=" if sign == "=" else TEX[sign]; text = "%s %s %s" % (L(lhs), sg, L(rhs))
        if not n.free_symbols: raise No("relation without m")
        if sign == "=":
            N = clear(sp.Poly(n, mm), mm); out.append((_say("Thay vào ", "Substituting into ") + m(text) + _say(" và rút gọn: ", ": ") + m("%s = 0" % L(N.as_expr())), True)); more, rs = poly_roots(N, mm); out += more; keep = [r for r in rs if uniq.contains(r) == True]
            if zero != sp.S.EmptySet: out.append(_against(None, M, rs, keep) if rs else (_say("Do đó không có ", "So there is no ") + m(M) + ".", False))
            t = sp.FiniteSet(*keep)
        else:
            if not d.is_number: raise No("relation")
            Q = sp.Poly(n / d, mm); o_ = sign
            if Q.degree() > 2: raise No("degree in m")
            if all(c.is_Rational for c in Q.all_coeffs()):
                Q = sp.Poly(Q.clear_denoms(convert=True)[1].primitive()[1].as_expr(), mm)
                if Q.LC() < 0: Q, o_ = -Q, FLIP[sign]
            t, tt = _signs(Q.as_expr(), o_, mm, L(Q.as_expr())); out.append((_say("Thay vào ", "Substituting into ") + m(text) + _say(" và rút gọn: ", ": ") + tt, True))
        s = s.intersect(t)
    return out + [_final_m(s, mm, "")], s

def check_system_param(E, xy, mm, cond, rels, s):
    """Cramer at every critical m and inside every interval between two of them, against the set that was found."""
    x, y = xy; R = [[sp.expand(a - b).coeff(x, 1).coeff(y, 0), sp.expand(a - b).coeff(y, 1).coeff(x, 0), -sp.expand(a - b).subs({x: 0, y: 0})] for a, b in E]; (a, b, c), (d, e, f) = R
    D, X, Y = (sp.expand(t) for t in (a * e - b * d, c * e - b * f, a * f - c * d)); crit = set(); polys = [D, X, Y]
    for l, r, _o in rels: polys.append(sp.expand(sp.fraction(sp.together((l - r).subs({x: X / D, y: Y / D}, simultaneous=True)))[0]))
    for g in polys:
        if g.free_symbols: crit |= set(sp.real_roots(sp.Poly(g, mm)))
    crit |= {v for v in (s if isinstance(s, sp.FiniteSet) else s.boundary) if v.is_finite}; cs = sorted({sp.Rational(str(sp.N(r, 30))) for r in crit})
    pts = list(crit) + [(u + w) / 2 for u, w in zip(cs, cs[1:]) if w - u > sp.Rational(1, 10 ** 20)] + ([cs[0] - 1, cs[-1] + 1] if cs else [sp.Integer(0), sp.Integer(1)]); tiny = sp.Float("1e-25")
    for v in pts:
        N_ = lambda t: sp.N(sp.sympify(t).subs(mm, v), 40); dv, xv, yv = N_(D), N_(X), N_(Y)
        if abs(dv) < tiny:
            if cond == "none":                            # proportional rows: no solution unless the right sides are proportional too
                if all(abs(N_(t)) < tiny for t in (a, b)) or all(abs(N_(t)) < tiny for t in (d, e)): raise No("check: zero row")
                truth = not (abs(xv) < tiny and abs(yv) < tiny)
            else: truth = False
        else:
            truth = cond != "none"
            for l, r, o in rels:
                g = sp.N((l - r).subs({x: xv / dv, y: yv / dv, mm: sp.N(v, 40)}, simultaneous=True), 30); near = abs(g) < sp.Float("1e-18")
                truth = truth and bool(near if o == "=" else (near and o in ("<=", ">=")) or (not near and bool(g > 0) == (o[0] == ">")))
        if bool(s.contains(v)) != truth: raise No("check: m = %s" % v)

# ------------------------------------------------------------------------------------------------ numbers with square roots
def evaluate(raw, tex, name):
    """A sum of terms: each term simplified on its own, then added."""
    terms = sp.Add.make_args(raw); out = []; vals = []; N = name or None
    for t in terms:
        if t.has(sp.pi): raise No("pi")
        v = num(t.doit())
        for q in v.atoms(sp.Pow):
            if q.exp.is_Rational and not q.exp.is_Integer and not (q.base.is_Integer and q.exp == sp.Rational(1, 2)): raise No("nested root")
        vals.append(v); s = L(v)
        inner = [q for q in t.atoms(sp.Pow) if q.exp == sp.Rational(1, 2) and q.base.has(sp.sqrt(2).func) and not q.base.is_Integer and q.base.atoms(sp.Pow)]
        if inner:
            for q in inner:
                w = num(q.doit()); sq = "\\sqrt{\\left(%s\\right)^2} = \\left|%s\\right|" % (L(w), L(w)); out.append((m("%s = %s = %s" % (L(q), sq, L(w))), True))
        elif sp.latex(t) != s:
            top, bot = sp.fraction(t); top, bot = sp.sympify(top).doit(), sp.sympify(bot).doit()
            if bot.is_Add and bot.has(sp.Pow):               # a / (b + c sqrt d): multiply by the conjugate
                irr = sp.Add(*[k for k in bot.args if not k.is_Rational][-1:]); conj = sp.expand(bot - 2 * irr); d = num(bot * conj)
                if not d.is_Rational: raise No("denominator")
                out.append((m("\\frac{%s}{%s} = \\frac{%s}{%s} = %s" % (L(top), L(bot), (_br(top) + "\\left(" + L(conj) + "\\right)") if top != 1 else L(conj), "\\left(%s\\right)\\left(%s\\right)" % (L(bot), L(conj)), s)), True))
            elif len(terms) > 1: out.append((m("%s = %s" % (L(t), s)), True))
    tot = num(sum(vals)); head = (N + " = " if N else "") + tex
    if len(vals) > 1: out.append((_say("Do đó: ", "Hence: ") + m("%s = %s = %s" % (head, total(vals), L(tot))), True))
    else: out.append((m("%s = %s" % (head, L(tot))), True))
    return out + [(_say("Vậy ", "Therefore ") + m("%s = %s" % (N or tex, L(tot))) + ".", True)], tot

# ------------------------------------------------------------------------------------------------ checks by another route
def _zero(e): return e == 0 or abs(sp.N(e, 40)) < sp.Float("1e-30")
def _engine(task):
    import solver
    return solver.run_solve({"tasks": [task], "seconds": 6})["results"][0]
def _exprs(r, names): return [tuple(sp.N(sp.sympify(str(d[n]["approx"]) if isinstance(d[n], dict) else str(d[n])), 15) for n in names) for d in r.get("solutions") or []]
def _same(A, B):
    A, B = [[float(sp.N(v)) for v in t] for t in A], [[float(v) for v in t] for t in B]
    return len(A) == len(B) and all(any(all(abs(p - q) < 1e-7 * (1 + abs(p)) for p, q in zip(a, b)) for b in B) for a in A)
SURE = ("solved_exact", "solved_recognised", "proven_none")

def _by_resultants(names, sols, eqs):
    """Polynomial system of two: the real roots of both eliminants, every pair tried in the equations at 40 digits."""
    x, y = (sp.Symbol(n, real=True) for n in names); F = [sp.expand(a - b) for a, b in eqs]
    if any(not f.is_polynomial(x, y) or any(not c.is_Rational for c in sp.Poly(f, x, y).coeffs()) for f in F): return False
    Rx, Ry = sp.resultant(F[0], F[1], y), sp.resultant(F[0], F[1], x)
    if Rx == 0 or Ry == 0 or not Rx.has(x) or not Ry.has(y): return False
    X, Y = ([sp.N(r, 50) for r in sp.real_roots(sp.Poly(R, v), multiple=False) for r in [r[0]]] for R, v in ((Rx, x), (Ry, y))); G = [sp.lambdify((x, y), f, "mpmath") for f in F]; import mpmath as mp
    with mp.workdps(45):
        got = [(u, w) for u in X for w in Y if all(abs(g(mp.mpf(str(u)), mp.mpf(str(w)))) < mp.mpf("1e-30") for g in G)]
    return _same(sols, got)

def check_solutions(part, names, sols, eqs):
    for s in sols:
        for a, b in eqs:
            if not _zero((a - b).subs(dict(zip([sp.Symbol(n, real=True) for n in names], s)))): raise No("check: substitution")
    t = {"kind": "equation", "vars": names, "goal": part["eq"]} if len(eqs) == 1 else {"kind": "system", "vars": names, "equations": part["eqs"]}
    sy = [sp.Symbol(n, real=True) for n in names]; two = len(names) == 2 and len(eqs) == 2 and all(sp.expand(a - b).is_polynomial(*sy) and sp.Poly(sp.expand(a - b), *sy).total_degree() == 2 for a, b in eqs)
    if two and _by_resultants(names, sols, eqs): return            # the general solver is slow on two equations of degree 2
    r = _engine(t)
    if r["status"] not in SURE:
        if not two and len(names) == 2 and _by_resultants(names, sols, eqs): return
        raise No("check: engine " + r["status"])
    if not _same(sols, _exprs(r, names)): raise No("check: engine disagrees")

def check_set(part, x, s, f, op):
    r = _engine({"kind": "inequality_solve", "vars": [str(x)], "goal": part["eq"]})
    if r["status"] != "solved_exact": raise No("check: engine " + r["status"])
    got = sp.sympify(r["set"], locals={str(x): x}); rnd = random.Random(3)
    pts = [sp.Rational(rnd.randint(-400, 400), 7) for _ in range(60)] + [b for b in s.boundary if b.is_finite] + [b for b in got.boundary if b.is_finite]
    for v in pts:
        t = bool(sp.Rel(f.subs(x, v), 0, op))
        if bool(s.contains(v)) != t or bool(got.contains(v)) != t: raise No("check: set")

def check_value(eq, x, target, val):
    r = sp.Poly(sp.expand(eq), x).nroots(n=50)
    if len(r) != 2 or any(abs(sp.im(v)) > 1e-30 for v in r): raise No("check: roots")
    for a, b in (r, r[::-1]):
        if abs(sp.N(target.subs({p_: a, q_: b}, simultaneous=True) - val, 40)) > sp.Float("1e-25"): raise No("check: value")

def _candidates(e, eq, x, mm):
    """Polynomials in m whose real roots contain every m at which e(x1, x2, m) = 0 or a term of e stops being defined."""
    roots_ = _roots_in(e, p_) + _roots_in(e, q_); f = lambda v: sp.expand(eq.subs(x, v)); f1, f2 = f(p_), f(q_)
    if roots_:                                           # sqrt(x1), sqrt(x2): x1 = p^2, x2 = q^2, both signs of p and q come along
        if any(r not in (sp.sqrt(p_), sp.sqrt(q_)) for r in roots_) or e.has(sp.Abs): raise No("check: roots")
        e = e.subs({sp.sqrt(p_): p_, sp.sqrt(q_): q_, p_: p_ ** 2, q_: q_ ** 2}, simultaneous=True); f1, f2 = f(p_ ** 2), f(q_ ** 2)
    ab = sorted(e.atoms(sp.Abs), key=sp.default_sort_key)
    if len(ab) > 2: raise No("check: abs")
    branches = [e]
    for w in ab: branches = [t.subs(w, k * w.args[0]) for t in branches for k in (1, -1)]
    out = []
    for t in branches + [w.args[0] for w in ab]:
        n, d = sp.fraction(sp.together(t))
        for g in (n, d):
            g = sp.expand(g)
            if g.has(p_, q_): r = sp.resultant(sp.resultant(g, f1, p_), f2, q_); out += [r] if r.has(mm) else []
    return out

def check_param(eq, x, mm, cond, rel, s):
    """Decide the property from the numeric roots at many values of m (random, and at / next to every answer and every
    critical value) and compare with the set that was found."""
    a, b, c = _quad(eq, x); D = sp.expand(b * b - 4 * a * c); rnd = random.Random(5); eps = sp.Rational(1, 10 ** 6)
    crit = set()
    for e in (a, c, D, b):
        if e.free_symbols: crit |= {r for r in sp.real_roots(sp.Poly(e, mm))}
    crit |= {v for v in (s if isinstance(s, sp.FiniteSet) else s.boundary) if v.is_finite}
    pts = [sp.Rational(rnd.randint(-900, 900), 37) for _ in range(40)] + [r + d for r in crit for d in (0, eps, -eps)]
    new = cond in ("gt2", "lt2", "between", "root", "root_other")
    if rel is not None:                                  # every m where the truth can change: the relation's own candidates by resultants
        if new: R = [sp.expand(eq.subs(x, rel))]
        elif cond in ("legs", "legs2"): R = _candidates(p_ ** 2 + q_ ** 2 - rel ** 2, eq, x, mm)
        else: R = _candidates(rel[0] - rel[1], eq, x, mm)
        for e in R:
            for g, _e in sp.factor_list(e, mm)[1]:
                if sp.degree(g, mm) > 8: raise No("check: degree")
                crit |= set(sp.real_roots(sp.Poly(g, mm)))
        cs = sorted({sp.Rational(str(sp.N(r, 30))) for r in crit}); pts += list(crit)          # one m inside every interval between two of them
        pts += [(u + w) / 2 for u, w in zip(cs, cs[1:]) if w - u > sp.Rational(1, 10 ** 20)] + ([cs[0] - 1, cs[-1] + 1] if cs else [])
    for v in pts:
        A, B, C, d = (sp.sympify(t).subs(mm, v) for t in (a, b, c, D)); d = num(d); A = num(A)
        if A == 0:
            if cond in ("distinct", "double", "opposite", "pos2", "neg2", "same2", "rel", "rel_distinct"): truth = False
            elif new or cond in ("legs", "legs2"): raise No("check: degree")
            else: raise No("check: degree")
        elif cond == "none": truth = bool(d < 0)
        elif cond == "real": truth = bool(d >= 0)
        elif cond == "double": truth = bool(d == 0)
        elif cond == "distinct": truth = bool(d > 0)
        elif d < 0: truth = False
        else:
            w = sp.sqrt(d); r1, r2 = (-B + w) / (2 * A), (-B - w) / (2 * A); f1, f2 = sp.N(r1, 40), sp.N(r2, 40); tiny = sp.Float("1e-25")
            if cond == "opposite": truth = bool(f1 * f2 < -tiny)
            elif cond == "pos2": truth = bool(d > 0 and f1 > tiny and f2 > tiny)
            elif cond == "same2": truth = bool(d > 0 and f1 * f2 > tiny)
            elif cond == "neg2": truth = bool(d > 0 and f1 < -tiny and f2 < -tiny)
            elif cond == "gt2": truth = bool(d > 0 and f1 - rel > tiny and f2 - rel > tiny)
            elif cond == "lt2": truth = bool(d > 0 and rel - f1 > tiny and rel - f2 > tiny)
            elif cond == "between": truth = bool((f1 - rel) * (f2 - rel) < -tiny)
            elif cond in ("root", "root_other"): truth = bool(abs(f1 - rel) < tiny or abs(f2 - rel) < tiny)
            elif cond in ("legs", "legs2"): truth = bool((d > 0 or cond == "legs") and f1 > tiny and f2 > tiny and abs(f1 ** 2 + f2 ** 2 - rel ** 2) < tiny * 10 ** 5)
            else:
                truth = False; sign = rel[2]
                for u, z in ((f1, f2), (f2, f1)):
                    g = sp.N((rel[0] - rel[1]).subs({p_: u, q_: z, mm: sp.N(v, 40)}, simultaneous=True), 30)
                    if not g.is_finite or not g.is_real: continue
                    near = abs(g) < sp.Float("1e-18")
                    if near if sign == "=" else (near and sign in ("<=", ">=")) or (not near and bool(g > 0) == (sign[0] == ">")): truth = True
                if cond in ("rel_distinct", "rel_both") and d == 0: truth = False
        if bool(s.contains(v)) != truth: raise No("check: m = %s" % v)

# ------------------------------------------------------------------------------------------------ dispatch
def do(part):
    """A parabola and a line come as the equation of their common points: one line says so first."""
    g = part.get("graph")
    if not g: return _do(part)
    x = sp.Symbol("x", real=True); mm = part.get("param"); names = ["x"] + ([mm] if mm else []); P, D = parse(g["P"], names), parse(g["d"], names); R = sp.expand(D)
    if P.free_symbols != {x} or sp.expand(P / x ** 2).free_symbols or not R.is_polynomial(x) or sp.degree(R, x) != 1 or R.coeff(x, 1) == 0: raise No("graph")
    Q = sp.Poly(sp.expand(P - R), x); k = [c for c in Q.all_coeffs()]
    lcm = sp.ilcm(1, *[sp.fraction(sp.together(t))[1] for t in sp.Poly(Q.as_expr(), *([x] + ([sp.Symbol(mm, real=True)] if mm else []))).coeffs()]); Q = sp.Poly(sp.expand(Q.as_expr() * lcm * (1 if k[0] > 0 else -1)), x)
    eq = L(Q.as_expr()) if not mm else _quad_tex(Q, x); head = (_say("Phương trình hoành độ giao điểm của %s và %s: ", "The common points of %s and %s satisfy: ", m("(d)"), m("(P)")) + m("%s = %s %s %s = 0" % (L(P), L(R) if not mm else _quad_tex(sp.Poly(R, x), x), IFF, eq)) + " (1)", True)
    part = dict(part, eq="%s = 0" % sp.sstr(Q.as_expr()), tex=eq + " = 0")
    SAY = {"distinct": ("%s cắt %s tại hai điểm phân biệt khi và chỉ khi (1) có hai nghiệm phân biệt.", "%s and %s meet at two distinct points if and only if (1) has two distinct roots."), "double": ("%s tiếp xúc với %s khi và chỉ khi (1) có nghiệm kép.", "%s touches %s if and only if (1) has a double root."),
           "none": ("%s và %s không có điểm chung khi và chỉ khi (1) vô nghiệm.", "%s and %s have no common point if and only if (1) has no real root."), "real": ("%s và %s có điểm chung khi và chỉ khi (1) có nghiệm.", "%s and %s have a common point if and only if (1) has a real root.")}
    if part["type"] == "meet":
        v = None
        if part.get("value") is not None: v = parse(part["value"], [])
        q = sp.expand(Q.as_expr() if v is None else Q.as_expr().subs(sp.Symbol(mm, real=True), v)); dv = R if v is None else sp.expand(R.subs(sp.Symbol(mm, real=True), v))
        if q.free_symbols != {x} or sp.degree(q, x) != 2: raise No("graph")
        lines, sols = equation(q, sp.Integer(0), x, L(q) + " = 0"); lines.pop(); sols = sorted(sols, key=float); check_solutions({"eq": sp.sstr(q) + " = 0"}, ["x"], [(w,) for w in sols], [(q, sp.Integer(0))]); pts = []
        out = [] if v is None else [(_say("Khi %s, đường thẳng là ", "When %s the line is ", m("%s = %s" % (mm, L(v)))) + m("(d): y = " + L(dv)) + ".", False)]
        out.append((_say("Phương trình hoành độ giao điểm của %s và %s: ", "The common points of %s and %s satisfy: ", m("(d)"), m("(P)")) + m("%s = %s %s %s = 0" % (L(P), L(dv), IFF, L(q))), True)); out += lines
        for w in sols:
            y = num(sp.expand(dv.subs(x, w)))
            if num(sp.expand(P.subs(x, w) - y)) != 0: raise No("check: point")
            pts.append((w, y)); out.append((_say("Với ", "For ") + m("x = " + L(w)) + _say(" thì ", ": ") + m("y = " + L(y)) + ".", True))
        tx = ",\\ ".join("\\left(%s;\\ %s\\right)" % (L(a), L(b)) for a, b in pts)
        out.append(((_say("Vậy tọa độ giao điểm là ", "Therefore the common points are ") + m(tx) if pts else _say("Vậy hai đồ thị không có điểm chung", "Therefore the graphs have no common point")) + ".", True))
        return out, {"kind": "sols", "value": [[str(a), str(b)] for a, b in pts], "tex": tx or "\\varnothing"}
    lines, ans = _do(part); c = part.get("cond") or ("distinct" if part["type"] == "always_two" else None)
    say = SAY.get(c) or SAY["distinct"]; lines = [head, (_say(*say, *((m("(d)"), m("(P)")))), False)] + lines
    if part["type"] == "always_two": lines[-1] = (_say("Vậy %s luôn cắt %s tại hai điểm phân biệt với mọi %s (đpcm).", "Therefore %s and %s meet at two distinct points for every %s (QED).", m("(d)"), m("(P)"), m(mm)), True)
    return lines, ans

def _quad_tex(Q, x):
    """Collected in x: x^2 - 2(m + 1)x + m^2 + 2."""
    out = ""
    for (e,), c in Q.terms():
        c = sp.factor(c) if e else sp.expand(c); neg = c.could_extract_minus_sign() and not (c.is_Add and not e); v = "" if e == 0 else L(x) if e == 1 else L(x) + "^%d" % e
        if c.is_Add and e: body = "\\left(" + L(c) + "\\right)" + v; neg = False
        elif c.is_Add: body = L(c); neg = body.startswith("-"); body = body[1:].strip() if neg else body
        else: c_ = -c if neg else c; body = (L(c_) if (c_ != 1 or not e) else "") + v
        out += (" - " if neg else " + ") + body if out else ("-" if neg else "") + body
    return out

def _do(part):
    k = part["type"]; T["raw"] = None; T["also"] = []; T["param"] = sp.Symbol(part["param"], real=True) if part.get("param") and k == "param" else None
    def rel(s, names):
        for op in ("<=", ">=", "=", "<", ">"):
            if op in s: a, b = s.split(op); return parse(a, names), parse(b, names), op
        raise No("relation")
    if k == "equation":
        x = sp.Symbol(part["var"], real=True); a, b, op = rel(part["eq"], [part["var"]])
        T["raw"] = sp.Add(*[raw(q, [part["var"]]) for q in part["eq"].split("=")], evaluate=False)
        lines, sols = equation(a, b, x, part["tex"]); sols = sorted(sols, key=float)
        check_solutions(part, [part["var"]], [(v,) for v in sols], [(a, b)])
        return lines, {"kind": "sols", "value": [[str(v)] for v in sols], "tex": ("S = \\left\\{" + ";\\ ".join(L(v) for v in sols) + "\\right\\}") if sols else "S = \\varnothing"}
    if k == "system":
        names = part["vars"]; xy = [sp.Symbol(n, real=True) for n in names]; E = [rel(s, names)[:2] for s in part["eqs"]]
        lines, sols = system(E, xy, [[raw(q, names) for q in s.split("=")] for s in part["eqs"]]); check_solutions(part, names, sols, E)
        return lines, {"kind": "sols", "value": [[str(v) for v in s] for s in sols], "tex": (",\\ ".join("(%s; %s) = \\left(%s;\\ %s\\right)" % (names[0], names[1], L(s[0]), L(s[1])) for s in sols)) or "S = \\varnothing"}
    if k in ("sys_at_m", "sys_param"):
        names = part["vars"]; xy = [sp.Symbol(n, real=True) for n in names]; mm = sp.Symbol(part["param"], real=True); E = [rel(s, names + [part["param"]])[:2] for s in part["eqs"]]
        if k == "sys_at_m":
            v = parse(part["value"], []); E = [(sp.expand(a.subs(mm, v)), sp.expand(b.subs(mm, v))) for a, b in E]; txt = ["%s = %s" % (sp.sstr(a), sp.sstr(b)) for a, b in E]
            if any(not {*xy} & (a - b).free_symbols for a, b in E): raise No("system")
            lines, sols = system(E, xy); check_solutions({"eqs": txt}, names, sols, E); head = (_say("Khi %s, hệ trở thành: ", "When %s the system becomes: ", m("%s = %s" % (L(mm), L(v)))) + "$$\\left\\{\\begin{aligned}" + "\\\\".join("&%s = %s" % (L(a), L(b)) for a, b in E) + "\\end{aligned}\\right.$$", True)
            if lines[0][0].split("$$")[1:2] == head[0].split("$$")[1:2]: lines = lines[1:]
            return [head] + lines, {"kind": "sols", "value": [[str(w) for w in s] for s in sols], "tex": (",\\ ".join("(%s; %s) = \\left(%s;\\ %s\\right)" % (names[0], names[1], L(s[0]), L(s[1])) for s in sols)) or "S = \\varnothing"}
        rels = [rel(s, names + [part["param"]]) for s in part.get("rels") or []]; lines, s = system_param(E, xy, mm, part["cond"], rels, bool(part.get("unique", True))); check_system_param(E, xy, mm, part["cond"], rels, s)
        t = _cond_tex(s, mm) if part["cond"] != "unique" else re.sub(r"^\S+ |\.$", "", lines[-1][0])
        return lines, {"kind": "mset", "value": _set_str(s), "tex": "", "text": t or _say("Không có %s", "No %s", m(L(mm)))}
    if k == "inequality":
        x = sp.Symbol(part["var"], real=True); a, b, op = rel(part["eq"], [part["var"]]); lines, s = inequality(a, b, op, x, part["tex"]); check_set(part, x, s, a - b, op)
        return lines, {"kind": "mset", "value": _set_str(s), "tex": "S = " + L(s)}
    if k == "evaluate":
        e = parse(part["expr"], []); lines, v = evaluate(raw(part["expr"], []), part["tex"], part.get("name"))
        if abs(sp.N(e - v, 40)) > sp.Float("1e-30"): raise No("check: value")
        return lines, {"kind": "value", "value": str(v), "tex": (part["name"] + " = " if part.get("name") else "") + L(v)}
    x = sp.Symbol(part["var"], real=True); mm = sp.Symbol(part["param"], real=True) if part.get("param") else None
    a, b, _op = rel(part["eq"], [part["var"]] + ([part["param"]] if mm is not None else [])); eq = sp.expand(a - b)
    if k == "vieta":
        t = parse(part["target"], ["p", "q"]); lines, v = viet_value(eq, x, t, part.get("name")); check_value(eq, x, t, v)
        return lines, {"kind": "value", "value": str(v), "tex": (part.get("name") or shown(t)) + " = " + L(v)}
    if k == "two_distinct":                                 # numbers only: "show that it has two distinct roots"
        A, B, C = _quad(eq, x); dn, D, how = _disc(A, B, C)
        if not D > 0: raise No("false")
        return [(_say("Ta có: ", "We have: ") + m("%s = %s = %s > 0" % (dn, how, L(D))), True), (_say("Vậy phương trình có hai nghiệm phân biệt (đpcm).", "Therefore the equation has two distinct roots (QED)."), True)], {"kind": "proof", "value": True, "tex": ""}
    if k in ("always_two", "always_real"):
        lines, _ = always_two(eq, x, mm, k == "always_real"); A, B, C = _quad(eq, x); r = _engine({"kind": "prove", "vars": [part["param"]], "goal": ("%s >= 0" if k == "always_real" else "%s > 0") % sp.sstr(sp.expand(B * B - 4 * A * C))}) if (B * B - 4 * A * C).expand().free_symbols else {"status": "proven"}
        if r["status"] != "proven": raise No("check: engine " + r["status"])
        return lines, {"kind": "proof", "value": True, "tex": ""}
    if k == "at_m":
        v = parse(part["value"], []); e = sp.expand(eq.subs(mm, v)); tex = L(e) + " = 0"
        lines, sols = equation(e, sp.Integer(0), x, tex); sols = sorted(sols, key=float); check_solutions({"eq": sp.sstr(e) + " = 0"}, [part["var"]], [(w,) for w in sols], [(e, sp.Integer(0))])
        return [(_say("Khi %s, phương trình trở thành: ", "When %s the equation becomes: ", m("%s = %s" % (L(mm), L(v)))) + m(tex), True)] + lines, {"kind": "sols", "value": [[str(w)] for w in sols], "tex": ("S = \\left\\{" + ";\\ ".join(L(w) for w in sols) + "\\right\\}") if sols else "S = \\varnothing"}
    if k == "optimum":
        t = parse(part["target"], ["p", "q"]); lines, at, v = optimum(eq, x, mm, t, part.get("name"), part["want"], bool(part.get("distinct")), part["ask"])
        if part.get("unsure") and not part.get("distinct") and num(sp.discriminant(eq, x).subs(mm, at)) == 0: raise No("distinct or not")
        check_optimum(eq, x, mm, t, part["want"], bool(part.get("distinct")), at, v)
        if part["ask"] == "value": return lines, {"kind": "value", "value": str(v), "tex": L(v)}
        return lines, {"kind": "mset", "value": _set_str(sp.FiniteSet(at)), "tex": "", "text": m("%s = %s" % (L(mm), L(at)))}
    if k == "param":
        r = rel(part["rel"], ["p", "q"] + [part["param"]]) if part.get("rel") else num(parse(part["at"], [])) if part.get("at") is not None else None
        if part.get("at") is not None and not (r.is_number and r.is_real and (r.is_Rational or part["cond"] in ("legs", "legs2"))): raise No("number")
        if part["cond"] in ("legs", "legs2") and not r > 0: raise No("number")
        lines, s = param(eq, x, mm, part["cond"], r); also = T["also"]; check_param(eq, x, mm, part["cond"], r, s); t = _cond_tex(s, mm)
        for v, o in also:                                     # the other root, put back into the equation
            if not _zero(eq.subs({mm: v, x: o}, simultaneous=True)) or not _zero(num(sp.Poly(eq.subs(mm, v), x).all_coeffs()[2] / sp.Poly(eq.subs(mm, v), x).all_coeffs()[0]) - r * o): raise No("check: other root")
        if also: t = "; ".join(m("%s = %s" % (L(mm), L(v))) + _say(", nghiệm còn lại ", ", the other root ") + m("x = " + L(o)) for v, o in also)
        return lines, {"kind": "mset", "value": _set_str(s), "tex": "", "text": t or _say("Không có %s", "No %s", m(L(mm)))}
    raise No("type " + k)

def run(job):
    T["vi"] = job.get("lang") != "en"; out = []; t0 = time.perf_counter()
    for part in job.get("parts") or []:
        try: lines, ans = do(part)
        except No as e: return {"status": "none", "part": part.get("part", ""), "why": str(e)}
        except (TypeError, ValueError, KeyError, NotImplementedError, AttributeError, ZeroDivisionError, sp.PolynomialError) as e:
            return {"status": "none", "part": part.get("part", ""), "why": "%s: %s" % (type(e).__name__, str(e)[:120])}
        out.append({"part": part.get("part", ""), "lines": [{"text": re.sub(r"(?<!\^\{)\\frac", r"\\dfrac", t).replace("\\Leftrightarrow  ", "\\Leftrightarrow "), "graded": bool(g)} for t, g in lines], "answer": ans})
    return {"status": "solved" if out else "none", "parts": out, "seconds": round(time.perf_counter() - t0, 2)}
