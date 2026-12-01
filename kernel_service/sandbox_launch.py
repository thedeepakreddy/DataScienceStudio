"""Starts one notebook kernel inside its limits, then becomes it (exec).

    python sandbox_launch.py --memory-mb 2048 [--uid 61001] -- <kernel command…>

- A memory cap (address space) so one kernel can't starve the others.
- When the service runs as root (as on Cloud Run), each kernel runs as its own
  unprivileged user, so kernels can't read each other's files.
- A new session, so stopping a kernel also stops anything it started.
"""
from __future__ import annotations

import argparse
import os
import resource
import sys


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--memory-mb", type=int, default=2048)
    ap.add_argument("--uid", type=int, default=None)
    ap.add_argument("cmd", nargs=argparse.REMAINDER)
    a = ap.parse_args()
    cmd = a.cmd[1:] if a.cmd and a.cmd[0] == "--" else a.cmd
    if not cmd:
        sys.exit("no kernel command")
    try:
        os.setsid()
    except PermissionError:
        pass  # already a session leader (jupyter_client starts kernels in a new session)
    if a.memory_mb > 0:
        limit = a.memory_mb * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (limit, limit))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    if a.uid is not None and os.geteuid() == 0:
        os.setgroups([])
        os.setgid(a.uid)
        os.setuid(a.uid)
    os.umask(0o077)
    os.execvp(cmd[0], cmd)


if __name__ == "__main__":
    main()
