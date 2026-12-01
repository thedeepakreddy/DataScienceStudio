# Notebook kernels

Python and R for the studio's **Jupyter Notebook**: real Jupyter kernels (ipykernel and
IRkernel), each working on one workspace's tables on the engine.

```text
studio server ── X-Kernel-Token + X-Engine-Tenant ──▶ kernel service ── starts ──▶ kernel (own user, memory cap, own folder)
                                                                                     │ X-Workspace-Token (one workspace, 26 h)
                                                                                     ▼
                                                                                   engine /v2
```

- Only the studio's server calls this service (`/api/kernel/*` in `server.ts`), naming the
  visitor's workspace. Another workspace's kernels are simply not found.
- Each kernel gets a key signed with `ENGINE_WORKSPACE_KEY` that opens only its workspace
  on the engine. It never sees `ENGINE_TOKEN`, `KERNEL_TOKEN` or the signing key.
- `sandbox_launch.py` starts each kernel as its own unprivileged user (when the service
  runs as root, as in the image), with an address-space cap and no core dumps.

## In a notebook

Python (`studio_lib/python/studio`):

```python
import studio
df = studio.table("sales")                 # latest version (or version=4), a DataFrame
studio.tables()                            # every table, its version and last change
studio.sql("SELECT region, SUM(amount) FROM sales GROUP BY 1")
studio.save(df, "sales", "Removed test rows")       # a new version; refused if the table changed since you read it
studio.run("ml.automl", table="sales", target="churned")   # any engine analysis
```

R (`studio_lib/r/studio`): `studio::table()`, `studio::tables()`, `studio::sql()`,
`studio::save()`, `studio::run()` and `studio::history()`, the same way.

Each read and save is noted in the kernel's folder, so the notebook can show which table
versions a cell used and warn when they move on.

## API

| Route | |
|---|---|
| `GET /health` | Up, and which languages are installed |
| `GET /info` | Languages, limits and this workspace's kernels |
| `GET /sessions`, `POST /sessions` `{language}` | List or start kernels |
| `POST /sessions/{id}/execute` `{code, timeout?}` | Run a cell: outputs, error, reads, writes, execution count |
| `POST /sessions/{id}/interrupt`, `/restart`, `DELETE /sessions/{id}` | Control a kernel |

## Settings

`KERNEL_TOKEN`, `ENGINE_URL`, `ENGINE_WORKSPACE_KEY` (required); `KERNEL_MAX_PER_WORKSPACE` (2),
`KERNEL_MAX_TOTAL` (8), `KERNEL_MEMORY_MB` (2048), `KERNEL_CELL_TIMEOUT_S` (600),
`KERNEL_IDLE_MINUTES` (30), `KERNEL_UID_BASE` (61000; 0 runs kernels as the service's user),
`KERNEL_WORK_DIR`.

## Tests

```bash
pip install -r ../mlops_service/requirements.txt -r requirements.txt
pytest tests      # starts a real engine; the R test runs when R and IRkernel are installed
```

Deploy: `scripts/deploy_kernels_cloudrun.sh` (see `docs/DEPLOY_ENGINE.md`).
