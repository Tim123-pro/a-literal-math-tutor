"""Build a test page: the real page + a scenario + the mock harness, with local copies of the CDN libraries."""
import sys, json
page = open('/home/claude/math-path-tutor.html').read()
harness = open('/home/claude/tests/harness.js.html').read()
def build(name, scenario_js):
    s = page
    s = s.replace('<script async src="https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-svg.js"></script>', '<script async src="t/node_modules/mathjax/es5/tex-svg.js"></script>')
    libs = ('<script src="https://cdnjs.cloudflare.com/ajax/libs/marked/12.0.2/marked.min.js"></script>\n'
            '<script src="https://cdnjs.cloudflare.com/ajax/libs/dompurify/3.1.6/purify.min.js"></script>\n'
            '<script src="https://cdn.jsdelivr.net/npm/mathjs@11.8.0/lib/browser/math.js"></script>')
    assert libs in s
    local = ('<script src="t/node_modules/marked/marked.min.js"></script>\n<script src="t/node_modules/dompurify/dist/purify.min.js"></script>\n'
             '<script src="t/node_modules/mathjs/lib/browser/math.js"></script>')
    s = s.replace(libs, "<script>window.__SCENARIO = " + scenario_js + ";</script>\n" + harness + "\n" + local)
    s = s.replace("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js", "t/node_modules/jspdf/dist/jspdf.umd.min.js")
    s = s.replace("https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js", "t/node_modules/html2canvas/dist/html2canvas.min.js")
    s = s.replace("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js", "t/node_modules/pdfjs-dist/build/pdf.min.js")
    s = s.replace("https://cdn.jsdelivr.net/npm/mammoth@1.9.0/mammoth.browser.min.js", "t/node_modules/mammoth/mammoth.browser.min.js")
    s = s.replace("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js", "t/node_modules/pdfjs-dist/build/pdf.worker.min.js")
    open('/home/claude/' + name, 'w').write(s)
if __name__ == "__main__":
    build(sys.argv[1], open(sys.argv[2]).read())
