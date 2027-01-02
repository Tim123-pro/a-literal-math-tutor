import sys,json,time; sys.path.insert(0,'/home/claude/a-literal-math-tutor/dev-tests/geometry-eval')
from run_native import Native
eng=Native('/home/claude/a-literal-math-tutor/engine-src'); P=json.load(open('/tmp/h2h/theirs.json')); k=int(sys.argv[1]); out=[]
for i,p in enumerate(P):
    if i%2!=k or 'skip' in p: continue
    base={"construction":p["construction"],"points":p["points"],"facts":p["facts"]}; t=time.time()
    c,_=eng.call("ag_runner",dict(base,goal=p["goals"][0],mode="claims",claims=p["goals"],aux=[],closure_seconds=60))
    st=c.get("status"); by=None
    if st=="checked":
        st=c["results"][0]; by="ddar" if st=="follows" else None
        if not by and st not in("false",):
            r,_=eng.call("ag_runner",dict(base,goal=p["goals"][0],mode="auto",aux=[],seconds=45)); st=r.get("status"); by="aux" if st=="proven" else None
    print(json.dumps(dict(id=p["id"],src=p["src"],by=by,st=st,msg=str(c.get("message"))[:120],s=round(time.time()-t,1),porism=p["porism"])),flush=True)
