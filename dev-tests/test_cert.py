import json, alg_runner as A
def go(name, job):
    r = A.run(job); print("%-22s %-18s %-14s %s %s" % (name, r["status"], r.get("cert_status"), r.get("cert_method") or "", r.get("cert_message") or r.get("cert_cover") or ""))
    return r
# Nesbitt  a/(b+c)+... >= 3/2  over positive a,b,c
nes = "a/(b+c)+b/(c+a)+c/(a+b)-Rational(3,2)"
dom = {"a":[0.05,3],"b":[0.05,3],"c":[0.05,3]}
go("Nesbitt", {"params":["a","b","c"],"domain":dom,"model":"from sympy import Rational","goal":nes,"kind":"inequality","seconds":30,
     "cert":{"vars":["x","y","z"],"subs":{"a":"x","b":"y","c":"z"}}})
# Schur t=1: a(a-b)(a-c)+... >=0
go("Schur", {"params":["a","b","c"],"domain":dom,"model":"","goal":"a*(a-b)*(a-c)+b*(b-a)*(b-c)+c*(c-a)*(c-b)","kind":"inequality","seconds":30,
     "cert":{"vars":["x","y","z"],"subs":{"a":"x","b":"y","c":"z"}}})
# triangle: abc >= (a+b-c)(b+c-a)(c+a-b) with Ravi
tri = "a*b*c-(a+b-c)*(b+c-a)*(c+a-b)"
go("Ravi triangle", {"params":["a","b","c"],"domain":dom,"model":"","goal":tri,"kind":"inequality","seconds":30,
     "cert":{"vars":["x","y","z"],"subs":{"a":"y+z","b":"z+x","c":"x+y"}}})
# false inequality must not be certified
go("false (a-b)>=0", {"params":["a","b"],"domain":{"a":[0.1,2],"b":[0.1,2]},"model":"","goal":"a-b","kind":"inequality","seconds":10,
     "cert":{"vars":["x","y"],"subs":{"a":"x","b":"y"}}})
# true but certificate can't show (needs AM-GM style with sqrt)  -> holds_numerically / failed
go("AM-GM 2 vars", {"params":["a","b"],"domain":{"a":[0.1,2],"b":[0.1,2]},"model":"","goal":"(a+b)/2-sqrt(a*b)","kind":"inequality","seconds":10,
     "cert":{"vars":["x","y"],"subs":{"a":"x**2","b":"y**2"}}})
# wrong rewritten expr is caught
go("mismatch", {"params":["a","b"],"domain":{"a":[0.1,2],"b":[0.1,2]},"model":"","goal":"a**2+b**2-2*a*b","kind":"inequality","seconds":10,
     "cert":{"vars":["x","y"],"subs":{"a":"x","b":"y"},"expr":"x**2+y**2"}})
# Euler R >= 2r in sides via Ravi: R-2r = abc/(4K) - 4K/(a+b+c) ; 16K^2=(a+b+c)(-a+b+c)(a-b+c)(a+b-c)
go("Euler R>=2r (Ravi)", {"params":["a","b","c"],"domain":dom,"model":"K=sqrt((a+b+c)*(-a+b+c)*(a-b+c)*(a+b-c))/4","goal":"a*b*c/(4*K)-4*K/(a+b+c)","kind":"inequality","seconds":30,
     "cert":{"vars":["x","y","z"],"subs":{"a":"y+z","b":"z+x","c":"x+y"}}})
# Ravi on a real triangle model (coordinates; non-triangles give no value)
tri_model = """
A = P(0, 0); B = P(c, 0)
xC = (b**2 + c**2 - a**2) / (2*c); C = P(xC, sqrt(b**2 - xC**2))
"""
go("Ravi on triangle model", {"params":["a","b","c"],"domain":dom,"model":tri_model,"points":["A","B","C"],"goal":"dist(B,C)*dist(C,A)*dist(A,B)-(a+b-c)*(b+c-a)*(c+a-b)","kind":"inequality","seconds":30,
     "cert":{"vars":["x","y","z"],"subs":{"a":"y+z","b":"z+x","c":"x+y"}}})
