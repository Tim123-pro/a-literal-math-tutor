import sys,json; sys.path.insert(0,'/home/claude/a-literal-math-tutor/dev-tests/geometry-eval'); sys.path.insert(0,'/home/claude/a-literal-math-tutor/engine-src')
import ag_runner
P=json.load(open('/home/claude/a-literal-math-tutor/dev-tests/geometry-eval/problems.json')); P=P if isinstance(P,list) else P['problems']; o={}
for p in P:
    r=json.loads(ag_runner.run_json(json.dumps(dict(construction=p["construction"],points=p["points"],facts=p["facts"],goal=p["goals"][0],mode="claims",claims=[],aux=[]))))
    if r.get("coords"): o[p["id"]]=r["coords"]
json.dump(o,open('/tmp/h2h/coords.json','w')); print(len(o),str(next(iter(o.values())))[:200])
