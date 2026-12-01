#!/usr/bin/env bash
# Deploys the notebook kernel service (Python and R for the studio's Jupyter Notebook) to
# Google Cloud Run, next to the engine, and connects the studio to it.
#
# Order: scripts/deploy_engine_cloudrun.sh, then this, then scripts/deploy_studio_cloudrun.sh
# (the studio script finds the kernel service and its token itself). In Google Cloud Shell,
# from the repository root:
#   git pull && PROJECT_ID=<project> bash scripts/deploy_kernels_cloudrun.sh
#
# Safe to run again. Secrets never appear on screen:
#   kernel-token          the studio's key to the kernel service (generated here)
#   engine-workspace-key  signs the short-lived keys each kernel gets for its own workspace
#                         on the engine (made by the engine script; generated here if missing)
#
# How it runs: kernels live inside the service's one instance (--max-instances 1), each as its
# own unprivileged user with a memory cap. KERNEL_MAX_TOTAL kernels fit in the instance's
# memory; an idle kernel stops after KERNEL_IDLE_MINUTES, and the instance shuts down when
# nobody has used a notebook for about 15 minutes (it costs nothing until the next run).
# To serve more people at once, see docs/DEPLOY_ENGINE.md ("Notebook kernels at scale").
set -euo pipefail

REGION="${REGION:-us-central1}"
SERVICE="${SERVICE:-askdeepakai-kernels}"
ENGINE_SERVICE="${ENGINE_SERVICE:-askdeepakai-engine}"
MEMORY="${MEMORY:-8Gi}"
KERNEL_MAX_TOTAL="${KERNEL_MAX_TOTAL:-3}"
say() { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ -f kernel_service/Dockerfile ] || die "Run this from the repository root."

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
if [ -z "$PROJECT_ID" ] || [ "$PROJECT_ID" = "(unset)" ]; then
  echo "Your projects:"; gcloud projects list --format="value(projectId)" | sed 's/^/  /'
  read -rp "Project ID (the one the engine runs in): " PROJECT_ID
fi
gcloud config set project "$PROJECT_ID" >/dev/null
say "Project $PROJECT_ID, region $REGION"

ENGINE_URL=$(gcloud run services describe "$ENGINE_SERVICE" --region "$REGION" --format='value(status.url)' 2>/dev/null || true)
[ -n "$ENGINE_URL" ] || die "No engine service '$ENGINE_SERVICE' in $REGION. Run scripts/deploy_engine_cloudrun.sh first."
echo "  engine: $ENGINE_URL"

# ---------------------------------------------------------------- service account
# The kernels need no Google Cloud access at all: they reach only the engine, with their key.
SA="askdeepakai-kernels@${PROJECT_ID}.iam.gserviceaccount.com"
if ! gcloud iam service-accounts describe "$SA" >/dev/null 2>&1; then
  say "Creating the kernel service's account (no Google Cloud permissions)"
  gcloud iam service-accounts create askdeepakai-kernels --display-name="AskDeepakAI notebook kernels"
  sleep 10
fi

# ---------------------------------------------------------------- secrets
for name in kernel-token engine-workspace-key; do
  if ! gcloud secrets describe "$name" >/dev/null 2>&1; then
    say "Generating $name in Secret Manager"
    openssl rand -hex 32 | tr -d '\n' | gcloud secrets create "$name" --data-file=- --replication-policy=automatic >/dev/null
  fi
  gcloud secrets add-iam-policy-binding "$name" --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor >/dev/null
done
ENGINE_KEY_SET=$(gcloud run services describe "$ENGINE_SERVICE" --region "$REGION" --format=json | grep -c '"ENGINE_WORKSPACE_KEY"' || true)
if [ "$ENGINE_KEY_SET" = "0" ]; then
  say "Giving the engine the workspace key (it checks the kernels' keys with it)"
  ENGINE_SA=$(gcloud run services describe "$ENGINE_SERVICE" --region "$REGION" --format='value(spec.template.spec.serviceAccountName)')
  gcloud secrets add-iam-policy-binding engine-workspace-key --member="serviceAccount:$ENGINE_SA" --role=roles/secretmanager.secretAccessor >/dev/null
  gcloud run services update "$ENGINE_SERVICE" --region "$REGION" --update-secrets "ENGINE_WORKSPACE_KEY=engine-workspace-key:latest" --quiet >/dev/null
fi

# ---------------------------------------------------------------- deploy
# - gen2: a full Linux sandbox, so each kernel runs as its own user with its own limits.
# - --no-cpu-throttling: a running cell keeps its CPU between requests.
# - --session-affinity and one instance: a notebook's kernel lives in that instance.
say "Building and deploying the kernels (Cloud Build; about 10 minutes the first time)"
gcloud config set builds/timeout 3600 >/dev/null
gcloud run deploy "$SERVICE" --source kernel_service --region "$REGION" --service-account "$SA" \
  --execution-environment gen2 --cpu 2 --memory "$MEMORY" --min-instances 0 --max-instances 1 --concurrency 40 \
  --timeout 3600 --no-cpu-throttling --session-affinity --allow-unauthenticated --quiet \
  --update-env-vars "ENGINE_URL=${ENGINE_URL},KERNEL_MAX_TOTAL=${KERNEL_MAX_TOTAL},KERNEL_MAX_PER_WORKSPACE=${KERNEL_MAX_PER_WORKSPACE:-2},KERNEL_MEMORY_MB=${KERNEL_MEMORY_MB:-2048},KERNEL_IDLE_MINUTES=${KERNEL_IDLE_MINUTES:-30},KERNEL_CELL_TIMEOUT_S=${KERNEL_CELL_TIMEOUT_S:-600}" \
  --update-secrets "KERNEL_TOKEN=kernel-token:latest,ENGINE_WORKSPACE_KEY=engine-workspace-key:latest"
URL=$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')

say "Checking the kernels at $URL"
curl -fsS "$URL/health" && echo
code=$(curl -s -o /dev/null -w '%{http_code}' "$URL/sessions")
[ "$code" = "401" ] && echo "  without the token: 401 (protected) ✓" || die "The kernel service answered $code without a token; it should refuse."

say "Done"
echo "  Kernels: $URL"
echo "  Next:    PROJECT_ID=$PROJECT_ID bash scripts/deploy_studio_cloudrun.sh   (connects the studio to the kernels)"
