#!/usr/bin/env python3
"""Assemble HTML builds from the source files.

    python3 tools/build.py                         write index.html (claude, default)
    python3 tools/build.py --check                 exit 1 if index.html is out of date
    python3 tools/build.py --provider gemini-api   write gemini/index.html
    python3 tools/build.py --provider gemini-byok  write gemini/byok.html
    python3 tools/build.py --provider gemini-canvas write gemini/canvas.html
    python3 tools/build.py --provider gemini-api --check
    python3 tools/build.py --all [--check]         build/check claude, gemini-api, and gemini-byok

The template is src/page.html. Markers replaced:
    {{include:PATH}}        the file at PATH (relative to the repository root), byte for byte
    {{include-all:DIR/}}    every file in DIR, in name order (src/js/00-platform.js, 01-core.js, ...)
    {{provider-adapter}}    the adapter file in src/platform/<provider>.js
    {{provider-models}}     JSON contents of gemini/models.json (or null for claude)
    //<gemini> ... //</gemini>   script lines kept in the Gemini builds and left out of the Claude build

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
        "head": "",
        "sw": None,
        "brand": "Claude",
        "save_usage_desc": (
            "When you pick Opus or Fable, small jobs (reading your background, extra practice, "
            "grading your answers, listing proof steps for the engine) go to Sonnet 5.5. Solving and "
            "checking always use your chosen model; planning does too, except after a Fast-mode solve. "
            "Fast mode itself always uses Sonnet 5.5 with low effort."
        ),
        "account_hint": (
            "Runs on your own Claude account. If your plan doesn't include the model you pick, the "
            "closest one answers and the page tells you. A run takes several minutes because every "
            "solution is checked and every theorem is built step by step."
        ),
    },
    "gemini-api": {
        "adapter": "src/platform/gemini-api.js",
        "models": "gemini/models.json",
        "output": "gemini/index.html",
        "head": (
            '<link rel="manifest" href="/manifest.webmanifest">\n'
            '<link rel="icon" type="image/svg+xml" href="/icon.svg">\n'
            '<meta name="theme-color" content="#1f5c4e">\n'
        ),
        "sw": ("src/platform/sw.js", "gemini/sw.js"),
        "brand": "Gemini",
        "save_usage_desc": (
            "When you pick Strongest available, Carbon, Neon or a Pro model, small jobs (reading your "
            "background, extra practice, grading your answers, listing proof steps for the engine) go to "
            "a fast model (Helium, Hydrogen or Flash). Solving and checking always use your chosen model; "
            "planning does too, except after a Fast-mode solve. Fast mode itself always uses the fast "
            "model with low effort."
        ),
        "account_hint": (
            "Runs on the Gemini API server with built-in daily usage limits. The math engines run "
            "locally in your browser and verify solutions independently of Gemini. A run takes "
            "several minutes because every solution is checked and every theorem is built step by step."
        ),
    },
    "gemini-byok": {
        "adapter": "src/platform/gemini-byok.js",
        "base_adapter": "src/platform/gemini-api.js",
        "models": "gemini/models.json",
        "output": "gemini/byok.html",
        "head": (
            "<script>\n"
            'const apiKey = ""; // Provided automatically at runtime\n'
            "window.__CANVAS_API_KEY = apiKey;\n"
            "</script>\n"
        ),
        "sw": None,
        "brand": "Gemini",
        "save_usage_desc": (
            "When you pick Strongest available, Carbon, Neon or a Pro model, small jobs (reading your "
            "background, extra practice, grading your answers, listing proof steps for the engine) go to "
            "a fast model (Helium, Hydrogen or Flash). Solving and checking always use your chosen model; "
            "planning does too, except after a Fast-mode solve. Fast mode itself always uses the fast "
            "model with low effort."
        ),
        "account_hint": (
            "Runs on your own Gemini account. If your plan doesn't include the model you pick, the "
            "closest one answers and the page tells you. A run takes several minutes because every "
            "solution is checked and every theorem is built step by step."
        ),
    },
    "gemini-canvas": {
        "adapter": "src/platform/gemini-canvas.js",
        "models": "gemini/models.json",
        "output": "gemini/canvas.html",
        "head": "",
        "sw": None,
        "brand": "Gemini",
        "save_usage_desc": (
            "When you pick Strongest available, Carbon, Neon or a Pro model, small jobs (reading your "
            "background, extra practice, grading your answers, listing proof steps for the engine) go to "
            "a fast model (Helium, Hydrogen or Flash). Solving and checking always use your chosen model; "
            "planning does too, except after a Fast-mode solve. Fast mode itself always uses the fast "
            "model with low effort."
        ),
        "account_hint": (
            "Runs inside Gemini Canvas. A run takes several minutes because every solution is "
            "checked and every theorem is built step by step."
        ),
    },
}


MODELS_JS = "src/platform/gemini-models.js"


def read_app_version():
    core = read("src/js/01-core.js")
    m = re.search(r'const\s+APP_VERSION\s*=\s*"([^"]+)"', core)
    if not m:
        raise SystemExit("build: could not find APP_VERSION in src/js/01-core.js")
    return m.group(1)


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
    if spec.get("base_adapter"):
        base_text = read(spec["base_adapter"])
        if "</script" in base_text.lower():
            raise SystemExit("build: %s contains '</script'" % spec["base_adapter"])
        adapter_text = (
            "  const createGeminiApiPlatform = (fetch) => {\n"
            + base_text
            + "\n    return createPlatform;\n  };\n"
            + adapter_text
        )
    if spec["models"]:
        adapter_text = read(MODELS_JS) + adapter_text   # the model catalogue, shared with gemini/server/server.js
    if "</script" in adapter_text.lower():
        raise SystemExit("build: %s contains '</script'" % spec["adapter"])

    if spec["models"]:
        models_obj = json.loads(read(spec["models"]))
        models_json = json.dumps(models_obj, ensure_ascii=False)
    else:
        models_json = "null"

    out = out.replace("{{provider-head}}", spec.get("head", ""))
    # Script lines between //<gemini> and //</gemini> belong to the Gemini builds only
    if provider == "claude":
        out = re.sub(r"[ \t]*//<gemini>[^\n]*\n.*?//</gemini>[^\n]*\n", "", out, flags=re.S)
    else:
        out = re.sub(r"[ \t]*//</?gemini>[^\n]*\n", "", out)
    # Gemini-api-only markup (first-run screen, About note) is left out of Claude and gemini-byok builds
    if provider != "gemini-api":
        out = re.sub(r"[ \t]*<!--gemini-only-->.*?<!--/gemini-only-->(?:\r?\n)?", "", out, flags=re.S)
    else:
        out = out.replace("<!--gemini-only-->", "").replace("<!--/gemini-only-->", "")
    # BYOK-only markup (the one "Your Gemini API key" block in Settings) is included only in gemini-byok
    if provider != "gemini-byok":
        out = re.sub(r"[ \t]*<!--byok-only-->.*?<!--/byok-only-->(?:\r?\n)?", "", out, flags=re.S)
    else:
        out = out.replace("<!--byok-only-->", "").replace("<!--/byok-only-->", "")
        # Keep gemini-byok Settings layout identical to Claude (no extra #deviceBackupBar below Settings)
        out = re.sub(r'[ \t]*<div id="deviceBackupBar" hidden>.*?(?=[ \t]*<p class="footnote" id="appVersion">)', "", out, flags=re.S)
    out = out.replace("{{brand}}", spec.get("brand", "Claude"))
    out = out.replace("{{setSaveUsageDesc}}", spec.get("save_usage_desc", ""))
    out = out.replace("{{setAccountHint}}", spec.get("account_hint", ""))
    out = out.replace("{{provider-models}}", models_json)
    out = out.replace("{{provider-adapter}}", adapter_text)
    return out


def write_or_check(rel_target, expected, check, provider):
    target = os.path.join(ROOT, rel_target)
    current = read(rel_target) if os.path.exists(target) else None
    if check:
        if current != expected:
            sys.exit("%s is out of date: edit the files in src/ and engine-src/, then run python3 tools/build.py --provider %s" % (rel_target, provider))
        print("%s is up to date" % rel_target)
        return
    os.makedirs(os.path.dirname(target) or ROOT, exist_ok=True)
    with open(target, "w", encoding="utf-8", newline="") as f:
        f.write(expected)
    print("wrote %s (%d lines)" % (rel_target, expected.count("\n")))


def run_one(provider, check):
    spec = PROVIDERS[provider]
    out = build(provider)
    write_or_check(spec["output"], out, check, provider)
    if spec.get("sw"):
        src_sw, out_sw = spec["sw"]
        sw_text = read(src_sw).replace("{{app-version}}", read_app_version())
        write_or_check(out_sw, sw_text, check, provider)


def main():
    ap = argparse.ArgumentParser(description="Build Math Path Tutor HTML for a target provider.")
    ap.add_argument("--provider", default="claude", choices=list(PROVIDERS.keys()), help="Target provider (default: claude)")
    ap.add_argument("--check", action="store_true", help="Exit 1 if output is out of date without writing")
    ap.add_argument("--all", action="store_true", help="Build or check claude, gemini-api, and gemini-byok")
    args = ap.parse_args()
    targets = ["claude", "gemini-api", "gemini-byok"] if args.all else [args.provider]
    for p in targets:
        run_one(p, args.check)


if __name__ == "__main__":
    main()
