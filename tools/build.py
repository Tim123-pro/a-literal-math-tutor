#!/usr/bin/env python3
"""Assemble HTML builds from the source files.

    python3 tools/build.py                         write index.html (claude, default)
    python3 tools/build.py --check                 exit 1 if index.html is out of date
    python3 tools/build.py --provider gemini-api   write gemini/index.html
    python3 tools/build.py --provider gemini-canvas write gemini/canvas.html
    python3 tools/build.py --provider gemini-api --check
    python3 tools/build.py --all [--check]         build/check claude + gemini-api

The template is src/page.html. Markers replaced:
    {{include:PATH}}        the file at PATH (relative to the repository root), byte for byte
    {{include-all:DIR/}}    every file in DIR, in name order (src/js/00-platform.js, 01-core.js, ...)
    {{provider-adapter}}    the adapter file in src/platform/<provider>.js
    {{provider-models}}     JSON contents of gemini/models.json (or null for claude)

src/js/*.js are consecutive pieces of ONE script (the app runs inside a single function, so
the pieces share its scope). Check the assembled page with `node --check`.
engine-src/*.py are the Python engines; they are embedded as <script data-pyfile> blocks.
"""
import argparse, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PROVIDERS = {
    "claude": {
        "adapter": "src/platform/claude.js",
        "models": None,
        "output": "index.html",
    },
    "gemini-api": {
        "adapter": "src/platform/gemini-api.js",
        "models": "gemini/models.json",
        "output": "gemini/index.html",
    },
    "gemini-canvas": {
        "adapter": "src/platform/gemini-canvas.js",
        "models": "gemini/models.json",
        "output": "gemini/canvas.html",
    },
}


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8", newline="") as f:
        return f.read()


def build(provider="claude"):
    if provider not in PROVIDERS:
        raise SystemExit("build: unknown provider %r (expected one of: %s)" % (provider, ", ".join(PROVIDERS)))
    spec = PROVIDERS[provider]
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

    out = re.sub(r"\{\{(include|include-all):([^}]+)\}\}", one, page)

    adapter_text = read(spec["adapter"])
    if "</script" in adapter_text.lower():
        raise SystemExit("build: %s contains '</script'" % spec["adapter"])

    if spec["models"]:
        models_obj = json.loads(read(spec["models"]))
        models_json = json.dumps(models_obj, ensure_ascii=False)
    else:
        models_json = "null"

    out = out.replace("{{provider-models}}", models_json)
    out = out.replace("{{provider-adapter}}", adapter_text)
    return out


def run_one(provider, check):
    spec = PROVIDERS[provider]
    out = build(provider)
    rel_target = spec["output"]
    target = os.path.join(ROOT, rel_target)
    current = read(rel_target) if os.path.exists(target) else None
    if check:
        if current != out:
            sys.exit("%s is out of date: edit the files in src/ and engine-src/, then run python3 tools/build.py --provider %s" % (rel_target, provider))
        print("%s is up to date" % rel_target)
        return
    os.makedirs(os.path.dirname(target) or ROOT, exist_ok=True)
    with open(target, "w", encoding="utf-8", newline="") as f:
        f.write(out)
    print("wrote %s (%d lines)" % (rel_target, out.count("\n")))


def main():
    ap = argparse.ArgumentParser(description="Build Math Path Tutor HTML for a target provider.")
    ap.add_argument("--provider", default="claude", choices=list(PROVIDERS.keys()), help="Target provider (default: claude)")
    ap.add_argument("--check", action="store_true", help="Exit 1 if output is out of date without writing")
    ap.add_argument("--all", action="store_true", help="Build or check claude and gemini-api")
    args = ap.parse_args()
    targets = ["claude", "gemini-api"] if args.all else [args.provider]
    for p in targets:
        run_one(p, args.check)


if __name__ == "__main__":
    main()
