import json, time
from alg_runner import run

def show(name, job):
    t = time.time()
    r = run(job)
    keep = {k: r[k] for k in ("status", "symbolic", "value_exact", "value_float", "min", "argmin", "equality", "message", "curve", "center", "radius", "counterexample") if k in r}
    print("%-26s %5.2fs %s" % (name, time.time() - t, json.dumps(keep, ensure_ascii=False)[:230]))

tri = "B = P(0, 0)\nC = P(1, 0)\nA = P(p, q)\n"
dom = {"p": [-1, 2], "q": [0.2, 2]}
show("median length (identity)", {"params": ["p", "q"], "domain": dom, "model": tri + "M = mid(B, C)", "kind": "identity",
      "goal": "dist2(A, M) - (2*dist2(A, B) + 2*dist2(A, C) - dist2(B, C))/4", "points": ["A", "B", "C", "M"]})
show("law of cosines (identity)", {"params": ["p", "q"], "domain": dom, "model": tri, "kind": "identity",
      "goal": "dist2(B, C) - (dist2(A, B) + dist2(A, C) - 2*dist(A, B)*dist(A, C)*cos_angle(B, A, C))"})
show("area in square (value)", {"params": ["t"], "domain": {"t": [0, 1]}, "kind": "value",
      "model": "A = P(0,0)\nB = P(1,0)\nC = P(1,1)\nD = P(0,1)\nX = onseg(D, C, t)", "goal": "area_abs(A, B, X)"})
show("equilateral area (value)", {"params": [], "kind": "value", "model": "A = P(0,0)\nB = P(2,0)\nC = rotdeg(B, A, 60)", "goal": "area_abs(A, B, C)"})
show("Euler R >= 2r (inequality)", {"params": ["p", "q"], "domain": dom, "kind": "inequality",
      "model": tri + "O = circumcenter(A, B, C)\nR = dist(O, A)\nr = 2*area_abs(A, B, C)/(dist(A,B)+dist(B,C)+dist(C,A))",
      "goal": "R - 2*r", "points": ["A", "B", "C", "O"]})
show("false claim (identity)", {"params": ["p", "q"], "domain": dom, "model": tri + "M = mid(B, C)", "kind": "identity", "goal": "dist2(A, M) - dist2(A, B)"})
show("false inequality", {"params": ["p", "q"], "domain": dom, "model": tri, "kind": "inequality", "goal": "dist(A, B) - dist(A, C)"})
show("chord midpoints (locus)", {"params": ["t"], "domain": {"t": [-6, 6]}, "kind": "locus", "locus_point": "M", "move": "t",
      "model": "O = P(0, 0)\nA = P(1, 0)\nX = on_circle(O, 1, t)\nM = mid(A, X)", "goal": "0", "points": ["O", "A", "X", "M"]})
