"""Notebook kernels: real Jupyter kernels (ipykernel for Python, IRkernel for R), one
process per notebook session, each in its own folder with its own limits.

Each kernel gets only what it needs in its environment: the engine's address and a
short-lived key for its own workspace (never the engine token), plus the `studio`
helper (Python module and R package). Kernels idle for too long are shut down.
"""
from __future__ import annotations

import json
import logging
import os
import re
import shutil
import sys
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from queue import Empty
from typing import Any

from jupyter_client import KernelManager
from jupyter_client.kernelspec import KernelSpecManager

log = logging.getLogger("kernels")
HERE = Path(__file__).resolve().parent
LIB = HERE / "studio_lib"
ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


def env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


class OwnedKernelManager(KernelManager):
    """Hands the connection file to the kernel's own user each time it is written (at start
    and at every restart); jupyter_client writes it as the service's user, readable only by it."""

    owner_uid: int | None = None

    def write_connection_file(self, **kwargs: Any) -> None:
        super().write_connection_file(**kwargs)
        if self.owner_uid is not None and self.connection_file:
            os.chown(self.connection_file, self.owner_uid, self.owner_uid)


class KernelError(Exception):
    def __init__(self, message: str, status: int = 400, code: str = "bad_request") -> None:
        super().__init__(message)
        self.message, self.status, self.code = message, status, code


@dataclass
class Session:
    id: str
    tenant: str
    language: str
    km: KernelManager
    kc: Any
    workdir: Path
    created: float = field(default_factory=time.time)
    last_used: float = field(default_factory=time.time)
    busy: bool = False
    execution_count: int = 0
    lock: threading.Lock = field(default_factory=threading.Lock)

    def public(self) -> dict[str, Any]:
        return {"id": self.id, "language": self.language, "status": "busy" if self.busy else "idle",
                "executionCount": self.execution_count, "idleSeconds": round(time.time() - self.last_used)}


class KernelPool:
    def __init__(self) -> None:
        self.sessions: dict[str, Session] = {}
        self.lock = threading.Lock()
        self.root = Path(os.environ.get("KERNEL_WORK_DIR") or tempfile.mkdtemp(prefix="studio-kernels-"))
        self.root.mkdir(parents=True, exist_ok=True)
        # Kernels may pass through (to their own folder) but not list the others.
        os.chmod(self.root, 0o711)
        self.specs = self._write_specs()
        self.max_per_workspace = env_int("KERNEL_MAX_PER_WORKSPACE", 2)
        self.max_total = env_int("KERNEL_MAX_TOTAL", 8)
        self.idle_seconds = env_int("KERNEL_IDLE_MINUTES", 30) * 60
        self.memory_mb = env_int("KERNEL_MEMORY_MB", 2048)
        self.cell_timeout = env_int("KERNEL_CELL_TIMEOUT_S", 600)
        self.uid_base = env_int("KERNEL_UID_BASE", 61000)
        self._next_uid = 0
        threading.Thread(target=self._reaper, name="kernel-reaper", daemon=True).start()

    # ---- languages ----
    def _write_specs(self) -> dict[str, str]:
        """Kernel specs written here (not installed globally), so the service controls exactly what runs."""
        specs_dir = self.root / "_specs"
        out: dict[str, str] = {}
        python = [sys.executable, "-m", "ipykernel_launcher", "-f", "{connection_file}"]
        self._spec(specs_dir, "studio-python", "Python 3", "python", python)
        out["python"] = "studio-python"
        if shutil.which("R"):
            self._spec(specs_dir, "studio-r", "R", "R", ["R", "--slave", "-e", "IRkernel::main()", "--args", "{connection_file}"])
            out["r"] = "studio-r"
        self.ksm = KernelSpecManager(kernel_dirs=[str(specs_dir)])
        return out

    @staticmethod
    def _spec(base: Path, name: str, display: str, language: str, argv: list[str]) -> None:
        d = base / name
        d.mkdir(parents=True, exist_ok=True)
        (d / "kernel.json").write_text(json.dumps({"argv": argv, "display_name": display, "language": language}))

    def languages(self) -> list[str]:
        return sorted(self.specs)

    # ---- sessions ----
    def start(self, tenant: str, language: str, engine_url: str, workspace_key: str) -> Session:
        if language not in self.specs:
            raise KernelError(f"{language} isn't available on this server.", 400, "not_available")
        with self.lock:
            mine = [s for s in self.sessions.values() if s.tenant == tenant]
            if len(mine) >= self.max_per_workspace:
                raise KernelError(f"This workspace already has {len(mine)} kernels running. Stop one first.", 429, "too_many_kernels")
            if len(self.sessions) >= self.max_total:
                raise KernelError("The notebook servers are busy. Try again in a few minutes.", 503, "busy")
            sid = "k_" + uuid.uuid4().hex[:16]
            uid = None
            if os.geteuid() == 0 and self.uid_base > 0:
                uid = self.uid_base + (self._next_uid % 1000)
                self._next_uid += 1
        workdir = self.root / sid
        workdir.mkdir(mode=0o700)
        (workdir / ".studio").mkdir(mode=0o700)
        if uid is not None:
            for p in (workdir, workdir / ".studio"):
                os.chown(p, uid, uid)
        env = {
            "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"),
            "HOME": str(workdir), "LANG": "C.UTF-8", "TMPDIR": str(workdir),
            "PYTHONPATH": str(LIB / "python"), "R_LIBS_USER": str(LIB / "r-lib"), "R_LIBS": os.environ.get("R_LIBS", ""),
            "MPLBACKEND": "module://matplotlib_inline.backend_inline", "MPLCONFIGDIR": str(workdir / ".mpl"),
            "STUDIO_ENGINE_URL": engine_url, "STUDIO_WORKSPACE_TOKEN": workspace_key, "STUDIO_SESSION": sid,
            "STUDIO_STATE_DIR": str(workdir / ".studio"),
        }
        km = OwnedKernelManager(kernel_name=self.specs[language], kernel_spec_manager=self.ksm)
        km.owner_uid = uid
        launcher = [sys.executable, str(HERE / "sandbox_launch.py"), "--memory-mb", str(self.memory_mb),
                    *(["--uid", str(uid)] if uid is not None else []), "--"]
        km.kernel_spec.argv = launcher + km.kernel_spec.argv
        # The connection file lives in the kernel's own folder, readable by the kernel's own user.
        km.connection_file = str(workdir / ".studio" / "connection.json")
        km.write_connection_file()
        km.start_kernel(cwd=str(workdir), env=env)
        kc = km.client()
        kc.start_channels()
        try:
            kc.wait_for_ready(timeout=90)
        except RuntimeError as err:
            km.shutdown_kernel(now=True)
            shutil.rmtree(workdir, ignore_errors=True)
            raise KernelError(f"The {language} kernel didn't start: {err}", 503, "kernel_failed") from err
        s = Session(sid, tenant, language, km, kc, workdir)
        self._preload(s)
        with self.lock:
            self.sessions[sid] = s
        log.info("kernel %s started (%s) for %s", sid, language, tenant)
        return s

    def get(self, tenant: str, sid: str) -> Session:
        s = self.sessions.get(sid)
        if not s or s.tenant != tenant:  # another workspace's kernel is simply not found
            raise KernelError("That kernel isn't running (it may have stopped after being idle).", 404, "not_found")
        return s

    def list(self, tenant: str) -> list[dict[str, Any]]:
        return [s.public() for s in self.sessions.values() if s.tenant == tenant]

    def stop(self, tenant: str, sid: str) -> None:
        s = self.get(tenant, sid)
        self._stop(s)

    def _stop(self, s: Session) -> None:
        with self.lock:
            self.sessions.pop(s.id, None)
        try:
            s.kc.stop_channels()
            s.km.shutdown_kernel(now=True)
        except Exception:
            log.exception("kernel %s did not stop cleanly", s.id)
        shutil.rmtree(s.workdir, ignore_errors=True)
        log.info("kernel %s stopped", s.id)

    def interrupt(self, tenant: str, sid: str) -> None:
        self.get(tenant, sid).km.interrupt_kernel()

    def restart(self, tenant: str, sid: str) -> Session:
        s = self.get(tenant, sid)
        with s.lock:
            s.km.restart_kernel(now=True)
            s.kc.wait_for_ready(timeout=90)
            self._preload(s)
            s.execution_count = 0
            s.last_used = time.time()
        return s

    @staticmethod
    def _preload(s: Session) -> None:
        """`studio` is ready in every Python kernel (R reaches it as studio::), so a cell can use it
        even when an earlier cell's `import studio` hasn't run in this kernel."""
        if s.language != "python":
            return
        msg_id = s.kc.execute("import studio", silent=True, store_history=False)
        deadline = time.time() + 30
        while time.time() < deadline:
            try:
                reply = s.kc.get_shell_msg(timeout=max(0.1, deadline - time.time()))
            except Empty:
                break
            if reply.get("parent_header", {}).get("msg_id") == msg_id:
                break

    def _reaper(self) -> None:
        while True:
            time.sleep(30)
            now = time.time()
            for s in list(self.sessions.values()):
                if not s.busy and now - s.last_used > self.idle_seconds:
                    log.info("kernel %s idle for %ds: stopping", s.id, now - s.last_used)
                    self._stop(s)

    def shutdown_all(self) -> None:
        for s in list(self.sessions.values()):
            self._stop(s)

    # ---- running code ----
    def execute(self, tenant: str, sid: str, code: str, timeout: int | None = None,
                cell: dict[str, Any] | None = None) -> dict[str, Any]:
        s = self.get(tenant, sid)
        if not s.lock.acquire(blocking=False):
            raise KernelError("This kernel is still running another cell.", 409, "busy")
        started = time.time()
        timeout = min(timeout or self.cell_timeout, self.cell_timeout)
        try:
            s.busy = True
            self._clear_state(s)
            # The running cell, so a save records the code (and notebook cell) that made it.
            (s.workdir / ".studio" / "cell.json").write_text(json.dumps({
                "code": code[:20000], "language": s.language,
                "notebook": (cell or {}).get("notebook"), "cell": (cell or {}).get("cell")}))
            msg_id = s.kc.execute(code, store_history=True, allow_stdin=False)
            outputs: list[dict[str, Any]] = []
            status, error = "ok", None
            deadline = started + timeout
            while True:
                remaining = deadline - time.time()
                if remaining <= 0:
                    s.km.interrupt_kernel()
                    status, error = "timeout", {"ename": "Timeout", "evalue": f"The cell ran longer than {timeout} s and was stopped.", "traceback": []}
                    self._drain(s, msg_id, 10)
                    break
                try:
                    msg = s.kc.get_iopub_msg(timeout=min(remaining, 1.0))
                except Empty:
                    if not s.km.is_alive():
                        status, error = "error", {"ename": "KernelDied", "evalue": "The kernel stopped (often from running out of memory). Restart it to continue.", "traceback": []}
                        break
                    continue
                if msg.get("parent_header", {}).get("msg_id") != msg_id:
                    continue
                kind, content = msg["msg_type"], msg["content"]
                if kind == "status" and content.get("execution_state") == "idle":
                    break
                if kind == "stream":
                    self._append_stream(outputs, content["name"], content["text"])
                elif kind in ("execute_result", "display_data"):
                    outputs.append(self._rich(kind, content))
                elif kind == "error":
                    status = "error"
                    error = {"ename": content.get("ename", "Error"), "evalue": content.get("evalue", ""),
                             # The `studio` helper's own frames are left out: the error points at the cell.
                             "traceback": [ANSI.sub("", line) for line in content.get("traceback", []) if "/studio_lib/" not in line][-30:]}
                    outputs.append({"output_type": "error", **error})
                elif kind == "execute_input":
                    s.execution_count = content.get("execution_count") or s.execution_count
            reads, writes, kept = self._read_state(s)
            return {"status": status, "outputs": outputs, "error": error, "reads": reads, "kept": kept, "writes": writes,
                    "executionCount": s.execution_count, "ms": round((time.time() - started) * 1000, 1), "language": s.language}
        finally:
            s.busy = False
            s.last_used = time.time()
            s.lock.release()

    @staticmethod
    def _drain(s: Session, msg_id: str, seconds: float) -> None:
        end = time.time() + seconds
        while time.time() < end:
            try:
                msg = s.kc.get_iopub_msg(timeout=0.5)
            except Empty:
                continue
            if msg.get("parent_header", {}).get("msg_id") == msg_id and msg["msg_type"] == "status" \
                    and msg["content"].get("execution_state") == "idle":
                return

    MAX_TEXT = 200_000
    MAX_IMAGE = 4_000_000

    def _append_stream(self, outputs: list[dict[str, Any]], name: str, text: str) -> None:
        text = ANSI.sub("", text)
        if outputs and outputs[-1].get("output_type") == "stream" and outputs[-1]["name"] == name:
            merged = outputs[-1]["text"] + text
            outputs[-1]["text"] = merged if len(merged) <= self.MAX_TEXT else merged[: self.MAX_TEXT] + "\n… (output shortened)"
        else:
            outputs.append({"output_type": "stream", "name": name, "text": text[: self.MAX_TEXT]})

    def _rich(self, kind: str, content: dict[str, Any]) -> dict[str, Any]:
        data = {}
        for mime, value in (content.get("data") or {}).items():
            if mime in ("image/png", "image/jpeg") and isinstance(value, str) and len(value) <= self.MAX_IMAGE:
                data[mime] = value
            elif mime in ("text/plain", "text/html", "text/markdown", "application/json") and isinstance(value, (str, dict, list)):
                text = value if isinstance(value, str) else json.dumps(value)
                data[mime] = text[: self.MAX_TEXT]
        out = {"output_type": kind, "data": data, "metadata": {}}
        if kind == "execute_result":
            out["execution_count"] = content.get("execution_count")
        return out

    @staticmethod
    def _clear_state(s: Session) -> None:
        for name in ("reads.jsonl", "writes.jsonl"):
            p = s.workdir / ".studio" / name
            if p.exists():
                p.write_text("")

    @staticmethod
    def _read_state(s: Session) -> tuple[dict[str, int], list[dict[str, Any]], dict[str, int]]:
        """What the cell read and wrote through `studio` (the helper notes it in the kernel's folder).
        Reads of a version named on purpose are `kept`: they don't go out of date."""
        reads: dict[str, int] = {}
        kept: dict[str, int] = {}
        writes: list[dict[str, Any]] = []
        for name, sink in (("reads.jsonl", "r"), ("writes.jsonl", "w")):
            p = s.workdir / ".studio" / name
            if not p.exists():
                continue
            for line in p.read_text().splitlines()[-500:]:
                try:
                    rec = json.loads(line)
                except ValueError:
                    continue
                if sink == "r" and isinstance(rec.get("name"), str) and isinstance(rec.get("version"), int):
                    (kept if rec.get("kept") is True else reads)[rec["name"]] = rec["version"]
                elif sink == "w" and isinstance(rec.get("name"), str):
                    writes.append({k: rec[k] for k in ("name", "version", "rows") if k in rec})
        return reads, writes, kept
