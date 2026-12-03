"""The notebook kernel service: Python and R (real Jupyter kernels) for the studio's
Jupyter Notebook.

Only the studio's server calls it (X-Kernel-Token), naming the visitor's workspace
(X-Engine-Tenant) exactly as it does for the engine. Each kernel gets a short-lived key
that opens only that workspace on the engine; it never sees the engine token.

Settings: KERNEL_TOKEN, ENGINE_URL, ENGINE_WORKSPACE_KEY (shared with the engine),
KERNEL_MAX_PER_WORKSPACE (2), KERNEL_MAX_TOTAL (8), KERNEL_IDLE_MINUTES (30),
KERNEL_MEMORY_MB (2048), KERNEL_CELL_TIMEOUT_S (600).
"""
from __future__ import annotations

import hmac
import logging
import os
import re
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

sys.path.insert(0, str(Path(__file__).resolve().parent))
from engine_keys import mint
from kernels import KernelError, KernelPool

logging.basicConfig(level=os.environ.get("KERNEL_LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s: %(message)s")
TENANT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$")
pool: KernelPool | None = None


def get_pool() -> KernelPool:
    global pool
    if pool is None:
        pool = KernelPool()
    return pool


@asynccontextmanager
async def lifespan(_app: FastAPI):
    get_pool()
    yield
    if pool:
        pool.shutdown_all()


app = FastAPI(title="Data Science Studio notebook kernels", lifespan=lifespan)


@app.middleware("http")
async def auth(request: Request, call_next):
    if request.url.path in ("/health", "/"):
        return await call_next(request)
    token = os.environ.get("KERNEL_TOKEN")
    sent = request.headers.get("x-kernel-token", "")
    if not token or not hmac.compare_digest(sent.encode(), token.encode()):
        return JSONResponse({"detail": "Missing or wrong kernel token.", "code": "unauthorized"}, status_code=401)
    tenant = request.headers.get("x-engine-tenant", "")
    if not TENANT_RE.fullmatch(tenant):
        return JSONResponse({"detail": "Name the workspace in X-Engine-Tenant.", "code": "tenant_required"}, status_code=400)
    request.state.tenant = tenant
    return await call_next(request)


@app.exception_handler(KernelError)
async def kernel_error(_: Request, err: KernelError):
    return JSONResponse({"detail": err.message, "code": err.code}, status_code=err.status)


@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "languages": get_pool().languages()}


@app.get("/info")
def info(request: Request) -> dict[str, Any]:
    p = get_pool()
    return {"languages": p.languages(), "limits": {"perWorkspace": p.max_per_workspace, "idleMinutes": p.idle_seconds // 60,
                                                   "memoryMb": p.memory_mb, "cellTimeoutSeconds": p.cell_timeout},
            "sessions": p.list(request.state.tenant)}


class StartBody(BaseModel):
    language: Literal["python", "r"] = "python"


class ExecuteBody(BaseModel):
    code: str = Field(..., max_length=200_000)
    timeout: int | None = Field(None, ge=1, le=3600)
    notebook: str | None = Field(None, max_length=40, pattern=r"^[A-Za-z0-9_-]*$")
    cell: str | None = Field(None, max_length=40, pattern=r"^[A-Za-z0-9_-]*$")


def _workspace_key(tenant: str) -> str:
    key = os.environ.get("ENGINE_WORKSPACE_KEY", "")
    if len(key) < 32:
        raise KernelError("The kernel service isn't configured (ENGINE_WORKSPACE_KEY).", 503, "not_configured")
    # Valid a little longer than a kernel can stay idle; a restarted session gets a fresh one.
    return mint(key, tenant, ttl_seconds=26 * 3600)


@app.get("/sessions")
def sessions(request: Request) -> list[dict[str, Any]]:
    return get_pool().list(request.state.tenant)


@app.post("/sessions")
async def start(body: StartBody, request: Request) -> dict[str, Any]:
    engine_url = os.environ.get("ENGINE_URL", "")
    if not engine_url:
        raise KernelError("The kernel service isn't configured (ENGINE_URL).", 503, "not_configured")
    key = _workspace_key(request.state.tenant)
    s = await run_in_threadpool(get_pool().start, request.state.tenant, body.language, engine_url, key)
    return s.public()


@app.post("/sessions/{sid}/execute")
async def execute(sid: str, body: ExecuteBody, request: Request) -> dict[str, Any]:
    return await run_in_threadpool(get_pool().execute, request.state.tenant, sid, body.code, body.timeout,
                                   {"notebook": body.notebook, "cell": body.cell})


class CursorBody(BaseModel):
    code: str = Field(..., max_length=200_000)
    cursor: int = Field(..., ge=0)


@app.post("/sessions/{sid}/complete")
async def complete(sid: str, body: CursorBody, request: Request) -> dict[str, Any]:
    return await run_in_threadpool(get_pool().complete, request.state.tenant, sid, body.code, body.cursor)


@app.post("/sessions/{sid}/inspect")
async def inspect(sid: str, body: CursorBody, request: Request) -> dict[str, Any]:
    return await run_in_threadpool(get_pool().inspect, request.state.tenant, sid, body.code, body.cursor)


@app.get("/sessions/{sid}/variables")
async def variables(sid: str, request: Request) -> dict[str, Any]:
    return await run_in_threadpool(get_pool().ide, request.state.tenant, sid, "variables")


NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,99}$")


@app.get("/sessions/{sid}/frame")
async def frame(sid: str, request: Request, name: str, offset: int = 0, limit: int = 100, sort: str | None = None,
                desc: bool = False, search: str | None = None) -> dict[str, Any]:
    if not NAME_RE.match(name):
        raise KernelError("That isn't a variable name.", 400, "bad_request")
    return await run_in_threadpool(get_pool().ide, request.state.tenant, sid, "frame", name=name, offset=max(0, offset),
                                   limit=max(1, min(limit, 1000)), sort=(sort or None) and sort[:200], desc=desc,
                                   search=(search or None) and search[:200])


@app.post("/sessions/{sid}/interrupt")
def interrupt(sid: str, request: Request) -> dict[str, Any]:
    get_pool().interrupt(request.state.tenant, sid)
    return {"interrupted": sid}


@app.post("/sessions/{sid}/restart")
async def restart(sid: str, request: Request) -> dict[str, Any]:
    s = await run_in_threadpool(get_pool().restart, request.state.tenant, sid)
    return s.public()


@app.delete("/sessions/{sid}")
async def stop(sid: str, request: Request) -> dict[str, Any]:
    await run_in_threadpool(get_pool().stop, request.state.tenant, sid)
    return {"stopped": sid}
