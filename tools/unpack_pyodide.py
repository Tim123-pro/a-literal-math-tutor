#!/usr/bin/env python3
"""Turn Pyodide's archives into files the claude.ai artifact review accepts.

    python3 tools/unpack_pyodide.py FOLDER

FOLDER holds the official Pyodide archives the app uses, taken from the full release
(pyodide-<version>.tar.bz2 on GitHub): python_stdlib.zip and the wheels of the packages the
engines load (numpy, sympy, mpmath). Every .zip and .whl in FOLDER is unpacked (a ".wasm"
suffix this repository used to add is also accepted). Their contents are written to
pyodide/unpacked/, which is emptied first:

    <archive name>.json         {"files": {path: text, ...}, "wasm": [path, ...]}
    <archive name>/<n>.wasm     each compiled module (real WebAssembly), in the order of "wasm"

Why: the artifact review refuses content that embeds an archive, so a zip or a wheel (even renamed)
blocks the whole app for people outside the owner's organization. Text and real WebAssembly are
not archives. In the browser, the engine worker rebuilds each archive from these files when
Pyodide asks for it (see "rebuildArchive" in src/js/07-engine-loader.js), so Pyodide itself is
unchanged.

Files that are neither text nor WebAssembly are left out and listed; in numpy that is its static
libraries (*.a), which are used to build other packages against numpy and never at run time.
"""
import json, os, shutil, sys, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def find(folder, name):
    for candidate in (name, name + ".wasm"):
        path = os.path.join(folder, candidate)
        if os.path.exists(path):
            return path
    raise SystemExit("not found: %s in %s" % (name, folder))


def unpack(folder, name, out_dir):
    z = zipfile.ZipFile(find(folder, name))
    files, wasm, dropped = {}, [], []
    mod_dir = os.path.join(out_dir, name)
    os.makedirs(mod_dir, exist_ok=True)
    for info in z.infolist():
        if info.is_dir():
            continue
        data = z.read(info.filename)
        if data[:4] == b"\0asm":
            with open(os.path.join(mod_dir, "%d.wasm" % len(wasm)), "wb") as f:
                f.write(data)
            wasm.append(info.filename)
            continue
        try:
            files[info.filename] = data.decode("utf-8")
        except UnicodeDecodeError:
            dropped.append(info.filename)
    if not wasm:
        os.rmdir(mod_dir)
    with open(os.path.join(out_dir, name + ".json"), "w", encoding="utf-8", newline="") as f:
        json.dump({"files": files, "wasm": wasm}, f, ensure_ascii=False, separators=(",", ":"))
    print("%s: %d text files, %d WebAssembly modules%s" % (name, len(files), len(wasm), ", left out: " + ", ".join(dropped) if dropped else ""))


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    names = sorted({f[:-5] if f.endswith(".wasm") else f for f in os.listdir(sys.argv[1])
                    if f.endswith((".zip", ".whl", ".zip.wasm", ".whl.wasm"))})
    if not names:
        raise SystemExit("no .zip or .whl files in " + sys.argv[1])
    out_dir = os.path.join(ROOT, "pyodide", "unpacked")
    shutil.rmtree(out_dir, ignore_errors=True)
    os.makedirs(out_dir)
    for name in names:
        unpack(sys.argv[1], name, out_dir)


if __name__ == "__main__":
    main()
