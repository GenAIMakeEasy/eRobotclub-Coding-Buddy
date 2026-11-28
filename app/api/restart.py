"""In-place server restart used by /admin/restart."""

from __future__ import annotations

import os
import subprocess
import sys


# Set by start.py, which relaunches the server when it exits with this code.
# The two values are repeated in start.py (it must run before any dependency is
# installed, so it cannot import this module).
SUPERVISED_ENV = "RBLOCK_SUPERVISED"
RESTART_EXIT_CODE = 42


def _default_restart() -> None:
    """Restarts the server. Under start.py (the normal way on Windows and
    macOS) the process just exits with RESTART_EXIT_CODE and the launcher
    starts it again in the same window. Started by hand, it re-executes
    itself as described in _reexec."""
    if os.environ.get(SUPERVISED_ENV):
        os._exit(RESTART_EXIT_CODE)
    else:
        _reexec()


def _reexec() -> None:
    """Re-executes this SAME process in place (same PID, same Terminal
    window/session) rather than spawning a detached child -- deliberate,
    matching the "server closes when the terminal closes" setup chosen
    earlier: a spawned child would outlive the terminal, silently
    reintroducing the always-on background server that setup was meant to
    avoid.

    `sys.orig_argv`, NOT `sys.argv` -- caught live, this crashed the real
    server the first time it ran: launched as `python3 -m uvicorn
    app.api.main:app ...`, `sys.argv[0]` has already been rewritten by
    Python's own `-m` handling to the resolved file path of uvicorn's
    `__main__.py`, so `[sys.executable] + sys.argv` re-execs as `python3
    /path/to/uvicorn/__main__.py ...` -- running that file DIRECTLY rather
    than via `-m` puts its own directory at the front of sys.path, which
    shadowed the real top-level `uvicorn` package and broke on a circular
    `import uvicorn` inside its own `__main__.py`, with a bare
    AttributeError several frames deep into stdlib `logging` and no hint
    of the real cause. `sys.orig_argv` (Python 3.10+) is the interpreter
    command line exactly as it was actually typed/launched, `-m` and all
    -- verified live (a two-phase re-exec test app) to restart cleanly
    where the naive `sys.argv` version did not."""
    argv = sys.orig_argv
    if sys.platform == "win32":
        # Windows joins the arguments into one command line without quoting
        # them, so a folder name containing a space would split into two.
        argv = [subprocess.list2cmdline([a]) for a in argv]
    os.execv(sys.executable, argv)
