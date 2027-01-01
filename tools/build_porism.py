#!/usr/bin/env python3
"""Build porism/porism.wasm (the geometry prover the page loads) from vendor/porism.

    pip install ziglang==0.17.1        a C compiler that knows WebAssembly; the version decides the bytes
    python3 tools/build_porism.py      write porism/porism.wasm
    python3 tools/build_porism.py --check    exit 1 if the file in the repository is not what the sources give

vendor/porism/engine/ holds porism's own files, unchanged (commit and hashes in vendor/porism/README.md);
vendor/porism/app.c is ours. The sources are copied to an empty folder first, so the path of the repository can't
change the result.
"""
import hashlib, os, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC, OUT = os.path.join(ROOT, "vendor", "porism"), os.path.join(ROOT, "porism", "porism.wasm")
ZIG = "0.17.1"
FLAGS = ("-O3 -flto -s -ffp-contract=off -mcpu=generic+bulk_memory+sign_ext+nontrapping_fptoint "
         "-target wasm32-wasi -mexec-model=reactor -Wl,--strip-all -Iengine "
         "app.c engine/problem.c engine/proof.c engine/rules.c engine/sketch.c engine/system.c").split()

def compile_to(out):
    got = subprocess.run([sys.executable, "-m", "ziglang", "version"], capture_output=True, text=True).stdout.strip()
    if got != ZIG: sys.exit("needs ziglang %s (pip install ziglang==%s), found %r" % (ZIG, ZIG, got))
    with tempfile.TemporaryDirectory() as tmp:
        shutil.copytree(SRC, os.path.join(tmp, "src"))
        subprocess.run([sys.executable, "-m", "ziglang", "cc", *FLAGS, "-o", "porism.wasm"], check=True, cwd=os.path.join(tmp, "src"))
        shutil.copy(os.path.join(tmp, "src", "porism.wasm"), out)

def digest(p): return hashlib.sha256(open(p, "rb").read()).hexdigest()

if __name__ == "__main__":
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    if "--check" in sys.argv:
        with tempfile.TemporaryDirectory() as tmp:
            new = os.path.join(tmp, "new.wasm"); compile_to(new)
            if digest(new) != digest(OUT): sys.exit("porism/porism.wasm is not what vendor/porism gives")
        print("porism/porism.wasm is up to date")
    else:
        compile_to(OUT); print("porism/porism.wasm: %d bytes, sha256 %s" % (os.path.getsize(OUT), digest(OUT)))
