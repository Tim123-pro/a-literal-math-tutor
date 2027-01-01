"""Same-sign roots, opposite signs with a leading coefficient in m, and |x1 - x2| = k, against a plain numeric decision."""
# engine additions against a plain numeric decision, m on a fine grid + the answer's own points
import sys,json,random; sys.path.insert(0,__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)),'../engine-src'))
import alg_runner, sympy as sp
R=random.Random(11); n=bad=ref=0
for i in range(320):
    kind=("same2","opposite","rel","rel_distinct")[i%4]; a=lambda k:R.randint(-k,k)
    if kind=="opposite": A="(%d*m+%d)"%(R.choice([1,-1,2,3]),a(4)) 
    else: A=str(R.choice([1,1,1,2,-1]))
    B="(%d*m+%d)"%(a(2),a(6)); C="(%d*m**2+%d*m+%d)"%(R.choice([0,0,1]),R.choice([1,-1,2,-3]),a(6))
    k=R.choice(["1","2","3","5","0","sqrt(5)","2*sqrt(3)"])
    p=dict(part="",type="param",cond=kind,var="x",param="m",eq="%s*x**2+%s*x+%s = 0"%(A,B,C))
    if kind.startswith("rel"): p["rel"]="Abs(p-q) = "+k
    r=json.loads(alg_runner.run_json(json.dumps(dict(mode="routine",parts=[p],lang="vi",seconds=15))))
    if r["status"]!="solved": ref+=1; continue
    n+=1; m=sp.Symbol('m',real=True); s=sp.sympify(r["parts"][0]["answer"]["value"])
    f=[sp.lambdify(m,sp.sympify(t,locals={'m':m}),'mpmath') for t in (A,B,C)]
    def truth(v,tol=1e-9):
        x,y,z=[float(g(v)) for g in f]; 
        if abs(x)<1e-12: return False
        d=y*y-4*x*z
        if kind=="opposite": return x*z<0
        if kind=="same2": return d>0 and z/x>0
        if d<-tol: return False
        if kind=="rel_distinct" and d<tol: return False
        return abs(max(d,0)**.5/abs(x)-float(sp.sympify(k)))<1e-6
    if kind.startswith("rel"):
        # exact solutions of D/a^2=k^2 by numpy roots
        import numpy as np
        D=sp.Poly(sp.expand(sp.sympify(B,locals={'m':m})**2-4*sp.sympify(A)*sp.sympify(C,locals={'m':m})-sp.sympify(k)**2*sp.sympify(A)**2),m)
        if D.degree()<1: continue
        rt={round(float(z.real),5) for z in np.roots([float(c) for c in D.all_coeffs()]) if abs(z.imag)<1e-6}
        rt={v for v in rt if not (kind=="rel_distinct" and k=="0")}
        ok={round(float(v),5) for v in s}==rt if isinstance(s,(sp.FiniteSet,type(sp.S.EmptySet))) else False
        ok=ok or (len(rt)==len(set(s)) and all(min(abs(float(v)-w) for w in rt)<1e-3 for v in s))
    else:
        ok=all(bool(s.contains(sp.Rational(v,7)+sp.Rational(1,1013)))==truth(v/7+1/1013) for v in range(-140,141))
    if not ok: bad+=1; print("BAD",p,r["parts"][0]["answer"])
print("solved",n,"refused",ref,"bad",bad)
sys.exit(1 if bad else 0)
