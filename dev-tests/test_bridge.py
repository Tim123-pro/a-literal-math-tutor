"""Tests for ag_runner.py against the AlphaGeometry 2 engine."""
import sys
sys.path.insert(0, "repo")
from ag_runner import run

job = {
    "construction": "a = Pt(0.13, 0.91)\nb = Pt(-0.62, -0.18)\nc = Pt(0.97, -0.21)\nd = Foot(b, a, c)\ne = Foot(c, a, b)\nm = Mid(b, c)",
    "points": ["a", "b", "c", "d", "e", "m"],
    "facts": "coll a c d, perp b d a c, coll a b e, perp c e a b, coll b m c, cong b m m c",
    "goal": "cong m d m e",
}
r = run(job)
print("feet-midpoint:", r["status"], r.get("seconds"), "s")
print("false goal:", run(dict(job, goal="cong m d m a"))["status"])
r3 = run(dict(job, facts=job["facts"] + ", para a b c d"))
print("false fact:", r3["status"], "|", r3["message"][:60])
job4 = {"construction": "a = Pt(0.1,0.2)\nb = Pt(1.3,0.35)\nc = Rotate(b, a, 60)", "points": ["a", "b", "c"],
        "facts": "cong a b a c, cong a b b c", "goal": "acompute a b a c"}
r4 = run(job4)
print("acompute:", r4["status"], r4.get("value_deg"))
print("bad construction:", run(dict(job, construction=job["construction"].replace("Mid(b, c)", "Mid(b, q)")))["status"])
job5 = {
    "construction": "o = Pt(0.03, -0.02)\nr = Pt(1.03, -0.02)\na = OnCircle(o, r, 97)\nb = OnCircle(o, r, 211)\nc = OnCircle(o, r, 331)\np = OnCircle(o, r, 49)\nx = Foot(p, b, c)\ny = Foot(p, c, a)\nz = Foot(p, a, b)",
    "points": ["o", "a", "b", "c", "p", "x", "y", "z"],
    "facts": "cong o a o b, cong o b o c, cong o c o p, coll b c x, perp p x b c, coll c a y, perp p y c a, coll a b z, perp p z a b",
    "goal": "coll x y z",
}
r5 = run(job5)
print("Simson line:", r5["status"], r5.get("seconds"), "s")
