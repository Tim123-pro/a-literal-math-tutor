"""Write the extra versions ("x") of the questions in src/data/placement-bank.json (used by the mistake loop, T3).

    python3 dev-tests/placement/make_versions.py && python3 dev-tests/placement/verify_bank.py

Each rule gives the numbers of a question AND its answer by a closed formula. verify_bank.py then works the same
questions out again in its own way (engine, brute force, coordinates), so the two must agree. The conditions in the
rules keep every question well posed (real roots, a real triangle, one answer only). The placement test itself uses
only "v": "x" never changes it.
"""
import json, os, random, re
from fractions import Fraction as F
from math import comb, gcd, isqrt
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PATH = os.path.join(ROOT, "src/data/placement-bank.json")
N = 5
r = lambda a, b, s=1: range(a, b + 1, s)
def rad(n, den=1):
    """sqrt(n)/den, simplified"""
    k = next(k for k in range(isqrt(n), 0, -1) if n % (k * k) == 0); m = n // (k * k)
    c = F(k, den)
    if m == 1: return str(c)
    return ("" if c.numerator == 1 else str(c.numerator)) + "√%d" % m + ("" if c.denominator == 1 else "/%d" % c.denominator)
sq = lambda n: n >= 0 and isqrt(n) ** 2 == n
fr = lambda a, b=1: str(F(a, b))
def small(x, d=12): return abs(F(x).denominator) <= d
two = lambda *a: "; ".join(str(t) for t in a)
TRI3 = [(a * k, b * k, c * k) for a, b, c in [(3, 4, 5), (5, 12, 13), (8, 15, 17), (7, 24, 25), (20, 21, 29)] for k in r(1, 6) if c * k <= 40]
TRIP = TRI3 + [(b, a, c) for a, b, c in TRI3]
tri = lambda a, b, c: a + b > c and b + c > a and c + a > b
H16 = lambda a, b, c: (a + b + c) * (a + b - c) * (b + c - a) * (c + a - b)          # 16 S^2
DIV = lambda n: sum(1 for k in range(1, n + 1) if n % k == 0)
PR = [n for n in range(2, 200) if all(n % k for k in range(2, n))]

def zeros(n):
    t = 0
    while n: n //= 5; t += n
    return t
def one_sym1(x, y):
    s, p = x + y, x * y; a = s + p; s2 = -2 - s
    return s2 * s2 - 4 * (a - s2) < 0

GEN = {
 "t_order_ops": lambda: ((a, b, c, d, a + b*(c-d)**2) for a in r(2, 9) for b in r(2, 6) for c in r(5, 12) for d in r(2, 7) if 2 <= c-d <= 5),
 "t_div_rules": lambda: ((a, b, -(a+b) % 9) for a in r(1, 9) for b in r(0, 9) if (a+b) % 9),
 "t_primes": lambda: ((a, b, sum(a < p < b for p in PR)) for a in r(10, 80, 10) for b in r(a+20, a+40, 10)),
 "t_gcd_lcm": lambda: ((a, b, a*b//gcd(a, b)) for a in r(8, 36) for b in r(a+1, 40) if gcd(a, b) > 2 and b % a and a*b//gcd(a, b) <= 180),
 "t_gcd_lcm.2": lambda: ((a, b, gcd(a, b)) for a in r(24, 90) for b in r(a+1, 96) if 6 <= gcd(a, b) <= 24 and b % a),
 "t_int_mul": lambda: ((a, b, c, d, -a*b - c*d) for a in r(2, 9) for b in r(2, 9) for c in r(2, 9) for d in r(2, 9)),
 "t_frac_add": lambda: ((a, b, c, d, fr(a*d - c*b, b*d)) for b in r(3, 9) for d in r(3, 9) for a in r(1, b-1) for c in r(1, d-1) if b != d and gcd(a, b) == gcd(c, d) == 1 and gcd(b, d) > 1 and a*d != c*b),
 "t_frac_mul": lambda: ((a, b, c, d, fr(a*d, b*c)) for a in r(2, 12) for b in r(3, 15) for c in r(2, 9) for d in r(3, 9) if a < b and c < d and gcd(a, b) == gcd(c, d) == 1 and gcd(a, c) > 1 and gcd(b, d) > 1 and 1 < F(a*d, b*c).denominator <= 9),
 "t_ratio_percent": lambda: ((n, g, g*100//n) for n in (25, 30, 32, 35, 36, 40, 45, 50) for g in r(8, 30) if g < n and g*100 % n == 0),
 "t_div_remainder": lambda: ((n, a, k, k*a % n) for n in r(5, 13) for a in r(2, n-1) for k in r(2, 6) if k*a > n),
 "t_perimeter_area": lambda: ((2*(2*w+d), d, w*(w+d)) for w in r(3, 12) for d in r(2, 8)),
 "t_power_rat": lambda: ((a, b, fr(-a, b)) for a in r(2, 9) for b in r(2, 9) if gcd(a, b) == 1),
 "t_sqrt_arith": lambda: ((a*a, b*b, k, k*a - b) for a in r(3, 12) for b in r(3, 12) for k in r(2, 5) if a != b),
 "t_real": lambda: ((a, b, c, b-a-c) for a in r(2, 9) for b in r(a+2, 15) for c in r(2, 9)),
 "t_proportion": lambda: ((a, b, (a+b)*k, two(a*k, b*k)) for a in r(2, 9) for b in r(2, 9) for k in r(2, 6) if gcd(a, b) == 1),
 "t_direct_inverse": lambda: ((a, b, c, a*b//c) for a in r(4, 15) for b in r(6, 20) for c in r(5, 20) if a*b % c == 0 and c not in (a, b) and a*b//c > 2),
 "t_alg_expr": lambda: ((a, b, 4*a + 6*b + 3) for a in r(2, 7) for b in r(2, 7)),
 "t_poly_mul": lambda: ((a, b, c, c-a) for a in r(2, 9) for b in r(2, 9) for c in r(2, 9) if a != c),
 "t_poly_div": lambda: ((a, b, c, 2*c*c + a*c + b) for a in r(2, 9) for b in r(1, 9) for c in r(2, 4)),
 "t_poly_root": lambda: ((c, b, b//c - c) for c in r(2, 6) for b in r(2, 40) if b % c == 0 and b != c*c),
 "t_parallel": lambda: ((a, b, a*180//(a+b)) for a in r(1, 9) for b in r(a+1, 14) if 180 % (a+b) == 0 and gcd(a, b) == 1),
 "t_tri_angle_sum": lambda: ((A, k, (180-A)//(k+1)) for A in r(30, 120, 5) for k in r(2, 5) if (180-A) % (k+1) == 0),
 "t_congruent": lambda: ((a, b, a+b+c, c) for a in r(4, 12) for b in r(4, 12) for c in r(4, 14) if tri(a, b, c) and a != b),
 "t_isosceles": lambda: ((A, A + (180-A)//4) for A in r(20, 140, 4)),
 "t_medians": lambda: ((m, 2*m//3) for m in r(6, 45, 3)),
 "t_tri_ineq": lambda: ((a, b, 2*a-1) for a in r(2, 9) for b in r(a+1, 15)),
 "t_bisectors": lambda: ((A, 90 + A//2) for A in r(30, 130, 2)),
 "t_box_prism": lambda: ((a, b, h, a*b*h//2) for a in r(3, 9) for b in r(a+1, 12) for h in r(5, 15) if a*b % 2 == 0),
 "t_id_square": lambda: ((k*k, 2*k) for k in r(2, 15)),
 "t_id_diff_sq": lambda: ((s, s*d, d) for s in r(3, 15) for d in r(2, 9)),
 "t_id_cube": lambda: ((a, b, -3*a*a*b) for a in r(2, 5) for b in r(1, 5) if gcd(a, b) == 1),
 "t_id_sum_cubes": lambda: ((s, p, s**3 - 3*s*p) for s in r(3, 9) for p in r(1, 20) if s*s > 4*p),
 "t_identities": lambda: ((s, q, s**3 - 3*s*(s*s-q)//2) for s in r(2, 8) for q in r(3, 60) if (s*s-q) % 2 == 0 and 2*q > s*s and s*s != q),
 "t_factor": lambda: ((a+b, a*b, two(a, b)) for a in r(2, 9) for b in r(a+1, 12)),
 "t_alg_frac": lambda: ((a, b, two(0, b)) for a in r(1, 9) for b in r(2, 12)),
 "t_alg_frac_ops": lambda: ((a+b, 2*a-b, two(a, b)) for a in r(1, 7) for b in r(-3, 7) if b and a+b >= 2 and 2*a-b >= 1),
 "t_linear_eq": lambda: ((p, q, t, s, (q+s)//(p-t)) for p in r(4, 9) for t in r(2, p-2) for q in r(1, 15) for s in r(1, 15) if (q+s) % (p-t) == 0),
 "t_word_eq": lambda: ((a, b, t, t*a*b//(a+b)) for a in r(20, 60, 5) for b in r(a+5, 70, 5) for t in r(3, 9) if t*a*b % (a+b) == 0 and t*a*b//(a+b) <= 250),
 "t_linear_fn": lambda: ((b, b+2*a, two(a, b)) for a in r(-5, 7) for b in r(1, 9) if a),
 "t_slope": lambda: ((a, b, a+b) for a in r(1, 9) for b in r(2, 9)),
 "t_pythagoras": lambda: ((a, c, b) for a, b, c in TRIP),
 "t_pythagoras.2": lambda: ((2*a, 2*b, c) for a, b, c in TRIP if c <= 26),
 "t_quad_angles": lambda: ((a, b, c, d, d*360//(a+b+c+d)) for a in r(1, 5) for b in r(a+1, 7) for c in r(b+1, 9) for d in r(c+1, 11) if 360 % (a+b+c+d) == 0 and 2*d < a+b+c+d),
 "t_parallelogram": lambda: ((d, 90 + d//2) for d in r(10, 120, 2)),
 "t_rectangle": lambda: ((a, b, c//2) for a, b, c in TRIP if c % 2 == 0),
 "t_thales": lambda: ((a, b, c, b*c//a) for a in r(2, 9) for b in r(2, 9) for c in r(3, 15) if a != b and b*c % a == 0),
 "t_midline": lambda: ((a, b, c, (a+b+c)//2) for a in r(5, 14) for b in r(5, 14) for c in r(5, 14) if tri(a, b, c) and (a+b+c) % 2 == 0 and len({a, b, c}) == 3),
 "t_bisector_thm": lambda: ((c, b, a, a*c//(b+c)) for c in r(4, 15) for b in r(4, 15) for a in r(5, 20) if b != c and tri(a, b, c) and a*c % (b+c) == 0),
 "t_similar": lambda: ((a, b, a*a*k, b*b*k) for a in r(2, 5) for b in r(2, 7) for k in r(1, 6) if gcd(a, b) == 1),
 "t_similar_right": lambda: ((a, b, fr(a*b, c)) for a, b, c in TRIP if c <= 30),
 "t_right_alt": lambda: ((m, n, isqrt(m*n)) for m in r(1, 20) for n in r(2, 32) if m != n and sq(m*n)),
 "t_pyramid": lambda: ((a, h, a*a*h//3) for a in r(4, 15) for h in r(4, 20) if a*a*h % 3 == 0),
 "t_prob8": lambda: ((a, b, c, fr(b+c, a+b+c)) for a in r(2, 9) for b in r(2, 9) for c in r(2, 9) if small(F(a, a+b+c), 10)),
 "t_eq_product": lambda: ((a, b, b*k, two(a, -k)) for a in r(1, 9) for b in r(2, 6) for k in r(1, 6)),
 "t_eq_rational": lambda: ((c+d, c*d, c, d) for c in r(1, 8) for d in r(1, 9) if c != d),
 "t_eq_rational.2": lambda: ((a, b, c, d, (a*d+c*b)//(c-a)) for a in r(2, 7) for c in r(2, 9) for b in r(1, 6) for d in r(1, 6) if a != c and (a*d+c*b) % (c-a) == 0 and (a*d+c*b)//(c-a) not in (b, -d)),
 "t_lin_system": lambda: ((a, a*x+y, c, x-c*y, two(x, y)) for a in r(2, 5) for c in r(2, 5) for x in r(-3, 6) for y in r(-4, 5) if x and y and x-c*y and a*x+y),
 "t_word_system": lambda: ((a, b, a*x+b*y, c, d, c*x+d*y, x) for a in r(2, 5) for b in r(2, 5) for c in r(2, 6) for d in r(2, 6) for x in r(8, 15) for y in r(4, 7) if a*d != b*c and a != c and b != d),
 "t_ineq_props": lambda: ((a, b, c, d, b-c) for a in r(1, 6) for b in r(a+2, 12) for c in r(1, 6) for d in r(c+1, 9) if b-c > 0),
 "t_lin_ineq": lambda: ((a, b, c, (a-c)//b + 1) for a in r(1, 9) for b in r(2, 5) for c in r(-15, 5) if c),
 "t_word_ineq": lambda: ((A, p, q, (A-p)//q) for A in r(80, 200, 10) for p in r(12, 30) for q in r(8, 15) if (A-p) % q),
 "t_sqrt": lambda: ((a, a*k, k) for a in r(2, 7) for k in r(1, 9)),
 "t_cbrt": lambda: ((a**3, b**3, a+b) for a in r(2, 6) for b in r(1, 6) if a != b),
 "t_sqrt_transform": lambda: ((b*b-c, b, c, b) for b in r(2, 7) for c in r(2, 40) if c < b*b and not sq(c)),
 "t_sqrt_simplify": lambda: ((a, a*a, k, k*a*a//(k-1)) for a in r(2, 9) for k in r(2, 9) if a*a*k % (k-1) == 0),
 "t_quad_fn": lambda: ((x, a*x*x, a) for x in r(-5, 5) for a in r(-5, 5) if a and abs(x) > 1),
 "t_quad_eq": lambda: ((p, p*t+q_, q_*t, two(t, fr(q_, p))) for p in r(2, 5) for q_ in r(1, 7) for t in r(1, 7) if gcd(p, q_) == 1),
 "t_vieta": lambda: ((s, p, s*s-2*p) for s in r(4, 12) for p in r(1, 15) if s*s > 4*p and not sq(s*s-4*p)),
 "t_vieta.2": lambda: ((s, p, fr(s, p)) for s in r(4, 12) for p in r(2, 15) if s*s > 4*p and not sq(s*s-4*p) and s % p),
 "t_word_quad": lambda: ((d, n*(n-d), n) for n in r(6, 25) for d in r(2, 10) if n-d > 2),
 "t_parabola_line": lambda: ((a+b, -a*b, two(a, b)) for a in r(3, 9) for b in r(-6, -1) if a+b >= 2),
 "t_trig_ratio": lambda: ((a, b, fr(b, c)) for a, b, c in TRIP),
 "t_right_trig": lambda: [(30, c, c//2) for c in r(8, 30, 2)] + [(60, c, rad(3*c*c, 2)) for c in r(6, 30, 2)] + [(45, c, rad(2*c*c, 2)) for c in r(6, 30, 2)],
 "t_chord_dist": lambda: ((c, 2*a, b) for a, b, c in TRIP),
 "t_tangent": lambda: ((a, c, b) for a, b, c in TRIP),
 "t_two_tangents": lambda: ((M, M//2) for M in r(30, 130, 2)),
 "t_arc_length": lambda: ((n, R, n*R//180) for n in (20, 30, 36, 40, 45, 72, 80, 90, 100, 120, 135, 150) for R in r(4, 20) if n*R % 180 == 0),
 "t_inscribed": lambda: ((A, A//2) for A in r(40, 170, 2)),
 "t_tangent_chord": lambda: ((s, (180-s)//2) for s in r(30, 84, 2)),
 "t_circumcircle": lambda: ((3*k, rad(3*k*k)) for k in r(2, 12)),
 "t_incircle": lambda: ((a, b, (a+b-c)//2) for a, b, c in TRIP),
 "t_cyclic": lambda: ((a, b, c, 180 - b*180//(a+c)) for a in r(1, 7) for b in r(1, 8) for c in r(1, 8) if 180 % (a+c) == 0 and b < a+c and len({a, b, c}) == 3),
 "t_cylinder": lambda: ((R, h, R*R*h) for R in r(2, 9) for h in r(4, 15)),
 "t_cone": lambda: ((a, c, a*a*b//3) for a, b, c in TRIP if a*a*b % 3 == 0 and c <= 26),
 "t_sphere": lambda: ((4*R*R, fr(4*R**3, 3)) for R in r(1, 12)),
 "t_frequency": lambda: ((a, n, a*100//n) for n in (20, 25, 30, 40, 50, 60, 80) for a in r(3, 30) if a < n and a*100 % n == 0),
 "t_mean": lambda: ((a, b, c, "%g" % float(F(6*a+7*b+9*c, a+b+c))) for a in r(1, 9) for b in r(1, 9) for c in r(1, 9) if a+b+c in (10, 20)),
 "t_sample_space": lambda: ((s, fr(6-abs(s-7), 36)) for s in r(2, 12)),
 "t_mixed_percent": lambda: ((P, a, b, P*(100-a)*(100-b)//10000) for P in r(200, 900, 100) for a in (10, 20, 30, 40, 50) for b in (5, 10, 15, 20) if P*(100-a)*(100-b) % 10000 == 0),
 "t_eq_abs": lambda: ((a, b, c, two((b+c)//(a-1), (b-c)//(a+1))) for a in r(2, 5) for b in r(1, 12) for c in r(1, 12) if (b+c) % (a-1) == 0 and (b-c) % (a+1) == 0 and (b-c)//(a+1) + c > 0),
 "t_eq_biquad": lambda: ((s*s-k, s*s*k, two(s, -s)) for s in r(2, 6) for k in r(1, 12) if s*s-k >= 2),
 "t_eq_higher": lambda: ((a+b+c, a*b+b*c+c*a, a*b*c, two(a, b, c)) for a in r(1, 3) for b in r(a+1, 5) for c in r(b+1, 7)),
 "t_quad_param": lambda: ((k*(k-1), two(k, 1-k)) for k in r(2, 11)),
 "t_quad_sign_roots": lambda: ((a, b, (a*a+3)//4 - 1) for a in r(3, 9) for b in r(1, 9)),
 "t_quad_root_expr": lambda: ((s, p, s**3-3*s*p) for s in r(3, 8) for p in r(1, 12) if s*s > 4*p and not sq(s*s-4*p)),
 "t_nested_radical": lambda: ((p+q_, p*q_, rad(4*p)) for p in r(2, 12) for q_ in r(1, 11) if q_ < p and not sq(p*q_)),
 "t_eq_radical": lambda: ((k*k-b-k, b, b+k) for b in r(1, 7) for k in r(2, 5) if k*k-b-k >= 1),
 "t_eq_radical_sub": lambda: ((x+y, T*T+x*y-T*u, T-u, T*T+x*y, two(x, y)) for x in r(2, 8) for y in r(-5, -1) for T in r(3, 7) for u in r(1, 4) if x+y >= 2 and T-u >= 2 and T*T+x*y-T*u >= 1),
 "t_ineq_quad": lambda: ((a+b, a*b, b-a+1) for a in r(1, 7) for b in r(a+1, 11)),
 "t_sys_subst": lambda: ((d, y*y+(y+d)**2, two(y+d, y)) for d in r(1, 6) for y in r(1, 7)),
 "t_sys_sym1": lambda: ((x+y+x*y, x*x+y*y, two(x, y)) for x in r(0, 5) for y in r(x+1, 7) if one_sym1(x, y)),
 "t_id_three": lambda: ((s, q, s*s-2*q) for s in r(4, 12) for q in r(2, 30) if s*s > 3*q),
 "t_id_condition": lambda: ((k, 3*k) for k in r(-12, 15) if abs(k) > 1),
 "t_poly_bezout": lambda: ((n, a, b, (-1)**n - a + b) for n in r(2020, 2035) for a in r(2, 9) for b in r(1, 9)),
 "t_sum_telescope": lambda: ((n, n+1, fr(n, n+1)) for n in r(9, 120)),
 "t_parabola_param": lambda: ((a, -a*a//4) for a in r(2, 16, 2)),
 "t_amgm2": lambda: [(k*k, 2*k) for k in r(2, 12)],
 "t_amgm3": lambda: ((k**3, 3*k) for k in r(1, 7)),
 "t_amgm_point": lambda: ((a, b, fr(a*a+b, a)) for a in r(2, 7) for b in r(1, 9) if b < a*a),
 "t_cs": lambda: ((k*k, a, b, k*c) for k in r(1, 5) for a, b, c in TRIP if c <= 17),
 "t_engel": lambda: ((a*a, b*b, c, fr((a+b)**2, c)) for a in r(1, 4) for b in r(1, 5) for c in r(2, 10) if a != b and (a+b)**2 % c == 0),
 "t_extremum_quad": lambda: ((a, b, b-a*a//4) for a in r(2, 12, 2) for b in r(3, 40)),
 "t_extremum_cond": lambda: ((s, k, k*s*s//(k+1)) for s in r(3, 12) for k in r(2, 5) if s % (k+1) == 0),
 "t_congruence": lambda: ((a, n, m, pow(a, n, m)) for a in r(2, 6) for n in r(40, 200, 10) for m in (5, 7, 9, 11, 13) if gcd(a, m) == 1 and pow(a, n, m) > 1),
 "t_last_digits": lambda: ((a, n, pow(a, n, 10)) for a in (2, 3, 7, 8, 12, 13, 17, 18) for n in r(2021, 2035)),
 "t_squares": lambda: ((p, (p-1)//2) for p in PR if 5 <= p <= 43),
 "t_divisor_count": lambda: ((n, DIV(n)) for n in r(36, 200) if DIV(n) >= 8),
 "t_dioph_factor": lambda: ((a, b, M-a*b, 2*DIV(M)) for a in r(2, 5) for b in r(2, 5) for M in r(2, 12) if M != a*b),
 "t_dioph_linear": lambda: ((a, b, c, sum((c-a*x) > 0 and (c-a*x) % b == 0 for x in range(1, c))) for a in r(2, 5) for b in r(3, 7) for c in r(30, 70) if a < b and gcd(a, b) == 1),
 "t_dioph_divide": lambda: ((a, b, c, 2*DIV(a*c+b)) for a in r(2, 5) for b in r(1, 9) for c in r(1, 5)),
 "t_digits": lambda: ((x+y, 9*(y-x), 10*x+y) for x in r(1, 8) for y in r(x+1, 9)),
 "t_count_rules": lambda: ((n, (n//2)*(n-1)*(n-2)) for n in r(4, 9)),
 "t_perm_comb": lambda: ((k, n, comb(n, k)) for n in r(6, 12) for k in r(2, 4)),
 "t_count_complement": lambda: ((n, p, n - n//2 - n//p + n//(2*p)) for n in r(50, 200, 10) for p in (3, 5, 7)),
 "t_pigeonhole": lambda: ((n, n+1) for n in r(5, 30)),
 "t_power_point": lambda: ((a, b, isqrt(a*(a+b))) for a in r(2, 18) for b in r(2, 32) if sq(a*(a+b))),
 "t_area_method": lambda: ((a, b, (a+b)*k, a*k) for a in r(1, 6) for b in r(1, 7) for k in r(3, 12) if a != b and gcd(a, b) == 1),
 "t_heron": lambda: ((a, b, c, rad(H16(a, b, c), 4)) for a in r(4, 17) for b in r(a, 21) for c in r(b, 28) if tri(a, b, c) and a < c and (sq(H16(a, b, c)) or max(a, b, c) <= 9)),
 "t_medians_len": lambda: ((c, b, a, isqrt((2*b*b+2*c*c-a*a)//4)) for c in r(5, 14) for b in r(c+1, 16) for a in r(5, 20) if tri(a, b, c) and (2*b*b+2*c*c-a*a) % 4 == 0 and sq((2*b*b+2*c*c-a*a)//4)),
 "t_area_radii": lambda: ((a, b, c, fr(a*b*c, isqrt(H16(a, b, c)))) for a in r(5, 17) for b in r(a, 21) for c in r(b, 28) if tri(a, b, c) and a < c and sq(H16(a, b, c))),
 "t_two_circles": lambda: ((a, b, d, fr(isqrt(H16(a, b, d)), d)) for a in r(3, 17) for b in r(a+1, 20) for d in r(4, 25) if tri(a, b, d) and sq(H16(a, b, d))),
 "t_trig_law_cos": lambda: ((a, b, isqrt(a*a+b*b-a*b)) for a in r(3, 24) for b in r(3, 24) if a != b and sq(a*a+b*b-a*b)),
 "t_geo_series": lambda: ((a, q_, n, a*(q_**n-1)//(q_-1)) for a in r(2, 7) for q_ in r(2, 3) for n in r(4, 8) if a*q_**n < 2000),
 "t_crt": lambda: ((m, a, n, b, next(t for t in range(m*n) if t % m == a and t % n == b)) for m in r(3, 9) for n in r(m+1, 11) for a in r(1, m-1) for b in r(1, n-1) if gcd(m, n) == 1 and a != b and next(t for t in range(m*n) if t % m == a and t % n == b) > n),
 "t_euler_totient": lambda: ((n, sum(gcd(k, n) == 1 for k in range(1, n))) for n in r(24, 150) if n not in PR),
 "t_lte": lambda: ((n, zeros(n)) for n in r(30, 300, 10)),
 "t_newton_sums": lambda: ((s, q, p, s**3-3*s*q+3*p) for s in r(2, 6) for q in r(-5, 8) for p in r(-4, 6) if q and p and abs(q) > 1 and s*s*q*q - 4*q**3 - 4*s**3*p + 18*s*q*p - 27*p*p >= 0),
 "t_ptolemy": lambda: ((a, b, a+b) for a in r(2, 9) for b in r(2, 12) if a != b),
 "t_ceva_menelaus": lambda: ((a, b, c, d, fr(b*d, a*c)) for a in r(1, 5) for b in r(1, 5) for c in r(1, 5) for d in r(1, 5) if gcd(a, b) == gcd(c, d) == 1 and len({a, b, c, d}) >= 3),
 "t_binomial": lambda: ((n, k, comb(n, k)*2**k) for n in r(4, 8) for k in r(2, 4) if k < n),
 "t_func_eq": lambda: ((a, b, c, (a*(b-c)-c)//(a*a-1)) for a in r(2, 4) for b in r(1, 12) for c in r(1, 9) if (a*(b-c)-c) % (a*a-1) == 0),
}


def main():
    text = open(PATH, encoding="utf-8").read()
    bank = json.loads(text)
    assert [b["id"] for b in bank if b["id"] not in GEN] == [] and len(GEN) == len(bank)
    few = {}
    for b in bank:
        rnd = random.Random(b["id"])
        have, answers, x = {tuple(v[:-1]) for v in b["v"]}, {v[-1] for v in b["v"]}, []
        pool = sorted({tuple(str(t) for t in row) for row in GEN[b["id"]]()})
        assert pool and all(len(p) == len(b["v"][0]) for p in pool), b["id"]
        # the rule must also give the answers already in the bank, wherever it covers them
        known = {p[:-1]: p[-1] for p in pool}
        for v in b["v"]:
            if tuple(v[:-1]) in known: assert sorted(known[tuple(v[:-1])].split("; ")) == sorted(v[-1].split("; ")), (b["id"], v, known[tuple(v[:-1])])
        rnd.shuffle(pool)
        for fresh in (True, False):              # different answers first
            for p in pool:
                if len(x) < N and p[:-1] not in have and not (fresh and p[-1] in answers):
                    have.add(p[:-1]); answers.add(p[-1]); x.append(list(p))
        b["x"] = x
        if len(x) < N: few[b["id"]] = len(x)
    out = "[\n" + ",\n".join(json.dumps(b, ensure_ascii=False, separators=(",", ":")) for b in bank) + "\n]\n"
    open(PATH, "w", encoding="utf-8").write(out)
    print("%d extra versions for %d questions; fewer than %d: %s" % (sum(len(b["x"]) for b in bank), len(bank), N, few))


if __name__ == "__main__":
    main()
