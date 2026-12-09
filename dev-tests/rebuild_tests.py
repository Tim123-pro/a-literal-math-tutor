"""Rebuild test pages after index.html changes: copy index.html to /home/claude/math-path-tutor.html, then
    python3 rebuild_tests.py test-gw.html test-inj.html ...   (each page keeps its scenario)
e2e_realworker.py needs test-realworker.html built with the scenario  {"routes":[]}; window.__REAL_WORKER = true
and a server:  python3 -m http.server 8770 --directory /home/claude  with the repo's pyodide/ copied to /home/claude/pyodide."""
import sys; sys.path.insert(0, '/home/claude/tests')  # this folder
import build
for name in sys.argv[1:]:
    s = open('/home/claude/' + name, encoding='utf8').read()
    a = s.index('window.__SCENARIO = ') + len('window.__SCENARIO = ')
    scen = s[a:s.index(';</script>', a)]
    build.build(name, scen); print('rebuilt', name, len(scen))
