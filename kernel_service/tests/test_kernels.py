"""The kernel service against a real engine: real Python and R kernels, the `studio` helpers,
workspace isolation, limits and timeouts."""
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent.parent
ENGINE_DIR = HERE.parent / "mlops_service"
KEY = "w" * 40
MASTER = "engine-master-token"
T = "org-kernels"


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def engine_url(tmp_path_factory):
    port = free_port()
    env = {**os.environ, "ENGINE_SCHEDULER": "0", "ENGINE_TOKEN": MASTER, "ENGINE_WORKSPACE_KEY": KEY, "ENGINE_REQUIRE_TENANT": "1",
           "ENGINE_STORAGE": str(tmp_path_factory.mktemp("engine"))}
    proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "main:app", "--port", str(port)], cwd=ENGINE_DIR, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    url = f"http://127.0.0.1:{port}"
    for _ in range(120):
        try:
            urllib.request.urlopen(url + "/health", timeout=1)
            break
        except Exception:  # noqa: BLE001
            time.sleep(0.5)
    yield url
    proc.terminate()


@pytest.fixture(scope="module")
def client(engine_url, tmp_path_factory):
    os.environ.update({"KERNEL_TOKEN": "kt", "ENGINE_URL": engine_url, "ENGINE_WORKSPACE_KEY": KEY, "KERNEL_MAX_PER_WORKSPACE": "2",
                       "KERNEL_WORK_DIR": str(tmp_path_factory.mktemp("kernels")), "KERNEL_CELL_TIMEOUT_S": "60",
                       # The test venv sits in a root-only folder, so kernels run as this user here.
                       "KERNEL_UID_BASE": os.environ.get("TEST_KERNEL_UID_BASE", "0")})
    if not (HERE / "studio_lib" / "r-lib" / "studio").exists() and shutil.which("R"):
        (HERE / "studio_lib" / "r-lib").mkdir(exist_ok=True)   # R CMD INSTALL needs the folder to exist
        subprocess.run(["R", "CMD", "INSTALL", "--no-test-load", "-l", str(HERE / "studio_lib" / "r-lib"), str(HERE / "studio_lib" / "r" / "studio")],
                       check=True, capture_output=True)
    sys.path.insert(0, str(HERE))
    from fastapi.testclient import TestClient

    import app as kernel_app

    with TestClient(kernel_app.app) as c:
        yield c


H = {"X-Kernel-Token": "kt", "X-Engine-Tenant": T}


def engine_table(engine_url, name, rows, tenant=T):
    import json

    def call(method, path, body):
        req = urllib.request.Request(engine_url + path, data=json.dumps(body).encode(), method=method,
                                     headers={"Content-Type": "application/json", "X-Engine-Token": MASTER, "X-Engine-Tenant": tenant})
        return json.loads(urllib.request.urlopen(req).read())

    ds = call("POST", "/v2/datasets", {"name": name, "rows": rows})["id"]
    try:
        base = json.loads(urllib.request.urlopen(urllib.request.Request(engine_url + f"/v2/catalog/datasets/{name}", headers={
            "X-Engine-Token": MASTER, "X-Engine-Tenant": tenant})).read())["head"]
    except Exception:  # noqa: BLE001
        base = None
    return call("POST", f"/v2/catalog/datasets/{name}/versions", {"dataset_id": ds, "base": base, "label": "set", "surface": "studio"})


def engine_get(engine_url, path, tenant=T):
    import json

    req = urllib.request.Request(engine_url + path, headers={"X-Engine-Token": MASTER, "X-Engine-Tenant": tenant})
    return json.loads(urllib.request.urlopen(req).read())


def run(client, sid, code, **kw):
    r = client.post(f"/sessions/{sid}/execute", headers=H, json={"code": code, **kw})
    assert r.status_code == 200, r.text
    return r.json()


def text(out):
    parts = []
    for o in out["outputs"]:
        if o["output_type"] == "stream":
            parts.append(o["text"])
        elif "data" in o:
            parts.append(o["data"].get("text/plain", ""))
    return "".join(parts)


def test_needs_the_kernel_token_and_a_workspace(client):
    assert client.get("/sessions").status_code == 401
    assert client.get("/sessions", headers={"X-Kernel-Token": "kt"}).status_code == 400
    assert client.get("/health").json()["status"] == "ok"


def test_python_kernel_runs_code_and_keeps_state(client):
    sid = client.post("/sessions", headers=H, json={"language": "python"}).json()["id"]
    try:
        assert "2" in text(run(client, sid, "x = 1\nx + 1"))
        out = run(client, sid, "print('hello'); x * 10")
        assert "hello" in text(out) and "10" in text(out)
        err = run(client, sid, "1 / 0")
        assert err["status"] == "error" and err["error"]["ename"] == "ZeroDivisionError" and err["error"]["traceback"]
        img = run(client, sid, "import matplotlib.pyplot as plt\nplt.plot([1, 2, 3]); plt.show()")
        assert any("image/png" in o.get("data", {}) for o in img["outputs"])
        # The kernel only holds its workspace key: no engine or kernel tokens in its environment.
        env = text(run(client, sid, "import os; sorted(k for k in os.environ if 'TOKEN' in k or 'KEY' in k)"))
        assert "STUDIO_WORKSPACE_TOKEN" in env and "ENGINE_TOKEN" not in env and "KERNEL_TOKEN" not in env and "ENGINE_WORKSPACE_KEY" not in env
    finally:
        client.delete(f"/sessions/{sid}", headers=H)


def test_studio_helper_reads_and_saves_versions(client, engine_url):
    engine_table(engine_url, "sales", [{"x": i, "amount": i * 2.5} for i in range(10)])
    sid = client.post("/sessions", headers=H, json={"language": "python"}).json()["id"]
    try:
        out = run(client, sid, "import studio\ndf = studio.table('sales')\ndf.shape")
        assert "(10, 2)" in text(out) and out["reads"] == {"sales": 1}
        engine_table(engine_url, "regions", [{"x": 1, "r": "N"}])
        run(client, sid, "regions = studio.table('regions')")
        code = "studio.save(df[df.x >= 5], 'sales', 'Kept x ≥ 5')"
        out = run(client, sid, code, notebook="nb_0123456789abcdef", cell="c1")
        assert out["status"] == "ok" and out["writes"] == [{"name": "sales", "version": 2, "rows": 5}]
        # The version records the cell that made it, and the other tables the notebook read.
        v2 = engine_get(engine_url, "/v2/catalog/datasets/sales?version=2")
        assert v2["code"] == code and v2["codeLanguage"] == "python"
        assert v2["operation"] == {"kind": "notebook-cell", "notebook": "nb_0123456789abcdef", "cell": "c1"}
        assert v2["inputs"] == {"regions": 1}
        # A version asked for by number is kept on purpose, not a read that can go out of date.
        out = run(client, sid, "old = studio.table('sales', version=1)")
        assert out["kept"] == {"sales": 1} and out["reads"] == {}
        out = run(client, sid, "studio.sql('SELECT COUNT(*) AS n FROM sales')")
        assert "5" in text(out) and out["reads"] == {"sales": 2}
        assert "2" in text(run(client, sid, "studio.tables().shape[0]"))
        # Someone else changes the table: this kernel's save (based on v2) is refused, as everywhere.
        engine_table(engine_url, "sales", [{"x": 99, "amount": 1.0}])
        out = run(client, sid, "studio.save(df, 'sales', 'stale')")
        assert out["status"] == "error" and "changed since" in out["error"]["evalue"]
        assert "studio_lib" not in "\n".join(out["error"]["traceback"])     # the error points at the cell, not the helper
        res = run(client, sid, "r = studio.run('stats.normality', table='sales', version=1, column='amount')\nsorted(r)[:3]")
        assert res["status"] == "ok" and res["kept"] == {"sales": 1} and res["reads"] == {}, res
        assert res["status"] == "ok", res
    finally:
        client.delete(f"/sessions/{sid}", headers=H)


def test_a_kernel_cannot_reach_another_workspace(client, engine_url):
    engine_table(engine_url, "secret", [{"s": 1}], tenant="org-other")
    sid = client.post("/sessions", headers=H, json={"language": "python"}).json()["id"]
    try:
        out = run(client, sid, "import studio\nstudio.table('secret')")
        assert out["status"] == "error" and "secret" in out["error"]["evalue"]
        code = ("import os, urllib.request\n"
                "req = urllib.request.Request(os.environ['STUDIO_ENGINE_URL'] + '/v2/catalog', headers={"
                "'X-Workspace-Token': os.environ['STUDIO_WORKSPACE_TOKEN'], 'X-Engine-Tenant': 'org-other'})\n"
                "urllib.request.urlopen(req)")
        out = run(client, sid, code)
        assert out["status"] == "error" and "401" in out["error"]["evalue"]
        # Another workspace can't use, see or stop this kernel.
        other = {"X-Kernel-Token": "kt", "X-Engine-Tenant": "org-other"}
        assert client.post(f"/sessions/{sid}/execute", headers=other, json={"code": "1"}).status_code == 404
        assert client.get("/sessions", headers=other).json() == []
        assert client.delete(f"/sessions/{sid}", headers=other).status_code == 404
    finally:
        client.delete(f"/sessions/{sid}", headers=H)


def test_timeouts_and_limits(client):
    a = client.post("/sessions", headers=H, json={"language": "python"}).json()["id"]
    b = client.post("/sessions", headers=H, json={"language": "python"}).json()["id"]
    try:
        r = client.post("/sessions", headers=H, json={"language": "python"})
        assert r.status_code == 429 and r.json()["code"] == "too_many_kernels"
        out = run(client, a, "import time\ntime.sleep(30)", timeout=2)
        assert out["status"] == "timeout"
        assert "ok" in text(run(client, a, "'ok'"))       # interrupted, still usable
        assert client.post(f"/sessions/{a}/restart", headers=H).json()["executionCount"] == 0
        assert run(client, a, "x")["error"]["ename"] == "NameError"   # restart cleared the state
    finally:
        client.delete(f"/sessions/{a}", headers=H)
        client.delete(f"/sessions/{b}", headers=H)


@pytest.mark.skipif(not shutil.which("R"), reason="R is not installed")
def test_r_kernel_and_studio_package(client, engine_url):
    engine_table(engine_url, "metrics", [{"g": "a", "v": 1.5}, {"g": "b", "v": 2.5}, {"g": "a", "v": 3.0}])
    sid = client.post("/sessions", headers=H, json={"language": "r"}).json()["id"]
    try:
        assert "[1] 2" in text(run(client, sid, "1 + 1"))
        out = run(client, sid, "m <- studio::table('metrics')\nnrow(m)")
        assert "[1] 3" in text(out) and out["reads"] == {"metrics": 1}
        out = run(client, sid, "studio::save(m[m$g == 'a', ], 'metrics', 'Only group a')", cell="r1")
        assert out["status"] == "ok" and out["writes"][0]["version"] == 2
        v2 = engine_get(engine_url, "/v2/catalog/datasets/metrics?version=2")
        assert v2["codeLanguage"] == "r" and "studio::save" in v2["code"] and v2["operation"]["cell"] == "r1" and v2["inputs"] is None
        out = run(client, sid, "studio::sql('SELECT COUNT(*) AS n FROM metrics')$n")
        assert "[1] 2" in text(out)
        err = run(client, sid, "stop('boom')")
        assert err["status"] == "error" and "boom" in err["error"]["evalue"]
    finally:
        client.delete(f"/sessions/{sid}", headers=H)


def test_studio_is_ready_in_every_python_kernel(client):
    sid = client.post("/sessions", headers=H, json={"language": "python"}).json()["id"]
    try:
        out = run(client, sid, "studio.__name__")
        assert out["status"] == "ok" and "studio" in text(out) and out["executionCount"] == 1   # the preload isn't a cell
        client.post(f"/sessions/{sid}/restart", headers=H)
        assert run(client, sid, "studio.__name__")["status"] == "ok"
    finally:
        client.delete(f"/sessions/{sid}", headers=H)


def test_editor_and_side_panels(client):
    """Autocomplete, help, the variables panel, the data viewer and interactive tables: all from the real kernel."""
    sid = client.post("/sessions", headers=H, json={"language": "python"}).json()["id"]
    try:
        assert client.get("/sessions", headers=H).json()[0]["memoryMb"] > 0
        run(client, sid, "import pandas as pd\nsales = pd.DataFrame({'region': ['N', 'S', 'N', 'E'], 'amount': [10.0, 25.5, None, 7.0]})\nlimit = 3")
        c = client.post(f"/sessions/{sid}/complete", headers=H, json={"code": "sales.amo", "cursor": 9}).json()
        assert "amount" in [m["text"] for m in c["matches"]] and c["from"] == 6
        h = client.post(f"/sessions/{sid}/inspect", headers=H, json={"code": "pd.DataFrame", "cursor": 5}).json()
        assert h["found"] and "DataFrame" in h["text"]
        v = {x["name"]: x for x in client.get(f"/sessions/{sid}/variables", headers=H).json()["variables"]}
        assert v["sales"]["kind"] == "table" and v["sales"]["shape"] == [4, 2] and v["limit"]["kind"] == "number"
        assert "pd" not in v   # modules aren't variables
        f = client.get(f"/sessions/{sid}/frame", headers=H, params={"name": "sales", "sort": "amount", "desc": True, "limit": 2}).json()
        assert f["ok"] and f["total"] == 4 and f["rows"][0] == ["S", 25.5]
        amount = next(c for c in f["columns"] if c["name"] == "amount")
        assert amount["missing"] == 1 and amount["max"] == 25.5 and amount["kind"] == "number"
        s = client.get(f"/sessions/{sid}/frame", headers=H, params={"name": "sales", "search": "n"}).json()
        assert s["total"] == 2
        assert client.get(f"/sessions/{sid}/frame", headers=H, params={"name": "nope"}).json()["ok"] is False
        assert client.get(f"/sessions/{sid}/frame", headers=H, params={"name": "x; import os"}).status_code == 400
        # A data frame shows as an interactive table, with its HTML kept for .ipynb files.
        out = run(client, sid, "sales")
        data = out["outputs"][0]["data"]
        assert data["application/vnd.dss.table+json"]["allRows"] == 4 and "text/html" in data
        assert out["executionCount"] == 2   # the panels' questions are not cells
    finally:
        client.delete(f"/sessions/{sid}", headers=H)
