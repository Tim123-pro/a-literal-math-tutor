#!/usr/bin/env python3
"""Assemble index.html from the source files.

    python3 tools/build.py           write index.html
    python3 tools/build.py --check   exit 1 if index.html is out of date (nothing is written)

The template is src/page.html. Two markers are replaced, each exactly where it stands:
    {{include:PATH}}        the file at PATH (relative to the repository root), byte for byte
    {{include-all:DIR/}}    every file in DIR, in name order (src/js/01-core.js, 02-runs.js, ...)

src/js/*.js are consecutive pieces of ONE script (the app runs inside a single function, so
the pieces share its scope). They are not standalone modules: keep the number prefixes, and
check the whole script with `python3 tools/build.py && node --check` on the assembled page.
engine-src/*.py are the Python engines; they are embedded as <script data-pyfile> blocks.
"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8", newline="") as f:
        return f.read()

def build():
    page = read("src/page.html")
    def one(m):
        kind, path = m.group(1), m.group(2)
        if kind == "include":
            text = read(path)
        else:
            folder = os.path.join(ROOT, path)
            text = "".join(read(os.path.join(path, n)) for n in sorted(os.listdir(folder)) if not n.startswith("."))
        if "</script" in text.lower():
            # every included file sits inside a <style> or <script> block, which this would close early
            raise SystemExit("build: %s contains '</script' (write it as '<\\/script')" % path)
        return text
    return re.sub(r"\{\{(include|include-all):([^}]+)\}\}", one, page)

def main():
    out = build()
    target = os.path.join(ROOT, "index.html")
    current = read("index.html") if os.path.exists(target) else None
    if "--check" in sys.argv:
        if current != out:
            i = next((i for i, (a, b) in enumerate(zip(current or "", out)) if a != b), min(len(current or ""), len(out)))
            print("DEBUG current=%d expected=%d first_diff=%d" % (len(current or ""), len(out), i))
            print("DEBUG current=%r" % (current[max(0, i-80):i+120] if current else None))
            print("DEBUG expected=%r" % out[max(0, i-80):i+120])
            sys.exit("index.html is out of date: edit the files in src/ and engine-src/, then run python3 tools/build.py")
        print("index.html is up to date")
        return
    with open(target, "w", encoding="utf-8", newline="") as f:
        f.write(out)
    print("wrote index.html (%d lines)" % out.count("\n"))

if __name__ == "__main__":
    main()

# temporary CI diagnostic trigger
