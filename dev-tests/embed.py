"""Embed (or refresh) the engine Python files inside the page."""
import re
p = '/home/claude/math-path-tutor.html'
s = open(p).read()
for name in ["guard.py", "solver.py", "alg_runner.py", "bash_engine.py", "ag_runner.py"]:
    src = open('/home/claude/ag2src/' + name).read()
    assert '</script' not in src.lower()
    pat = re.compile(r'(<script type="text/plain" data-pyfile="%s">)(.*?)(</script>)' % re.escape(name), re.S)
    if pat.search(s):
        s = pat.sub(lambda m: m.group(1) + "\n" + src + m.group(3), s, count=1)
    else:
        anchor = '<script type="text/plain" data-pyfile="alg_runner.py">'
        assert anchor in s
        s = s.replace(anchor, '<script type="text/plain" data-pyfile="%s">\n%s</script>\n%s' % (name, src, anchor), 1)
    print("embedded", name, len(src))
open(p, 'w').write(s)
