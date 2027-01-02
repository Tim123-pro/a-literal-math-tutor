# their problems -> our format (coordinates from porism's own diagram, facts from the constructions)
import porism,json,sys
from porism.language import read_problems
def fact(f):
    p=list(f.args); n=f.numbers; k=f.predicate
    if k=="rconst": return f"rconst {' '.join(p)} {n[0]}/{n[1]}"
    if k=="aconst": return None if True else ""
    if k=="midp": return f"coll {' '.join(p)}, cong {p[0]} {p[1]} {p[0]} {p[2]}"
    return f"{k} {' '.join(p)}"
out=[]
for src,path,lim in (("imo30","data/imo_ag_30.txt",30),("imo95","data/held_out/imo_95.txt",95)):
    ps=read_problems(path)
    if src=="imo95": ps=ps[::3]
    for name,text in ps[:lim]:
        P=porism.parse(text); r=porism.solve(text,attempts=2000)
        xy=(r.proof or {}).get("points")
        if not xy: out.append(dict(id=name,src=src,skip="no diagram",porism=r.status,text=text)); continue
        fs=[fact(f) for f in P.facts()]; 
        if any(x is None for x in fs) or P.goal.predicate in("simtri","contri"): out.append(dict(id=name,src=src,skip="angle constant",porism=r.status,text=text)); continue
        nm={p:p for p in P.points}
        out.append(dict(id=name,src=src,points=P.points,construction="\n".join(f"{p} = Pt({xy[p][0]!r}, {xy[p][1]!r})" for p in P.points),
            facts=", ".join(dict.fromkeys(fs)),goals=[fact(P.goal)],porism=r.status,text=text))
json.dump(out,open("/tmp/h2h/theirs.json","w")); print(len(out),sum('skip' in o for o in out))
