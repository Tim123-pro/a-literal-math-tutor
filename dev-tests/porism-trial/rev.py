import porism,json,itertools,sys,time
from porism.check import statements
from porism.language import Fact,definitions
sys.path.insert(0,'/home/claude/a-literal-math-tutor/dev-tests/geometry-eval')
P=json.load(open('/home/claude/a-literal-math-tutor/dev-tests/geometry-eval/problems.json')); P=P if isinstance(P,list) else P['problems']
co=json.load(open('/tmp/h2h/coords.json'))
D=["on_line","on_pline","on_tline","on_bline","on_circle","on_dia","on_circum","eqdistance","angle_bisector","angle_mirror","on_aline","on_aline2","eqangle3","eqangle2","eqratio6","lc_tangent"]
def F(s):
    t=s.split(); 
    if t[0]=="rconst": n=tuple(int(v) for v in t[5].split('/')) if '/' in t[5] else (int(t[5]),1); return Fact(t[0],tuple(t[1:5]),n)
    if t[0] in("aconst","acompute"): return None
    return Fact(t[0],tuple(t[1:]),())
defs=definitions()
def forms(f):
    S=statements(f); return S
def eqf(a,b): return len(a)==len(b)==1 and any(x.same_as(y) for x in a[0] for y in b[0])
def locus(f,x):
    pts=[p for p in dict.fromkeys(f.args) if p!=x]; S=statements(f)
    for d in D:
        q=defs[d]
        if len(q.facts)!=1 or q.made!=("x",): continue
        h=q.facts[0].split()
        if h[0]!=f.predicate: continue
        for a in itertools.product(pts,repeat=len(q.params)-1):
            m=dict(zip(q.params,(x,)+a)) if q.params[0]=="x" else None
            if m is None: continue
            try:
                if eqf(statements(Fact(h[0],tuple(m[z] for z in h[1:]),())),S): return f"{d} {x} "+" ".join(a)
            except Exception: pass
    return None
def tr(p):
    fs=[]
    for s in p["facts"].split(","):
        if not s.split(): continue
        f=F(s.strip())
        if f is None or f.predicate in("rconst",): return None,"ratio/angle number given"
        if f.predicate in("coll","cyclic"):
            base=2 if f.predicate=="coll" else 3
            fs+= [Fact(f.predicate,f.args[:base]+(z,),()) for z in f.args[base:]]
        else: fs.append(f)
    best=None
    def rec(order,left,cl,drop):
        nonlocal best
        if best is not None and drop>=best[0]: return
        if not left: best=(drop,cl); return
        for x in left[:6]:
            kn=set(order)
            mine=[f for f in fs if x in f.args and set(f.args)<=kn|{x}]
            if len(order)<1 and mine: continue
            L=[]; bad=0
            for f in mine:
                key=(str(f),x)
                if key not in cache: cache[key]=locus(f,x)
                if cache[key] and cache[key] not in L: L.append(cache[key])
                elif not cache[key]: bad+=1
            bad+=max(0,len(L)-2); n[0]+=1
            if n[0]>4000: return
            rec(order+[x],[z for z in left if z!=x],cl+[f"{x} = "+(", ".join(L[:2]) if L else f"free {x}")],drop+bad)
    cache={}; n=[0]; rec([],p["points"],[],0)
    return best,None
if __name__=="__main__":
    n=0;dr=0
    out=[]
    for p in P:
        b,why=tr(p)
        for g in range(len(p["goals"])):
            gs=p["goals"][g]; G=F(gs)
            r=dict(id=p["id"],goal=gs,expect=p["expect"][g],level=p["level"])
            if b is None or G is None: r["skip"]=why or "angle value asked" 
            else:
                t="; ".join(b[1])+" ? "+(gs if G.predicate!="rconst" else f"rconst {' '.join(G.args)} {G.numbers[0]} {G.numbers[1]}")
                r["dropped"]=b[0]; r["text"]=t; t0=time.time()
                try:
                    R=porism.solve(t,attempts=4000,at={k:tuple(v) for k,v in co.get(p["id"],{}).items()} or None); r["st"]=R.status
                    if R.proved:
                        try: porism.check(R.proof); r["checked"]=True
                        except Exception as e: r["checked"]=str(e)[:80]
                except Exception as e: r["st"]="error "+str(e)[:100]
                r["s"]=round(time.time()-t0,2)
            out.append(r)
    json.dump(out,open('/tmp/h2h/rev.json','w'),indent=0)
    import collections
    print("goals",len(out),"skipped",collections.Counter(r["skip"] for r in out if "skip" in r))
    print(collections.Counter((r["expect"],r["st"][:30],r["dropped"]>0,str(r.get("checked"))) for r in out if "st" in r))
    for r in out:
        if "st" in r and not(r["expect"]=="true" and r["st"]=="proved"): print(r["id"],r["level"],r["goal"],r["expect"],r["st"],"dropped",r["dropped"],r["s"])
