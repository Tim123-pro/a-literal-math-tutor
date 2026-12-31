"""Theorem knowledge base + instantiation + sound backward chaining (Job 6).

Applies general mathematical theorems by:
  1. Fast shape-signature indexing (relation kind, function heads, degree, arity, symmetry)
     plus numeric abstraction (3, 4, 5 -> _n0, _n1, _n2) so numeric instances retrieve general theorems.
  2. Structural instantiation reusing `ineq_lib._m` (commutative sums/products, powers, sub-terms)
     followed by a 20-point numeric pre-screen to reject wrong bindings in milliseconds.
  3. Sound backward chaining (depth <= 3, cheapest sub-goals first, memoised, cycle-safe, deadline):
     a theorem application is marked "proven" ONLY when every instantiated hypothesis is PROVEN
     (by domain/givens, fact_cache if available, exact algebra/solver check, DDAR for geometry,
     or another KB theorem whose hypotheses are proven). Numerically-checked hypotheses NEVER yield "proven".

Pure Python + SymPy (Pyodide compatible; no scipy, no C extensions, no network).
"""
import itertools
import math
import random
import re
import time
import sympy as sp

import guard
import ineq_lib

# Optional proven-fact cache hook (wired by Job 7 when engine-src/fact_cache.py is present)
def _fact_cache():
    try:
        import fact_cache
        return fact_cache
    except Exception:
        return None


# ================================================================ KB DATA (88 entries)
# Format:
#   id, names: {en, vi}, vars, hypotheses, conclusion, kind, tags, statement, uses
# Kinds: "identity", "equation", "inequality", "divisibility", "geometry"
THEOREMS = [
    # ------------------------------------------------------------ Algebra identities (18)
    {
        "id": "alg_diff_squares",
        "names": {"en": "Difference of squares", "vi": "Hiệu hai bình phương"},
        "vars": ["a", "b"],
        "hypotheses": [],
        "conclusion": "a**2 - b**2 = (a - b)*(a + b)",
        "kind": "identity",
        "tags": ["algebra", "factorization"],
        "statement": "a^2 - b^2 = (a - b)(a + b) for all real a, b.",
        "uses": [],
    },
    {
        "id": "alg_square_sum",
        "names": {"en": "Square of a sum", "vi": "Bình phương của một tổng"},
        "vars": ["a", "b"],
        "hypotheses": [],
        "conclusion": "(a + b)**2 = a**2 + 2*a*b + b**2",
        "kind": "identity",
        "tags": ["algebra", "binomial"],
        "statement": "(a + b)^2 = a^2 + 2ab + b^2.",
        "uses": [],
    },
    {
        "id": "alg_square_diff",
        "names": {"en": "Square of a difference", "vi": "Bình phương của một hiệu"},
        "vars": ["a", "b"],
        "hypotheses": [],
        "conclusion": "(a - b)**2 = a**2 - 2*a*b + b**2",
        "kind": "identity",
        "tags": ["algebra", "binomial"],
        "statement": "(a - b)^2 = a^2 - 2ab + b^2.",
        "uses": [],
    },
    {
        "id": "alg_cube_sum",
        "names": {"en": "Sum of cubes", "vi": "Tổng hai lập phương"},
        "vars": ["a", "b"],
        "hypotheses": [],
        "conclusion": "a**3 + b**3 = (a + b)*(a**2 - a*b + b**2)",
        "kind": "identity",
        "tags": ["algebra", "factorization"],
        "statement": "a^3 + b^3 = (a + b)(a^2 - ab + b^2).",
        "uses": [],
    },
    {
        "id": "alg_cube_diff",
        "names": {"en": "Difference of cubes", "vi": "Hiệu hai lập phương"},
        "vars": ["a", "b"],
        "hypotheses": [],
        "conclusion": "a**3 - b**3 = (a - b)*(a**2 + a*b + b**2)",
        "kind": "identity",
        "tags": ["algebra", "factorization"],
        "statement": "a^3 - b^3 = (a - b)(a^2 + ab + b^2).",
        "uses": [],
    },
    {
        "id": "alg_binom_3",
        "names": {"en": "Cube of a sum", "vi": "Lập phương của một tổng"},
        "vars": ["a", "b"],
        "hypotheses": [],
        "conclusion": "(a + b)**3 = a**3 + 3*a**2*b + 3*a*b**2 + b**3",
        "kind": "identity",
        "tags": ["algebra", "binomial"],
        "statement": "(a + b)^3 = a^3 + 3a^2b + 3ab^2 + b^3.",
        "uses": ["alg_square_sum"],
    },
    {
        "id": "alg_binom_4",
        "names": {"en": "Fourth power of a sum", "vi": "Lũy thừa bậc bốn của một tổng"},
        "vars": ["a", "b"],
        "hypotheses": [],
        "conclusion": "(a + b)**4 = a**4 + 4*a**3*b + 6*a**2*b**2 + 4*a*b**3 + b**4",
        "kind": "identity",
        "tags": ["algebra", "binomial"],
        "statement": "(a + b)^4 = a^4 + 4a^3b + 6a^2b^2 + 4ab^3 + b^4.",
        "uses": ["alg_binom_3"],
    },
    {
        "id": "alg_sophie_germain",
        "names": {"en": "Sophie Germain's identity", "vi": "Hằng đẳng thức Sophie Germain"},
        "vars": ["a", "b"],
        "hypotheses": [],
        "conclusion": "a**4 + 4*b**4 = (a**2 - 2*a*b + 2*b**2)*(a**2 + 2*a*b + 2*b**2)",
        "kind": "identity",
        "tags": ["algebra", "factorization", "olympiad"],
        "statement": "a^4 + 4b^4 = (a^2 - 2ab + 2b^2)(a^2 + 2ab + 2b^2).",
        "uses": ["alg_diff_squares", "alg_square_sum"],
    },
    {
        "id": "alg_sum_cubes_3",
        "names": {"en": "Three-variable sum of cubes identity", "vi": "Hằng đẳng thức a^3 + b^3 + c^3 - 3abc"},
        "vars": ["a", "b", "c"],
        "hypotheses": [],
        "conclusion": "a**3 + b**3 + c**3 - 3*a*b*c = (a + b + c)*(a**2 + b**2 + c**2 - a*b - b*c - c*a)",
        "kind": "identity",
        "tags": ["algebra", "factorization", "symmetric"],
        "statement": "a^3 + b^3 + c^3 - 3abc = (a + b + c)(a^2 + b^2 + c^2 - ab - bc - ca).",
        "uses": ["alg_cube_sum"],
    },
    {
        "id": "alg_sum_cubes_zero",
        "names": {"en": "Conditional sum of cubes (a + b + c = 0)", "vi": "Tổng lập phương khi a + b + c = 0"},
        "vars": ["a", "b", "c"],
        "hypotheses": ["a + b + c = 0"],
        "conclusion": "a**3 + b**3 + c**3 = 3*a*b*c",
        "kind": "equation",
        "tags": ["algebra", "symmetric"],
        "statement": "If a + b + c = 0 then a^3 + b^3 + c^3 = 3abc.",
        "uses": ["alg_sum_cubes_3"],
    },
    {
        "id": "alg_trinomial_sq",
        "names": {"en": "Square of a trinomial", "vi": "Bình phương của tổng ba số"},
        "vars": ["a", "b", "c"],
        "hypotheses": [],
        "conclusion": "(a + b + c)**2 = a**2 + b**2 + c**2 + 2*(a*b + b*c + c*a)",
        "kind": "identity",
        "tags": ["algebra", "symmetric"],
        "statement": "(a + b + c)^2 = a^2 + b^2 + c^2 + 2(ab + bc + ca).",
        "uses": ["alg_square_sum"],
    },
    {
        "id": "alg_lagrange_2",
        "names": {"en": "Lagrange's identity (2 variables)", "vi": "Đẳng thức Lagrange (2 biến)"},
        "vars": ["a", "b", "x", "y"],
        "hypotheses": [],
        "conclusion": "(a**2 + b**2)*(x**2 + y**2) = (a*x + b*y)**2 + (a*y - b*x)**2",
        "kind": "identity",
        "tags": ["algebra", "sum-of-squares"],
        "statement": "(a^2 + b^2)(x^2 + y^2) = (ax + by)^2 + (ay - bx)^2.",
        "uses": ["alg_square_sum", "alg_square_diff"],
    },
    {
        "id": "alg_lagrange_3",
        "names": {"en": "Lagrange's identity (3 variables)", "vi": "Đẳng thức Lagrange (3 biến)"},
        "vars": ["a", "b", "c", "x", "y", "z"],
        "hypotheses": [],
        "conclusion": "(a**2 + b**2 + c**2)*(x**2 + y**2 + z**2) - (a*x + b*y + c*z)**2 = (a*y - b*x)**2 + (b*z - c*y)**2 + (c*x - a*z)**2",
        "kind": "identity",
        "tags": ["algebra", "sum-of-squares"],
        "statement": "(a^2+b^2+c^2)(x^2+y^2+z^2) - (ax+by+cz)^2 = (ay-bx)^2 + (bz-cy)^2 + (cx-az)^2.",
        "uses": ["alg_lagrange_2"],
    },
    {
        "id": "alg_vieta_quad",
        "names": {"en": "Vieta's formulas (quadratic)", "vi": "Định lý Vi-ét bậc hai"},
        "vars": ["x1", "x2", "s", "p"],
        "hypotheses": ["x1 + x2 = s", "x1*x2 = p"],
        "conclusion": "x1**2 + x2**2 = s**2 - 2*p",
        "kind": "equation",
        "tags": ["algebra", "vieta", "quadratic"],
        "statement": "If x1 + x2 = s and x1*x2 = p then x1^2 + x2^2 = s^2 - 2p.",
        "uses": ["alg_square_sum"],
    },
    {
        "id": "alg_vieta_quad_cube",
        "names": {"en": "Vieta cube sum (quadratic)", "vi": "Tổng lập phương theo Vi-ét bậc hai"},
        "vars": ["x1", "x2", "s", "p"],
        "hypotheses": ["x1 + x2 = s", "x1*x2 = p"],
        "conclusion": "x1**3 + x2**3 = s**3 - 3*p*s",
        "kind": "equation",
        "tags": ["algebra", "vieta", "quadratic"],
        "statement": "If x1 + x2 = s and x1*x2 = p then x1^3 + x2^3 = s^3 - 3ps.",
        "uses": ["alg_binom_3", "alg_vieta_quad"],
    },
    {
        "id": "alg_newton_p2",
        "names": {"en": "Newton's power sum (p2)", "vi": "Tổng lũy thừa Newton bậc 2"},
        "vars": ["a", "b", "c", "e1", "e2"],
        "hypotheses": ["a + b + c = e1", "a*b + b*c + c*a = e2"],
        "conclusion": "a**2 + b**2 + c**2 = e1**2 - 2*e2",
        "kind": "equation",
        "tags": ["algebra", "newton-sums", "symmetric"],
        "statement": "p2 = e1^2 - 2e2 where e1 = a+b+c, e2 = ab+bc+ca.",
        "uses": ["alg_trinomial_sq"],
    },
    {
        "id": "alg_newton_p3",
        "names": {"en": "Newton's power sum (p3)", "vi": "Tổng lũy thừa Newton bậc 3"},
        "vars": ["a", "b", "c", "e1", "e2", "e3"],
        "hypotheses": ["a + b + c = e1", "a*b + b*c + c*a = e2", "a*b*c = e3"],
        "conclusion": "a**3 + b**3 + c**3 = e1**3 - 3*e1*e2 + 3*e3",
        "kind": "equation",
        "tags": ["algebra", "newton-sums", "symmetric"],
        "statement": "p3 = e1^3 - 3e1*e2 + 3e3.",
        "uses": ["alg_sum_cubes_3", "alg_newton_p2"],
    },
    {
        "id": "alg_telescoping_frac",
        "names": {"en": "Telescoping partial fraction", "vi": "Phân tích phân thức sai phân"},
        "vars": ["n:positive"],
        "hypotheses": ["n > 0"],
        "conclusion": "1/(n*(n + 1)) = 1/n - 1/(n + 1)",
        "kind": "identity",
        "tags": ["algebra", "series"],
        "statement": "1/(n(n+1)) = 1/n - 1/(n+1) for n > 0.",
        "uses": [],
    },
    {
        "id": "alg_cyclic_sq_diff",
        "names": {"en": "Sum of pairwise squares identity", "vi": "Đẳng thức tổng bình phương hiệu"},
        "vars": ["a", "b", "c"],
        "hypotheses": [],
        "conclusion": "2*(a**2 + b**2 + c**2 - a*b - b*c - c*a) = (a - b)**2 + (b - c)**2 + (c - a)**2",
        "kind": "identity",
        "tags": ["algebra", "sum-of-squares", "symmetric"],
        "statement": "2(a^2+b^2+c^2-ab-bc-ca) = (a-b)^2 + (b-c)^2 + (c-a)^2.",
        "uses": ["alg_square_diff"],
    },

    # ------------------------------------------------------------ Number theory & divisibility (16)
    {
        "id": "nt_flt",
        "names": {"en": "Fermat's little theorem", "vi": "Định lý nhỏ Fermat"},
        "vars": ["a:integer", "p:prime"],
        "hypotheses": ["p > 1"],
        "conclusion": "Mod(a**p - a, p) = 0",
        "kind": "divisibility",
        "tags": ["number-theory", "modular", "prime"],
        "statement": "For any prime p and integer a, p divides a^p - a.",
        "uses": [],
    },
    {
        "id": "nt_flt_coprime",
        "names": {"en": "Fermat's little theorem (coprime form)", "vi": "Định lý nhỏ Fermat (dạng nguyên tố cùng nhau)"},
        "vars": ["a:integer", "p:prime"],
        "hypotheses": ["p > 1", "Mod(a, p) != 0"],
        "conclusion": "Mod(a**(p - 1) - 1, p) = 0",
        "kind": "divisibility",
        "tags": ["number-theory", "modular", "prime"],
        "statement": "For prime p not dividing a, a^(p-1) ≡ 1 (mod p).",
        "uses": ["nt_flt"],
    },
    {
        "id": "nt_euler",
        "names": {"en": "Euler's totient theorem", "vi": "Định lý Euler"},
        "vars": ["a:integer", "n:natural"],
        "hypotheses": ["n > 0", "gcd(a, n) = 1"],
        "conclusion": "Mod(a**totient(n) - 1, n) = 0",
        "kind": "divisibility",
        "tags": ["number-theory", "modular"],
        "statement": "If gcd(a, n) = 1 then a^phi(n) ≡ 1 (mod n).",
        "uses": ["nt_flt_coprime"],
    },
    {
        "id": "nt_wilson",
        "names": {"en": "Wilson's theorem", "vi": "Định lý Wilson"},
        "vars": ["p:prime"],
        "hypotheses": ["p > 1"],
        "conclusion": "Mod(factorial(p - 1) + 1, p) = 0",
        "kind": "divisibility",
        "tags": ["number-theory", "modular", "prime"],
        "statement": "For any prime p, (p - 1)! ≡ -1 (mod p).",
        "uses": [],
    },
    {
        "id": "nt_gcd_lcm",
        "names": {"en": "GCD–LCM product identity", "vi": "Hệ thức ƯCLN và BCNN"},
        "vars": ["a:natural", "b:natural"],
        "hypotheses": ["a > 0", "b > 0"],
        "conclusion": "gcd(a, b)*lcm(a, b) = a*b",
        "kind": "equation",
        "tags": ["number-theory", "divisibility"],
        "statement": "For positive integers a, b: gcd(a, b) * lcm(a, b) = a * b.",
        "uses": [],
    },
    {
        "id": "nt_bezout_div",
        "names": {"en": "Bézout linear combination divisibility", "vi": "Tính chia hết của tổ hợp tuyến tính (Bézout)"},
        "vars": ["d:natural", "a:integer", "b:integer", "x:integer", "y:integer"],
        "hypotheses": ["d > 0", "Mod(a, d) = 0", "Mod(b, d) = 0"],
        "conclusion": "Mod(a*x + b*y, d) = 0",
        "kind": "divisibility",
        "tags": ["number-theory", "divisibility"],
        "statement": "If d | a and d | b then d | (ax + by) for all integers x, y.",
        "uses": [],
    },
    {
        "id": "nt_crt_compat",
        "names": {"en": "Chinese Remainder Theorem (coprime moduli)", "vi": "Định lý thặng dư Trung Hoa (hai mô-đun nguyên tố cùng nhau)"},
        "vars": ["x:integer", "a:integer", "m:natural", "n:natural"],
        "hypotheses": ["m > 0", "n > 0", "gcd(m, n) = 1", "Mod(x - a, m) = 0", "Mod(x - a, n) = 0"],
        "conclusion": "Mod(x - a, m*n) = 0",
        "kind": "divisibility",
        "tags": ["number-theory", "modular", "crt"],
        "statement": "If gcd(m, n) = 1, x ≡ a (mod m) and x ≡ a (mod n), then x ≡ a (mod mn).",
        "uses": ["nt_gcd_lcm"],
    },
    {
        "id": "nt_diff_powers",
        "names": {"en": "Divisibility of a^n - b^n by a - b", "vi": "Tính chia hết a^n - b^n chia hết cho a - b"},
        "vars": ["a:integer", "b:integer", "n:natural"],
        "hypotheses": ["n > 0", "a - b != 0"],
        "conclusion": "Mod(a**n - b**n, a - b) = 0",
        "kind": "divisibility",
        "tags": ["number-theory", "divisibility"],
        "statement": "For any positive integer n and distinct integers a, b, (a - b) | (a^n - b^n).",
        "uses": [],
    },
    {
        "id": "nt_sum_odd_powers",
        "names": {"en": "Divisibility of a^(2k+1) + b^(2k+1) by a + b", "vi": "Tính chia hết của tổng lũy thừa bậc lẻ"},
        "vars": ["a:integer", "b:integer", "k:natural"],
        "hypotheses": ["k >= 0", "a + b != 0"],
        "conclusion": "Mod(a**(2*k + 1) + b**(2*k + 1), a + b) = 0",
        "kind": "divisibility",
        "tags": ["number-theory", "divisibility"],
        "statement": "For integer k >= 0 and a + b != 0, (a + b) | (a^(2k+1) + b^(2k+1)).",
        "uses": ["nt_diff_powers"],
    },
    {
        "id": "nt_consec_2",
        "names": {"en": "Product of two consecutive integers is even", "vi": "Tích hai số nguyên liên tiếp chia hết cho 2"},
        "vars": ["n:integer"],
        "hypotheses": [],
        "conclusion": "Mod(n*(n + 1), 2) = 0",
        "kind": "divisibility",
        "tags": ["number-theory", "divisibility"],
        "statement": "2 divides n(n + 1) for every integer n.",
        "uses": [],
    },
    {
        "id": "nt_consec_3",
        "names": {"en": "Product of three consecutive integers is divisible by 6", "vi": "Tích ba số nguyên liên tiếp chia hết cho 6"},
        "vars": ["n:integer"],
        "hypotheses": [],
        "conclusion": "Mod(n*(n + 1)*(n + 2), 6) = 0",
        "kind": "divisibility",
        "tags": ["number-theory", "divisibility"],
        "statement": "6 divides n(n + 1)(n + 2) for every integer n.",
        "uses": ["nt_consec_2", "nt_crt_compat"],
    },
    {
        "id": "nt_sq_mod4",
        "names": {"en": "Square modulo 4", "vi": "Số chính phương chia cho 4"},
        "vars": ["n:integer"],
        "hypotheses": [],
        "conclusion": "Mod(n**2, 4) <= 1",
        "kind": "inequality",
        "tags": ["number-theory", "modular"],
        "statement": "For any integer n, n^2 mod 4 is 0 or 1 (so <= 1).",
        "uses": [],
    },
    {
        "id": "nt_sq_mod3",
        "names": {"en": "Square modulo 3", "vi": "Số chính phương chia cho 3"},
        "vars": ["n:integer"],
        "hypotheses": [],
        "conclusion": "Mod(n**2, 3) <= 1",
        "kind": "inequality",
        "tags": ["number-theory", "modular"],
        "statement": "For any integer n, n^2 mod 3 is 0 or 1 (so <= 1).",
        "uses": [],
    },
    {
        "id": "nt_lte_odd",
        "names": {"en": "Lifting the Exponent (LTE, odd prime, n=p)", "vi": "Bổ đề nâng lũy thừa LTE (số nguyên tố lẻ)"},
        "vars": ["a:integer", "b:integer", "p:prime"],
        "hypotheses": ["p > 2", "Mod(a - b, p) = 0", "Mod(a, p) != 0"],
        "conclusion": "Mod(a**p - b**p, p**2) = 0",
        "kind": "divisibility",
        "tags": ["number-theory", "lte", "olympiad"],
        "statement": "If odd prime p divides a - b and does not divide a, then p^2 divides a^p - b^p (LTE).",
        "uses": ["nt_diff_powers"],
    },
    {
        "id": "nt_legendre_2",
        "names": {"en": "Legendre's formula bound for v_2(n!)", "vi": "Chặn trên công thức Legendre cho v_2(n!)"},
        "vars": ["n:natural"],
        "hypotheses": ["n > 0"],
        "conclusion": "floor(n/2) + floor(n/4) <= n - 1",
        "kind": "inequality",
        "tags": ["number-theory", "legendre"],
        "statement": "For positive integer n, floor(n/2) + floor(n/4) <= n - 1 (from Legendre's formula v_p(n!) < n/(p-1)).",
        "uses": [],
    },
    {
        "id": "nt_euclid_coprime",
        "names": {"en": "Euclid's lemma (coprime divisor)", "vi": "Bổ đề Euclid"},
        "vars": ["a:integer", "b:integer", "c:integer"],
        "hypotheses": ["a > 0", "gcd(a, b) = 1", "Mod(b*c, a) = 0"],
        "conclusion": "Mod(c, a) = 0",
        "kind": "divisibility",
        "tags": ["number-theory", "divisibility"],
        "statement": "If a | bc and gcd(a, b) = 1 then a | c.",
        "uses": ["nt_bezout_div"],
    },

    # ------------------------------------------------------------ Inequalities (24)
    {
        "id": "ineq_bernoulli",
        "names": {"en": "Bernoulli's inequality", "vi": "Bất đẳng thức Bernoulli"},
        "vars": ["x", "n:natural"],
        "hypotheses": ["x >= -1", "n >= 1"],
        "conclusion": "(1 + x)**n >= 1 + n*x",
        "kind": "inequality",
        "tags": ["inequality", "bernoulli"],
        "statement": "For x >= -1 and integer n >= 1, (1 + x)^n >= 1 + nx.",
        "uses": [],
    },
    {
        "id": "ineq_bernoulli_frac",
        "names": {"en": "Bernoulli's inequality (fractional exponent)", "vi": "Bất đẳng thức Bernoulli (số mũ nhỏ hơn 1)"},
        "vars": ["x", "r:positive"],
        "hypotheses": ["x > -1", "r > 0", "r <= 1"],
        "conclusion": "(1 + x)**r <= 1 + r*x",
        "kind": "inequality",
        "tags": ["inequality", "bernoulli", "radical"],
        "statement": "For x > -1 and 0 < r <= 1, (1 + x)^r <= 1 + rx.",
        "uses": ["ineq_bernoulli"],
    },
    {
        "id": "ineq_amgm_2",
        "names": {"en": "AM-GM inequality (2 variables)", "vi": "Bất đẳng thức Cô-si (AM-GM) 2 số"},
        "vars": ["a:positive", "b:positive"],
        "hypotheses": ["a > 0", "b > 0"],
        "conclusion": "a + b >= 2*sqrt(a*b)",
        "kind": "inequality",
        "tags": ["inequality", "am-gm"],
        "statement": "For a, b > 0, a + b >= 2*sqrt(ab).",
        "uses": ["alg_square_diff"],
    },
    {
        "id": "ineq_amgm_recip",
        "names": {"en": "Reciprocal sum AM-GM", "vi": "Tổng nghịch đảo AM-GM"},
        "vars": ["a:positive", "b:positive"],
        "hypotheses": ["a > 0", "b > 0"],
        "conclusion": "a/b + b/a >= 2",
        "kind": "inequality",
        "tags": ["inequality", "am-gm"],
        "statement": "For a, b > 0, a/b + b/a >= 2.",
        "uses": ["ineq_amgm_2"],
    },
    {
        "id": "ineq_amgm_3",
        "names": {"en": "AM-GM inequality (3 variables)", "vi": "Bất đẳng thức Cô-si (AM-GM) 3 số"},
        "vars": ["a:positive", "b:positive", "c:positive"],
        "hypotheses": ["a > 0", "b > 0", "c > 0"],
        "conclusion": "a + b + c >= 3*(a*b*c)**(Rational(1, 3))",
        "kind": "inequality",
        "tags": ["inequality", "am-gm", "symmetric"],
        "statement": "For a, b, c > 0, a + b + c >= 3*(abc)^(1/3).",
        "uses": ["alg_sum_cubes_3"],
        "in_ineq_lib": True,
    },
    {
        "id": "ineq_cs_2",
        "names": {"en": "Cauchy–Schwarz inequality (2 pairs)", "vi": "Bất đẳng thức Bunyakovsky (Cauchy–Schwarz) 2 cặp"},
        "vars": ["a", "b", "x", "y"],
        "hypotheses": [],
        "conclusion": "(a**2 + b**2)*(x**2 + y**2) >= (a*x + b*y)**2",
        "kind": "inequality",
        "tags": ["inequality", "cauchy-schwarz"],
        "statement": "(a^2 + b^2)(x^2 + y^2) >= (ax + by)^2 for all real numbers.",
        "uses": ["alg_lagrange_2"],
    },
    {
        "id": "ineq_cs_3",
        "names": {"en": "Cauchy–Schwarz inequality (3 pairs)", "vi": "Bất đẳng thức Bunyakovsky (Cauchy–Schwarz) 3 cặp"},
        "vars": ["a", "b", "c", "x", "y", "z"],
        "hypotheses": [],
        "conclusion": "(a**2 + b**2 + c**2)*(x**2 + y**2 + z**2) >= (a*x + b*y + c*z)**2",
        "kind": "inequality",
        "tags": ["inequality", "cauchy-schwarz"],
        "statement": "(a^2+b^2+c^2)(x^2+y^2+z^2) >= (ax+by+cz)^2.",
        "uses": ["alg_lagrange_3"],
    },
    {
        "id": "ineq_engel_2",
        "names": {"en": "Cauchy–Schwarz in Engel form (Titu's lemma, 2 terms)", "vi": "Bất đẳng thức Cauchy–Schwarz dạng cộng mẫu (2 số)"},
        "vars": ["a", "b", "x:positive", "y:positive"],
        "hypotheses": ["x > 0", "y > 0"],
        "conclusion": "a**2/x + b**2/y >= (a + b)**2/(x + y)",
        "kind": "inequality",
        "tags": ["inequality", "cauchy-schwarz", "titu"],
        "statement": "For x, y > 0, a^2/x + b^2/y >= (a + b)^2/(x + y).",
        "uses": ["ineq_cs_2"],
    },
    {
        "id": "ineq_engel_3",
        "names": {"en": "Cauchy–Schwarz in Engel form (Titu's lemma, 3 terms)", "vi": "Bất đẳng thức Cauchy–Schwarz dạng cộng mẫu (3 số)"},
        "vars": ["a", "b", "c", "x:positive", "y:positive", "z:positive"],
        "hypotheses": ["x > 0", "y > 0", "z > 0"],
        "conclusion": "a**2/x + b**2/y + c**2/z >= (a + b + c)**2/(x + y + z)",
        "kind": "inequality",
        "tags": ["inequality", "cauchy-schwarz", "titu"],
        "statement": "For x, y, z > 0, a^2/x + b^2/y + c^2/z >= (a+b+c)^2/(x+y+z).",
        "uses": ["ineq_cs_3"],
    },
    {
        "id": "ineq_nesbitt",
        "names": {"en": "Nesbitt's inequality", "vi": "Bất đẳng thức Nesbitt"},
        "vars": ["a:positive", "b:positive", "c:positive"],
        "hypotheses": ["a > 0", "b > 0", "c > 0"],
        "conclusion": "a/(b + c) + b/(c + a) + c/(a + b) >= Rational(3, 2)",
        "kind": "inequality",
        "tags": ["inequality", "symmetric", "olympiad"],
        "statement": "For a, b, c > 0, a/(b+c) + b/(c+a) + c/(a+b) >= 3/2.",
        "uses": ["ineq_engel_3"],
    },
    {
        "id": "ineq_nesbitt_4",
        "names": {"en": "Four-variable Nesbitt-type inequality", "vi": "Bất đẳng thức Nesbitt 4 biến"},
        "vars": ["a:positive", "b:positive", "c:positive", "d:positive"],
        "hypotheses": ["a > 0", "b > 0", "c > 0", "d > 0"],
        "conclusion": "a/(b + c) + b/(c + d) + c/(d + a) + d/(a + b) >= 2",
        "kind": "inequality",
        "tags": ["inequality", "cyclic", "olympiad"],
        "statement": "For a, b, c, d > 0, a/(b+c) + b/(c+d) + c/(d+a) + d/(a+b) >= 2.",
        "uses": ["ineq_engel_2"],
    },
    {
        "id": "ineq_schur_3",
        "names": {"en": "Schur's inequality (degree 3)", "vi": "Bất đẳng thức Schur bậc 3"},
        "vars": ["a:positive", "b:positive", "c:positive"],
        "hypotheses": ["a > 0", "b > 0", "c > 0"],
        "conclusion": "a**3 + b**3 + c**3 + 3*a*b*c >= a**2*(b + c) + b**2*(c + a) + c**2*(a + b)",
        "kind": "inequality",
        "tags": ["inequality", "schur", "symmetric"],
        "statement": "For a, b, c > 0, a^3+b^3+c^3 + 3abc >= a^2(b+c) + b^2(c+a) + c^2(a+b).",
        "uses": [],
    },
    {
        "id": "ineq_schur_4",
        "names": {"en": "Schur's inequality (degree 4)", "vi": "Bất đẳng thức Schur bậc 4"},
        "vars": ["a:positive", "b:positive", "c:positive"],
        "hypotheses": ["a > 0", "b > 0", "c > 0"],
        "conclusion": "a**4 + b**4 + c**4 + a*b*c*(a + b + c) >= a**3*(b + c) + b**3*(c + a) + c**3*(a + b)",
        "kind": "inequality",
        "tags": ["inequality", "schur", "symmetric"],
        "statement": "For a, b, c > 0, a^4+b^4+c^4 + abc(a+b+c) >= a^3(b+c)+b^3(c+a)+c^3(a+b).",
        "uses": ["ineq_schur_3"],
    },
    {
        "id": "ineq_schur_pq",
        "names": {"en": "Schur's inequality (p-q-r form)", "vi": "Bất đẳng thức Schur dạng p-q-r"},
        "vars": ["a:positive", "b:positive", "c:positive"],
        "hypotheses": ["a > 0", "b > 0", "c > 0"],
        "conclusion": "(a + b + c)**3 + 9*a*b*c >= 4*(a + b + c)*(a*b + b*c + c*a)",
        "kind": "inequality",
        "tags": ["inequality", "schur", "symmetric"],
        "statement": "For a, b, c > 0, (a+b+c)^3 + 9abc >= 4(a+b+c)(ab+bc+ca).",
        "uses": ["ineq_schur_3"],
    },
    {
        "id": "ineq_vasc",
        "names": {"en": "Vasc's inequality", "vi": "Bất đẳng thức Vasc"},
        "vars": ["a", "b", "c"],
        "hypotheses": [],
        "conclusion": "(a**2 + b**2 + c**2)**2 >= 3*(a**3*b + b**3*c + c**3*a)",
        "kind": "inequality",
        "tags": ["inequality", "cyclic", "olympiad"],
        "statement": "For all real a, b, c: (a^2 + b^2 + c^2)^2 >= 3(a^3b + b^3c + c^3a).",
        "uses": [],
    },
    {
        "id": "ineq_sq_ge_pair",
        "names": {"en": "Sum of squares >= pairwise products", "vi": "Tổng bình phương lớn hơn hoặc bằng tổng tích đôi"},
        "vars": ["a", "b", "c"],
        "hypotheses": [],
        "conclusion": "a**2 + b**2 + c**2 >= a*b + b*c + c*a",
        "kind": "inequality",
        "tags": ["inequality", "symmetric"],
        "statement": "a^2 + b^2 + c^2 >= ab + bc + ca for all real a, b, c.",
        "uses": ["alg_cyclic_sq_diff"],
    },
    {
        "id": "ineq_sum_sq_3",
        "names": {"en": "Square of sum >= 3 times pairwise sum", "vi": "(a + b + c)^2 >= 3(ab + bc + ca)"},
        "vars": ["a", "b", "c"],
        "hypotheses": [],
        "conclusion": "(a + b + c)**2 >= 3*(a*b + b*c + c*a)",
        "kind": "inequality",
        "tags": ["inequality", "symmetric"],
        "statement": "(a + b + c)^2 >= 3(ab + bc + ca) for all real a, b, c.",
        "uses": ["ineq_sq_ge_pair", "alg_trinomial_sq"],
    },
    {
        "id": "ineq_prod_8abc",
        "names": {"en": "Product of pairwise sums >= 8abc", "vi": "(a+b)(b+c)(c+a) >= 8abc"},
        "vars": ["a:positive", "b:positive", "c:positive"],
        "hypotheses": ["a > 0", "b > 0", "c > 0"],
        "conclusion": "(a + b)*(b + c)*(c + a) >= 8*a*b*c",
        "kind": "inequality",
        "tags": ["inequality", "am-gm", "symmetric"],
        "statement": "For a, b, c > 0, (a+b)(b+c)(c+a) >= 8abc.",
        "uses": ["ineq_amgm_2"],
    },
    {
        "id": "ineq_prod_8_9",
        "names": {"en": "Pairwise-sum product >= (8/9)(a+b+c)(ab+bc+ca)", "vi": "Bất đẳng thức (a+b)(b+c)(c+a) >= (8/9)(a+b+c)(ab+bc+ca)"},
        "vars": ["a:positive", "b:positive", "c:positive"],
        "hypotheses": ["a > 0", "b > 0", "c > 0"],
        "conclusion": "(a + b)*(b + c)*(c + a) >= Rational(8, 9)*(a + b + c)*(a*b + b*c + c*a)",
        "kind": "inequality",
        "tags": ["inequality", "symmetric"],
        "statement": "For a, b, c > 0, (a+b)(b+c)(c+a) >= (8/9)(a+b+c)(ab+bc+ca).",
        "uses": ["ineq_amgm_3"],
    },
    {
        "id": "ineq_tangent_sqrt",
        "names": {"en": "Tangent-line bound for sqrt(x) at x = 1", "vi": "Bất đẳng thức tiếp tuyến cho căn bậc hai tại x = 1"},
        "vars": ["x:positive"],
        "hypotheses": ["x > 0"],
        "conclusion": "sqrt(x) <= (x + 1)/2",
        "kind": "inequality",
        "tags": ["inequality", "tangent-line", "radical"],
        "statement": "For x > 0, sqrt(x) <= (x + 1)/2 (equality at x = 1).",
        "uses": ["ineq_amgm_2"],
    },
    {
        "id": "ineq_tangent_cbrt",
        "names": {"en": "Tangent-line bound for cbrt(x) at x = 1", "vi": "Bất đẳng thức tiếp tuyến cho căn bậc ba tại x = 1"},
        "vars": ["x:positive"],
        "hypotheses": ["x > 0"],
        "conclusion": "x**(Rational(1, 3)) <= (x + 2)/3",
        "kind": "inequality",
        "tags": ["inequality", "tangent-line", "radical"],
        "statement": "For x > 0, x^(1/3) <= (x + 2)/3 (equality at x = 1).",
        "uses": ["ineq_amgm_3"],
    },
    {
        "id": "ineq_tangent_recip",
        "names": {"en": "Tangent-line bound for 1/x at x = 1", "vi": "Bất đẳng thức tiếp tuyến 1/x >= 2 - x"},
        "vars": ["x:positive"],
        "hypotheses": ["x > 0"],
        "conclusion": "1/x >= 2 - x",
        "kind": "inequality",
        "tags": ["inequality", "tangent-line"],
        "statement": "For x > 0, 1/x >= 2 - x (equality at x = 1).",
        "uses": ["alg_square_diff"],
    },
    {
        "id": "ineq_tangent_cube",
        "names": {"en": "Tangent-line bound for x^3 at x = 1", "vi": "Bất đẳng thức tiếp tuyến x^3 >= 3x - 2"},
        "vars": ["x:positive"],
        "hypotheses": ["x > 0"],
        "conclusion": "x**3 >= 3*x - 2",
        "kind": "inequality",
        "tags": ["inequality", "tangent-line"],
        "statement": "For x > 0, x^3 >= 3x - 2 (equality at x = 1).",
        "uses": ["ineq_amgm_3"],
    },
    {
        "id": "ineq_tangent_exp",
        "names": {"en": "Exponential tangent-line inequality e^x >= 1 + x", "vi": "Bất đẳng thức tiếp tuyến hàm mũ e^x >= 1 + x"},
        "vars": ["x"],
        "hypotheses": [],
        "conclusion": "exp(x) >= 1 + x",
        "kind": "inequality",
        "tags": ["inequality", "tangent-line", "transcendental"],
        "statement": "For all real x, e^x >= 1 + x (equality at x = 0).",
        "uses": [],
    },
    {
        "id": "ineq_tangent_log",
        "names": {"en": "Logarithm tangent-line inequality ln(x) <= x - 1", "vi": "Bất đẳng thức tiếp tuyến logarit ln(x) <= x - 1"},
        "vars": ["x:positive"],
        "hypotheses": ["x > 0"],
        "conclusion": "log(x) <= x - 1",
        "kind": "inequality",
        "tags": ["inequality", "tangent-line", "transcendental"],
        "statement": "For all x > 0, ln(x) <= x - 1 (equality at x = 1).",
        "uses": ["ineq_tangent_exp"],
    },
    {
        "id": "ineq_minkowski_2",
        "names": {"en": "Minkowski inequality (2D)", "vi": "Bất đẳng thức Minkowski (2 chiều)"},
        "vars": ["a", "b", "c", "d"],
        "hypotheses": [],
        "conclusion": "sqrt(a**2 + b**2) + sqrt(c**2 + d**2) >= sqrt((a + c)**2 + (b + d)**2)",
        "kind": "inequality",
        "tags": ["inequality", "minkowski", "radical"],
        "statement": "sqrt(a^2+b^2) + sqrt(c^2+d^2) >= sqrt((a+c)^2 + (b+d)^2).",
        "uses": ["ineq_cs_2"],
    },

    # ------------------------------------------------------------ Trigonometry (14)
    {
        "id": "trig_pythag",
        "names": {"en": "Pythagorean trigonometric identity", "vi": "Hệ thức lượng giác cơ bản sin^2 + cos^2 = 1"},
        "vars": ["x"],
        "hypotheses": [],
        "conclusion": "sin(x)**2 + cos(x)**2 = 1",
        "kind": "identity",
        "tags": ["trigonometry"],
        "statement": "sin^2(x) + cos^2(x) = 1 for all real x.",
        "uses": ["geom_pythagoras"],
    },
    {
        "id": "trig_sin_2x",
        "names": {"en": "Double-angle sine formula", "vi": "Công thức nhân đôi sin(2x)"},
        "vars": ["x"],
        "hypotheses": [],
        "conclusion": "sin(2*x) = 2*sin(x)*cos(x)",
        "kind": "identity",
        "tags": ["trigonometry", "double-angle"],
        "statement": "sin(2x) = 2 sin(x) cos(x).",
        "uses": ["trig_sin_add"],
    },
    {
        "id": "trig_cos_2x",
        "names": {"en": "Double-angle cosine formula", "vi": "Công thức nhân đôi cos(2x)"},
        "vars": ["x"],
        "hypotheses": [],
        "conclusion": "cos(2*x) = cos(x)**2 - sin(x)**2",
        "kind": "identity",
        "tags": ["trigonometry", "double-angle"],
        "statement": "cos(2x) = cos^2(x) - sin^2(x).",
        "uses": ["trig_cos_add"],
    },
    {
        "id": "trig_cos_2x_cos",
        "names": {"en": "Double-angle cosine (in terms of cos)", "vi": "Công thức cos(2x) = 2cos^2(x) - 1"},
        "vars": ["x"],
        "hypotheses": [],
        "conclusion": "cos(2*x) = 2*cos(x)**2 - 1",
        "kind": "identity",
        "tags": ["trigonometry", "double-angle"],
        "statement": "cos(2x) = 2 cos^2(x) - 1.",
        "uses": ["trig_cos_2x", "trig_pythag"],
    },
    {
        "id": "trig_cos_2x_sin",
        "names": {"en": "Double-angle cosine (in terms of sin)", "vi": "Công thức cos(2x) = 1 - 2sin^2(x)"},
        "vars": ["x"],
        "hypotheses": [],
        "conclusion": "cos(2*x) = 1 - 2*sin(x)**2",
        "kind": "identity",
        "tags": ["trigonometry", "double-angle"],
        "statement": "cos(2x) = 1 - 2 sin^2(x).",
        "uses": ["trig_cos_2x", "trig_pythag"],
    },
    {
        "id": "trig_sin_3x",
        "names": {"en": "Triple-angle sine formula", "vi": "Công thức nhân ba sin(3x)"},
        "vars": ["x"],
        "hypotheses": [],
        "conclusion": "sin(3*x) = 3*sin(x) - 4*sin(x)**3",
        "kind": "identity",
        "tags": ["trigonometry"],
        "statement": "sin(3x) = 3 sin(x) - 4 sin^3(x).",
        "uses": ["trig_sin_add", "trig_sin_2x", "trig_cos_2x_sin"],
    },
    {
        "id": "trig_cos_3x",
        "names": {"en": "Triple-angle cosine formula", "vi": "Công thức nhân ba cos(3x)"},
        "vars": ["x"],
        "hypotheses": [],
        "conclusion": "cos(3*x) = 4*cos(x)**3 - 3*cos(x)",
        "kind": "identity",
        "tags": ["trigonometry"],
        "statement": "cos(3x) = 4 cos^3(x) - 3 cos(x).",
        "uses": ["trig_cos_add", "trig_sin_2x", "trig_cos_2x_cos"],
    },
    {
        "id": "trig_sin_add",
        "names": {"en": "Sine angle-addition formula", "vi": "Công thức cộng sin(x + y)"},
        "vars": ["x", "y"],
        "hypotheses": [],
        "conclusion": "sin(x + y) = sin(x)*cos(y) + cos(x)*sin(y)",
        "kind": "identity",
        "tags": ["trigonometry", "addition"],
        "statement": "sin(x + y) = sin(x)cos(y) + cos(x)sin(y).",
        "uses": [],
    },
    {
        "id": "trig_cos_add",
        "names": {"en": "Cosine angle-addition formula", "vi": "Công thức cộng cos(x + y)"},
        "vars": ["x", "y"],
        "hypotheses": [],
        "conclusion": "cos(x + y) = cos(x)*cos(y) - sin(x)*sin(y)",
        "kind": "identity",
        "tags": ["trigonometry", "addition"],
        "statement": "cos(x + y) = cos(x)cos(y) - sin(x)sin(y).",
        "uses": [],
    },
    {
        "id": "trig_sum_to_prod_sin",
        "names": {"en": "Sum-to-product formula (sine)", "vi": "Công thức biến đổi tổng thành tích (sin)"},
        "vars": ["x", "y"],
        "hypotheses": [],
        "conclusion": "sin(x) + sin(y) = 2*sin((x + y)/2)*cos((x - y)/2)",
        "kind": "identity",
        "tags": ["trigonometry", "sum-to-product"],
        "statement": "sin(x) + sin(y) = 2 sin((x+y)/2) cos((x-y)/2).",
        "uses": ["trig_sin_add"],
    },
    {
        "id": "trig_sum_to_prod_cos",
        "names": {"en": "Sum-to-product formula (cosine)", "vi": "Công thức biến đổi tổng thành tích (cos)"},
        "vars": ["x", "y"],
        "hypotheses": [],
        "conclusion": "cos(x) + cos(y) = 2*cos((x + y)/2)*cos((x - y)/2)",
        "kind": "identity",
        "tags": ["trigonometry", "sum-to-product"],
        "statement": "cos(x) + cos(y) = 2 cos((x+y)/2) cos((x-y)/2).",
        "uses": ["trig_cos_add"],
    },
    {
        "id": "trig_prod_to_sum",
        "names": {"en": "Product-to-sum formula (sin*cos)", "vi": "Công thức biến đổi tích thành tổng"},
        "vars": ["x", "y"],
        "hypotheses": [],
        "conclusion": "2*sin(x)*cos(y) = sin(x + y) + sin(x - y)",
        "kind": "identity",
        "tags": ["trigonometry", "product-to-sum"],
        "statement": "2 sin(x) cos(y) = sin(x + y) + sin(x - y).",
        "uses": ["trig_sin_add"],
    },
    {
        "id": "trig_tan_triangle",
        "names": {"en": "Triangle tangent identity", "vi": "Đẳng thức tan A + tan B + tan C = tan A tan B tan C"},
        "vars": ["A", "B", "C"],
        "hypotheses": ["A + B + C = pi"],
        "conclusion": "tan(A) + tan(B) + tan(C) = tan(A)*tan(B)*tan(C)",
        "kind": "equation",
        "tags": ["trigonometry", "triangle"],
        "statement": "In any non-right triangle (A + B + C = pi), tan(A) + tan(B) + tan(C) = tan(A)tan(B)tan(C).",
        "uses": ["trig_sin_add", "trig_cos_add"],
    },
    {
        "id": "trig_law_of_sines",
        "names": {"en": "Law of sines", "vi": "Định lý sin trong tam giác"},
        "vars": ["a:positive", "b:positive", "A:positive", "B:positive", "R:positive"],
        "hypotheses": ["a = 2*R*sin(A)", "b = 2*R*sin(B)"],
        "conclusion": "a/sin(A) = b/sin(B)",
        "kind": "geometry",
        "tags": ["trigonometry", "geometry", "triangle"],
        "statement": "In triangle ABC with circumradius R, a/sin(A) = b/sin(B) = 2R.",
        "uses": [],
    },

    # ------------------------------------------------------------ Metric geometry (18)
    {
        "id": "geom_law_of_cosines",
        "names": {"en": "Law of cosines", "vi": "Định lý cô-sin trong tam giác"},
        "vars": ["a:positive", "b:positive", "c:positive", "cosC"],
        "hypotheses": ["a > 0", "b > 0", "c > 0", "cosC = (a**2 + b**2 - c**2)/(2*a*b)"],
        "conclusion": "c**2 = a**2 + b**2 - 2*a*b*cosC",
        "kind": "geometry",
        "tags": ["geometry", "trigonometry", "triangle"],
        "statement": "In triangle ABC, c^2 = a^2 + b^2 - 2ab cos(C).",
        "uses": ["geom_pythagoras"],
    },
    {
        "id": "geom_pythagoras",
        "names": {"en": "Pythagorean theorem", "vi": "Định lý Py-ta-go"},
        "vars": ["a:positive", "b:positive", "c:positive", "cosC"],
        "hypotheses": ["a > 0", "b > 0", "c > 0", "c**2 = a**2 + b**2 - 2*a*b*cosC", "cosC = 0"],
        "conclusion": "a**2 + b**2 = c**2",
        "kind": "geometry",
        "tags": ["geometry", "right-triangle", "pythagoras"],
        "statement": "In a triangle with right angle at C (cos C = 0), a^2 + b^2 = c^2.",
        "uses": [],
    },
    {
        "id": "geom_pythagoras_conv",
        "names": {"en": "Converse of the Pythagorean theorem", "vi": "Định lý Py-ta-go đảo"},
        "vars": ["a:positive", "b:positive", "c:positive", "cosC"],
        "hypotheses": ["a > 0", "b > 0", "c > 0", "c**2 = a**2 + b**2 - 2*a*b*cosC", "a**2 + b**2 = c**2"],
        "conclusion": "cosC = 0",
        "kind": "geometry",
        "tags": ["geometry", "right-triangle", "pythagoras", "converse"],
        "statement": "If a^2 + b^2 = c^2 in triangle ABC, then cos C = 0 (angle C is 90 degrees).",
        "uses": ["geom_law_of_cosines"],
    },
    {
        "id": "geom_right_alt",
        "names": {"en": "Right-triangle altitude theorem", "vi": "Hệ thức đường cao trong tam giác vuông"},
        "vars": ["h:positive", "p:positive", "q:positive", "a:positive", "b:positive"],
        "hypotheses": ["a**2 = h**2 + p**2", "b**2 = h**2 + q**2", "a**2 + b**2 = (p + q)**2"],
        "conclusion": "h**2 = p*q",
        "kind": "geometry",
        "tags": ["geometry", "right-triangle"],
        "statement": "In a right triangle, the altitude h to the hypotenuse satisfies h^2 = p*q.",
        "uses": ["geom_pythagoras"],
    },
    {
        "id": "geom_right_leg",
        "names": {"en": "Right-triangle leg projection theorem", "vi": "Hệ thức cạnh góc vuông và hình chiếu"},
        "vars": ["a:positive", "h:positive", "p:positive", "q:positive"],
        "hypotheses": ["a**2 = h**2 + p**2", "h**2 = p*q"],
        "conclusion": "a**2 = p*(p + q)",
        "kind": "geometry",
        "tags": ["geometry", "right-triangle"],
        "statement": "In a right triangle, a^2 = p*(p + q) where p is the projection of leg a onto hypotenuse p + q.",
        "uses": ["geom_pythagoras", "geom_right_alt"],
    },
    {
        "id": "geom_stewart",
        "names": {"en": "Stewart's theorem", "vi": "Định lý Stewart"},
        "vars": ["a:positive", "b:positive", "c:positive", "d:positive", "m:positive", "n:positive", "cosT"],
        "hypotheses": [
            "m + n = a",
            "b**2 = d**2 + n**2 - 2*d*n*cosT",
            "c**2 = d**2 + m**2 + 2*d*m*cosT",
        ],
        "conclusion": "b**2*m + c**2*n = a*(d**2 + m*n)",
        "kind": "geometry",
        "tags": ["geometry", "triangle", "cevian"],
        "statement": "For cevian d splitting side a into m + n = a, b^2*m + c^2*n = a(d^2 + mn).",
        "uses": ["geom_law_of_cosines"],
    },
    {
        "id": "geom_apollonius",
        "names": {"en": "Apollonius' median theorem", "vi": "Công thức đường trung tuyến (Apollonius)"},
        "vars": ["a:positive", "b:positive", "c:positive", "ma:positive"],
        "hypotheses": ["b**2*(a/2) + c**2*(a/2) = a*(ma**2 + (a/2)*(a/2))"],
        "conclusion": "4*ma**2 = 2*b**2 + 2*c**2 - a**2",
        "kind": "geometry",
        "tags": ["geometry", "triangle", "median"],
        "statement": "The median m_a to side a satisfies 4 m_a^2 = 2b^2 + 2c^2 - a^2.",
        "uses": ["geom_stewart"],
    },
    {
        "id": "geom_angle_bisector",
        "names": {"en": "Angle bisector theorem", "vi": "Định lý đường phân giác"},
        "vars": ["b:positive", "c:positive", "db:positive", "dc:positive", "k:positive"],
        "hypotheses": ["db = k*b", "dc = k*c"],
        "conclusion": "db/dc = b/c",
        "kind": "geometry",
        "tags": ["geometry", "triangle", "bisector"],
        "statement": "An internal angle bisector divides the opposite side in the ratio of the adjacent sides: db/dc = b/c.",
        "uses": ["trig_law_of_sines"],
    },
    {
        "id": "geom_angle_bisector_len",
        "names": {"en": "Angle bisector length formula", "vi": "Công thức độ dài đường phân giác"},
        "vars": ["b:positive", "c:positive", "la:positive", "db:positive", "dc:positive"],
        "hypotheses": ["db/dc = c/b", "b**2*db + c**2*dc = (db + dc)*(la**2 + db*dc)"],
        "conclusion": "la**2 = b*c - db*dc",
        "kind": "geometry",
        "tags": ["geometry", "triangle", "bisector"],
        "statement": "The internal angle bisector length satisfies l_a^2 = bc - db*dc.",
        "uses": ["geom_stewart", "geom_angle_bisector"],
    },
    {
        "id": "geom_power_secants",
        "names": {"en": "Power of a point (two secants)", "vi": "Phương tích của một điểm (hai cát tuyến)"},
        "vars": ["pa:positive", "pb:positive", "pc:positive", "pd:positive", "powP"],
        "hypotheses": ["pa*pb = powP", "pc*pd = powP"],
        "conclusion": "pa*pb = pc*pd",
        "kind": "geometry",
        "tags": ["geometry", "circle", "power"],
        "statement": "For two secants through P meeting a circle at A, B and C, D: PA * PB = PC * PD.",
        "uses": [],
    },
    {
        "id": "geom_power_tangent",
        "names": {"en": "Power of a point (tangent–secant)", "vi": "Phương tích (tiếp tuyến và cát tuyến)"},
        "vars": ["pt:positive", "pa:positive", "pb:positive", "d:positive", "r:positive"],
        "hypotheses": ["pt**2 = d**2 - r**2", "pa*pb = d**2 - r**2"],
        "conclusion": "pt**2 = pa*pb",
        "kind": "geometry",
        "tags": ["geometry", "circle", "power"],
        "statement": "For tangent PT and secant PAB to a circle: PT^2 = PA * PB.",
        "uses": ["geom_pythagoras", "geom_power_secants"],
    },
    {
        "id": "geom_ptolemy",
        "names": {"en": "Ptolemy's theorem", "vi": "Định lý Ptolemy"},
        "vars": ["a:positive", "b:positive", "c:positive", "d:positive", "e:positive", "f:positive", "e1:positive", "e2:positive"],
        "hypotheses": ["e1 + e2 = e", "e1*f = a*c", "e2*f = b*d"],
        "conclusion": "a*c + b*d = e*f",
        "kind": "geometry",
        "tags": ["geometry", "cyclic", "quadrilateral"],
        "statement": "In a cyclic quadrilateral with sides a, b, c, d and diagonals e, f: ac + bd = ef.",
        "uses": [],
    },
    {
        "id": "geom_ptolemy_ineq",
        "names": {"en": "Ptolemy's inequality", "vi": "Bất đẳng thức Ptolemy"},
        "vars": ["a:positive", "b:positive", "c:positive", "d:positive", "e:positive", "f:positive", "x:positive", "y:positive"],
        "hypotheses": ["x*f = a*c", "y*f = b*d", "x + y >= e"],
        "conclusion": "a*c + b*d >= e*f",
        "kind": "inequality",
        "tags": ["geometry", "inequality", "quadrilateral"],
        "statement": "In any quadrilateral with sides a, b, c, d and diagonals e, f: ac + bd >= ef.",
        "uses": ["geom_ptolemy"],
    },
    {
        "id": "geom_heron",
        "names": {"en": "Heron's formula", "vi": "Công thức Heron"},
        "vars": ["a:positive", "b:positive", "c:positive", "K:positive", "cosC"],
        "hypotheses": ["cosC = (a**2 + b**2 - c**2)/(2*a*b)", "4*K**2 = a**2*b**2*(1 - cosC**2)"],
        "conclusion": "16*K**2 = (a + b + c)*(-a + b + c)*(a - b + c)*(a + b - c)",
        "kind": "geometry",
        "tags": ["geometry", "triangle", "area"],
        "statement": "16 K^2 = (a+b+c)(-a+b+c)(a-b+c)(a+b-c).",
        "uses": ["geom_law_of_cosines", "trig_pythag", "alg_diff_squares"],
    },
    {
        "id": "geom_brahmagupta",
        "names": {"en": "Brahmagupta's formula", "vi": "Công thức Brahmagupta"},
        "vars": ["a:positive", "b:positive", "c:positive", "d:positive", "K:positive", "cosB"],
        "hypotheses": [
            "a**2 + b**2 - 2*a*b*cosB = c**2 + d**2 + 2*c*d*cosB",
            "4*K**2 = (a*b + c*d)**2*(1 - cosB**2)",
        ],
        "conclusion": "16*K**2 = (-a + b + c + d)*(a - b + c + d)*(a + b - c + d)*(a + b + c - d)",
        "kind": "geometry",
        "tags": ["geometry", "cyclic", "quadrilateral", "area"],
        "statement": "For a cyclic quadrilateral with sides a, b, c, d: 16 K^2 = (b+c+d-a)(a+c+d-b)(a+b+d-c)(a+b+c-d).",
        "uses": ["geom_law_of_cosines", "geom_heron"],
    },
    {
        "id": "geom_area_rs",
        "names": {"en": "Triangle area via inradius (K = rs)", "vi": "Diện tích tam giác theo bán kính nội tiếp S = pr"},
        "vars": ["a:positive", "b:positive", "c:positive", "r:positive", "K:positive"],
        "hypotheses": ["K = a*r/2 + b*r/2 + c*r/2"],
        "conclusion": "2*K = r*(a + b + c)",
        "kind": "geometry",
        "tags": ["geometry", "triangle", "area", "incircle"],
        "statement": "Triangle area satisfies 2K = r(a + b + c).",
        "uses": [],
    },
    {
        "id": "geom_area_4R",
        "names": {"en": "Triangle area via circumradius (K = abc / 4R)", "vi": "Diện tích tam giác theo bán kính ngoại tiếp S = abc/(4R)"},
        "vars": ["a:positive", "b:positive", "c:positive", "R:positive", "K:positive", "sinC:positive"],
        "hypotheses": ["2*K = a*b*sinC", "c = 2*R*sinC"],
        "conclusion": "4*R*K = a*b*c",
        "kind": "geometry",
        "tags": ["geometry", "triangle", "area", "circumcircle"],
        "statement": "Triangle area satisfies 4RK = abc.",
        "uses": ["trig_law_of_sines"],
    },
    {
        "id": "geom_euler_ineq",
        "names": {"en": "Euler's inequality (R >= 2r)", "vi": "Bất đẳng thức Euler (R >= 2r)"},
        "vars": ["R:positive", "r:positive", "d:nonnegative"],
        "hypotheses": ["R > 0", "r > 0", "d >= 0", "d**2 = R*(R - 2*r)"],
        "conclusion": "R >= 2*r",
        "kind": "inequality",
        "tags": ["geometry", "inequality", "triangle", "euler"],
        "statement": "From Euler's theorem OI^2 = R(R - 2r) >= 0, we have R >= 2r.",
        "uses": [],
    },
    {
        "id": "geom_triangle_ineq_sq",
        "names": {"en": "Triangle side inequality (a^2+b^2+c^2 < 2(ab+bc+ca))", "vi": "Bất đẳng thức cạnh tam giác"},
        "vars": ["a:positive", "b:positive", "c:positive"],
        "hypotheses": ["a > 0", "b > 0", "c > 0", "b + c - a > 0", "c + a - b > 0", "a + b - c > 0"],
        "conclusion": "a**2 + b**2 + c**2 <= 2*(a*b + b*c + c*a)",
        "kind": "inequality",
        "tags": ["geometry", "inequality", "triangle"],
        "statement": "For sides a, b, c of a triangle, a^2 + b^2 + c^2 < 2(ab + bc + ca).",
        "uses": [],
    },
]

# ================================================================ PARSING & COMPILATION
_LOC_BASE = {
    "sqrt": sp.sqrt,
    "cbrt": lambda x: sp.real_root(x, 3),
    "root": lambda x, n: sp.real_root(x, n),
    "Rational": sp.Rational,
    "Abs": sp.Abs,
    "Mod": sp.Mod,
    "gcd": sp.gcd,
    "lcm": sp.lcm,
    "totient": sp.totient,
    "factorial": sp.factorial,
    "binomial": sp.binomial,
    "floor": sp.floor,
    "sin": sp.sin,
    "cos": sp.cos,
    "tan": sp.tan,
    "exp": sp.exp,
    "log": sp.log,
    "pi": sp.pi,
}


def split_rel(s):
    """Split 'L op R' at top level into (L_str, op, R_str); op in ('==','>=','>','<=','<','!=')."""
    s = str(s).strip()
    depth = 0
    for i, ch in enumerate(s):
        if ch in "([{":
            depth += 1
        elif ch in ")]}":
            depth -= 1
        elif depth == 0:
            for op in (">=", "<=", "!=", "==", "≥", "≤", "≠"):
                if s.startswith(op, i):
                    norm = {"≥": ">=", "≤": "<=", "≠": "!="}.get(op, op)
                    return s[:i].strip(), norm, s[i + len(op):].strip()
            if ch in (">", "<", "="):
                if i > 0 and s[i - 1] in "<>=!":
                    continue
                if i + 1 < len(s) and s[i + 1] == "=":
                    continue
                return s[:i].strip(), ("==" if ch == "=" else ch), s[i + 1:].strip()
    return s, None, None


def _make_sym(raw, prefix=""):
    name, _, dom = str(raw).partition(":")
    name = name.strip()
    dom = dom.strip().lower()
    kw = {}
    if dom in ("positive", "pos"):
        kw["positive"] = True
    elif dom.startswith("nonneg"):
        kw["nonnegative"] = True
    elif dom in ("integer", "int"):
        kw["integer"] = True
    elif dom in ("natural", "nat"):
        kw["integer"] = True
        kw["positive"] = True
    elif dom == "prime":
        kw["integer"] = True
        kw["positive"] = True
        kw["prime"] = True
    else:
        kw["real"] = True
    return name, dom or "real", sp.Symbol(prefix + name, **kw)


def parse_rel(text, loc, evaluate=True):
    ls, op, rs = split_rel(text)
    if op is None:
        return sp.sympify(text, locals=loc, evaluate=evaluate), None, sp.Integer(0)
    return sp.sympify(ls, locals=loc, evaluate=evaluate), op, sp.sympify(rs, locals=loc, evaluate=evaluate)


def _norm_rel(L, op, R):
    """Canonicalize relation to (op_kind, big_or_L, small_or_R, strict)."""
    if op == "==":
        return "eq", L, R, False
    if op == "!=":
        return "neq", L, R, False
    if op in (">=", ">"):
        return "ineq", L, R, op == ">"
    if op in ("<=", "<"):
        return "ineq", R, L, op == "<"
    return "expr", L, R, False


# ================================================================ SHAPE SIGNATURE & INDEX
_HEAD_TYPES = (
    (sp.Mod, "Mod"), (sp.sin, "sin"), (sp.cos, "cos"), (sp.tan, "tan"),
    (sp.exp, "exp"), (sp.log, "log"), (sp.Abs, "Abs"), (sp.floor, "floor"),
    (sp.factorial, "factorial"), (sp.binomial, "binomial"), (sp.totient, "totient"),
)


def shape_signature(L, op, R):
    """Cheap structural signature of a relation for fast retrieval."""
    kind, a, b, _ = _norm_rel(L, op, R)
    expr = a - b
    heads = set()
    for node in sp.preorder_traversal(expr):
        if node.is_Pow:
            ex = node.exp
            if ex.is_Rational and not ex.is_Integer:
                heads.add("sqrt" if ex == sp.Rational(1, 2) else ("cbrt" if ex == sp.Rational(1, 3) else "rad"))
            elif ex.is_Number and ex < 0:
                heads.add("div")
            elif ex.free_symbols:
                heads.add("exp_var")
        else:
            for cls, tag in _HEAD_TYPES:
                if isinstance(node, cls):
                    heads.add(tag)
                    break
            else:
                fn = getattr(node, "func", None)
                nm = getattr(fn, "__name__", "")
                if nm in ("gcd", "lcm"):
                    heads.add(nm)
    # Detect division on either side
    if any(sp.fraction(sp.together(s))[1] != 1 for s in (a, b)):
        heads.add("div")
    fvars = sorted(expr.free_symbols, key=str)
    deg = None
    if not (heads & {"sin", "cos", "tan", "exp", "log", "Mod", "factorial", "totient", "floor", "gcd", "lcm", "exp_var", "sqrt", "cbrt", "rad"}):
        try:
            num, _ = sp.fraction(sp.together(expr))
            if fvars:
                deg = sp.Poly(num, *fvars).total_degree()
            else:
                deg = 0
        except Exception:
            deg = None
    sym = False
    if len(fvars) >= 2 and not (heads & {"Mod", "factorial", "totient", "gcd", "lcm"}):
        try:
            sw = expr.xreplace({fvars[0]: fvars[1], fvars[1]: fvars[0]})
            sym = (sp.expand(sw - expr) == 0)
        except Exception:
            sym = False
    return {
        "rel": "mod" if "Mod" in heads else kind,
        "heads": frozenset(heads),
        "n_vars": len(fvars),
        "degree": deg,
        "symmetric": sym,
    }


def _bucket(sig):
    h = sig["heads"]
    return (
        sig["rel"],
        bool(h & {"sin", "cos", "tan"}),
        bool(h & {"exp", "log"}),
        bool(h & {"Mod", "gcd", "lcm", "factorial", "totient", "floor"}),
    )


def _raw_bucket(entry):
    """Cheap string-only bucket key so importing/querying theorem_kb compiles only the matching bucket."""
    c = entry["conclusion"]
    has_nt = any(k in c for k in ("Mod(", "gcd(", "lcm(", "factorial(", "totient(", "floor("))
    if "Mod(" in c:
        rel = "mod"
    elif any(op in c for op in (">=", "<=", ">", "<")):
        rel = "ineq"
    else:
        rel = "eq"
    has_trig = any(k in c for k in ("sin(", "cos(", "tan("))
    has_explog = any(k in c for k in ("exp(", "log("))
    return (rel, has_trig, has_explog, has_nt)


class _CompiledTheorem:
    __slots__ = ("raw", "id", "names", "vars_info", "params", "param_set", "hyps", "concl", "sig", "bucket")

    def __init__(self, entry):
        self.raw = entry
        self.id = entry["id"]
        self.names = entry["names"]
        self.vars_info = []
        loc = dict(_LOC_BASE)
        self.params = []
        for raw_v in entry["vars"]:
            nm, dom, sym = _make_sym(raw_v, prefix="_kb_")
            self.vars_info.append((nm, dom, sym))
            loc[nm] = sym
            self.params.append(sym)
        self.param_set = set(self.params)
        self.hyps = []
        for h in entry.get("hypotheses") or []:
            hL, hop, hR = parse_rel(h, loc)
            self.hyps.append((h, hL, hop, hR))
        cL, cop, cR = parse_rel(entry["conclusion"], loc)
        self.concl = _norm_rel(cL, cop, cR)
        self.sig = shape_signature(cL, cop, cR)
        self.bucket = _bucket(self.sig)


_META_READY = False
_RAW_BY_ID = {}
_RAW_BY_NAME = {}
_RAW_BUCKETS = {}
_COMPILED_BUCKETS = {}
_COMPILED_BY_ID = {}


def _ensure_meta():
    global _META_READY
    if _META_READY:
        return
    for e in THEOREMS:
        tid = e["id"]
        _RAW_BY_ID[tid] = e
        _RAW_BUCKETS.setdefault(_raw_bucket(e), []).append(e)
        for lang in ("en", "vi"):
            nm = (e["names"].get(lang) or "").strip().lower()
            if nm:
                _RAW_BY_NAME[nm] = tid
    _META_READY = True


def _get_compiled(tid):
    ct = _COMPILED_BY_ID.get(tid)
    if ct is None:
        _ensure_meta()
        e = _RAW_BY_ID.get(tid)
        if e is None:
            return None
        ct = _CompiledTheorem(e)
        _COMPILED_BY_ID[tid] = ct
    return ct


def _get_bucket(bkt):
    _ensure_meta()
    cts = _COMPILED_BUCKETS.get(bkt)
    if cts is None:
        cts = [_get_compiled(e["id"]) for e in _RAW_BUCKETS.get(bkt, [])]
        _COMPILED_BUCKETS[bkt] = cts
    return cts


def _build_index():
    """Compile every bucket (used by tests or callers inspecting the full index)."""
    _ensure_meta()
    for bkt in _RAW_BUCKETS:
        _get_bucket(bkt)
    return _COMPILED_BUCKETS


def get_theorem(tid):
    _ensure_meta()
    return _RAW_BY_ID.get(tid)


def resolve_id(name_or_id):
    _ensure_meta()
    if name_or_id in _RAW_BY_ID:
        return name_or_id
    s = str(name_or_id or "").strip().lower()
    if s in _RAW_BY_NAME:
        return _RAW_BY_NAME[s]
    for nm, tid in _RAW_BY_NAME.items():
        if s and (s in nm or nm in s):
            return tid
    return None


def prerequisites(tid_or_name):
    """Ordered transitive prerequisite theorem IDs (deepest prerequisites first) for a theorem."""
    _ensure_meta()
    tid = resolve_id(tid_or_name)
    if not tid:
        return []
    out, seen = [], set()
    def dfs(u):
        if u in seen or u not in _RAW_BY_ID:
            return
        seen.add(u)
        for dep in _RAW_BY_ID[u].get("uses") or []:
            dfs(dep)
        if u != tid:
            out.append(u)
    dfs(tid)
    return out


def prerequisites_graph():
    """Export {id: {en, vi, uses, tags}} for JS learning-path ordering (Job 9)."""
    _ensure_meta()
    return {
        e["id"]: {
            "en": e["names"]["en"],
            "vi": e["names"]["vi"],
            "uses": list(e.get("uses") or []),
            "tags": list(e.get("tags") or []),
        }
        for e in THEOREMS
    }


# ================================================================ NUMERIC ABSTRACTION & MATCHING
def abstract_numbers_pair(eL, eR):
    """Replace distinct non-exponent rationals (not in {0, 1, -1}) across (eL, eR) jointly
    with fresh symbols _n0, _n1, ... so numeric instances like 3**2 + 4**2 = 5**2 match a**2 + b**2 = c**2."""
    rep = {}
    rev = {}
    idx = [0]

    def walk(node, in_exp=False):
        if in_exp:
            return node
        if node.is_Number and node.is_Rational and node not in (0, 1, -1):
            if node not in rep:
                s = sp.Symbol("_n%d" % idx[0], positive=(node > 0), real=True)
                idx[0] += 1
                rep[node] = s
                rev[s] = node
            return rep[node]
        if node.is_Pow:
            return sp.Pow(walk(node.base, False), node.exp, evaluate=False)
        if not node.args:
            return node
        new_args = [walk(a, False) for a in node.args]
        if all(na is oa for na, oa in zip(new_args, node.args)):
            return node
        try:
            return node.func(*new_args, evaluate=False)
        except Exception:
            return node.func(*new_args)

    return walk(eL), walk(eR), rev


def _exact_nth_root(e, n):
    """Exact symbolic n-th root of a monomial/power (e.g., 16*x**4, 4 -> 2*x) without leaving (x**4)**(1/4)."""
    if not (n.is_Integer and n > 1):
        return None
    k = int(n)
    c, rest = e.as_coeff_Mul()
    if not c.is_Rational or c < 0:
        return None
    rc = sp.root(c, k)
    if not rc.is_Rational:
        return None
    facs = list(rest.args) if rest.is_Mul else ([rest] if rest != 1 else [])
    out = [rc]
    for f in facs:
        if f.is_Pow and f.exp.is_Integer and int(f.exp) % k == 0:
            out.append(f.base ** (int(f.exp) // k))
        else:
            return None
    return sp.Mul(*out)


def _match_expr(p, e, B, P):
    """Structural matcher extending ineq_lib._m to general function heads (exp, log, sin, cos, Mod, gcd, ...),
    already-bound subexpressions (p.xreplace(B) == e), and exact n-th roots of monomials."""
    # Fast exact check when all pattern parameters in p are already bound in B
    if not ((p.free_symbols & P) - set(B)):
        if ineq_lib._same(p.xreplace(B), e):
            yield B
        return
    if p in P:
        if e == 0:
            return
        nb = dict(B); nb[p] = e; yield nb; return
    # Exact n-th root for p = u**k (k integer >= 2) against monomial e = c * x**(k*m)
    if p.is_Pow and p.args[0] in P and p.args[0] not in B and p.args[1].is_Integer and p.args[1] > 1:
        rt = _exact_nth_root(e, p.args[1])
        if rt is not None:
            yield {**B, p.args[0]: rt}
            return
    # Function heads not handled by ineq_lib._m (exp, log, sin, cos, tan, Mod, gcd, lcm, factorial, floor, Abs)
    if not (p.is_Add or p.is_Mul or p.is_Pow) and p.func == e.func and len(p.args) == len(e.args):
        def _seq_args(ps, es, cur):
            if not ps:
                yield cur
                return
            for b1 in _match_expr(ps[0], es[0], cur, P):
                yield from _seq_args(ps[1:], es[1:], b1)
        yield from _seq_args(list(p.args), list(e.args), B)
        return
    if p.is_Add or p.is_Mul:
        if p.func == e.func:
            pa, ea = list(p.args), list(e.args)
            if len(pa) == len(ea) and len(pa) <= 5:
                def _seq_m(ps, es, cur):
                    if not ps:
                        yield cur; return
                    for b1 in _match_expr(ps[0], es[0], cur, P):
                        yield from _seq_m(ps[1:], es[1:], b1)
                for perm in itertools.permutations(ea):
                    yield from _seq_m(pa, list(perm), B)
                return
    yield from ineq_lib._m(p, e, B, P)


def _bind_eq_pair(pL, pR, gL, gR, P, limit=8):
    """Yield bindings matching (pL, pR) to (gL, gR) or (gR, gL) using _match_expr / ineq_lib._m."""
    seen = set()
    pairs = [(gL, gR)] if gL == gR else [(gL, gR), (gR, gL)]
    for a, b in pairs:
        for b1 in _match_expr(pL, a, {}, P):
            for b2 in _match_expr(pR, b, b1, P):
                key = tuple(sorted((str(k), sp.srepr(v)) for k, v in b2.items()))
                if key not in seen:
                    seen.add(key)
                    yield b2
                    if len(seen) >= limit:
                        return
    # Also try matching pattern difference against goal difference (for rearranged equations)
    pD = sp.expand(pL - pR)
    gD = sp.expand(gL - gR)
    if len(seen) < limit and pD.is_Add and gD.is_Add and len(pD.args) == len(gD.args) and len(pD.args) <= 4:
        for gd in (gD, -gD):
            for b1 in _match_expr(pD, gd, {}, P):
                key = tuple(sorted((str(k), sp.srepr(v)) for k, v in b1.items()))
                if key not in seen:
                    seen.add(key)
                    yield b1
                    if len(seen) >= limit:
                        return


def _match_ineq_pair(pBig, pSmall, gBig, gSmall, P, limit=8):
    """Yield bindings matching pBig >= pSmall to gBig >= gSmall (including positive scalar multiples)."""
    seen = set()
    # Direct match on both sides (try Big first, then Small first so e.g. log(x+1) <= x binds x+1 from log)
    for (p1, g1, p2, g2) in ((pBig, gBig, pSmall, gSmall), (pSmall, gSmall, pBig, gBig)):
        for b1 in _match_expr(p1, g1, {}, P):
            for b2 in _match_expr(p2, g2, b1, P):
                key = tuple(sorted((str(k), sp.srepr(v)) for k, v in b2.items()))
                if key not in seen:
                    seen.add(key)
                    yield b2
                    if len(seen) >= limit:
                        return
    # Match when one side is a scaled copy or rearranged: try pBig - pSmall vs gBig - gSmall
    pD = pBig - pSmall
    gD = gBig - gSmall
    if len(seen) < limit and pD.is_Add and gD.is_Add and len(pD.args) == len(gD.args) and len(pD.args) <= 4:
        for b1 in _match_expr(pD, gD, {}, P):
            key = tuple(sorted((str(k), sp.srepr(v)) for k, v in b1.items()))
            if key not in seen:
                seen.add(key)
                yield b1
                if len(seen) >= limit:
                    return
    # Match with scalar factor k > 0 on gBig (e.g. 2*(a+b) >= 4*sqrt(ab))
    if len(seen) < limit:
        cg, body_g = gBig.as_coeff_Mul()
        if cg.is_Rational and cg > 0 and cg != 1:
            for b1 in _match_expr(pBig, body_g, {}, P):
                for b2 in _match_expr(pSmall, sp.simplify(gSmall / cg), b1, P):
                    key = tuple(sorted((str(k), sp.srepr(v)) for k, v in b2.items()))
                    if key not in seen:
                        seen.add(key)
                        yield b2
                        if len(seen) >= limit:
                            return


def _conclusion_matches(ct, B, gKind, gA, gB):
    """Exact verification that instantiating ct's conclusion with B proves the goal."""
    cKind, cA, cB, _ = ct.concl
    iA = cA.xreplace(B)
    iB = cB.xreplace(B)
    if (iA.free_symbols | iB.free_symbols) & ct.param_set:
        return False
    if gKind == "eq" and cKind == "eq":
        try:
            d1 = sp.expand(iA - iB)
            d2 = sp.expand(gA - gB)
            if d1 == d2 or d1 == -d2:
                return True
            if d1 != 0 and d2 != 0:
                if (d1.has(sp.sin, sp.cos, sp.tan, sp.exp, sp.log) or d2.has(sp.sin, sp.cos, sp.tan, sp.exp, sp.log)):
                    if sp.simplify(d1 - d2) == 0 or sp.simplify(d1 + d2) == 0:
                        return True
                else:
                    rat = sp.cancel(d2 / d1)
                    if rat.is_Number and rat != 0:
                        return True
        except Exception:
            return False
        return False
    if gKind == "ineq" and cKind == "ineq":
        try:
            d_inst = sp.expand(iA - iB)
            d_goal = sp.expand(gA - gB)
            if d_inst == d_goal:
                return True
            dt_i = sp.together(d_inst)
            dt_g = sp.together(d_goal)
            if sp.expand(dt_i - dt_g) == 0:
                return True
            if dt_i != 0:
                rat = sp.cancel(dt_g / dt_i)
                if rat.is_Number and rat > 0:
                    return True
        except Exception:
            return False
    return False


# ================================================================ 20-POINT NUMERIC SCREEN
def _screen_binding(ct, B, goal_syms, givens, n_pts=20):
    """Fast 20-point numeric rejection of wrong bindings before symbolic work."""
    free = sorted((set().union(*(v.free_symbols for v in B.values())) | set(goal_syms)) - ct.param_set, key=str)
    cKind, cA, cB, _ = ct.concl
    iA, iB = cA.xreplace(B), cB.xreplace(B)
    if not free:
        # Constant instance: evaluate directly
        try:
            va = complex(sp.N(iA, 25))
            vb = complex(sp.N(iB, 25))
            if abs(va.imag) > 1e-12 or abs(vb.imag) > 1e-12:
                return False
            va, vb = va.real, vb.real
            if cKind == "eq":
                return abs(va - vb) <= 1e-9 * (1 + abs(va) + abs(vb))
            if cKind == "ineq":
                return va - vb >= -1e-9 * (1 + abs(va) + abs(vb))
        except Exception:
            return True
        return True
    # Equality hypotheses don't hold at generic random points: skip lambdify overhead for them
    if any(hop == "==" for _, _, hop, _ in ct.hyps):
        return True
    # Skip Mod/factorial/totient/gcd for float lambdify; screen integer points instead
    has_int_fn = any(iA.has(f) or iB.has(f) for f in (sp.Mod, sp.factorial, sp.totient, sp.floor, sp.gcd, sp.lcm))
    if has_int_fn:
        return True
    try:
        f_diff = sp.lambdify(free, iA - iB, "math")
        hyp_fns = []
        for _, hL, hop, hR in ct.hyps:
            ihL, ihR = hL.xreplace(B), hR.xreplace(B)
            if (ihL.free_symbols | ihR.free_symbols) & ct.param_set:
                continue
            if any(ihL.has(f) or ihR.has(f) for f in (sp.Mod, sp.factorial, sp.totient, sp.floor, sp.gcd, sp.lcm)):
                continue
            hyp_fns.append((hop, sp.lambdify(free, ihL - ihR, "math")))
    except Exception:
        return True
    rnd = random.Random(2026)
    tested = 0
    for _ in range(n_pts * 4):
        if tested >= n_pts:
            break
        pt = []
        for s in free:
            if s.is_integer and s.is_positive:
                pt.append(float(rnd.randint(1, 12)))
            elif s.is_integer:
                pt.append(float(rnd.randint(-8, 8)))
            elif s.is_positive:
                pt.append(rnd.uniform(0.15, 5.0))
            elif s.is_nonnegative:
                pt.append(rnd.uniform(0.0, 5.0))
            else:
                pt.append(rnd.uniform(-4.0, 4.0))
        try:
            # Only check conclusion where instantiated hypotheses hold (for inequality/identity theorems)
            hyps_hold = True
            for hop, hf in hyp_fns:
                hv = hf(*pt)
                if not math.isfinite(hv):
                    hyps_hold = False; break
                if hop == ">" and hv <= 0: hyps_hold = False; break
                if hop == ">=" and hv < -1e-9: hyps_hold = False; break
                if hop == "<" and hv >= 0: hyps_hold = False; break
                if hop == "<=" and hv > 1e-9: hyps_hold = False; break
                if hop == "!=" and abs(hv) < 1e-9: hyps_hold = False; break
                if hop == "==" and abs(hv) > 1e-6:
                    # Equality hypothesis almost never holds at random points: don't reject on hypothesis mismatch
                    return True
            if not hyps_hold:
                continue
            dv = f_diff(*pt)
            if isinstance(dv, complex) or not math.isfinite(dv):
                continue
            tested += 1
            if cKind == "eq" and abs(dv) > 1e-5 * (1 + abs(dv)):
                return False
            if cKind == "ineq" and dv < -1e-6:
                return False
        except Exception:
            continue
    return True


def _compat(goal_sig, thm_sig):
    if goal_sig["rel"] != thm_sig["rel"]:
        return False
    # If theorem uses special heads (sin/cos/tan/exp/log/Mod/gcd/lcm/factorial/totient), goal must have at least one
    spec = {"sin", "cos", "tan", "exp", "log", "Mod", "gcd", "lcm", "factorial", "totient", "floor"}
    th_spec = thm_sig["heads"] & spec
    if th_spec and not (goal_sig["heads"] & th_spec):
        return False
    return True


def retrieve_candidates(gL, op, gR, raw_pair=None):
    """Retrieve KB entries with a compatible shape signature (plus numeric abstraction), lazily compiling only the matching bucket."""
    sig = shape_signature(gL, op, gR)
    bkt = _bucket(sig)
    out = [ct for ct in _get_bucket(bkt) if _compat(sig, ct.sig)]
    # Also check numeric abstraction (prefer unevaluated raw_pair so 3**2+4**2=5**2 stays structured!)
    srcL, srcR = raw_pair if raw_pair is not None else (gL, gR)
    aL, aR, abs_map = abstract_numbers_pair(srcL, srcR)
    if abs_map:
        sig_a = shape_signature(aL, op, aR)
        bkt_a = _bucket(sig_a)
        seen_ids = {ct.id for ct in out}
        for ct in _get_bucket(bkt_a):
            if ct.id not in seen_ids and _compat(sig_a, ct.sig):
                out.append(ct)
    if op in (">", "<"):          # a theorem that concludes >= does not prove a strict goal (equality may occur)
        out = [ct for ct in out if ct.concl[0] != "ineq" or ct.concl[3]]
    # Prefer entries whose conclusion matches degree, variable count, and radical structure closely
    gdeg = sig["degree"]
    def _cand_key(ct):
        cdeg = ct.sig["degree"]
        deg_pen = 0 if (gdeg is not None and cdeg == gdeg) else (abs(gdeg - cdeg) if (gdeg is not None and cdeg is not None) else 2)
        return (deg_pen, abs(ct.sig["n_vars"] - sig["n_vars"]), len(ct.hyps))
    out.sort(key=_cand_key)
    return out, (aL, aR, abs_map)


def _unify_remaining_params(ct, B, givens):
    """Bind any hypothesis-only parameters (e.g., cosC in Pythagoras, e1/e2 in Vieta/Newton, powP)
    from the problem's given equations."""
    missing = [p for p in ct.params if p not in B]
    if not missing:
        return [B]
    results = [dict(B)]
    for _ in range(len(missing) + 1):
        still = [p for p in ct.params if p not in results[0]]
        if not still:
            break
        progressed = False
        next_res = []
        for cur in results:
            cur_missing = set(ct.params) - set(cur)
            if not cur_missing:
                next_res.append(cur)
                continue
            matched_here = []
            for _, hL, hop, hR in ct.hyps:
                if hop != "==":
                    continue
                ihL = hL.xreplace(cur)
                ihR = hR.xreplace(cur)
                # Direct match against each given equation
                for gL, gop, gR in givens:
                    if gop != "==":
                        continue
                    for nb in _bind_eq_pair(ihL, ihR, gL, gR, cur_missing, limit=4):
                        merged = dict(cur); merged.update(nb)
                        matched_here.append(merged)
                # Or solve linear/direct definition like `cosC = (a^2+b^2-c^2)/(2ab)` if RHS is ground
                if ihL in cur_missing and not (ihR.free_symbols & cur_missing):
                    merged = dict(cur); merged[ihL] = ihR
                    matched_here.append(merged)
                elif ihR in cur_missing and not (ihL.free_symbols & cur_missing):
                    merged = dict(cur); merged[ihR] = ihL
                    matched_here.append(merged)
                # Or when exactly 1 missing parameter remains LINEARLY in ihL - ihR, solve against a matching given
                rem_p = (ihL.free_symbols | ihR.free_symbols) & cur_missing
                if len(rem_p) == 1:
                    rp = next(iter(rem_p))
                    diff_h = sp.expand(ihL - ihR)
                    if diff_h.is_polynomial(rp) and sp.Poly(diff_h, rp).degree() == 1:
                        c1 = sp.Poly(diff_h, rp).coeff_monomial(rp)
                        c0 = diff_h.subs(rp, 0)
                        for gL, gop, gR in givens:
                            if gop != "==":
                                continue
                            gd = sp.expand(gL - gR)
                            for sgn in (1, -1):
                                rem_g = sp.expand(sgn * gd - c0)
                                if c1 != 0:
                                    cand = sp.cancel(rem_g / c1)
                                    if not (cand.free_symbols & cur_missing) and not cand.has(sp.I):
                                        merged = dict(cur); merged[rp] = cand
                                        matched_here.append(merged)
            if matched_here:
                progressed = True
                # Deduplicate
                seen = set()
                for m in matched_here:
                    k = tuple(sorted((str(a), sp.srepr(b)) for a, b in m.items()))
                    if k not in seen:
                        seen.add(k)
                        next_res.append(m)
                        if len(next_res) >= 8:
                            break
            else:
                next_res.append(cur)
        results = next_res
        if not progressed:
            break
    return [r for r in results if len(r) == len(ct.params)]


def instantiate(ct, gL, op, gR, givens, abs_info=None, limit=8):
    """Yield valid bindings B (mapping all ct.params to concrete expressions) whose conclusion matches gL op gR."""
    gKind, gA, gB, _ = _norm_rel(gL, op, gR)
    cKind, cA, cB, _ = ct.concl
    if gKind != cKind:
        return
    raw_bindings = []
    # 1. Direct structural match
    if gKind == "eq":
        raw_bindings.extend(_bind_eq_pair(cA, cB, gA, gB, ct.param_set, limit=limit))
    elif gKind == "ineq":
        raw_bindings.extend(_match_ineq_pair(cA, cB, gA, gB, ct.param_set, limit=limit))
    # 2. Match against numerically-abstracted goal (e.g. 3^2 + 4^2 = 5^2 -> a=3, b=4, c=5)
    if abs_info and abs_info[2]:
        aL, aR, rev = abs_info
        _, aA, aB, _ = _norm_rel(aL, op, aR)
        ab_iter = _bind_eq_pair(cA, cB, aA, aB, ct.param_set, limit=limit) if gKind == "eq" else _match_ineq_pair(cA, cB, aA, aB, ct.param_set, limit=limit)
        for b in ab_iter:
            conc = {k: v.xreplace(rev) for k, v in b.items()}
            raw_bindings.append(conc)
    # 3. For single-variable / constant equation goals (e.g. cosC = 0 in Pythagoras converse)
    if not raw_bindings and gKind == "eq" and ((cA in ct.param_set and not cB.free_symbols) or (cB in ct.param_set and not cA.free_symbols)):
        for a, b in ((gA, gB), (gB, gA)):
            if cA in ct.param_set and sp.expand(cB - b) == 0:
                raw_bindings.append({cA: a})
            elif cB in ct.param_set and sp.expand(cA - a) == 0:
                raw_bindings.append({cB: b})
    seen = set()
    for B0 in raw_bindings:
        if any(v.has(sp.I) for v in B0.values()):
            continue
        for B in _unify_remaining_params(ct, B0, givens):
            if any(v.has(sp.I) for v in B.values()):
                continue
            key = tuple(sorted((str(k), sp.srepr(v)) for k, v in B.items()))
            if key in seen:
                continue
            seen.add(key)
            if not _conclusion_matches(ct, B, gKind, gA, gB):
                continue
            yield B
            if len(seen) >= limit:
                return


# ================================================================ SOUND SUB-GOAL VERIFICATION
def _check_domain_assumptions(ct, B, given_rels):
    """Verify parameter domain annotations (e.g., prime, integer, natural, positive)."""
    for nm, dom, sym in ct.vars_info:
        val = B[sym]
        if dom == "prime":
            if val.is_Integer:
                if not sp.isprime(int(val)):
                    return False
            elif not val.is_prime:
                return False
        elif dom == "natural":
            if val.is_Number:
                if not (val.is_Integer and val > 0):
                    return False
            elif not (val.is_integer and val.is_positive):
                return False
        elif dom == "integer":
            if val.is_Number:
                if not val.is_Integer:
                    return False
            elif not val.is_integer:
                return False
        elif dom in ("positive", "pos"):
            if not _is_proved_pos(val, given_rels):
                return False
        elif dom.startswith("nonneg"):
            if not _is_proved_nonneg(val, given_rels):
                return False
    return True


def _is_proved_pos(e, given_rels):
    if e.is_Number:
        try:
            return bool(e > 0)
        except Exception:
            return False
    if ineq_lib.positive(e):
        return True
    for gL, gop, gR in given_rels:
        if gop == ">" and sp.expand((gL - gR) - e) == 0:
            return True
        if gop == "<" and sp.expand((gR - gL) - e) == 0:
            return True
    return False


def _is_proved_nonneg(e, given_rels):
    if e.is_Number:
        try:
            return bool(e >= 0)
        except Exception:
            return False
    if ineq_lib.nonneg(e) or _is_proved_pos(e, given_rels):
        return True
    for gL, gop, gR in given_rels:
        if gop in (">=", ">") and sp.expand((gL - gR) - e) == 0:
            return True
        if gop in ("<=", "<") and sp.expand((gR - gL) - e) == 0:
            return True
    return False


def _direct_prove_subgoal(L, op, R, given_rels, geo_checker=None):
    """Prove a sub-goal directly (soundly, NO numeric-only acceptance) via givens, exact algebra,
    cached proven facts, or optional DDAR geometry checker. Returns (ok, by_str) or (False, None)."""
    # 1. Exact constant or symbolic identity
    diff = L - R
    has_spec = diff.has(sp.sin, sp.cos, sp.tan, sp.exp, sp.log, sp.Mod, sp.gcd, sp.lcm, sp.factorial, sp.totient)
    if op == "==":
        try:
            if diff == 0 or sp.expand(diff) == 0:
                return True, "exact"
            if has_spec and sp.simplify(diff) == 0:
                return True, "exact"
        except Exception:
            pass
        # Direct match against given equalities (or up to sign)
        ediff = sp.expand(diff)
        for gL, gop, gR in given_rels:
            if gop == "==":
                gd = sp.expand(gL - gR)
                try:
                    if ediff == gd or ediff == -gd:
                        return True, "given"
                    if has_spec and (sp.simplify(ediff - gd) == 0 or sp.simplify(ediff + gd) == 0):
                        return True, "given"
                except Exception:
                    pass
        # Substitution of single-variable given equalities (e.g. a = 3, b = 4, c = 5)
        subs = {}
        for gL, gop, gR in given_rels:
            if gop == "==":
                if gL.is_Symbol and gL not in gR.free_symbols:
                    subs[gL] = gR
                elif gR.is_Symbol and gR not in gL.free_symbols:
                    subs[gR] = gL
        if subs:
            try:
                sd = diff.xreplace(subs)
                if sd == 0 or sp.expand(sd) == 0 or (has_spec and sp.simplify(sd) == 0):
                    return True, "given"
            except Exception:
                pass
    elif op == "!=":
        try:
            if diff.is_Number and diff != 0:
                return True, "exact"
            if _is_proved_pos(diff, given_rels) or _is_proved_pos(-diff, given_rels):
                return True, "domain"
        except Exception:
            pass
        for gL, gop, gR in given_rels:
            if gop == "!=":
                gd = gL - gR
                if sp.expand(diff - gd) == 0 or sp.expand(diff + gd) == 0:
                    return True, "given"
    elif op in (">", ">=", "<", "<="):
        big, small = (L, R) if op in (">", ">=") else (R, L)
        d = big - small
        strict = op in (">", "<")
        if strict and _is_proved_pos(d, given_rels):
            return True, "domain"
        if not strict and _is_proved_nonneg(d, given_rels):
            return True, "domain"
        # Check exact given match
        for gL, gop, gR in given_rels:
            if gop in (">", ">=", "<", "<="):
                gb, gs = (gL, gR) if gop in (">", ">=") else (gR, gL)
                g_strict = gop in (">", "<")
                if (not strict or g_strict) and sp.expand((gb - gs) - d) == 0:
                    return True, "given"
        # Try substituting simple given assignments
        subs = {}
        for gL, gop, gR in given_rels:
            if gop == "==":
                if gL.is_Symbol and gL not in gR.free_symbols:
                    subs[gL] = gR
                elif gR.is_Symbol and gR not in gL.free_symbols:
                    subs[gR] = gL
        if subs:
            sd = d.xreplace(subs)
            if strict and _is_proved_pos(sd, given_rels):
                return True, "given"
            if not strict and _is_proved_nonneg(sd, given_rels):
                return True, "given"
    # 2. Check optional fact_cache (Job 7)
    fc = _fact_cache()
    if fc is not None:
        try:
            hit = fc.lookup_expr(L, op, R, given_rels)
            if hit and hit.get("status") == "proven":
                return True, "cache"
        except Exception:
            pass
    # 3. Optional DDAR geometry checker callback
    if geo_checker is not None:
        try:
            if geo_checker(L, op, R):
                return True, "ddar"
        except Exception:
            pass
    return False, None


# ================================================================ BACKWARD CHAINING ENGINE
def _fmt_binding(ct, B):
    parts = []
    for nm, _, sym in ct.vars_info:
        if sym in B:
            parts.append("%s = %s" % (nm, sp.sstr(B[sym])))
    return ", ".join(parts)


def _format_evidence(tree, lang="en"):
    name = tree["theorem_name_vi"] if lang == "vi" else tree["theorem_name"]
    bind = ", ".join("%s = %s" % kv for kv in tree["binding"].items())
    sub_notes = []
    for sg in tree.get("subgoals") or []:
        if sg["by"] == "theorem" and sg.get("proof"):
            sub_notes.append("%s proven by %s" % (sg["goal"], sg["proof"]["theorem_name"]))
        elif sg["by"] in ("given", "ddar", "cache", "solver"):
            sub_notes.append("%s (%s)" % (sg["goal"], sg["by"]))
    tail = ("; " + "; ".join(sub_notes[:4])) if sub_notes else ""
    return "PROVEN by %s (%s%s)" % (name, bind, tail)


def _collect_used(tree, out=None, seen=None):
    if out is None:
        out, seen = [], set()
    tid = tree["theorem_id"]
    if tid not in seen:
        seen.add(tid)
        out.append({
            "id": tid,
            "name": tree["theorem_name"],
            "name_vi": tree["theorem_name_vi"],
            "uses": list(tree.get("uses") or []),
            "statement": tree.get("statement", ""),
        })
    for sg in tree.get("subgoals") or []:
        if sg.get("proof"):
            _collect_used(sg["proof"], out, seen)
    return out


def prove_goal(goal_str, var_specs=None, givens=None, max_depth=3, deadline=None, seconds=2.0,
               solver_checker=None, geo_checker=None, skip_ineq_lib=False):
    """Try to prove `goal_str` by instantiating and backward-chaining KB theorems.

    Returns a proof tree dict on exact proof, or None. Never accepts numeric-only hypotheses.
    """
    t_end = deadline if deadline is not None else (time.perf_counter() + float(seconds))
    loc = dict(_LOC_BASE)
    syms = []
    for raw_v in (var_specs or []):
        nm, _, sym = _make_sym(raw_v)
        loc[nm] = sym
        syms.append(sym)
    gL, gop, gR = parse_rel(goal_str, loc)
    if gop is None:
        return None
    try:
        rawL, _, rawR = parse_rel(goal_str, loc, evaluate=False)
    except Exception:
        rawL, rawR = gL, gR
    for s in sorted((gL.free_symbols | gR.free_symbols) - set(syms), key=str):
        loc[str(s)] = s
        syms.append(s)
    given_rels = []
    for gs in (givens or []):
        try:
            a, op_, b = parse_rel(gs, loc)
            if op_ is not None:
                given_rels.append((a, op_, b))
        except Exception:
            continue
    memo_fail = {}     # key -> deepest failed rem_depth
    memo_ok = {}       # key -> proof tree
    cands_cache = {}   # key -> (cands, abs_info, goal_has_rad)
    bind_cache = {}    # (key, tid) -> list of valid (rad_cnt, ops, B)
    visiting = set()

    def _get_bindings(key, ct, L, op, R, abs_info, goal_has_rad):
        bk = (key, ct.id)
        if bk in bind_cache:
            return bind_cache[bk]
        out = []
        for B in instantiate(ct, L, op, R, given_rels, abs_info=abs_info):
            if not _check_domain_assumptions(ct, B, given_rels):
                continue
            rad_cnt = sum(1 for v in B.values() if any(p_.is_Pow and not p_.exp.is_Integer for p_ in sp.preorder_traversal(v)))
            if rad_cnt > 0 and not goal_has_rad and ct.raw["kind"] == "identity":
                continue
            if not _screen_binding(ct, B, syms, given_rels, n_pts=20):
                continue
            out.append((rad_cnt, sum(sp.count_ops(v) for v in B.values()), B))
        out.sort(key=lambda x: (x[0], x[1]))
        bind_cache[bk] = out
        return out

    def search(L, op, R, rem_depth, raw_pair=None):
        if time.perf_counter() > t_end or guard.expired():
            return None
        key = (op, sp.srepr(L), sp.srepr(R))
        if key in memo_ok:
            return memo_ok[key]
        if memo_fail.get(key, -1) >= rem_depth:
            return None
        if key in visiting or rem_depth < 0:
            return None
        visiting.add(key)
        try:
            ci_entry = cands_cache.get(key)
            if ci_entry is None:
                cands, abs_info = retrieve_candidates(L, op, R, raw_pair=raw_pair)
                goal_has_rad = any(p_.is_Pow and not p_.exp.is_Integer for p_ in sp.preorder_traversal(L - R))
                ci_entry = (cands, abs_info, goal_has_rad)
                cands_cache[key] = ci_entry
            cands, abs_info, goal_has_rad = ci_entry
            # Try radical-free bindings lazily in candidate order first; only try radical-introducing bindings in pass 2
            for allow_rad in (False, True):
                for ct in cands:
                    if skip_ineq_lib and ct.raw.get("in_ineq_lib"):
                        continue
                    if time.perf_counter() > t_end or guard.expired():
                        break
                    for rad_cnt, _, B in _get_bindings(key, ct, L, op, R, abs_info, goal_has_rad):
                        if (rad_cnt > 0) != allow_rad:
                            continue
                        if time.perf_counter() > t_end or guard.expired():
                            break
                        # Instantiate hypotheses and sort cheapest first
                        inst_hyps = []
                        for _, hL, hop, hR in ct.hyps:
                            iL, iR = hL.xreplace(B), hR.xreplace(B)
                            cost = (0 if hop in (">", ">=", "<", "<=", "!=") else 1, sp.count_ops(iL) + sp.count_ops(iR))
                            inst_hyps.append((cost, iL, hop, iR))
                        inst_hyps.sort(key=lambda x: x[0])
                        subgoals = []
                        all_ok = True
                        for _, iL, hop, iR in inst_hyps:
                            sg_str = "%s %s %s" % (sp.sstr(iL), "=" if hop == "==" else hop, sp.sstr(iR))
                            ok, by = _direct_prove_subgoal(iL, hop, iR, given_rels, geo_checker=geo_checker)
                            if ok:
                                subgoals.append({"goal": sg_str, "status": "proven", "by": by})
                                continue
                            if solver_checker is not None and time.perf_counter() < t_end - 0.15:
                                try:
                                    if solver_checker(iL, hop, iR, syms, given_rels, min(0.5, t_end - time.perf_counter())):
                                        subgoals.append({"goal": sg_str, "status": "proven", "by": "solver"})
                                        continue
                                except Exception:
                                    pass
                            if rem_depth > 0:
                                sub_tree = search(iL, hop, iR, rem_depth - 1)
                                if sub_tree is not None:
                                    subgoals.append({"goal": sg_str, "status": "proven", "by": "theorem", "proof": sub_tree})
                                    continue
                            all_ok = False
                            break
                        if all_ok:
                            tree = {
                                "status": "proven",
                                "theorem_id": ct.id,
                                "theorem_name": ct.names["en"],
                                "theorem_name_vi": ct.names["vi"],
                                "binding": {nm: sp.sstr(B[sym]) for nm, _, sym in ct.vars_info if sym in B},
                                "statement": ct.raw["statement"],
                                "uses": list(ct.raw.get("uses") or []),
                                "subgoals": subgoals,
                            }
                            tree["evidence"] = _format_evidence(tree)
                            tree["theorems_used"] = _collect_used(tree)
                            memo_ok[key] = tree
                            return tree
            if time.perf_counter() <= t_end and not guard.expired():
                memo_fail[key] = max(memo_fail.get(key, -1), rem_depth)
            return None
        finally:
            visiting.discard(key)

    # Iterative deepening (depth 0, 1, ..., max_depth): shortest proofs always found first in milliseconds.
    # If depth 0 finds zero valid candidate bindings for the top goal, deeper searches cannot succeed either.
    top_key = (gop, sp.srepr(gL), sp.srepr(gR))
    for lim in range(0, max_depth + 1):
        if time.perf_counter() > t_end or guard.expired():
            break
        res = search(gL, gop, gR, lim, raw_pair=(rawL, rawR))
        if res is not None:
            return res
        if lim == 0 and not any(bind_cache.get((top_key, ct.id)) for ct in (cands_cache.get(top_key) or ([],))[0]):
            break
    return None


def prove_task(task, deadline=None, seconds=2.0, max_depth=3, solver_checker=None, geo_checker=None,
               skip_ineq_lib=False):
    """Adapter for solver.py tasks ({goal, vars, domain, given})."""
    goal = task.get("goal")
    if not goal:
        return None
    dom = (task.get("domain") or "").strip().lower()
    raw_vars = list(task.get("vars") or [])
    var_specs = []
    for v in raw_vars:
        s = str(v)
        if ":" not in s and dom:
            s = s + ":" + dom
        var_specs.append(s)
    return prove_goal(
        str(goal),
        var_specs=var_specs,
        givens=task.get("given") or [],
        max_depth=max_depth,
        deadline=deadline,
        seconds=seconds,
        solver_checker=solver_checker,
        geo_checker=geo_checker,
        skip_ineq_lib=skip_ineq_lib,
    )
