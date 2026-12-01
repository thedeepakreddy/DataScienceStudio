"""Workspace keys, signed exactly as the engine expects (engine/tenancy.py, mint_workspace_token).

A copy, so this service doesn't depend on the engine's code; tests/test_kernels.py checks
that the engine accepts keys made here.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def mint(key: str, tenant: str, ttl_seconds: int = 12 * 3600, purpose: str = "kernel") -> str:
    body = _b64(json.dumps({"t": tenant, "e": int(time.time()) + ttl_seconds, "p": purpose}, separators=(",", ":")).encode())
    mac = _b64(hmac.new(key.encode(), body.encode(), hashlib.sha256).digest())
    return f"{body}.{mac}"
