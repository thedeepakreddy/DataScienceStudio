#!/usr/bin/env bash
# Deploys the studio (the web app and its Node server) to Google Cloud Run, in the
# same project and region as the engine, and points it at the engine.
#
# Deploy the engine first (scripts/deploy_engine_cloudrun.sh). Then, in Google Cloud
# Shell (already logged in to gcloud), from the repository root:
#   git pull && PROJECT_ID=<project> bash scripts/deploy_studio_cloudrun.sh
#
# Safe to run again: every step reuses what already exists, and settings you changed
# in the console are kept. API keys are read with hidden prompts and stored in Secret
# Manager; they never appear on screen. Press Enter at a prompt to keep the saved key
# (or to skip a key you don't use).
#
# Optional settings, passed the same way as PROJECT_ID (kept on reruns if left out):
#   ARC_BASE_URL, ARC_USER_URL, ARC_MODEL, GEMINI_MODEL_TIER
#   Sign-in and GitHub (see README → Deploy → Sign-in and GitHub). The script prints the
#   callback addresses to register; the secrets are asked for at hidden prompts:
#     GOOGLE_CLIENT_ID                     Continue with Google
#     GITHUB_APP_CLIENT_ID, GITHUB_APP_SLUG  Continue with GitHub and the GitHub connector
#     EMAIL_FROM                           email sign-in links (with a Resend API key)
#     GITHUB_URL, GITHUB_API_URL           only for GitHub Enterprise Server
#   Single sign-on (any OpenID Connect provider; see docs/ENTERPRISE.md):
#     OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_PROVIDER_NAME (the client secret is asked for at a hidden prompt),
#     AUTH_REQUIRED=1, AUTH_ALLOWED_DOMAINS, WORKSPACE_MODE=org, PUBLIC_URL
#   OWNER_EMAILS   who may open the owner dashboard at /owner: your sign-in email(s), comma-separated
#                  (use semicolons instead of commas here, e.g. OWNER_EMAILS="a@x.com;b@y.com")
#   MAX_INSTANCES  how many studio instances may run (default 1); requests from one browser
#                  stay on one instance (session affinity), so background jobs still work
#   CUSTOM_DOMAIN  your own address for the studio (e.g. www.example.com), mapped with
#                  gcloud beta run domain-mappings; it is added to the bucket's upload origins
set -euo pipefail

REGION="${REGION:-us-central1}"
SERVICE="${SERVICE:-askdeepakai-studio}"
ENGINE_SERVICE="${ENGINE_SERVICE:-askdeepakai-engine}"
say() { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ -f Dockerfile ] && [ -f server.ts ] || die "Run this from the repository root."

# ---------------------------------------------------------------- project
PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
if [ -z "$PROJECT_ID" ] || [ "$PROJECT_ID" = "(unset)" ]; then
  echo "Your projects:"; gcloud projects list --format="value(projectId)" | sed 's/^/  /'
  read -rp "Project ID (the one the engine runs in): " PROJECT_ID
fi
gcloud config set project "$PROJECT_ID" >/dev/null
say "Project $PROJECT_ID, region $REGION"

gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com \
  secretmanager.googleapis.com iam.googleapis.com --quiet

# ---------------------------------------------------------------- engine
ENGINE_URL=$(gcloud run services describe "$ENGINE_SERVICE" --region "$REGION" --format='value(status.url)' 2>/dev/null || true)
[ -n "$ENGINE_URL" ] || die "No engine service '$ENGINE_SERVICE' in $REGION. Run scripts/deploy_engine_cloudrun.sh first."
gcloud secrets describe engine-token >/dev/null 2>&1 || die "No engine-token secret. Run scripts/deploy_engine_cloudrun.sh first."
echo "  engine: $ENGINE_URL"

# ---------------------------------------------------------------- service account
SA="askdeepakai-studio@${PROJECT_ID}.iam.gserviceaccount.com"
if ! gcloud iam service-accounts describe "$SA" >/dev/null 2>&1; then
  say "Creating the studio's service account"
  gcloud iam service-accounts create askdeepakai-studio --display-name="AskDeepakAI studio"
  sleep 10  # IAM is eventually consistent
fi

# ---------------------------------------------------------------- secrets
# The studio's server reads these keys. Each is stored in Secret Manager and only the
# studio's service account can read it.
SECRETS="ENGINE_TOKEN=engine-token:latest"
grant() { gcloud secrets add-iam-policy-binding "$1" --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor >/dev/null; }
grant engine-token
# Signs session cookies and derives workspace ids. Generated once and never shown; rotating it
# signs everyone out and gives anonymous visitors new, empty workspaces.
if ! gcloud secrets describe studio-session-secret >/dev/null 2>&1; then
  say "Generating the session secret in Secret Manager"
  openssl rand -hex 32 | tr -d '\n' | gcloud secrets create studio-session-secret --data-file=- --replication-policy=automatic >/dev/null
fi
grant studio-session-secret
SECRETS="$SECRETS,SESSION_SECRET=studio-session-secret:latest"

ask_secret() {  # ask_secret ENV_NAME secret-name "description"
  local env="$1" name="$2" what="$3" value exists=0
  gcloud secrets describe "$name" >/dev/null 2>&1 && exists=1
  if [ "$exists" = 1 ]; then
    read -rsp "$what — saved already; paste a new one or press Enter to keep it: " value; echo
  else
    read -rsp "$what — paste it, or press Enter to skip: " value; echo
  fi
  if [ -n "$value" ]; then
    if [ "$exists" = 1 ]; then
      printf '%s' "$value" | gcloud secrets versions add "$name" --data-file=- >/dev/null
    else
      printf '%s' "$value" | gcloud secrets create "$name" --data-file=- --replication-policy=automatic >/dev/null
      exists=1
    fi
    echo "  saved $env"
  fi
  value=""
  if [ "$exists" = 1 ]; then
    grant "$name"
    SECRETS="$SECRETS,$env=$name:latest"
  fi
}
say "AI keys (stored in Secret Manager; nothing is shown)"
ask_secret ARC_API_KEY studio-arc-api-key "The studio's ARC key (ARC_API_KEY, recommended)"
ask_secret GEMINI_API_KEY studio-gemini-api-key "A Gemini key (GEMINI_API_KEY, optional fallback)"
# Sign-in and GitHub: each is turned on by its (non-secret) id, then its secret is asked for.
has_secret() { gcloud secrets describe "$1" >/dev/null 2>&1; }
if [ -n "${GOOGLE_CLIENT_ID:-}" ] || has_secret studio-google-client-secret; then
  say "Continue with Google"
  ask_secret GOOGLE_CLIENT_SECRET studio-google-client-secret "The Google OAuth client's secret (GOOGLE_CLIENT_SECRET)"
fi
if [ -n "${GITHUB_APP_CLIENT_ID:-}" ] || has_secret studio-github-client-secret; then
  say "Continue with GitHub, and the GitHub connector"
  ask_secret GITHUB_APP_CLIENT_SECRET studio-github-client-secret "The GitHub App's client secret (GITHUB_APP_CLIENT_SECRET)"
fi
if [ -n "${EMAIL_FROM:-}" ] || has_secret studio-resend-api-key; then
  say "Email sign-in links"
  ask_secret RESEND_API_KEY studio-resend-api-key "Your Resend API key (RESEND_API_KEY)"
fi
if [ -n "${OIDC_ISSUER:-}" ]; then
  say "Single sign-on with ${OIDC_PROVIDER_NAME:-$OIDC_ISSUER}"
  ask_secret OIDC_CLIENT_SECRET studio-oidc-client-secret "The sign-in app's client secret (OIDC_CLIENT_SECRET)"
fi

# Python and R notebooks: connect the kernel service when it has been deployed
# (scripts/deploy_kernels_cloudrun.sh). Without it the SQL Notebook still works.
KERNELS_URL=$(gcloud run services describe "${KERNEL_SERVICE:-askdeepakai-kernels}" --region "$REGION" --format='value(status.url)' 2>/dev/null || true)
if [ -n "$KERNELS_URL" ] && gcloud secrets describe kernel-token >/dev/null 2>&1; then
  grant kernel-token
  SECRETS="$SECRETS,KERNEL_TOKEN=kernel-token:latest"
  echo "  notebook kernels: $KERNELS_URL"
else
  echo "  notebook kernels: not deployed (Python and R notebooks off; run scripts/deploy_kernels_cloudrun.sh to add them)"
fi

# ---------------------------------------------------------------- settings
# KEEP_AWAKE=0: on Cloud Run the studio scales to zero when idle and starts in seconds.
# Pinging it would keep an instance running all month and use up the free allowance.
ENV_VARS="NODE_ENV=production,ML_SERVICE_URL=${ENGINE_URL},KEEP_AWAKE=0"
if [ -n "$KERNELS_URL" ]; then ENV_VARS="$ENV_VARS,KERNEL_SERVICE_URL=${KERNELS_URL}"; fi
for key in ARC_BASE_URL ARC_USER_URL ARC_MODEL GEMINI_MODEL_TIER OIDC_ISSUER OIDC_CLIENT_ID OIDC_PROVIDER_NAME AUTH_REQUIRED \
           AUTH_ALLOWED_DOMAINS WORKSPACE_MODE PUBLIC_URL SESSION_DAYS USAGE_LOGGING \
           GOOGLE_CLIENT_ID GITHUB_APP_CLIENT_ID GITHUB_APP_SLUG GITHUB_URL GITHUB_API_URL EMAIL_FROM OWNER_EMAILS; do
  if [ -n "${!key:-}" ]; then ENV_VARS="$ENV_VARS,$key=${!key}"; fi
done
# Commas separate the settings above, so several owner emails are written with semicolons.
ENV_VARS="${ENV_VARS//;/ }"
[ -n "${OWNER_EMAILS:-}" ] && echo "  owner dashboard (/owner) for: ${OWNER_EMAILS}"
# The version shown on the owner dashboard's Health page.
ENV_VARS="$ENV_VARS,STUDIO_VERSION=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"

# ---------------------------------------------------------------- deploy
# - Long requests run as background jobs whose results are kept in the server's memory,
#   and the browser collects them with short polls, so every poll must reach the same
#   instance: --session-affinity keeps each browser on one. MAX_INSTANCES (default 1)
#   caps the bill; raise it for more visitors.
# - --no-cpu-throttling: those background jobs keep running between polls. Billing is
#   per instance lifetime; with --min-instances 0 an idle studio shuts down after
#   about 15 minutes and costs nothing until the next visitor.
# - --timeout 3600: a long engine run can hold one request open for up to an hour.
say "Building and deploying the studio (Cloud Build; about 5 minutes)"
gcloud config set builds/timeout 3600 >/dev/null
gcloud run deploy "$SERVICE" --source . --region "$REGION" --service-account "$SA" \
  --cpu 1 --memory 1Gi --min-instances 0 --max-instances "${MAX_INSTANCES:-1}" --concurrency 80 --timeout 3600 \
  --no-cpu-throttling --cpu-boost --session-affinity --allow-unauthenticated --quiet \
  --update-env-vars "$ENV_VARS" \
  --update-secrets "$SECRETS"
URL=$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')

say "Checking the studio at $URL"
# Not /healthz: Cloud Run's front end keeps paths ending in "z" for itself and answers 404.
curl -fsS -o /dev/null "$URL/" && echo "  studio page ✓" || die "The studio didn't answer at $URL. See: gcloud run services logs read $SERVICE --region $REGION"
curl -fsS "$URL/api/ai/status" >/dev/null && echo "  /api/ai/status ✓"
code=$(curl -s -o /dev/null -w '%{http_code}' "$URL/api/engine/info")
echo "  /api/engine/info -> $code (200 means the studio reaches the engine; the first call can take a minute while the engine wakes)"

# ---------------------------------------------------------------- bucket CORS
# Large files go from the browser straight to the engine's bucket, so the bucket must
# accept uploads from the studio's address. Origins already allowed are kept.
BUCKET="gs://${PROJECT_ID}-engine"
if gcloud storage buckets describe "$BUCKET" >/dev/null 2>&1; then
  NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
  EXISTING=$(gcloud storage buckets describe "$BUCKET" --format=json 2>/dev/null || echo '{}')
  python3 - "$EXISTING" "$URL" "https://${SERVICE}-${NUMBER}.${REGION}.run.app" ${CUSTOM_DOMAIN:+"https://${CUSTOM_DOMAIN#https://}"} > /tmp/studio-cors.json <<'EOF'
import json, sys
desc = json.loads(sys.argv[1] or "{}")
rules = desc.get("cors_config") or desc.get("cors") or []
origins = [o for r in rules for o in r.get("origin", [])]
for o in sys.argv[2:]:
    if o not in origins:
        origins.append(o)
print(json.dumps([{"origin": origins, "method": ["PUT"], "responseHeader": ["Content-Type"], "maxAgeSeconds": 3600}]))
EOF
  gcloud storage buckets update "$BUCKET" --cors-file=/tmp/studio-cors.json >/dev/null && echo "  bucket accepts direct uploads from $URL${CUSTOM_DOMAIN:+ and https://${CUSTOM_DOMAIN#https://}}"
fi

# ---------------------------------------------------------------- tell search engines
# IndexNow: Bing (which ChatGPT and Copilot search draw on), Yandex and others hear about
# every page in the sitemap right away instead of on their next crawl. Only for the public
# address, and only once it serves the key in public/indexnow.txt. SKIP_INDEXNOW=1 turns it off.
if [ -n "${PUBLIC_URL:-}" ] && [ -z "${SKIP_INDEXNOW:-}" ] && [ -f public/indexnow.txt ]; then
  SITE="${PUBLIC_URL%/}"; HOST="${SITE#https://}"; HOST="${HOST%%/*}"
  KEY=$(tr -d '[:space:]' < public/indexnow.txt)
  LIVE_KEY=$(curl -fsS "$SITE/indexnow.txt" 2>/dev/null | tr -d '[:space:]' || true)
  if [ "$KEY" = "$LIVE_KEY" ]; then
    PAGES=$(curl -fsS "$SITE/sitemap.xml" 2>/dev/null | sed -n 's:.*<loc>\(.*\)</loc>.*:"\1":p' | paste -sd, - || true)
    if [ -n "$PAGES" ]; then
      code=$(curl -s -o /dev/null -w '%{http_code}' -X POST https://api.indexnow.org/indexnow \
        -H 'Content-Type: application/json; charset=utf-8' \
        --data "{\"host\":\"$HOST\",\"key\":\"$KEY\",\"keyLocation\":\"$SITE/indexnow.txt\",\"urlList\":[$PAGES]}" || true)
      echo "  IndexNow: told search engines about $(echo "$PAGES" | tr ',' '\n' | wc -l | tr -d ' ') pages -> $code (200 or 202 means accepted)"
    fi
  else
    echo "  IndexNow skipped: $SITE/indexnow.txt doesn't show the new key yet (a custom domain can take a minute)"
  fi
fi

say "Done"
echo "  Studio:  $URL"
echo "  Engine:  $ENGINE_URL"
SIGNIN=$(curl -fsS "$URL/api/auth/me" 2>/dev/null || true)
BASE="${PUBLIC_URL:-$URL}"
echo
echo "  Sign-in and GitHub: $(echo "$SIGNIN" | grep -o '"signIn":{[^}]*}' || echo 'unknown')"
echo "  Addresses to register (use the same address people open; set PUBLIC_URL to your own domain):"
echo "    Google OAuth client, Authorized redirect URI:  $BASE/api/auth/google/callback"
echo "    GitHub App, Callback URL:                      $BASE/api/github/callback"
echo "    GitHub App, Homepage URL:                      $BASE"
echo "    GitHub App, Setup URL (Redirect on update):    $BASE/?github=installed"
echo
echo "  Your own domain: Cloud Run → $SERVICE → Integrations / Domain mappings."
