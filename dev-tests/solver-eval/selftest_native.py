"""Run the app's built-in engine self-test (src/data/selftest-suite.json), algebra cases, natively.
Same pass rule as 14-geometry.js. Usage: python3 selftest_native.py ENGINE_DIR"""
import json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(sys.argv[1]))
import alg_runner
suite = json.load(open(os.path.join(HERE, "..", "..", "src", "data", "selftest-suite.json")))
bad = 0
for t in suite:
    if t["engine"] != "alg": continue
    t0 = time.time()
    r = json.loads(alg_runner.run_json(json.dumps(t["job"])))
    got = [x.get("status") for x in r.get("results") or []]
    ok = r.get("status") == t["expect"] and (not t.get("expect_bash") or got == t["expect_bash"])
    bad += not ok
    print("%-4s %5.1fs %s%s" % ("ok" if ok else "FAIL", time.time() - t0, t["name"][:70], "" if ok else "  expected %s %s, got %s %s %s" % (t["expect"], t.get("expect_bash"), r.get("status"), got, r.get("message", ""))))
print("failures:", bad)
