"""Hard time limits for pure-Python code (SymPy, mpmath) running in Pyodide.

Pyodide's worker can't be interrupted from outside without cross-origin isolation, and SymPy can
spend minutes inside one call (simplify, solve, factor over extensions). A call hook checks the
clock every 256 Python function calls and raises `Deadline` once the innermost budget is spent.
Only "call" events are traced (the local trace function is None), so the overhead is negligible.

`Deadline` derives from BaseException, so SymPy's own `except Exception` blocks can't swallow it.
Budgets nest: `attempt(fn, 3)` inside a 20 s budget gets min(3 s, time left); when the inner budget
runs out only that attempt fails, and the caller carries on with what it has.
"""
import sys, time

class Deadline(BaseException):
    def __init__(self, level):
        super().__init__("time budget used up")
        self.level = level

_stack = []            # absolute deadlines, outermost first
OFF = [False]          # measurement switch (job flag _noguard)
_count = [0]

def _check():
    now = time.perf_counter()
    for i, d in enumerate(_stack):
        if now > d:
            raise Deadline(i)

def _line_tracer(frame, event, arg):
    # line events only for code Claude wrote (a loop with no function calls would never hit the call hook)
    _count[0] += 1
    if not (_count[0] & 255) and _stack: _check()
    return _line_tracer

def _tracer(frame, event, arg):
    _count[0] += 1
    if not (_count[0] & 255) and _stack: _check()
    if frame.f_code.co_filename == "<claude>":
        return _line_tracer
    return None

def left():
    """Seconds left in the innermost budget (inf when none)."""
    return (min(_stack) - time.perf_counter()) if _stack else float("inf")

def expired():
    now = time.perf_counter()
    return (bool(_stack) and now > min(_stack)) or (bool(_soft) and now > min(_soft))

# ---- cooperative ("soft") budgets: only `expired()` sees them, nothing is raised from inside the code.
# For code that mutates shared state (the geometry deduction engine): a Deadline raised in the middle of an
# update would leave that state half-written, so such code checks `expired()` at safe points instead.
_soft = []

class soft_budget:
    """with soft_budget(5): ...   expired() turns true after 5 s (or when an outer budget runs out)."""
    def __init__(self, seconds):
        self.seconds = seconds
    def __enter__(self):
        _soft.append(time.perf_counter() + max(0.05, float(self.seconds)))
        return self
    def __exit__(self, et, ev, tb):
        _soft.pop()
        return False

# ---- backend: sys.monitoring (Python 3.12+, PEP 669) is much cheaper than sys.settrace under WebAssembly:
# no frame objects for the hook, and events are switched on only while a budget is open.
_MON = getattr(sys, "monitoring", None)
_TOOL = 4
_mon_ready = [False]
_watch = []            # code objects of Claude's programs: their backward jumps are checked too

def _mon_cb(code, offset, *rest):
    _count[0] += 1
    if not (_count[0] & 255) and _stack: _check()

def _mon_setup():
    if _mon_ready[0]: return True
    try:
        try:
            _MON.use_tool_id(_TOOL, "deadline")
        except ValueError:
            pass
        _MON.register_callback(_TOOL, _MON.events.PY_START, _mon_cb)
        _MON.register_callback(_TOOL, _MON.events.JUMP, _mon_cb)
        _mon_ready[0] = True
    except Exception:
        _mon_ready[0] = False
    return _mon_ready[0]

def watch_code(code):
    """Also check the clock on loop jumps inside this code object (and its nested functions)."""
    if _MON is None or not _mon_setup():
        return
    stack = [code]
    while stack:
        c = stack.pop()
        _watch.append(c)
        try: _MON.set_local_events(_TOOL, c, _MON.events.JUMP)
        except Exception: pass
        stack.extend(k for k in c.co_consts if hasattr(k, "co_code"))

def _hook_on():
    if _MON is not None and _mon_setup():
        _MON.set_events(_TOOL, _MON.events.PY_START)
        return "mon"
    old = sys.gettrace(); sys.settrace(_tracer)
    return old

def _hook_off(token):
    if token == "mon":
        _MON.set_events(_TOOL, 0)
    else:
        sys.settrace(token)

class budget:
    """with budget(5): ...   raises Deadline out of the block when the time is used up."""
    def __init__(self, seconds):
        self.seconds = seconds
    def __enter__(self):
        if OFF[0]:
            self.level = len(_stack); _stack.append(float("inf")); return self
        end = time.perf_counter() + max(0.05, float(self.seconds))
        if _stack: end = min(end, min(_stack))
        self.level = len(_stack)
        _stack.append(end)
        if len(_stack) == 1:
            self._old = _hook_on()
        return self
    def __exit__(self, et, ev, tb):
        _stack.pop()
        if not _stack and not OFF[0]:
            _hook_off(getattr(self, "_old", None))
        return False

def attempt(fn, seconds, default=None, *args, **kw):
    """Run fn(*args) within `seconds`; on running out of time or any error, return `default`.
    If an OUTER budget ran out, the Deadline keeps propagating to its owner."""
    b = budget(seconds)
    try:
        with b:
            return fn(*args, **kw)
    except Deadline as d:
        if d.level < b.level:
            raise
        return default
    except RecursionError:
        return default
    except Exception:
        return default

def timed(fn, seconds, *args, **kw):
    """Like attempt, but returns (value, status) with status 'ok' | 'timeout' | 'error: …'."""
    b = budget(seconds)
    try:
        with b:
            return fn(*args, **kw), "ok"
    except Deadline as d:
        if d.level < b.level:
            raise
        return None, "timeout"
    except Exception as e:
        return None, "error: " + str(e)[:160]
