# Security policy

## Reporting a vulnerability

Please report security problems privately by email to
**support@datasciencestudio.run.place**, not in a public issue. Include what you found,
how to reproduce it, and its impact. You'll get an acknowledgement within 3
working days and a fix or plan within 30 days for confirmed issues. Please give
us that time before disclosing publicly.

In scope: the studio (this repository's web app and Node server) and its engine
(`mlops_service/`). Please don't test against other people's workspaces,
run denial-of-service tests, or access data that isn't yours.

## How the studio protects data

- **Separate workspaces.** Every visitor, signed-in person or organisation gets
  its own engine workspace. The server decides it from a signed session cookie,
  and the engine stores everything per workspace. See
  [docs/ENTERPRISE.md](docs/ENTERPRISE.md).
- **Secrets stay on the server.** The engine token, AI keys, the session secret
  and the sign-in client secret are server-side only (Secret Manager on Cloud
  Run). Visitors' own AI keys stay in their browser and are passed through per
  request, never stored or logged.
- **Sign-in** uses OpenID Connect with PKCE, state and nonce checks, and full
  ID-token verification.
- **Hardening:** httpOnly SameSite cookies, a cross-site request check,
  security headers, rate limits, size limits on uploads and requests, read-only
  SQL, a sandbox for custom code, and connectors that refuse private network
  addresses.
- **Models** are only loaded from files the engine wrote itself. There is no
  endpoint to upload a model file (joblib can run code when loading).

## Supported versions

Only the latest version on `main` receives security fixes.
