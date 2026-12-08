"""Catch code that a change removes by accident.

    python3 tools/check_removed.py BASE HEAD [--allow-many]

Compares the functions defined in src/js/ at BASE and at HEAD (two git revisions).
- A function that HEAD no longer defines but still uses is an error: the app would crash.
- Five or more removed functions is an error.
Both are reported but allowed with --allow-many (CI passes it when the pull request has the
"large-removal-ok" label). This catches a file replaced by an older copy,
  which silently undoes work that was merged in between.
"""
import re, subprocess, sys

DEF = re.compile(r"(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(|(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>")

def git(*args):
    return subprocess.run(["git", *args], capture_output=True, text=True, check=True).stdout

def sources(rev):
    files = [f for f in git("ls-tree", "-r", "--name-only", rev, "--", "src/js/").split() if f.endswith(".js")]
    return {f: git("show", rev + ":" + f) for f in files}

def defined(src):
    out = {}
    for f, text in src.items():
        for m in DEF.finditer(text):
            out.setdefault(m.group(1) or m.group(2), f)
    return out

def main():
    base, head = sys.argv[1], sys.argv[2]
    allow_many = "--allow-many" in sys.argv
    b_src, h_src = sources(base), sources(head)
    b_def, h_def = defined(b_src), defined(h_src)
    removed = sorted(n for n in b_def if n not in h_def)
    everything = "\n".join(h_src.values())
    still_used = [n for n in removed if len(n) >= 5 and re.search(r"(?<![\w$.])" + re.escape(n) + r"(?![\w$])", everything)]
    ok = True
    if still_used:
        ok = allow_many and ok
        print(("NOTE" if allow_many else "ERROR") + ": these functions were removed but are still used, so the app would crash:")
        for n in still_used: print("  %s (was in %s)" % (n, b_def[n]))
    if len(removed) >= 5:
        print(("NOTE" if allow_many else "ERROR") + ": %d functions were removed:" % len(removed))
        by_file = {}
        for n in removed: by_file.setdefault(b_def[n], []).append(n)
        for f, names in sorted(by_file.items()): print("  %s: %s" % (f, ", ".join(names)))
        if not allow_many:
            ok = False
            print("If a file was replaced by an older copy, work merged since then has been undone: start again from the latest main.")
            print('If the removal is on purpose, add the "large-removal-ok" label to the pull request.')
    elif removed:
        print("removed: " + ", ".join(removed))
    if ok: print("no accidental removals")
    sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
