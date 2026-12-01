"""`studio`: the project's data and engine, from a notebook.

    import studio
    df = studio.table("sales")              # the latest version (or version=4)
    studio.tables()                         # every table and its current version
    out = studio.sql("SELECT region, SUM(amount) FROM sales GROUP BY 1")
    studio.save(df, "sales", "Removed test rows")   # a new version, seen by the studio at once
    res = studio.run("ml.automl", table="sales", target="churned")   # real analyses on the engine

The kernel holds a key for its own workspace only. Every read is noted, so the notebook can
warn when a table changes after a cell used it; a save builds on the version this kernel
read, and is refused if someone else changed the table since (pass force=True to replace).
"""
from __future__ import annotations

import io
import json
import os
import urllib.error
import urllib.parse
import urllib.request
import uuid
from typing import Any

__all__ = ["StudioError", "history", "run", "save", "sql", "table", "tables"]

_read: dict[str, int] = {}


class StudioError(Exception):
    """The engine refused or failed a request; the message says why."""


def _engine() -> tuple[str, dict[str, str]]:
    __tracebackhide__ = True
    url = os.environ.get("STUDIO_ENGINE_URL", "").rstrip("/")
    key = os.environ.get("STUDIO_WORKSPACE_TOKEN", "")
    if not url or not key:
        raise StudioError("This kernel isn't connected to a studio workspace.")
    return url, {"X-Workspace-Token": key, "X-Engine-User": f"notebook:{os.environ.get('STUDIO_SESSION', '')}"}


def _request(method: str, path: str, body: Any = None, *, raw: bytes | None = None, content_type: str | None = None,
             timeout: float = 600) -> tuple[bytes, dict[str, str]]:
    __tracebackhide__ = True
    url, headers = _engine()
    data = raw
    if body is not None:
        data = json.dumps(body).encode()
        content_type = "application/json"
    if content_type:
        headers = {**headers, "Content-Type": content_type}
    req = urllib.request.Request(url + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read(), {k.lower(): v for k, v in r.headers.items()}
    except urllib.error.HTTPError as err:
        try:
            detail = json.loads(err.read()).get("detail")
        except Exception:  # noqa: BLE001
            detail = None
        raise StudioError(detail or f"The engine answered {err.code}.") from None
    except urllib.error.URLError as err:
        raise StudioError(f"The engine couldn't be reached: {err.reason}") from None


def _json(method: str, path: str, body: Any = None, **kw: Any) -> Any:
    __tracebackhide__ = True
    data, _ = _request(method, path, body, **kw)
    return json.loads(data) if data else None


def _note(kind: str, record: dict[str, Any]) -> None:
    __tracebackhide__ = True
    d = os.environ.get("STUDIO_STATE_DIR")
    if d:
        with open(os.path.join(d, f"{kind}.jsonl"), "a") as f:
            f.write(json.dumps(record) + "\n")


def _cell() -> dict[str, Any]:
    """The cell running now (its code, notebook and cell id), as the kernel service noted it."""
    __tracebackhide__ = True  # IPython: show the error at the cell that called this
    d = os.environ.get("STUDIO_STATE_DIR")
    try:
        with open(os.path.join(d, "cell.json")) as f:
            return json.load(f)
    except (OSError, TypeError, ValueError):
        return {}


def _q(name: str) -> str:
    __tracebackhide__ = True
    return urllib.parse.quote(name, safe="")


def tables():
    """Every table in the project, with its current version, rows and what last changed it."""
    __tracebackhide__ = True  # IPython: show the error at the cell that called this
    import pandas as pd

    cat = _json("GET", "/v2/catalog")
    return pd.DataFrame([{"table": d["name"], "version": d["head"], "rows": (d.get("current") or {}).get("rows"),
                          "last change": (d.get("current") or {}).get("label"), "made in": (d.get("current") or {}).get("surface")}
                         for d in cat["datasets"]])


def table(name: str, version: int | None = None):
    """A table as a pandas DataFrame: the latest version, or the one you name."""
    __tracebackhide__ = True  # IPython: show the error at the cell that called this
    import pandas as pd

    path = f"/v2/catalog/datasets/{_q(name)}/data" + (f"?version={int(version)}" if version else "")
    data, headers = _request("GET", path)
    v = int(headers.get("x-catalog-version", "0"))
    _read[name] = v
    # A version asked for by number is kept on purpose: the notebook won't call it out of date.
    _note("reads", {"name": name, "version": v, "kept": bool(version)})
    return pd.read_parquet(io.BytesIO(data))


def history(name: str):
    """Every version of a table: what changed, where and when."""
    __tracebackhide__ = True  # IPython: show the error at the cell that called this
    import pandas as pd

    d = _json("GET", f"/v2/catalog/datasets/{_q(name)}")
    return pd.DataFrame(d["versions"])[["version", "label", "surface", "createdAt", "rows"]]


def sql(query: str, limit: int = 10_000):
    """Read-only SQL (DuckDB) over every table in the project, as a DataFrame (at most `limit` rows)."""
    __tracebackhide__ = True  # IPython: show the error at the cell that called this
    import pandas as pd

    r = _json("POST", "/v2/catalog/query", {"sql": query, "limit": limit})
    for name, v in (r.get("read") or {}).items():
        _read[name] = v
        _note("reads", {"name": name, "version": v})
    if r.get("truncated"):
        print(f"Showing the first {limit:,} rows; save the query in the SQL notebook to keep all of them.")
    return pd.DataFrame(r["rows"], columns=r["columns"])


def save(df, name: str, label: str = "Saved from a notebook", force: bool = False) -> dict[str, Any]:
    """Saves a DataFrame as a new version of a table. It builds on the version this notebook read;
    if the table changed since, it is refused unless force=True."""
    __tracebackhide__ = True  # IPython: show the error at the cell that called this
    import pandas as pd

    if not isinstance(df, pd.DataFrame):
        raise StudioError("save() takes a pandas DataFrame.")
    buf = io.BytesIO()
    df.to_parquet(buf, index=False)
    boundary = "studio" + uuid.uuid4().hex
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"name\"\r\n\r\n{name}\r\n"
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{name}.parquet\"\r\n"
            f"Content-Type: application/octet-stream\r\n\r\n").encode() + buf.getvalue() + f"\r\n--{boundary}--\r\n".encode()
    meta = _json("POST", "/v2/datasets/upload", raw=body, content_type=f"multipart/form-data; boundary={boundary}")
    try:
        base = _read.get(name)
        if base is None:
            current = _json("GET", f"/v2/catalog/datasets/{_q(name)}")
            base = current["head"]
    except StudioError:
        base = None  # a new table
    cell = _cell()
    v = _json("POST", f"/v2/catalog/datasets/{_q(name)}/versions", {
        "dataset_id": meta["id"], "base": base, "label": label, "surface": "notebook",
        "origin": f"kernel-{os.environ.get('STUDIO_SESSION', '')}", "force": force,
        # How it was made: the cell's code, and every other table this notebook read (lineage).
        "code": cell.get("code"), "code_language": "python" if cell.get("code") else None,
        "operation": {"kind": "notebook-cell", "notebook": cell.get("notebook"), "cell": cell.get("cell")} if cell else None,
        "inputs": {k: v for k, v in _read.items() if k != name}})
    _read[name] = v["version"]
    _note("writes", {"name": name, "version": v["version"], "rows": meta.get("rows")})
    print(f"Saved {name} version {v['version']} ({meta.get('rows', len(df)):,} rows). The studio sees it now.")
    return {"name": name, "version": v["version"], "rows": meta.get("rows")}


def run(capability: str, table: str | None = None, version: int | None = None, **params: Any) -> dict[str, Any]:
    """Runs one of the engine's analyses (statistics, AutoML, forecasting…) on a table; returns its full result."""
    __tracebackhide__ = True  # IPython: show the error at the cell that called this
    body: dict[str, Any] = {"params": params, "mode": "sync"}
    cell = _cell()
    if cell.get("notebook") or cell.get("cell"):
        # So the studio can show this analysis as the notebook's, and go back to its cell.
        body["tags"] = [t for t in (f"notebook:{cell.get('notebook') or ''}", f"cell:{cell.get('cell') or ''}") if not t.endswith(":")]
    if table:
        rec = _json("GET", f"/v2/catalog/datasets/{_q(table)}" + (f"?version={int(version)}" if version else ""))
        current = rec if version else rec["current"]
        body["dataset_id"] = current["datasetId"]
        _read[table] = current["version"]
        _note("reads", {"name": table, "version": current["version"], "kept": bool(version)})
    r = _json("POST", f"/v2/run/{_q(capability)}", body, timeout=3600)
    if r.get("status") == "queued":
        import time

        job = r["job"]["id"]
        while True:
            state = _json("GET", f"/v2/jobs/{job}")
            if state["status"] in ("done", "failed", "cancelled"):
                break
            time.sleep(2)
        if state["status"] != "done":
            raise StudioError((state.get("error") or {}).get("message") or f"The analysis {state['status']}.")
        return _json("GET", f"/v2/jobs/{job}/result")
    return r["result"]
