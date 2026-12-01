# Running the studio for the public and for organisations

This guide covers how the studio keeps each person's and each company's data
separate, how to turn on single sign-on, every security setting, and what is
and isn't in place yet for larger enterprise customers.

## How data is kept separate

```text
browser ── signed session cookie ──▶ studio server ── X-Engine-Token + X-Engine-Tenant ──▶ engine
            (httpOnly, SameSite=Lax)    (decides the workspace;           (keeps every workspace
                                         the browser can't choose it)      under tenants/<id>/)
```

1. **Every visitor gets a session.** The studio's server signs a session cookie
   with `SESSION_SECRET`. Without signing in, the session is an anonymous,
   private workspace for that browser.
2. **The server decides the workspace.** From the session it derives an opaque
   workspace id: `anon-…` per browser, `u-…` per signed-in person, or `org-…`
   per email domain when `WORKSPACE_MODE=org`. Ids are keyed hashes, so they
   reveal no one's identity and can't be guessed. Anything the browser sends as
   a workspace header is replaced.
3. **The engine keeps workspaces apart.** Every dataset, model, run, job,
   cached result, schedule and audit entry is stored under that workspace's own
   prefix. Background jobs and schedules run as the workspace that started
   them. With `ENGINE_REQUIRE_TENANT=1` (the deploy scripts set it) the engine
   refuses any request that doesn't name a workspace.
4. **Cloud Storage imports are fenced.** From the engine's own bucket, a
   workspace may only import files it uploaded itself.
5. **Notebook kernels hold a key to one workspace.** Python and R code in the
   Jupyter Notebook runs on the kernel service, which only the studio's server
   can call (`X-Kernel-Token`), for the visitor's workspace. Each kernel gets a
   short-lived key signed with `ENGINE_WORKSPACE_KEY` (`X-Workspace-Token`) that
   opens that one workspace on the engine, and nothing else: no other workspace,
   no erasing a workspace, no schedule ticks, no classic endpoints. The kernel
   never sees the engine's token. Each kernel runs as its own unprivileged user,
   with a memory cap and a folder no other kernel can read.

These guarantees are tested: `mlops_service/tests/test_v2_tenancy.py` and
`test_v2_workspace_keys.py` (engine), `kernel_service/tests/test_kernels.py`
(kernels: a kernel can't reach another workspace, its tokens or another
kernel's session) and `src/utils/auth.test.ts` (sessions, sign-in, workspaces, limits).

## Data lifecycle

| Where | What | How long | Deleted by |
|---|---|---|---|
| Browser (IndexedDB) | Datasets, versions, dashboards, reports, run history | Until the person clears it | The person |
| Engine workspace | Datasets sent for analysis, models, runs, results, schedules, audit log | Anonymous: 30 days without use (`ENGINE_ANON_TTL_DAYS`). Signed in: until deleted | *Account → Delete my data on the server* (`DELETE /v2/tenant`), or the retention job |
| Studio server memory | Results of long requests waiting to be collected | 10 minutes | Automatically |
| Cloud Logging | Request logs | Google's default (30 days) | Automatically |

Each workspace has a storage quota (`ENGINE_TENANT_MAX_MB`, 1024 MB by default
in the deploy script).

## Sign-in for everyone: Google, GitHub and email links

Besides single sign-on below, the studio can offer **Continue with Google**
(`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), **Continue with GitHub**
(`GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_SLUG`; the same
GitHub App powers the GitHub connector) and **email sign-in links**
(`RESEND_API_KEY`, `EMAIL_FROM`). These three give one workspace per verified
email address, whichever is used; single sign-on keeps its own workspaces.
`AUTH_ALLOWED_DOMAINS`, `AUTH_REQUIRED` and `WORKSPACE_MODE=org` apply to all of
them. Set-up steps: README → Deploy → Sign-in and GitHub.

## Single sign-on

Any OpenID Connect provider works: Google Workspace, Microsoft Entra ID (Azure
AD), Okta, Auth0, Keycloak, OneLogin and others.

1. Register a **web application** with your provider. The redirect (callback)
   URI is `https://<your studio>/api/auth/callback`. Scopes: `openid email profile`.
2. Set these on the studio:

| Setting | Example | Meaning |
|---|---|---|
| `OIDC_ISSUER` | `https://accounts.google.com`, `https://login.microsoftonline.com/<tenant-id>/v2.0`, `https://<org>.okta.com` | The provider (its `/.well-known/openid-configuration` must exist) |
| `OIDC_CLIENT_ID` | | From step 1 |
| `OIDC_CLIENT_SECRET` | | From step 1 (a secret: the deploy script stores it in Secret Manager) |
| `OIDC_PROVIDER_NAME` | `Google`, `Microsoft`, `Okta` | Shown on the sign-in button |
| `PUBLIC_URL` | `https://studio.example.com` | The studio's public address |
| `AUTH_ALLOWED_DOMAINS` | `acme.com,acme.co.uk` | Only these email domains may sign in (empty: any) |
| `AUTH_REQUIRED` | `1` | Nobody can use the studio without signing in |
| `WORKSPACE_MODE` | `org` | Everyone at the same email domain shares one workspace (default: one per person) |
| `SESSION_DAYS` | `7` | How long a sign-in lasts (1–90) |

With Cloud Run:

```bash
OIDC_ISSUER=https://login.microsoftonline.com/<tenant-id>/v2.0 OIDC_CLIENT_ID=<id> OIDC_PROVIDER_NAME=Microsoft \
AUTH_REQUIRED=1 AUTH_ALLOWED_DOMAINS=acme.com WORKSPACE_MODE=org PUBLIC_URL=https://studio.acme.com \
PROJECT_ID=<project> bash scripts/deploy_studio_cloudrun.sh
```

The sign-in uses the authorization-code flow with PKCE, a one-time state and
nonce, and checks the ID token's signature (the provider's published keys),
issuer, audience and expiry. Unverified emails and other domains are refused.

## Security settings

| Setting | Default | What it does |
|---|---|---|
| `SESSION_SECRET` | random per start (sessions reset) | **Required in production.** 32+ random characters. The deploy script generates it in Secret Manager. |
| `ENGINE_TOKEN` | — | Shared secret between the studio and the engine. Browsers never see it. |
| `ENGINE_REQUIRE_TENANT` | 0 (engine) | 1 = the engine refuses requests without a workspace. The deploy scripts set it. |
| `ENGINE_TENANT_MAX_MB` | none | Storage quota per workspace. |
| `ENGINE_ANON_TTL_DAYS` | 30 | Idle anonymous workspaces are erased after this. 0 = never. |
| `RATE_LIMIT_API_PER_MIN` | 600 | All `/api` requests, per person (or per address when anonymous). |
| `RATE_LIMIT_AI_PER_MIN` | 30 | Requests that call an AI model. |
| `RATE_LIMIT_HEAVY_PER_MIN` | 20 | Engine analyses, training, uploads, predictions, and starting or restarting a notebook kernel. |
| `ENGINE_WORKSPACE_KEY` | unset (off) | 32+ random characters, on the engine and the kernel service: signs the notebook kernels' one-workspace keys. The kernel deploy script generates it. |
| `KERNEL_TOKEN` | unset (notebooks off) | Shared secret between the studio and the kernel service. |
| `KERNEL_MAX_PER_WORKSPACE` | 2 | Kernels one workspace may run at once. |
| `KERNEL_MAX_TOTAL` | 8 (deploy script: 3) | Kernels the service runs at once. |
| `KERNEL_MEMORY_MB` | 2048 | Memory cap per kernel. |
| `KERNEL_CELL_TIMEOUT_S` | 600 | Longest a cell may run before it is interrupted. |
| `KERNEL_IDLE_MINUTES` | 30 | An unused kernel stops after this. |
| `RATE_LIMIT_LIVE_PER_MIN` | 1200 | Live-channel signals (presence, shared typing), per person. |
| `LIVE_POLL_MS` | 1000 | How often the studio's server asks the engine for news while someone in a workspace is connected. |
| `RATE_LIMIT` | on | `0` turns limits off (local development only). |
| `USAGE_LOGGING` | on | `0` turns off anonymous usage counts. |
| `OWNER_EMAILS` | none | Comma-separated verified emails that may open the owner dashboard at `/owner` (users, places, errors, abuse flags, suspensions, announcement). |
| `GEOIP_DB` | `/app/geo/dbip-city-lite.mmdb` | The DB-IP Lite city database for rough places on the owner dashboard (the Docker image downloads it; without it, places stay empty). |
| `ENGINE_OWNER_OPEN` | unset (engine) | Local development only: opens the engine's owner area without `ENGINE_TOKEN`. |

The server also sends security headers (no framing by other sites, no MIME
sniffing, a strict referrer policy, HSTS in production) and refuses
state-changing requests from other sites.

## Scaling

- **Studio:** sessions are signed cookies, so any instance can serve any
  request. Data changes reach every instance's tabs through the engine; passing
  signals (presence, shared typing) are relayed between tabs on the same instance. Long requests park their result in the instance's memory, so the
  deploy script turns on Cloud Run **session affinity**; raise
  `MAX_INSTANCES` for more visitors. Rate limits are counted per instance.
- **Engine:** stateless apart from running jobs; job records and results live
  in Cloud Storage. Run more instances with `--max-instances`; each runs
  `ENGINE_JOB_WORKERS` jobs at once. For heavy use, give it more CPU and
  memory (`--cpu 4 --memory 16Gi`) or use `--no-cpu-throttling`.
- **Notebook kernels:** they live inside the kernel service's one instance, so
  it runs with `--max-instances 1` and serves `KERNEL_MAX_TOTAL` kernels at
  once. For more, see "Notebook kernels at scale" in `docs/DEPLOY_ENGINE.md`.

## Enterprise readiness: what's done and what's next

| Area | Status |
|---|---|
| Tenant isolation (data, models, runs, jobs, schedules, audit) | Done, tested |
| Single sign-on (OpenID Connect), domain allow-list, required sign-in | Done, tested against a simulated provider |
| Per-organisation shared workspaces | Done (`WORKSPACE_MODE=org`) |
| Delete-my-data, automatic retention, storage quotas | Done |
| Rate limits, security headers, cross-site request protection | Done |
| Notebook kernels isolated per workspace (key, user, memory, folder) | Done, tested |
| Notebook kernels across many machines (one per container) | Next (see `docs/DEPLOY_ENGINE.md`) |
| Audit log per workspace, with the signed-in user | Done |
| Privacy policy and terms | Drafts in `public/`. **Have them reviewed by a lawyer** |
| Roles inside an organisation (admin, analyst, viewer) | Next |
| SAML and SCIM user provisioning | Next (OIDC covers most providers; SAML needs a library or a broker such as Auth0/WorkOS) |
| Server-side storage of the browser work (cross-device projects, sharing) | Next |
| Data residency choice (EU region), customer-managed encryption keys | Next (deploy a separate engine + bucket per region) |
| Shared rate-limit store across instances (Redis/Memorystore) | Next |
| Backups and point-in-time recovery of engine storage | Next (enable Cloud Storage object versioning) |
| SOC 2 / ISO 27001, penetration test, signed DPA | Not started: organisational work, typically after the first paying customers |
