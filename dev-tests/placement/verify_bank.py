"""Check every answer of the placement-test bank (src/data/placement-bank.json) with the app's algebra engine.

    python3 dev-tests/placement/verify_bank.py            (repository root; needs sympy, under a minute)

For each question a task is written here from the question text, NOT from the stored answer: a native engine task
(equation, system, integer, evaluate, extremum) or a small program that the engine runs (kind "code": brute force,
coordinates, direct counting). The engine's answer must equal the stored one exactly (SymPy). @0, @1 ... are the
numbers of each version of a question ("v": placement test; "x": more versions for the mistake loop, written by
make_versions.py with closed formulas). The last part puts wrong answers in on purpose: all must be caught.
"""
import json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "engine-src"))
import sympy as sp
import solver

EQ = lambda goal, **k: dict(kind="equation", vars=["x"], goal=goal, **k)
EV = lambda goal: dict(kind="evaluate", vars=[], goal=goal)
SY = lambda vs, *e: dict(kind="system", vars=vs, equations=list(e))
IN = lambda vs, goal: dict(kind="integer", vars=vs, goal=goal)
EX = lambda want, vs, goal, given: dict(kind="extremum", want=want, vars=vs, goal=goal, given=given)
PY = lambda code: dict(kind="code", code=code)
GEO = "x, y = symbols('x y', real=True)\nd = lambda P, Q: sqrt((P[0]-Q[0])**2 + (P[1]-Q[1])**2)\n"
# triangle with AB = c, AC = b, BC = a: B = (0,0), C = (a,0), A above
TRI = GEO + "def tri(c, b, a):\n    u = Rational(c**2 + a**2 - b**2, 2*a)\n    return Point(u, sqrt(c**2 - u**2)), Point(0, 0), Point(a, 0)\n"
# angle PQR in degrees, 60 digits, as an exact whole or half number of degrees
ANG = "from mpmath import mp, mpc, mpf, arg, expjpi\nmp.dps = 40\ndef ang(P, Q, R):\n    t = abs(arg((P-Q)/(R-Q)))*180/mp.pi\n    r = Rational(int(mp.nint(2*t)), 2)\n    assert abs(t - mpf(r.p)/r.q) < mpf(10)**-25\n    return r\n"

CHECK = {
 "t_order_ops": EV("@0 + @1*(@2 - @3)**2"),
 "t_div_rules": PY("r = [a for a in range(10) if int('@0%d@1' % a) % 9 == 0]\nassert len(r) == 1\nanswer = r[0]"),
 "t_primes": PY("answer = sum(1 for n in range(@0+1, @1) if n > 1 and all(n % k for k in range(2, n)))"),
 "t_gcd_lcm": PY("answer = next(n for n in range(1, 10**5) if n % @0 == 0 and n % @1 == 0)"),
 "t_gcd_lcm.2": PY("answer = max(n for n in range(1, 200) if @0 % n == 0 and @1 % n == 0)"),
 "t_int_mul": EV("(-@0)*@1 - (-@2)*(-@3)"),
 "t_frac_add": EV("Rational(@0,@1) - Rational(@2,@3)"),
 "t_frac_mul": EV("Rational(@0,@1) / Rational(@2,@3)"),
 "t_ratio_percent": EV("Rational(@1*100, @0)"),
 "t_div_remainder": PY("r = {(@2*a) % @0 for a in range(1000) if a % @0 == @1}\nassert len(r) == 1\nanswer = r.pop()"),
 "t_perimeter_area": PY("answer = next(w*(w+@1) for w in range(1, 100) if 2*(w + w + @1) == @0)"),
 "t_power_rat": EV("(-Rational(@0,@1))**3 * Rational(@1,@0)**2"),
 "t_sqrt_arith": EV("@2*sqrt(@0) - sqrt(@1)"),
 "t_real": EV("Abs(@0-@1) - Abs(-@2)"),
 "t_proportion": SY(["x", "y"], "x/@0 = y/@1", "x + y = @2"),
 "t_direct_inverse": EQ("@2*x = @0*@1"),
 "t_alg_expr": PY("x, y = -2, 3\nanswer = @0*x**2 - @1*x*y + y"),
 "t_poly_mul": PY("x = Symbol('x')\nanswer = Poly((x**2 - @0*x + @1)*(x + @2), x).coeff_monomial(x**2)"),
 "t_poly_div": PY("x = Symbol('x')\nanswer = rem(2*x**2 + @0*x + @1, x - @2, x)"),
 "t_poly_root": EQ("@0**2 + x*@0 - @1 = 0"),
 "t_parallel": PY("t = Symbol('t')\nu = solve(@0*t + @1*t - 180, t)[0]\nanswer = min(@0*u, @1*u)"),
 "t_tri_angle_sum": EQ("@0 + @1*x + x = 180"),
 "t_congruent": EQ("@0 + @1 + x = @2"),
 "t_isosceles": PY(ANG + "h = mp.cot(mp.pi*@0/360)\nA, B, C = mpc(0, h), mpc(-1, 0), mpc(1, 0)\nAB, BC = abs(A-B), mpf(2)\nD = A + (C-A)*AB/(AB+BC)\nanswer = ang(B, D, C)"),
 "t_medians": PY("A, B, C = Point(0, @0), Point(-3, 0), Point(3, 0)\nassert A.distance(B.midpoint(C)) == @0\nanswer = A.distance(Triangle(A, B, C).centroid)"),
 "t_tri_ineq": PY("answer = sum(1 for c in range(1, 100) if @0 + @1 > c and @0 + c > @1 and @1 + c > @0)"),
 "t_bisectors": PY(ANG + "B, C = mpc(0), mpc(1)\nb = mpf(180-@0)*mpf(2)/5\nc = 180 - @0 - b\nA = expjpi(b/180)*mp.sin(mp.pi*c/180)/mp.sin(mp.pi*@0/180)\nx, y, z = abs(B-C), abs(A-C), abs(A-B)\nanswer = ang(B, (x*A + y*B + z*C)/(x+y+z), C)"),
 "t_box_prism": PY("answer = Polygon((0,0), (@0,0), (0,@1)).area * @2"),
 "t_id_square": PY("m = Symbol('m', positive=True)\nx = Symbol('x')\nanswer = solve(discriminant(x**2 + m*x + @0, x), m)[0]"),
 "t_id_diff_sq": PY("x, y = symbols('x y')\ns = solve([x + y - @0, x**2 - y**2 - @1], [x, y], dict=True)\nassert len(s) == 1\nanswer = s[0][x] - s[0][y]"),
 "t_id_cube": PY("x = Symbol('x')\nanswer = Poly((@0*x - @1)**3, x).coeff_monomial(x**2)"),
 "t_id_sum_cubes": PY("t = Symbol('t')\nr = roots(t**2 - @0*t + @1, t, multiple=True)\nanswer = expand(r[0]**3 + r[1]**3)"),
 "t_identities": PY("x, y = symbols('x y')\ns = solve([x + y - @0, x**2 + y**2 - @1], [x, y], dict=True)\nv = {expand(t[x]**3 + t[y]**3) for t in s}\nassert len(v) == 1\nanswer = v.pop()"),
 "t_factor": PY("x = Symbol('x')\nanswer = sorted(solve(x**2 - @0*x + @1, x))"),
 "t_alg_frac": PY("x = Symbol('x', real=True)\nanswer = solve(x**2 - @1*x, x)"),
 "t_alg_frac_ops": PY("a, b, x = symbols('a b x')\ns = solve([(@0*v + @1) - a*(v+2) - b*(v-1) for v in (0, 3)], [a, b])\nassert simplify((@0*x + @1)/((x-1)*(x+2)) - s[a]/(x-1) - s[b]/(x+2)) == 0\nanswer = [s[a], s[b]]"),
 "t_linear_eq": EQ("@0*x - @1 = @2*x + @3"),
 "t_word_eq": EQ("x/@0 + x/@1 = @2"),
 "t_linear_fn": SY(["x", "y"], "y = @0", "2*x + y = @1"),
 "t_slope": EQ("x - @0 = @1"),
 "t_pythagoras": PY("answer = next(n for n in range(1, 100) if n**2 + @0**2 == @1**2)"),
 "t_pythagoras.2": PY("answer = Point(Rational(@0, 2), 0).distance(Point(0, Rational(@1, 2)))"),
 "t_quad_angles": PY("t = Symbol('t')\nu = solve((@0 + @1 + @2 + @3)*t - 360, t)[0]\nanswer = max(@0, @1, @2, @3)*u"),
 "t_parallelogram": SY(["x", "y"], "x + y = 180", "x - y = @0"),
 "t_rectangle": PY("answer = Point(0, 0).distance(Point(@0, 0).midpoint(Point(0, @1)))"),
 "t_thales": PY("A, B, C = Point(0, 0), Point(@0+@1, 0), Point(3, 7)\nD = Point(@0, 0)\nE = Line(A, C).intersection(Line(B, C).parallel_line(D))[0]\nanswer = simplify(@2*E.distance(C)/A.distance(E))"),
 "t_midline": PY(TRI + "A, B, C = tri(@0, @2, @1)\nM, N, P = A.midpoint(B), B.midpoint(C), C.midpoint(A)\nanswer = simplify(d(M,N) + d(N,P) + d(P,M))"),
 "t_bisector_thm": PY(TRI + "from mpmath import mp, mpf\nA, B, C = tri(@0, @1, @2)\nI = Triangle(A, B, C).incenter\nD = Line(A, I).intersection(Line(B, C))[0]\nanswer = nsimplify(N(d(B, D), 40), rational=True, tolerance=1e-30)"),
 "t_similar": PY("T = Triangle((0,0), (@0,0), (1,5))\nU = Triangle((0,0), (@1,0), (Rational(@1,@0), Rational(5*@1,@0)))\nassert T.is_similar(U)\nanswer = @2*abs(U.area)/abs(T.area)"),
 "t_similar_right": PY("answer = Line((@0,0), (0,@1)).distance(Point(0,0))"),
 "t_right_alt": PY("h = Symbol('h', positive=True)\nA, B, C = (0, h), (-@0, 0), (@1, 0)\nanswer = solve((B[0]-A[0])*(C[0]-A[0]) + (B[1]-A[1])*(C[1]-A[1]), h)[0]"),
 "t_pyramid": PY("z = Symbol('z')\nanswer = integrate((@0*(1 - z/@1))**2, (z, 0, @1))"),
 "t_prob8": PY("b = ['r']*@0 + ['b']*@1 + ['y']*@2\nanswer = Rational(sum(1 for c in b if c != 'r'), len(b))"),
 "t_eq_product": EQ("(x - @0)*(@1*x + @2) = 0"),
 "t_eq_rational": EQ("(x**2 - @0*x + @1)/(x - @2) = 0"),
 "t_eq_rational.2": EQ("@0/(x - @1) = @2/(x + @3)"),
 "t_lin_system": SY(["x", "y"], "@0*x + y = @1", "x - @2*y = @3"),
 "t_word_system": SY(["x", "y"], "@0*x + @1*y = @2", "@3*x + @4*y = @5"),
 "t_ineq_props": PY("answer = max(a - b for a in (@0, @1) for b in (@2, @3))"),
 "t_lin_ineq": PY("answer = min(n for n in range(-200, 200) if @0 - @1*n < @2)"),
 "t_word_ineq": PY("answer = max(n for n in range(100) if @1 + n*@2 <= @0)"),
 "t_sqrt": PY("x = Symbol('x', real=True)\nanswer = solveset(@0*x - @1 >= 0, x, S.Reals).inf"),
 "t_cbrt": PY("c = lambda v: next(n for n in range(-50, 50) if n**3 == v)\nanswer = c(@0) - c(-@1)"),
 "t_sqrt_transform": EV("@0/(@1 - sqrt(@2)) - sqrt(@2)"),
 "t_sqrt_simplify": EQ("sqrt(x)/(sqrt(x) - @0) - @0*sqrt(x)/(x - @1) = @2"),
 "t_quad_fn": EQ("x*(@0)**2 = @1"),
 "t_quad_eq": EQ("@0*x**2 - @1*x + @2 = 0"),
 "t_vieta": PY("t = Symbol('t')\nr = roots(t**2 - @0*t + @1, t, multiple=True)\nanswer = expand(r[0]**2 + r[1]**2)"),
 "t_vieta.2": PY("t = Symbol('t')\nr = roots(t**2 - @0*t + @1, t, multiple=True)\nanswer = radsimp(1/r[0] + 1/r[1])"),
 "t_word_quad": PY("answer = next(n for n in range(@0+1, 200) if n*(n - @0) == @1)"),
 "t_parabola_line": EQ("x**2 = @0*x + @1"),
 "t_trig_ratio": PY("answer = Point(0, @1).distance((0, 0))/Point(0, @1).distance((@0, 0))"),
 "t_right_trig": EV("@1*sin(pi*@0/180)"),
 "t_chord_dist": PY("c = Circle((0, 0), @0)\ny = Symbol('y', positive=True)\nanswer = solve((Rational(@1, 2))**2 + y**2 - @0**2, y)[0]"),
 "t_tangent": PY("T = Circle((0, 0), @0).tangent_lines(Point(@1, 0))[0]\nP = [p for p in Circle((0, 0), @0).intersection(T)][0]\nanswer = P.distance(Point(@1, 0))"),
 "t_two_tangents": PY(ANG + "a = mpf(90) - mpf(@0)/2\nA, B, O = expjpi(a/180), expjpi(-a/180), mpc(0)\nM = mpc(1/mp.cos(mp.pi*a/180), 0)\nassert ang(A, M, B) == @0 and abs(ang(O, A, M) - 90) == 0\nanswer = ang(O, A, B)"),
 "t_arc_length": PY("t = Symbol('t')\nanswer = integrate(@1, (t, 0, pi*@0/180))/pi"),
 "t_inscribed": PY(ANG + "A, B, C = mpc(1), expjpi(mpf(@0)/180), expjpi(mpf(@0+200)/180)\nanswer = ang(A, C, B)"),
 "t_tangent_chord": PY(ANG + "s = mpf(@0)\nA, B, C = expjpi(-s/180), expjpi(s/180), mpc(-1)\nT = A + A*mpc(0, 1)\nassert ang(T, A, B) == @0 and abs(abs(C-A) - abs(C-B)) < mpf(10)**-30\nanswer = ang(C, A, B)"),
 "t_circumcircle": PY("answer = Triangle((0, 0), (@0, 0), (Rational(@0, 2), @0*sqrt(3)/2)).circumradius"),
 "t_incircle": PY("answer = Triangle((0, 0), (@0, 0), (0, @1)).inradius"),
 "t_cyclic": PY("t, D = symbols('t D')\ns = solve([(@0 + @2)*t - 180, @1*t + D - 180], [t, D])\nassert (@0 + @1 + @2)*s[t] + s[D] == 360\nanswer = s[D]"),
 "t_cylinder": PY("z = Symbol('z')\nanswer = integrate(pi*@0**2, (z, 0, @1))/pi"),
 "t_cone": PY("z = Symbol('z')\nh = next(n for n in range(1, 100) if n**2 + @0**2 == @1**2)\nanswer = integrate(pi*(@0*z/h)**2, (z, 0, h))/pi"),
 "t_sphere": PY("z, r = Symbol('z'), Symbol('r', positive=True)\nR = solve(4*r**2 - @0, r)[0]\nanswer = integrate(R**2 - z**2, (z, -R, R))"),
 "t_frequency": EV("Rational(@0*100, @1)"),
 "t_mean": PY("L = [6]*@0 + [7]*@1 + [9]*@2\nanswer = Rational(sum(L), len(L))"),
 "t_sample_space": PY("answer = Rational(sum(1 for a in range(1, 7) for b in range(1, 7) if a + b == @0), 36)"),
 "t_mixed_percent": EV("@0*(1 - Rational(@1,100))*(1 - Rational(@2,100))"),
 "t_eq_abs": EQ("Abs(@0*x - @1) = x + @2"),
 "t_eq_biquad": EQ("x**4 - @0*x**2 - @1 = 0"),
 "t_eq_higher": EQ("x**3 - @0*x**2 + @1*x - @2 = 0"),
 "t_quad_param": PY("m, x = symbols('m x')\nanswer = solve(discriminant(x**2 - 2*m*x + m + @0, x), m)"),
 "t_quad_sign_roots": PY("x = Symbol('x')\nok = lambda m: (lambda r: len(set(r)) == 2 and all(v > 0 for v in r))(real_roots(Poly(x**2 - @0*x + m - @1, x)))\nanswer = sum(1 for m in range(-60, 61) if ok(m))"),
 "t_quad_root_expr": PY("t = Symbol('t')\nr = roots(t**2 - @0*t + @1, t, multiple=True)\nanswer = expand(r[0]**3 + r[1]**3)"),
 "t_nested_radical": EV("sqrt(@0 + 2*sqrt(@1)) + sqrt(@0 - 2*sqrt(@1))"),
 "t_eq_radical": EQ("sqrt(x + @0) = x - @1"),
 "t_eq_radical_sub": EQ("x**2 - @0*x + @1 = @2*sqrt(x**2 - @0*x + @3)"),
 "t_ineq_quad": PY("answer = sum(1 for n in range(-100, 101) if n*n - @0*n + @1 <= 0)"),
 "t_sys_subst": PY("x, y = symbols('x y', real=True)\nanswer = [[s[x], s[y]] for s in solve([x - y - @0, x**2 + y**2 - @1], [x, y], dict=True) if s[x] > 0]\nassert len(answer) == 1\nanswer = answer[0]"),
 "t_sys_sym1": PY("x, y = symbols('x y')\nr = [(s[x], s[y]) for s in solve([x + y + x*y - @0, x**2 + y**2 - @1], [x, y], dict=True)]\nr = [p for p in r if all(im(N(v)) == 0 or abs(im(N(v))) < 1e-9 for v in p) and re(N(p[0])) < re(N(p[1]))]\nassert len(r) == 1\nanswer = list(r[0])"),
 "t_id_three": PY("t = Symbol('t')\nc = Symbol('c')\nr = Poly(t**3 - @0*t**2 + @1*t - 1, t).nroots(n=40)\nanswer = nsimplify(re(sum(v**2 for v in r)), rational=True, tolerance=1e-25)"),
 "t_id_condition": PY("t = Symbol('t')\nr = Poly(t**3 - 5*t - (@0), t).nroots(n=40)\nanswer = nsimplify(re(sum(v**3 for v in r)), rational=True, tolerance=1e-25)"),
 "t_poly_bezout": PY("x = Symbol('x')\nanswer = rem(Poly(x**@0 + @1*x + @2, x), Poly(x + 1, x)).as_expr()"),
 "t_sum_telescope": PY("assert @1 == @0 + 1\nanswer = sum(Rational(1, k*(k+1)) for k in range(1, @0+1))"),
 "t_parabola_param": PY("m, x = symbols('m x')\nanswer = solve(discriminant(x**2 - @0*x - m, x), m)[0]"),
 "t_amgm2": EX("min", ["x"], "x + @0/x", ["x > 0"]),
 "t_amgm3": PY("# with z = @0/(x*y) the sum tends to infinity at every edge of the domain: the minimum is at a critical point\nx, y = symbols('x y', positive=True)\nf = x + y + @0/(x*y)\nr = solve([diff(f, x), diff(f, y)], [x, y], dict=True)\nassert len(r) == 1\nanswer = simplify(f.subs(r[0]))"),
 "t_amgm_point": EX("min", ["x"], "x + @1/x", ["x >= @0"]),
 "t_cs": PY("# a circle is closed and bounded: the maximum is at a Lagrange point\nx, y, k = symbols('x y k', real=True)\nr = solve([@1 - 2*k*x, @2 - 2*k*y, x**2 + y**2 - @0], [x, y, k], dict=True)\nassert len(r) == 2\nanswer = max(@1*s[x] + @2*s[y] for s in r)"),
 "t_engel": EX("min", ["x"], "@0/x + @1/(@2 - x)", ["x > 0", "x < @2"]),
 "t_extremum_quad": EX("min", ["x"], "x**2 - @0*x + @1", []),
 "t_extremum_cond": EX("min", ["x"], "x**2 + @1*(@0 - x)**2", []),
 "t_congruence": PY("answer = @0**@1 % @2"),
 "t_last_digits": PY("answer = int(str(@0**@1)[-1])"),
 "t_squares": IN(["x:natural", "y:natural"], "x**2 + @0 = y**2"),
 "t_divisor_count": PY("answer = sum(1 for k in range(1, @0+1) if @0 % k == 0)"),
 "t_dioph_factor": IN(["x", "y"], "x*y - @0*x - @1*y = @2"),
 "t_dioph_linear": PY("answer = sum(1 for a in range(1, 100) for b in range(1, 100) if @0*a + @1*b == @2)"),
 "t_dioph_divide": PY("answer = sum(1 for n in range(-1000, 1001) if n != @2 and (@0*n + @1) % (n - @2) == 0)"),
 "t_digits": PY("r = [n for n in range(10, 100) if n//10 + n%10 == @0 and 10*(n%10) + n//10 == n + @1]\nassert len(r) == 1\nanswer = r[0]"),
 "t_count_rules": PY("answer = sum(1 for p in itertools.permutations(range(1, @0+1), 3) if p[2] % 2 == 0)"),
 "t_perm_comb": PY("answer = sum(1 for _ in itertools.combinations(range(@1), @0))"),
 "t_count_complement": PY("answer = sum(1 for n in range(1, @0+1) if n % 2 and n % @1)"),
 "t_pigeonhole": PY("# remainders 0..@0-1 give @0 numbers with no such pair; one more must repeat a remainder\nL = list(range(@0))\nassert all((a - b) % @0 for a, b in itertools.combinations(L, 2))\nassert all(any((n - a) % @0 == 0 for a in L) for n in range(@0, 5*@0))\nanswer = @0 + 1"),
 "t_power_point": PY("# circle through A = (@0, 0) and B = (@0+@1, 0) with centre 7 above the line; M = (0, 0)\nh = 7\nc = Point(@0 + Rational(@1, 2), h)\nanswer = sqrt(c.distance((0, 0))**2 - c.distance((@0, 0))**2)"),
 "t_area_method": PY("B, C, A = Point(0, 0), Point(@0+@1, 0), Point(2, Rational(2*@2, @0+@1))\nassert abs(Triangle(A, B, C).area) == @2\nanswer = abs(Triangle(A, B, Point(@0, 0)).area)"),
 "t_heron": PY(TRI + "answer = simplify(abs(Triangle(*tri(@0, @1, @2)).area))"),
 "t_medians_len": PY(TRI + "A, B, C = tri(@0, @1, @2)\nanswer = simplify(A.distance(B.midpoint(C)))"),
 "t_area_radii": PY(TRI + "answer = simplify(Triangle(*tri(@0, @1, @2)).circumradius)"),
 "t_two_circles": PY("P = Circle((0, 0), @0).intersection(Circle((@2, 0), @1))\nassert len(P) == 2\nanswer = P[0].distance(P[1])"),
 "t_trig_law_cos": PY("answer = simplify(Point(@0, 0).distance(Point(Rational(@1, 2), @1*sqrt(3)/2)))"),
 "t_geo_series": PY("answer = sum(@0*@1**k for k in range(@2))"),
 "t_crt": PY("answer = next(n for n in range(10**4) if n % @0 == @1 and n % @2 == @3)"),
 "t_euler_totient": PY("answer = sum(1 for n in range(1, @0) if gcd(n, @0) == 1)"),
 "t_lte": PY("s = str(math.factorial(@0))\nanswer = len(s) - len(s.rstrip('0'))"),
 "t_newton_sums": PY("t = Symbol('t')\nr = Poly(t**3 - @0*t**2 + (@1)*t - (@2), t).nroots(n=40)\nanswer = nsimplify(re(sum(v**3 for v in r)), rational=True, tolerance=1e-25)"),
 "t_ptolemy": PY("# angle BPC = 120: P = (0, 0), B and C from it; A = the third vertex on the other side of BC\nP, B, C = Point(0, 0), Point(@0, 0), Point(-Rational(@1, 2), @1*sqrt(3)/2)\nc = [C.rotate(s*pi/3, B) for s in (1, -1)]\nanswer = max((simplify(P.distance(a)) for a in c), key=N)"),
 "t_ceva_menelaus": PY("A, B, C = Point(1, 6), Point(0, 0), Point(5, 0)\nD = B + (C - B)*Rational(@0, @0+@1)\nE = C + (A - C)*Rational(@2, @2+@3)\nO = Line(A, D).intersection(Line(B, E))[0]\nF = Line(C, O).intersection(Line(A, B))[0]\nanswer = simplify(A.distance(F)/F.distance(B))"),
 "t_binomial": PY("x = Symbol('x')\nanswer = Poly((1 + 2*x)**@0, x).coeff_monomial(x**@1)"),
 "t_func_eq": SY(["x", "y"], "x + @0*y = @2", "y + @0*x = @1 - @2"),
}
# what is read from an engine answer when it isn't simply the value(s)
FIRST = {"t_parallelogram", "t_word_system", "t_func_eq", "t_squares"}   # the question asks for the first unknown only
COUNT = {"t_dioph_factor"}                                               # the question asks for the number of solutions
PROVEN = {"solved_exact", "value_exact", "value_proven", "computed", "solved_search"}


def exact(s):
    s = re.sub(r"(\d)√", r"\1*√", str(s).strip())
    return sp.nsimplify(sp.sympify(re.sub(r"√(\d+)", r"sqrt(\1)", s), rational=True))


def engine_value(b, r):
    """The engine's answer as a list of exact numbers."""
    if r.get("solutions") is not None:
        S = r["solutions"]
        if b["id"] in COUNT: return [sp.Integer(len(S))]
        val = lambda c: sp.nsimplify(solver_latex(c["latex"])) if isinstance(c, dict) else sp.Integer(c)
        rows = [[val(c) for c in s.values()] for s in S]
        if b["id"] in FIRST:
            assert len(rows) == 1, (b["id"], rows)
            return rows[0][:1]
        return [v for row in rows for v in row]
    text = r.get("answer") if r.get("answer") is not None else None
    v = sp.sympify(text) if text is not None else solver_latex(r["answer_latex"])
    return list(v) if isinstance(v, (list, tuple)) else [v]


def solver_latex(s):
    s = str(s).replace("\\left", "").replace("\\right", "").replace("\\cdot", "*")
    while "\\frac" in s: s, n = re.subn(r"\\frac\{([^{}]*)\}\{([^{}]*)\}", r"((\1)/(\2))", s); assert n, s
    s = re.sub(r"\\sqrt\{([^{}]*)\}", r"sqrt(\1)", s)
    s = re.sub(r"(\d|\))\s*sqrt", r"\1*sqrt", s)
    return sp.sympify(s, rational=True)


def same(kind, got, want):
    zero = lambda a, b: sp.simplify(a - b) == 0
    if len(got) != len(want): return False
    if kind == "l": return all(zero(a, b) for a, b in zip(got, want))
    left = list(want)
    for a in got:
        hit = next((b for b in left if zero(a, b)), None)
        if hit is None: return False
        left.remove(hit)
    return True


def main():
    bank = json.load(open(os.path.join(ROOT, "src/data/placement-bank.json"), encoding="utf-8"))
    missing = [b["id"] for b in bank if b["id"] not in CHECK] + [k for k in CHECK if k not in {b["id"] for b in bank}]
    if missing: sys.exit("no check for: %s" % missing)
    n = bad = caught = seeded = 0
    how = {}
    for b in bank:
        for i, v in enumerate(b["v"] + b.get("x", [])):
            sub = lambda x: re.sub(r"@(\d)", lambda m: v[int(m.group(1))], x) if isinstance(x, str) else [sub(y) for y in x] if isinstance(x, list) else x
            task = {k: sub(x) for k, x in CHECK[b["id"]].items()}
            if task["kind"] in ("evaluate", "equation"): task["goal"] = re.sub(r"--", "+", task["goal"])
            r = solver.run_solve({"mode": "solve", "tasks": [dict(task, id=b["id"])], "seconds": 30})["results"][0]
            n += 1
            want = [exact(x) for x in v[-1].split(";")]
            try:
                if r["status"] not in PROVEN: raise ValueError("status " + r["status"] + " " + str(r.get("message") or r.get("evidence") or ""))
                got = engine_value(b, r)
                ok = same(b["k"], got, want)
                why = "engine: %s, stored: %s" % (got, want)
            except Exception as e:
                ok, got, why = False, None, repr(e)
            how[task["kind"]] = how.get(task["kind"], 0) + 1
            if not ok:
                bad += 1; print("FAIL %s #%d %s | %s" % (b["id"], i, v, why), flush=True)
            elif i == 0:
                seeded += 1; caught += not same(b["k"], got, [want[0] + 1] + want[1:])
    print("%d questions, %d wrong or not checked; by task kind: %s" % (n, bad, how))
    print("wrong answers put in on purpose: %d of %d caught" % (caught, seeded))
    sys.exit(1 if bad or caught != seeded else 0)


if __name__ == "__main__":
    main()
