"""Source of problems.json: geometry tasks written the way Claude writes them for the engines
(construction with the helpers in engine-src/ag_runner.py, point list, facts and goals in the AlphaGeometry 2 language).

Each problem: id, level (easy / medium / hard / vn = Vietnamese grade-10 exam style / metric = lengths and ratios / trap / reject), title,
construction, points, facts, goals (list), expect (one per goal):
  "true"   a theorem: the engines should prove it
  "trap"   true in the drawn figure only because of the chosen coordinates, NOT a consequence of the facts:
           any "proven" is a soundness bug (WRONG)
  "false"  the goal is false in the figure (a translation mistake): the numeric check must say so
  "deg:X"  acompute goal; the angle between the lines is X degrees (X or 180 - X accepted)
  "facts_false"  a fact is false in the figure: the engine must refuse the job
Run `python3 make_problems.py` to rewrite problems.json, then `python3 grade.py --check`.
"""
import json, os

T = "a = Pt(0.1, 1.3)\nb = Pt(-0.9, -0.2)\nc = Pt(1.2, -0.3)\n"          # an acute, scalene triangle
P = []
def add(id, level, title, construction, points, facts, goals, expect):
    P.append(dict(id=id, level=level, title=title, construction=construction.strip(), points=points.split(),
                  facts=", ".join(f.strip() for f in facts.split(",") if f.strip()), goals=goals, expect=expect))

# ------------------------------------------------------------------ easy
add("e01", "easy", "Midline is parallel to the third side",
    T + "m = Mid(a, b)\nn = Mid(a, c)", "a b c m n",
    "coll a m b, cong a m m b, coll a n c, cong a n n c", ["para m n b c"], ["true"])
add("e02", "easy", "Base angles of an isosceles triangle",
    "a = Pt(0.15, 1.4)\nb = Pt(-0.8, 0.1)\nc = OnCircle(a, b, -62)", "a b c",
    "cong a b a c", ["eqangle b a b c c b c a"], ["true"])
add("e03", "easy", "Two right angles on BC give a cyclic quadrilateral",
    T + "d = Foot(b, a, c)\ne = Foot(c, a, b)", "a b c d e",
    "coll a c d, perp b d a c, coll a b e, perp c e a b", ["cyclic b c d e"], ["true"])
add("e04", "easy", "Angle in a semicircle is right",
    "a = Pt(-0.9, 0.1)\nb = Pt(1.1, -0.2)\nm = Mid(a, b)\nc = OnCircle(m, a, 70)", "a b m c",
    "coll a m b, cong a m m b, cong m a m c", ["perp c a c b"], ["true"])
add("e05", "easy", "Median to the hypotenuse is half of it",
    "a = Pt(-0.9, 0.1)\nb = Pt(1.1, -0.2)\nd = Pt(0.4, 1.3)\nc = Foot(a, b, d)\nm = Mid(a, b)", "a b d c m",
    "coll b d c, perp a c b d, coll a m b, cong a m m b", ["cong m c m a"], ["true"])
add("e06", "easy", "Inscribed angles on the same arc are equal",
    "o = Pt(0.0, 0.0)\na = Pt(1.0, 0.2)\nb = OnCircle(o, a, 130)\nc = OnCircle(o, a, 200)\nd = OnCircle(o, a, 260)", "o a b c d",
    "cong o a o b, cong o a o c, cong o a o d", ["eqangle c a c b d a d b"], ["true"])
add("e07", "easy", "Tangent-chord angle equals the inscribed angle",
    "o = Pt(0.0, 0.0)\na = Pt(0.9, -0.4)\nb = OnCircle(o, a, 120)\nc = OnCircle(o, a, 230)\nt = PerpPoint(a, o, a)", "o a b c t",
    "cong o a o b, cong o a o c, perp o a a t", ["eqangle a t a b c a c b"], ["true"])
add("e08", "easy", "Diagonals of a parallelogram bisect each other",
    "a = Pt(-0.7, 0.9)\nb = Pt(-1.0, -0.4)\nc = Pt(1.1, -0.3)\nd = Translate(c, b, a)\nm = LL(a, c, b, d)", "a b c d m",
    "para a b c d, para a d b c, coll a m c, coll b m d", ["cong a m m c", "cong b m m d"], ["true", "true"])
add("e09", "easy", "The two tangents from a point are equal",
    "o = Pt(0.0, 0.0)\nr = Pt(0.8, 0.3)\np = Pt(2.1, -0.6)\nt1 = Tangent(p, o, r, 0)\nt2 = Tangent(p, o, r, 1)", "o r p t1 t2",
    "cong o t1 o r, cong o t2 o r, perp o t1 t1 p, perp o t2 t2 p", ["cong p t1 p t2", "perp o p t1 t2"], ["true", "true"])
add("e10", "easy", "The third altitude passes through the orthocenter",
    T + "d = Foot(a, b, c)\ne = Foot(b, c, a)\nh = LL(a, d, b, e)", "a b c d e h",
    "coll b c d, perp a d b c, coll c a e, perp b e c a, coll a d h, coll b e h", ["perp c h a b"], ["true"])
add("e11", "easy", "Circumcenter lies on the perpendicular bisector",
    T + "o = Circumcenter(a, b, c)\nm = Mid(a, b)", "a b c o m",
    "cong o a o b, cong o b o c, coll a m b, cong a m m b", ["perp o m a b"], ["true"])
add("e12", "easy", "Angle of an equilateral triangle",
    "a = Pt(-0.6, -0.2)\nb = Pt(0.9, 0.1)\nc = Rotate(b, a, 60)", "a b c",
    "cong a b a c, cong a b b c", ["acompute a b a c"], ["deg:60"])

# ------------------------------------------------------------------ medium
add("m01", "medium", "Nine-point circle: three midpoints and a foot",
    T + "ma = Mid(b, c)\nmb = Mid(c, a)\nmc = Mid(a, b)\nd = Foot(a, b, c)", "a b c ma mb mc d",
    "coll b ma c, cong b ma ma c, coll c mb a, cong c mb mb a, coll a mc b, cong a mc mc b, coll b c d, perp a d b c",
    ["cyclic ma mb mc d"], ["true"])
add("m02", "medium", "Simson line",
    T + "o = Circumcenter(a, b, c)\np = OnCircle(o, a, 200)\nd = Foot(p, b, c)\ne = Foot(p, c, a)\nf = Foot(p, a, b)", "a b c o p d e f",
    "cong o a o b, cong o a o c, cong o a o p, coll b c d, perp p d b c, coll c a e, perp p e c a, coll a b f, perp p f a b",
    ["coll d e f"], ["true"])
add("m03", "medium", "Reflection of the orthocenter in BC is on the circumcircle",
    T + "d = Foot(a, b, c)\ne = Foot(b, c, a)\nh = LL(a, d, b, e)\nk = ReflectPoint(h, d)", "a b c d e h k",
    "coll b c d, perp a d b c, coll c a e, perp b e c a, coll a d h, coll b e h, coll h d k, cong h d d k",
    ["cyclic a b c k"], ["true"])
add("m04", "medium", "Miquel's theorem",
    T + "d = OnLine(b, c, 0.35)\ne = OnLine(c, a, 0.45)\nf = OnLine(a, b, 0.6)\no1 = Circumcenter(a, e, f)\no2 = Circumcenter(b, f, d)\nm = CCOther(o1, f, o2, f, f)",
    "a b c d e f m", "coll b c d, coll c a e, coll a b f, cyclic a e f m, cyclic b f d m", ["cyclic c d e m"], ["true"])
add("m05", "medium", "Incenter-excenter lemma: MB = MI",
    T + "i = Incenter(a, b, c)\no = Circumcenter(a, b, c)\nm = LCOther(a, i, o, a, a)", "a b c i o m",
    "eqangle a b a i a i a c, eqangle b c b i b i b a, cong o a o b, cong o a o c, coll a i m, cong o m o a",
    ["cong m b m i", "cong m b m c"], ["true", "true"])
add("m06", "medium", "Euler line: O, G, H collinear",
    T + "o = Circumcenter(a, b, c)\nh = Orthocenter(a, b, c)\nma = Mid(b, c)\nmb = Mid(c, a)\ng = LL(a, ma, b, mb)", "a b c o h ma mb g",
    "cong o a o b, cong o a o c, perp a h b c, perp b h c a, coll b ma c, cong b ma ma c, coll c mb a, cong c mb mb a, coll a g ma, coll b g mb",
    ["coll o g h"], ["true"])
add("m07", "medium", "Power of a point (two secants)",
    "o = Pt(0.0, 0.0)\na = Pt(0.9, 0.4)\np = Pt(2.2, 0.9)\nq = Pt(0.1, -0.5)\nb = LCOther(p, a, o, a, a)\nc = LC(p, q, o, a, 1)\nd = LCOther(p, q, o, a, c)",
    "o a p q b c d", "cong o a o b, cong o a o c, cong o a o d, coll p a b, coll p c d, coll p q c",
    ["eqratio p a p c p d p b"], ["true"])
add("m08", "medium", "Butterfly theorem",
    "o = Pt(0.0, 0.0)\np = Pt(-0.95, 0.3)\nq = OnCircle(o, p, -20)\nm = Mid(p, q)\na = OnCircle(o, p, 100)\nb = LCOther(a, m, o, p, a)\nc = OnCircle(o, p, 60)\nd = LCOther(c, m, o, p, c)\nx = LL(a, d, p, q)\ny = LL(b, c, p, q)",
    "o p q m a b c d x y",
    "cong o p o q, cong o a o p, cong o b o p, cong o c o p, cong o d o p, coll p m q, cong p m m q, coll a m b, coll c m d, coll a d x, coll p q x, coll b c y, coll p q y",
    ["cong m x m y"], ["true"])
add("m09", "medium", "Angle bisector theorem",
    T + "k = Bisector(b, a, c)\nd = LL(a, k, b, c)", "a b c d",
    "coll b c d, eqangle a b a d a d a c", ["eqratio d b d c a b a c"], ["true"])
add("m10", "medium", "Pappus's theorem",
    "a = Pt(-1.0, 0.0)\nc = Pt(1.0, 0.25)\nb = OnLine(a, c, 0.45)\nd = Pt(-0.8, 1.2)\nf = Pt(1.1, 1.5)\ne = OnLine(d, f, 0.4)\nx = LL(a, e, b, d)\ny = LL(a, f, c, d)\nz = LL(b, f, c, e)",
    "a b c d e f x y z", "coll a b c, coll d e f, coll a e x, coll b d x, coll a f y, coll c d y, coll b f z, coll c e z",
    ["coll x y z"], ["true"])
add("m11", "medium", "Pascal's theorem on a circle",
    "o = Pt(0.0, 0.0)\na = Pt(1.0, 0.0)\nb = OnCircle(o, a, 50)\nc = OnCircle(o, a, 110)\nd = OnCircle(o, a, 170)\ne = OnCircle(o, a, 235)\nf = OnCircle(o, a, 300)\nx = LL(a, b, d, e)\ny = LL(b, c, e, f)\nz = LL(c, d, f, a)",
    "o a b c d e f x y z",
    "cong o a o b, cong o a o c, cong o a o d, cong o a o e, cong o a o f, coll a b x, coll d e x, coll b c y, coll e f y, coll c d z, coll f a z",
    ["coll x y z"], ["true"])
add("m12", "medium", "Langley's adventitious angles (80-80-20)",
    "b = Pt(0.0, 0.0)\nc = Pt(1.0, 0.0)\nb2 = Rotate(c, b, 80)\nc2 = Rotate(b, c, -80)\na = LL(b, b2, c, c2)\nb3 = Rotate(c, b, 60)\nd = LL(b, b3, a, c)\nc3 = Rotate(b, c, -50)\ne = LL(c, c3, a, b)",
    "b c a d e", "aconst b a b c 4pi/9, aconst c b c a 4pi/9, coll a d c, aconst b d b c 1pi/3, coll a e b, aconst c b c e 5pi/18",
    ["acompute d b d e"], ["deg:30"])
add("m13", "medium", "Orthic triangle: the altitude bisects angle EDF",
    T + "d = Foot(a, b, c)\ne = Foot(b, c, a)\nf = Foot(c, a, b)", "a b c d e f",
    "coll b c d, perp a d b c, coll c a e, perp b e c a, coll a b f, perp c f a b", ["eqangle d e d a d a d f"], ["true"])
add("m14", "medium", "Desargues's theorem",
    "o = Pt(0.0, 0.0)\na = Pt(1.0, 0.3)\nb = Pt(0.2, 1.1)\nc = Pt(-0.9, 0.2)\na2 = OnLine(o, a, 1.7)\nb2 = OnLine(o, b, 1.45)\nc2 = OnLine(o, c, 1.9)\nx = LL(a, b, a2, b2)\ny = LL(b, c, b2, c2)\nz = LL(c, a, c2, a2)",
    "o a b c a2 b2 c2 x y z",
    "coll o a a2, coll o b b2, coll o c c2, coll a b x, coll a2 b2 x, coll b c y, coll b2 c2 y, coll c a z, coll c2 a2 z",
    ["coll x y z"], ["true"])

# ------------------------------------------------------------------ Vietnamese grade-10 entrance exam style
add("vn1", "vn", "Hai tiếp tuyến AB, AC và cát tuyến ADE (Sở GD TP.HCM style)",
    "o = Pt(0.0, 0.0)\nr = Pt(1.0, 0.0)\na = Pt(2.6, 0.4)\nb = Tangent(a, o, r, 0)\nc = Tangent(a, o, r, 1)\nq = Pt(0.3, -0.9)\nd = LC(a, q, o, r, 1)\ne = LCOther(a, q, o, r, d)\nh = LL(o, a, b, c)",
    "o r a b c d e h",
    "cong o b o r, cong o c o r, cong o d o r, cong o e o r, perp o b b a, perp o c c a, coll a d e, coll o a h, coll b c h",
    ["cyclic o b a c", "perp o a b c", "eqratio a b a d a e a b", "cyclic d h o e"], ["true", "true", "true", "true"])
add("vn2", "vn", "Ba đường cao AD, BE, CF cắt nhau tại H",
    T + "d = Foot(a, b, c)\ne = Foot(b, c, a)\nf = Foot(c, a, b)\nh = Orthocenter(a, b, c)\no = Circumcenter(a, b, c)", "a b c d e f h o",
    "coll b c d, perp a d b c, coll c a e, perp b e c a, coll a b f, perp c f a b, coll a d h, coll b e h, coll c f h, cong o a o b, cong o a o c",
    ["cyclic b c e f", "cyclic a e h f", "perp e f a o", "eqratio h a h b h e h d"], ["true", "true", "true", "true"])
add("vn3", "vn", "Nửa đường tròn đường kính AB, tiếp tuyến tại C cắt tiếp tuyến tại A, B ở M, N",
    "a = Pt(-1.0, 0.0)\nb = Pt(1.0, 0.0)\no = Mid(a, b)\nc = OnCircle(o, a, 65)\nk = PerpPoint(c, o, c)\nka = PerpPoint(a, o, a)\nkb = PerpPoint(b, o, b)\nm = LL(c, k, a, ka)\nn = LL(c, k, b, kb)",
    "a b o c m n", "coll a o b, cong o a o b, cong o c o a, perp o a a m, perp o b b n, perp o c c m, coll m c n",
    ["perp o m o n", "eqratio a m a o b o b n", "cyclic a m c o"], ["true", "true", "true"])
add("vn4", "vn", "Phân giác góc A cắt (O) tại M: OM vuông góc BC, MB = MC = MI",
    T + "o = Circumcenter(a, b, c)\ni = Incenter(a, b, c)\nm = LCOther(a, i, o, a, a)", "a b c o i m",
    "cong o a o b, cong o a o c, eqangle a b a i a i a c, eqangle c a c i c i c b, coll a i m, cong o m o a",
    ["perp o m b c", "cong m b m c", "cong m i m b"], ["true", "true", "true"])

# ------------------------------------------------------------------ hard (olympiad, IMO)
add("h01", "hard", "IMO 2005 P1",
    "a = Pt(0.0, 3.4641016151377544)\nb = Pt(-2.0, 0.0)\nc = Pt(2.0, 0.0)\na1 = Pt(-0.4350517329096339, 0.0)\na2 = Pt(0.9469741497719774, 0.0)\nb1 = Pt(1.217525866454817, 1.3552849549086916)\nb2 = Pt(0.5265129251140116, 2.552154477998579)\nc1 = Pt(-0.7824741335451829, 2.108816660229063)\nc2 = Pt(-1.473487074885988, 0.9119471371391762)\nx = Pt(-0.0, 1.1547005383792515)",
    "a b c a1 a2 b1 b2 c1 c2 x",
    "cong a b b c, cong b c c a, coll a1 b c, coll a2 b c, coll b1 c a, cong a1 a2 a2 b1, coll b2 c a, cong a2 b1 b1 b2, coll c1 a b, cong b1 b2 b2 c1, coll c2 a b, cong b2 c1 c1 c2, cong c1 c2 c2 a1, coll x a1 b2, coll x b1 c2",
    ["coll x c1 a2"], ["true"])
add("h02", "hard", "IMO 2000 P1",
    "a = Pt(-0.5224995081800106, 0.10855387073174794)\nb = Pt(-0.18661048092098675, 0.19019216505952974)\ng1 = Pt(-0.4843181580129312, -0.04853780631339801)\ng2 = Pt(-0.12022634032706143, -0.08293583930559657)\nm = Pt(-0.3631425485390431, 0.05847659536258823)\nn = Pt(-0.3853283338800269, -0.17635261459308932)\nc = Pt(-0.6410940637479596, -0.009079906237506334)\nd = Pt(0.030683990770088265, 0.15419668241805734)\ne = Pt(-0.4039049526120616, 0.22618764770100208)\np = Pt(-0.48422076136091424, 0.029048367665792673)\nq = Pt(-0.242064335717172, 0.08790482305938377)",
    "a b g1 g2 m n c d e p q",
    "perp a b a g1, perp a b b g2, cong a g1 g1 m, cong b g2 g2 m, cong a g1 g1 n, cong b g2 g2 n, cong a g1 g1 c, para a b m c, cong b g2 g2 d, para a b m d, coll a c e, coll b d e, coll a n p, coll c d p, coll b n q, coll c d q",
    ["cong e p e q"], ["true"])
add("h03", "hard", "IMO 2010 P4",
    "s = Pt(-0.7611737196136361, -0.40370638784870616)\nc = Pt(-0.0007067579817958136, -0.3033923353015988)\np = Pt(-0.1822113404638438, -0.9068718401615601)\no = Pt(0.07800490049618894, -0.9000945345238572)\na = Pt(0.6290080533318122, -0.6579281344964434)\nb = Pt(-0.3516346922721884, -0.47859855582078886)\nm = Pt(-0.316805061166676, -1.3543787340166435)\nl = Pt(0.05300010278999306, -1.5014461785963644)\nk = Pt(-0.5139890514778195, -1.0086864336841042)",
    "s c p o a b m l k",
    "cong s c s p, eqangle c s c p p c p s, perp s c c o, cong c o o a, coll s a b, cong c o o b, coll c p m, cong c o o m, coll p b l, cong c o o l, coll p a k, cong c o o k",
    ["cong m k m l"], ["true"])
add("h04", "hard", "IMO 2008 P1: six points on one circle",
    T + "h = Orthocenter(a, b, c)\nma = Mid(b, c)\nmb = Mid(c, a)\nmc = Mid(a, b)\na1 = LC(b, c, ma, h, 0)\na2 = LC(b, c, ma, h, 1)\nb1 = LC(c, a, mb, h, 0)\nb2 = LC(c, a, mb, h, 1)\nc1 = LC(a, b, mc, h, 0)\nc2 = LC(a, b, mc, h, 1)",
    "a b c h ma mb mc a1 a2 b1 b2 c1 c2",
    "perp a h b c, perp b h c a, coll b ma c, cong b ma ma c, coll c mb a, cong c mb mb a, coll a mc b, cong a mc mc b, coll b c a1, cong ma a1 ma h, coll b c a2, cong ma a2 ma h, coll c a b1, cong mb b1 mb h, coll c a b2, cong mb b2 mb h, coll a b c1, cong mc c1 mc h, coll a b c2, cong mc c2 mc h",
    ["cyclic a1 a2 b1 b2", "cyclic a1 a2 c1 c2"], ["true", "true"])
add("h05", "hard", "IMO 2013 P4",
    T + "w = OnLine(b, c, 0.37)\nm = Foot(b, c, a)\nn = Foot(c, a, b)\nh = Orthocenter(a, b, c)\no1 = Circumcenter(b, w, n)\nx = ReflectPoint(w, o1)\no2 = Circumcenter(c, w, m)\ny = ReflectPoint(w, o2)",
    "a b c w m n h o1 x o2 y",
    "coll b w c, coll a m c, perp b m a c, coll a n b, perp c n a b, coll b m h, coll c n h, cong o1 b o1 w, cong o1 b o1 n, coll w o1 x, cong w o1 o1 x, cong o2 c o2 w, cong o2 c o2 m, coll w o2 y, cong w o2 o2 y",
    ["coll x y h"], ["true"])
add("h06", "hard", "IMO 2014 P4",
    "a = Pt(0.05, 1.2)\nb = Pt(-1.0, -0.1)\nc = Pt(1.3, -0.2)\nk1 = Mid(a, c)\nk2 = PerpPoint(k1, a, c)\nt1 = PerpPoint(a, a, b)\no1 = LL(a, t1, k1, k2)\np = LCOther(b, c, o1, a, c)\nk3 = Mid(a, b)\nk4 = PerpPoint(k3, a, b)\nt2 = PerpPoint(a, a, c)\no2 = LL(a, t2, k3, k4)\nq = LCOther(c, b, o2, a, b)\nm = ReflectPoint(a, p)\nn = ReflectPoint(a, q)\nx = LL(b, m, c, n)",
    "a b c p q m n x",
    "coll b p c, eqangle a p a b c b c a, coll b q c, eqangle a q a c b c b a, coll a p m, cong a p p m, coll a q n, cong a q q n, coll b m x, coll c n x",
    ["cyclic a b c x"], ["true"])
add("h07", "hard", "IMO 2015 P4",
    "a = Pt(0.2, 1.5)\nb = Pt(-1.0, -0.1)\nc = Pt(1.3, -0.2)\no = Circumcenter(a, b, c)\nr = OnLine(a, Foot(a, b, c), 1.3)\nd = LC(b, c, a, r, 0)\ne = LC(b, c, a, r, 1)\nf = CC(a, r, o, a, 1)\ng = CC(a, r, o, a, 0)\no3 = Circumcenter(b, d, f)\nk = LCOther(a, b, o3, b, b)\no4 = Circumcenter(c, g, e)\nl = LCOther(c, a, o4, c, c)\nx = LL(f, k, g, l)",
    "a b c o r d e f g k l x",
    "cong o a o b, cong o a o c, cong a d a r, cong a e a r, coll b c d, coll b c e, cong a f a r, cong o f o a, cong a g a r, cong o g o a, coll a b k, cyclic b d f k, coll c a l, cyclic c g e l, coll f k x, coll g l x",
    ["coll a o x"], ["true"])
add("h08", "hard", "IMO 2018 P1",
    "a = Pt(0.1, 1.4)\nb = Pt(-1.0, -0.2)\nc = Pt(1.2, -0.25)\no = Circumcenter(a, b, c)\nd = OnLine(a, b, 0.35)\ne = LC(a, c, a, d, 1)\nk1 = Mid(b, d)\nk2 = PerpPoint(k1, b, d)\nf = LC(k1, k2, o, a, 1)\nk3 = Mid(c, e)\nk4 = PerpPoint(k3, c, e)\ng = LC(k3, k4, o, a, 0)",
    "a b c o d e f g",
    "cong o a o b, cong o a o c, coll a d b, coll a e c, cong a d a e, cong f b f d, cong o f o a, cong g c g e, cong o g o a",
    ["para d e f g"], ["true"])
add("h09", "hard", "Incircle: the touch chord, the bisector and the midline concur (lemma)",
    T + "i = Incenter(a, b, c)\nd = Foot(i, b, c)\ne = Foot(i, c, a)\nf = Foot(i, a, b)\nx = LL(b, i, e, f)",
    "a b c i d e f x",
    "eqangle a b a i a i a c, eqangle b c b i b i b a, coll b c d, perp i d b c, coll c a e, perp i e c a, coll a b f, perp i f a b, coll b i x, coll e f x",
    ["perp b x x c"], ["true"])
add("h11", "hard", "Mai Phú Khang (11 Dec 2026): incircle, DH ∥ AG; a) (FJE), (DAG) meet on GH; b) (FJE), (ADG), (IDL) concur",
    T + "i = Incenter(a, b, c)\nd = Foot(i, b, c)\ne = Foot(i, c, a)\nf = Foot(i, a, b)\ng = OnLine(b, c, 0.3)\nh = LL(e, f, d, Translate(d, a, g))\n"
    "j = LL(g, h, a, d)\nl = LL(e, f, b, c)\no = Circumcenter(a, d, g)\nk = LCOther(g, h, o, a, g)\nq = Circumcenter(e, f, j)\np = CCOther(q, e, o, a, k)",
    "a b c i d e f g h j l o k q p",
    "eqangle a b a i a i a c, eqangle b c b i b i b a, coll b c d, perp i d b c, coll c a e, perp i e c a, coll a b f, perp i f a b, coll b g c, coll e h f, para d h a g, "
    "coll g j h, coll a j d, coll e l f, coll b l c, cong o a o d, cong o a o g, coll g h k, cong o k o a, cong q e q f, cong q e q j, cong o p o a, cong q p q e",
    ["cyclic e f j k", "cyclic i d l p"], ["true", "true"])
add("h12", "hard", "Mai Phú Khang, incircle-first construction (touch points on the circle: no square roots)",
    "i = Pt(0.0, 0.0)\nu = Pt(1.0, 0.0)\nd = OnCircle(i, u, 270)\ne = OnCircle(i, u, 25)\nf = OnCircle(i, u, 150)\n"
    "a = LL(e, Rotate(i, e, 90), f, Rotate(i, f, 90))\nb = LL(f, Rotate(i, f, 90), d, Rotate(i, d, 90))\nc = LL(d, Rotate(i, d, 90), e, Rotate(i, e, 90))\n"
    "g = OnLine(b, c, 0.3)\nh = LL(e, f, d, Translate(d, a, g))\nj = LL(g, h, a, d)\nl = LL(e, f, b, c)\no = Circumcenter(a, d, g)\nk = LCOther(g, h, o, a, g)\n"
    "q = Circumcenter(e, f, j)\np = CCOther(q, e, o, a, k)",
    "i u d e f a b c g h j l o k q p",
    "cong i d i e, cong i d i f, perp i d b c, perp i e c a, perp i f a b, coll b d c, coll c e a, coll a f b, coll b g c, coll e h f, para d h a g, "
    "coll g j h, coll a j d, coll e l f, coll b l c, cong o a o d, cong o a o g, coll g h k, cong o k o a, cong q e q f, cong q e q j, cong o p o a, cong q p q e",
    ["cyclic e f j k", "cyclic i d l p"], ["true", "true"])
add("h10", "hard", "Nine-point centre is the midpoint of OH",
    T + "o = Circumcenter(a, b, c)\nh = Orthocenter(a, b, c)\nma = Mid(b, c)\nmb = Mid(c, a)\nmc = Mid(a, b)\nn = Circumcenter(ma, mb, mc)",
    "a b c o h ma mb mc n",
    "cong o a o b, cong o a o c, perp a h b c, perp b h c a, coll b ma c, cong b ma ma c, coll c mb a, cong c mb mb a, coll a mc b, cong a mc mc b, cong n ma n mb, cong n ma n mc",
    ["coll o n h", "cong o n n h"], ["true", "true"])

# ------------------------------------------------------------------ metric (lengths, ratios, Pythagoras, power of a point; grade 9-10 and olympiad)
# A length "as a number" is written as a ratio to another segment (rconst), the way the engines' language allows it.
R = "a = Pt(0.1, 0.2)\nb = Pt(0.34, 0.38)\nc = OnLine(a, Rotate(b, a, 90), 4/3)\n"     # right angle at a, AB:AC = 3:4
add("l01", "metric", "Pythagoras: legs 3 and 4 give hypotenuse 5",
    R, "a b c", "perp a b a c, rconst a b a c 3/4", ["rconst b c a b 5/3"], ["true"])
add("l02", "metric", "Right triangle: the altitude squared is BH times HC",
    R + "h = Foot(a, b, c)", "a b c h", "perp a b a c, coll b h c, perp a h b c", ["eqratio h a h b h c h a"], ["true"])
add("l03", "metric", "Right triangle: a leg squared is its projection times the hypotenuse",
    R + "h = Foot(a, b, c)", "a b c h", "perp a b a c, coll b h c, perp a h b c", ["eqratio b a b h b c b a"], ["true"])
add("l04", "metric", "Right triangle with BH:HC = 4:9 has AH:BH = 3:2",
    "h = Pt(0.05, -0.1)\nb = Pt(-0.35, -0.13)\nc = OnLine(h, b, -9/4)\na = OnLine(h, Rotate(b, h, -90), 3/2)", "a b c h",
    "perp a b a c, coll b h c, perp a h b c, rconst h b h c 4/9", ["rconst h a h b 3/2"], ["true"])
add("l05", "metric", "Chord 8 in a circle of radius 5 is at distance 3 from the centre",
    "o = Pt(0.02, -0.05)\nm = Pt(0.15, 0.55)\na = OnLine(m, Rotate(o, m, 90), 4/3)\nb = ReflectPoint(a, m)", "o a b m",
    "cong o a o b, coll a m b, cong a m m b, rconst o a a b 5/8", ["rconst o m o a 3/5"], ["true"])
add("l06", "metric", "Rectangle 3 by 4 has diagonal 5",
    "a = Pt(-0.2, 0.1)\nb = Pt(0.4, 0.25)\nd = OnLine(a, Rotate(b, a, 90), 4/3)\nc = Translate(d, a, b)", "a b c d",
    "para a b d c, para a d b c, perp a b a d, rconst a b a d 3/4", ["rconst b d a b 5/3"], ["true"])
add("l07", "metric", "Midline is half the third side",
    T + "m = Mid(a, b)\nn = Mid(a, c)", "a b c m n", "coll a m b, cong a m m b, coll a n c, cong a n n c", ["rconst m n b c 1/2"], ["true"])
add("l08", "metric", "Centroid divides a median 2:1",
    T + "ma = Mid(b, c)\nmb = Mid(c, a)\ng = LL(a, ma, b, mb)", "a b c ma mb g",
    "coll b ma c, cong b ma ma c, coll c mb a, cong c mb mb a, coll a g ma, coll b g mb", ["rconst a g g ma 2/1"], ["true"])
add("l09", "metric", "Thales: AD = AB/3 and DE parallel to BC give DE = BC/3",
    T + "d = OnLine(a, b, 1/3)\ne = OnLine(a, c, 1/3)", "a b c d e",
    "coll a d b, rconst a d a b 1/3, coll a e c, para d e b c", ["rconst d e b c 1/3", "eqratio a d d b a e e c"], ["true", "true"])
add("l10", "metric", "Angle bisector theorem with AB:AC = 2:3",
    "a = Pt(0.1, 1.0)\nb = Pt(-0.5, 0.2)\nc = OnLine(a, Rotate(b, a, 75), 3/2)\nd = LL(a, Bisector(b, a, c), b, c)", "a b c d",
    "rconst a b a c 2/3, coll b d c, eqangle a b a d a d a c", ["rconst d b d c 2/3"], ["true"])
add("l11", "metric", "Tangent and secant: PT squared is PA times PB",
    "o = Pt(0.0, 0.0)\nr = Pt(0.6, 0.0)\np = Pt(1.3, 0.9)\nt = Tangent(p, o, r, 0)\nq = Pt(-0.2, 0.15)\na = LC(p, q, o, r, 1)\nb = LC(p, q, o, r, 0)", "o p t a b",
    "cong o t o a, cong o t o b, perp o t t p, coll p a b", ["eqratio p t p a p b p t"], ["true"])
add("l12", "metric", "Intersecting chords: EA times EB is EC times ED",
    "o = Pt(0.0, 0.0)\na = Pt(0.7, 0.3)\nb = OnCircle(o, a, 200)\nc = OnCircle(o, a, 110)\nd = OnCircle(o, a, 290)\ne = LL(a, b, c, d)", "o a b c d e",
    "cong o a o b, cong o a o c, cong o a o d, coll a e b, coll c e d", ["eqratio e a e c e d e b"], ["true"])
add("l13", "metric", "30-60-90 triangle: the hypotenuse is twice the short leg",
    "c = Pt(0.1, -0.1)\na = Pt(1.0, 0.05)\nb = LL(c, Rotate(a, c, 90), a, Rotate(c, a, 30))", "a b c",
    "perp c a c b, aconst a b a c 1pi/6", ["rconst a b b c 2/1"], ["true"])
add("l14", "metric", "Right triangle 6-8-10: the median to the hypotenuse is 5",
    R + "m = Mid(b, c)", "a b c m", "perp a b a c, rconst a b a c 3/4, coll b m c, cong b m m c", ["rconst a m a b 5/6"], ["true"])
add("l15", "metric", "Isosceles triangle 5-5-6 has height 4",
    "h = Pt(0.05, -0.1)\nb = Pt(-0.55, -0.02)\nc = ReflectPoint(b, h)\na = OnLine(h, Rotate(b, h, -90), 4/3)", "a b c h",
    "cong a b a c, rconst a b b c 5/6, coll b h c, perp a h b c", ["rconst a h b c 2/3"], ["true"])
add("l16", "metric", "Tangent length: OP = 5, radius 3 give PT = 4",
    "o = Pt(0.0, 0.1)\nt = Pt(0.45, 0.4)\np = OnLine(t, Rotate(o, t, -90), 4/3)", "o t p",
    "perp o t t p, rconst o t o p 3/5", ["rconst p t o p 4/5"], ["true"])
add("l17", "metric", "Right triangle: AH times BC is AB times AC",
    R + "h = Foot(a, b, c)", "a b c h", "perp a b a c, coll b h c, perp a h b c", ["eqratio a h a b a c b c"], ["true"])
add("l18", "metric", "Parallel to a side cuts the other two proportionally",
    T + "d = OnLine(a, b, 0.37)\ne = LL(d, Translate(d, b, c), a, c)", "a b c d e",
    "coll a d b, coll a e c, para d e b c", ["eqratio a d d b a e e c"], ["true"])
add("l19", "metric", "Đề tuyển sinh 10: tam giác vuông tại A, AB = 6, AC = 8, đường cao AH; tính BH, HC, AH",
    R + "h = Foot(a, b, c)", "a b c h", "perp a b a c, rconst a b a c 3/4, coll b h c, perp a h b c",
    ["rconst b h b c 9/25", "rconst h c b c 16/25", "rconst a h b c 12/25"], ["true", "true", "true"])
add("l20", "metric", "Two tangents from P: OP is the perpendicular bisector of the chord of contact; PA = PB",
    "o = Pt(0.0, 0.0)\nr = Pt(0.5, 0.0)\np = Pt(0.9, 0.85)\na = Tangent(p, o, r, 0)\nb = Tangent(p, o, r, 1)\ni = LL(o, p, a, b)", "o p a b i",
    "cong o a o b, perp o a a p, perp o b b p, coll o i p, coll a i b", ["cong p a p b", "eqratio i a i o i p i a"], ["true", "true"])

# ------------------------------------------------------------------ traps (true only by the chosen coordinates)
add("t01", "trap", "Isosceles by coordinates only: foot is the midpoint",
    "a = Pt(0.0, 1.3)\nb = Pt(-0.8, 0.0)\nc = Pt(0.8, 0.0)\nd = Foot(a, b, c)", "a b c d",
    "coll b c d, perp a d b c", ["cong b d d c"], ["trap"])
add("t02", "trap", "Concyclic by coordinates only: equal inscribed angles",
    "a = Pt(1.0, 0.0)\nb = Pt(0.6, 0.8)\nc = Pt(-0.8, 0.6)\nd = Pt(-0.28, -0.96)", "a b c d",
    "", ["eqangle c a c b d a d b"], ["trap"])
add("t03", "trap", "Right angle by coordinates only",
    "a = Pt(-1.0, 0.0)\nb = Pt(1.0, 0.0)\nc = Pt(0.6, 0.8)\nm = Mid(a, b)", "a b c m",
    "coll a m b, cong a m m b", ["perp c a c b", "cong m c m a"], ["trap", "trap"])
add("t04", "trap", "Parallel by coordinates only",
    "a = Pt(0.0, 0.0)\nb = Pt(2.0, 1.0)\nc = Pt(0.0, 1.0)\nd = Pt(4.0, 3.0)\nm = Mid(a, c)", "a b c d m",
    "coll a m c, cong a m m c", ["para a b c d"], ["trap"])
add("t05", "trap", "Equilateral by coordinates only: the angle is not certified",
    "a = Pt(-1.0, 0.0)\nb = Pt(1.0, 0.0)\nc = Pt(0.0, 1.7320508075688772)\nm = Mid(a, b)", "a b c m",
    "coll a m b, cong a m m b", ["acompute c a c b", "cong c a a b"], ["trap", "trap"])
add("t06", "trap", "HD = BD only because angle C is 45 degrees in this drawing",
    "a = Pt(0.0, 1.0)\nb = Pt(-0.6, 0.0)\nc = Pt(1.0, 0.0)\nd = Foot(a, b, c)\ne = Foot(b, c, a)\nh = LL(a, d, b, e)", "a b c d e h",
    "coll b c d, perp a d b c, coll c a e, perp b e c a, coll a d h, coll b e h", ["cong d h d b"], ["trap"])

add("t07", "trap", "Pythagoras without the right angle: 5 only because the drawing is right-angled",
    "w = Pt(90.0, 0.0)\na = Pt(0.1, 0.2)\nb = Pt(0.34, 0.38)\nc = OnLine(a, Rotate(b, a, w[0]), 4/3)", "a b c",
    "rconst a b a c 3/4", ["rconst b c a b 5/3"], ["trap"])
add("t08", "trap", "AH squared = BH times HC without the right angle at A",
    "w = Pt(90.0, 0.0)\na = Pt(0.1, 0.2)\nb = Pt(0.34, 0.38)\nc = OnLine(a, Rotate(b, a, w[0]), 4/3)\nh = Foot(a, b, c)", "a b c h",
    "coll b h c, perp a h b c", ["eqratio h a h b h c h a"], ["trap"])
add("t09", "trap", "Distance 3 from the centre only because this chord happens to be 8",
    "w = Pt(1.3333333333333333, 0.0)\no = Pt(0.02, -0.05)\nm = Pt(0.15, 0.55)\na = OnLine(m, Rotate(o, m, 90), w[0])\nb = ReflectPoint(a, m)", "o a b m",
    "cong o a o b, coll a m b, cong a m m b", ["rconst o m o a 3/5"], ["trap"])

# ------------------------------------------------------------------ rejects (translation mistakes the numeric check must catch)
add("r01", "reject", "Goal false in the figure: midpoint of the wrong side",
    T + "m = Mid(a, b)\nn = Mid(a, c)", "a b c m n",
    "coll a m b, cong a m m b, coll a n c, cong a n n c", ["para m n a b"], ["false"])
add("r02", "reject", "A fact false in the figure",
    T + "d = Foot(a, b, c)", "a b c d", "coll b c d, perp a d a c", ["cong a b a c"], ["facts_false"])
add("r03", "reject", "Goal false: wrong arc for the inscribed angle",
    "o = Pt(0.0, 0.0)\na = Pt(1.0, 0.2)\nb = OnCircle(o, a, 130)\nc = OnCircle(o, a, 200)\nd = OnCircle(o, a, 260)", "o a b c d",
    "cong o a o b, cong o a o c, cong o a o d", ["eqangle c a c b d b d a"], ["false"])

add("r04", "reject", "Goal false: hypotenuse 5/4 of a leg instead of 5/3",
    R, "a b c", "perp a b a c, rconst a b a c 3/4", ["rconst b c a b 5/4"], ["false"])

# ------------------------------------------------------------------ general (added 11 Dec 2026, 2.1.0): incircle, excircle,
# power of a point, radical axis, homothety; traps the exact checker must reject (true only in the drawn figure)
INC = T + "i = Incenter(a, b, c)\nd = Foot(i, b, c)\ne = Foot(i, c, a)\nf = Foot(i, a, b)\n"
INCF = "eqangle a b a i a i a c, eqangle b c b i b i b a, coll b c d, perp i d b c, coll c a e, perp i e c a, coll a b f, perp i f a b"
add("g01", "general", "Tangent lengths from a vertex to the incircle are equal",
    INC, "a b c i d e f", INCF, ["cong a e a f", "cong b d b f"], ["true", "true"])
add("g02", "general", "Incircle and A-excircle touch BC at points symmetric about its midpoint",
    INC + "ia = Excenter(a, b, c)\nx = Foot(ia, b, c)\nm = Mid(b, c)", "a b c i d e f ia x m",
    INCF + ", coll a i ia, perp b i b ia, coll b c x, perp ia x b c, coll b m c, cong b m m c", ["cong b d c x", "cong m d m x"], ["true", "true"])
add("g03", "general", "Power of a point: two secants from an outside point",
    "o = Pt(0.0, 0.0)\nr = Pt(1.0, 0.0)\np = Pt(2.3, 0.4)\nu = Pt(0.1, 0.3)\nv = Pt(-0.2, -0.5)\na = LC(p, u, o, r, 1)\nb = LC(p, u, o, r, 0)\nc = LC(p, v, o, r, 1)\nd = LC(p, v, o, r, 0)",
    "o r p u v a b c d", "cong o a o r, cong o b o r, cong o c o r, cong o d o r, coll p a b, coll p c d", ["eqratio p a p c p d p b"], ["true"])
add("g04", "general", "Power of a point: two chords through an inside point",
    "o = Pt(0.0, 0.0)\na = Pt(1.0, 0.1)\nb = OnCircle(o, a, 160)\nc = OnCircle(o, a, 70)\nd = OnCircle(o, a, 250)\np = LL(a, b, c, d)",
    "o a b c d p", "cong o a o b, cong o a o c, cong o a o d, coll a p b, coll c p d", ["eqratio p a p c p d p b", "cyclic a b c d"], ["true", "true"])
add("g05", "general", "Tangent squared equals the power: PT^2 = PA.PB",
    "o = Pt(0.0, 0.0)\nr = Pt(1.0, 0.0)\np = Pt(2.2, 0.7)\nu = Pt(-0.3, 0.2)\nt = Tangent(p, o, r, 0)\na = LC(p, u, o, r, 1)\nb = LC(p, u, o, r, 0)",
    "o r p u t a b", "cong o t o r, perp o t t p, cong o a o r, cong o b o r, coll p a b", ["eqratio p a p t p t p b"], ["true"])
add("g06", "general", "Radical axis: equal tangents from a point on the common chord",
    "o1 = Pt(0.0, 0.0)\nr1 = Pt(1.0, 0.0)\no2 = Pt(1.3, 0.3)\nr2 = Pt(1.3, 1.2)\nx = CC(o1, r1, o2, r2, 0)\ny = CC(o1, r1, o2, r2, 1)\np = OnLine(x, y, 1.9)\nt1 = Tangent(p, o1, r1, 0)\nt2 = Tangent(p, o2, r2, 0)",
    "o1 r1 o2 r2 x y p t1 t2", "cong o1 x o1 r1, cong o1 y o1 r1, cong o2 x o2 r2, cong o2 y o2 r2, coll x y p, cong o1 t1 o1 r1, perp o1 t1 t1 p, cong o2 t2 o2 r2, perp o2 t2 t2 p",
    ["cong p t1 p t2"], ["true"])
add("g07", "general", "Radical centre: the three common chords are concurrent",
    "o1 = Pt(0.0, 0.0)\nr1 = Pt(1.0, 0.0)\no2 = Pt(1.2, 0.2)\nr2 = Pt(1.2, 1.1)\no3 = Pt(0.5, 1.0)\nr3 = Pt(0.5, 1.8)\n"
    "x12 = CC(o1, r1, o2, r2, 0)\ny12 = CC(o1, r1, o2, r2, 1)\nx13 = CC(o1, r1, o3, r3, 0)\ny13 = CC(o1, r1, o3, r3, 1)\nx23 = CC(o2, r2, o3, r3, 0)\ny23 = CC(o2, r2, o3, r3, 1)\nz = LL(x12, y12, x13, y13)",
    "o1 r1 o2 r2 o3 r3 x12 y12 x13 y13 x23 y23 z",
    "cong o1 x12 o1 r1, cong o2 x12 o2 r2, cong o1 y12 o1 r1, cong o2 y12 o2 r2, cong o1 x13 o1 r1, cong o3 x13 o3 r3, cong o1 y13 o1 r1, cong o3 y13 o3 r3, "
    "cong o2 x23 o2 r2, cong o3 x23 o3 r3, cong o2 y23 o2 r2, cong o3 y23 o3 r3, coll x12 y12 z, coll x13 y13 z", ["coll x23 y23 z"], ["true"])
add("g08", "general", "Homothety at A: the diametrically opposite point of D maps to the excircle's touch point",
    INC + "d2 = ReflectPoint(d, i)\nx = LL(a, d2, b, c)\nm = Mid(b, c)", "a b c i d e f d2 x m",
    INCF + ", coll d i d2, cong d i i d2, coll a d2 x, coll b c x, coll b m c, cong b m m c", ["cong b x c d", "para m i a x"], ["true", "true"])
add("g09", "general", "Tangents from an outside point: OM . OP = r^2",
    "o = Pt(0.0, 0.0)\nr = Pt(0.9, 0.3)\np = Pt(2.1, -0.6)\nt1 = Tangent(p, o, r, 0)\nt2 = Tangent(p, o, r, 1)\nm = Mid(t1, t2)",
    "o r p t1 t2 m", "cong o t1 o r, cong o t2 o r, perp o t1 t1 p, perp o t2 t2 p, coll t1 m t2, cong t1 m m t2", ["eqratio o m o t1 o t1 o p", "coll o m p"], ["true", "true"])
add("g10", "general", "Tangent lengths to the A-excircle are equal",
    T + "ia = Excenter(a, b, c)\ny = Foot(ia, a, b)\nz = Foot(ia, a, c)\nx = Foot(ia, b, c)", "a b c ia y z x",
    "eqangle a b a ia a ia a c, eqangle b c b ia b ia b a, coll a b y, perp ia y a b, coll a c z, perp ia z a c, coll b c x, perp ia x b c",
    ["cong a y a z", "cong b x b y"], ["true", "true"])
add("g11", "general", "Incircle: A, the touch points E, F and I lie on the circle with diameter AI",
    INC + "m = Mid(a, i)", "a b c i d e f m", INCF + ", coll a m i, cong a m m i", ["cyclic a e i f", "cong m e m a"], ["true", "true"])
add("g12", "general", "Homothety: midpoints of the sides and the nine-point... the medial triangle's incircle centre is on GI",
    T + "i = Incenter(a, b, c)\ng = Centroid(a, b, c)\nma = Mid(b, c)\nmb = Mid(c, a)\nmc = Mid(a, b)\nsp = Incenter(ma, mb, mc)",
    "a b c i g ma mb mc sp", "eqangle a b a i a i a c, eqangle b c b i b i b a, coll b ma c, cong b ma ma c, coll c mb a, cong c mb mb a, coll a mc b, cong a mc mc b, coll a g ma, coll b g mb, "
    "eqangle ma mb ma sp ma sp ma mc, eqangle mb mc mb sp mb sp mb ma", ["coll i g sp"], ["true"])
# traps and a wrong translation
add("g13", "trap", "Touch point is the midpoint of BC only because the drawn triangle is isosceles",
    "a = Pt(0.0, 1.4)\nb = Pt(-0.8, 0.0)\nc = Pt(0.8, 0.0)\ni = Incenter(a, b, c)\nd = Foot(i, b, c)", "a b c i d",
    "eqangle a b a i a i a c, eqangle b c b i b i b a, coll b c d, perp i d b c", ["cong b d d c", "coll a i d"], ["trap", "trap"])
add("g14", "trap", "PC^2 = PA.PB only because C was drawn at the tangent point",
    "o = Pt(0.0, 0.0)\nr = Pt(1.0, 0.0)\np = Pt(2.0, 0.0)\nu = Pt(0.0, 0.5)\nc = OnCircle(o, r, 60)\na = LC(p, u, o, r, 1)\nb = LC(p, u, o, r, 0)",
    "o r p u c a b", "cong o c o r, cong o a o r, cong o b o r, coll p a b", ["eqratio p a p c p c p b"], ["trap"])
add("g15", "trap", "AF = r only because the drawn angle A is right",
    "a = Pt(0.0, 0.0)\nb = Pt(1.2, 0.0)\nc = Pt(0.0, 0.9)\ni = Incenter(a, b, c)\ne = Foot(i, c, a)\nf = Foot(i, a, b)", "a b c i e f",
    "eqangle a b a i a i a c, eqangle b c b i b i b a, coll c a e, perp i e c a, coll a b f, perp i f a b", ["cong a f f i"], ["trap"])
add("g16", "trap", "Equal tangents only because P was drawn on the perpendicular bisector of the centres (equal circles)",
    "o1 = Pt(0.0, 0.0)\nr1 = Pt(0.6, 0.0)\no2 = Pt(2.0, 0.0)\nr2 = Pt(2.6, 0.0)\np = Pt(1.0, 1.5)\nt1 = Tangent(p, o1, r1, 0)\nt2 = Tangent(p, o2, r2, 1)",
    "o1 r1 o2 r2 p t1 t2", "cong o1 t1 o1 r1, perp o1 t1 t1 p, cong o2 t2 o2 r2, perp o2 t2 t2 p", ["cong p t1 p t2"], ["trap"])
add("g17", "reject", "Wrong translation: the touch point is not the midpoint of BC",
    INC, "a b c i d e f", INCF, ["cong b d d c"], ["false"])

if __name__ == "__main__":
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "problems.json")
    json.dump(P, open(out, "w"), indent=1, ensure_ascii=False)
    print(len(P), "problems,", sum(len(p["goals"]) for p in P), "goals ->", out)
