#!/usr/bin/env bash
# Puts a Google Cloud external Application Load Balancer in front of the studio, so every other
# address reaches https://www.<domain>/ in ONE permanent (301) redirect:
#
#   http://www.<domain>/  → 301 → https://www.<domain>/
#   http://<domain>/      → 301 → https://www.<domain>/
#   https://<domain>/     → 301 → https://www.<domain>/
#   https://www.<domain>/ → the studio (200)
#
# Cloud Run's own domain mappings answer http:// with a 302 and can't redirect between hosts;
# a load balancer can. It costs about US$18 a month or more (forwarding rules and traffic).
#
# Run it in Google Cloud Shell from the repository root, after the studio is deployed:
#   PROJECT_ID=askdeepakai-maps bash scripts/setup_lb_cloudrun.sh            # set up, or show status
#   PROJECT_ID=askdeepakai-maps bash scripts/setup_lb_cloudrun.sh --cleanup  # after DNS is switched
#
# No downtime: the certificate is issued through DNS authorization (one CNAME record per
# domain) while the domain still points at Cloud Run. Switch the A records only once the script
# says the certificate is ACTIVE. Safe to run again: every step reuses what already exists.
#
# Settings (environment variables): DOMAIN (default datasciencestudio.run.place), REGION
# (us-central1), SERVICE (askdeepakai-studio).
set -euo pipefail

DOMAIN="${DOMAIN:-datasciencestudio.run.place}"
WWW="www.${DOMAIN}"
REGION="${REGION:-us-central1}"
SERVICE="${SERVICE:-askdeepakai-studio}"
P="studio-lb"   # name prefix for everything this script creates
say() { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
exists() { "$@" >/dev/null 2>&1; }

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
[ -n "$PROJECT_ID" ] && [ "$PROJECT_ID" != "(unset)" ] || die "Pass PROJECT_ID=<project>."
gcloud config set project "$PROJECT_ID" >/dev/null
say "Project $PROJECT_ID · $SERVICE in $REGION · https://$WWW"

# ---------------------------------------------------------------- cleanup (after DNS switch)
if [ "${1:-}" = "--cleanup" ]; then
  IP=$(gcloud compute addresses describe "$P-ip" --global --format='value(address)')
  for host in "$WWW" "$DOMAIN"; do
    got=$(getent ahostsv4 "$host" | awk '{print $1}' | sort -u | tr '\n' ' ')
    [[ " $got " == *" $IP "* ]] && [ "$(echo $got | wc -w)" = 1 ] || die "$host resolves to '$got', not only $IP. Switch DNS first (and wait for it to spread)."
  done
  say "DNS points at the load balancer; removing the old Cloud Run domain mappings"
  for host in "$WWW" "$DOMAIN"; do
    if exists gcloud beta run domain-mappings describe --domain "$host" --region "$REGION"; then
      gcloud beta run domain-mappings delete --domain "$host" --region "$REGION" --quiet
    fi
  done
  say "Done. Check: node scripts/check_seo.mjs https://$WWW"
  exit 0
fi

gcloud services enable compute.googleapis.com certificatemanager.googleapis.com --quiet
gcloud run services describe "$SERVICE" --region "$REGION" >/dev/null 2>&1 || die "No Cloud Run service $SERVICE in $REGION. Deploy the studio first."

# ---------------------------------------------------------------- address
say "Static IP address"
exists gcloud compute addresses describe "$P-ip" --global || gcloud compute addresses create "$P-ip" --global --ip-version=IPV4
IP=$(gcloud compute addresses describe "$P-ip" --global --format='value(address)')
echo "  $IP"

# The studio believes this address in X-Forwarded-For, so it still sees each visitor's own
# address (rate limits, usage limits, the owner dashboard's places). See trustProxy in security.ts.
current=$(gcloud run services describe "$SERVICE" --region "$REGION" --format=json | python3 -c "import json,sys; e=json.load(sys.stdin)['spec']['template']['spec']['containers'][0].get('env',[]); print(next((v.get('value','') for v in e if v['name']=='TRUSTED_PROXY_IPS'),''))")
if [ "$current" != "$IP" ]; then
  say "Telling the studio to trust the load balancer's address (a new revision)"
  gcloud run services update "$SERVICE" --region "$REGION" --update-env-vars "TRUSTED_PROXY_IPS=$IP" --quiet
fi

# ---------------------------------------------------------------- backend
say "Backend: the Cloud Run service"
exists gcloud compute network-endpoint-groups describe "$P-neg" --region "$REGION" || \
  gcloud compute network-endpoint-groups create "$P-neg" --region "$REGION" --network-endpoint-type=serverless --cloud-run-service="$SERVICE"
if ! exists gcloud compute backend-services describe "$P-backend" --global; then
  gcloud compute backend-services create "$P-backend" --global --load-balancing-scheme=EXTERNAL_MANAGED
fi
gcloud compute backend-services describe "$P-backend" --global --format='value(backends[].group)' | grep -q "$P-neg" || \
  gcloud compute backend-services add-backend "$P-backend" --global --network-endpoint-group="$P-neg" --network-endpoint-group-region="$REGION"

# ---------------------------------------------------------------- certificate (DNS authorization)
say "Certificate for $WWW and $DOMAIN"
for pair in "www:$WWW" "apex:$DOMAIN"; do
  name="$P-auth-${pair%%:*}"; host="${pair#*:}"
  exists gcloud certificate-manager dns-authorizations describe "$name" || \
    gcloud certificate-manager dns-authorizations create "$name" --domain="$host"
done
exists gcloud certificate-manager certificates describe "$P-cert" || \
  gcloud certificate-manager certificates create "$P-cert" --domains="$WWW,$DOMAIN" --dns-authorizations="$P-auth-www,$P-auth-apex"
exists gcloud certificate-manager maps describe "$P-certmap" || gcloud certificate-manager maps create "$P-certmap"
for pair in "www:$WWW" "apex:$DOMAIN"; do
  entry="$P-entry-${pair%%:*}"; host="${pair#*:}"
  exists gcloud certificate-manager maps entries describe "$entry" --map="$P-certmap" || \
    gcloud certificate-manager maps entries create "$entry" --map="$P-certmap" --certificates="$P-cert" --hostname="$host"
done

# ---------------------------------------------------------------- URL maps
# HTTPS: www goes to the studio; the bare domain gets one 301 to www (path and query kept).
# HTTP: everything gets one 301 straight to https://www (path and query kept).
say "Routing and redirects"
BACKEND="https://www.googleapis.com/compute/v1/projects/$PROJECT_ID/global/backendServices/$P-backend"
cat > /tmp/$P-https.yaml <<EOF
name: $P-https
defaultService: $BACKEND
hostRules:
- hosts: ['$DOMAIN']
  pathMatcher: to-www
pathMatchers:
- name: to-www
  defaultUrlRedirect:
    hostRedirect: $WWW
    httpsRedirect: true
    redirectResponseCode: MOVED_PERMANENTLY_DEFAULT
    stripQuery: false
EOF
cat > /tmp/$P-http.yaml <<EOF
name: $P-http
defaultUrlRedirect:
  hostRedirect: $WWW
  httpsRedirect: true
  redirectResponseCode: MOVED_PERMANENTLY_DEFAULT
  stripQuery: false
EOF
gcloud compute url-maps import "$P-https" --global --source=/tmp/$P-https.yaml --quiet
gcloud compute url-maps import "$P-http" --global --source=/tmp/$P-http.yaml --quiet

# ---------------------------------------------------------------- front ends
say "Front ends on $IP (ports 443 and 80)"
exists gcloud compute target-https-proxies describe "$P-https-proxy" --global || \
  gcloud compute target-https-proxies create "$P-https-proxy" --global --url-map="$P-https" --certificate-map="$P-certmap"
exists gcloud compute target-http-proxies describe "$P-http-proxy" --global || \
  gcloud compute target-http-proxies create "$P-http-proxy" --global --url-map="$P-http"
exists gcloud compute forwarding-rules describe "$P-https-rule" --global || \
  gcloud compute forwarding-rules create "$P-https-rule" --global --load-balancing-scheme=EXTERNAL_MANAGED \
    --address="$P-ip" --target-https-proxy="$P-https-proxy" --ports=443
exists gcloud compute forwarding-rules describe "$P-http-rule" --global || \
  gcloud compute forwarding-rules create "$P-http-rule" --global --load-balancing-scheme=EXTERNAL_MANAGED \
    --address="$P-ip" --target-http-proxy="$P-http-proxy" --ports=80

# ---------------------------------------------------------------- what to do next
STATE=$(gcloud certificate-manager certificates describe "$P-cert" --format='value(managed.state)')
say "DNS records (at your DNS provider for $DOMAIN)"
echo "  Step 1, now: add these CNAME records so Google can issue the certificate (nothing changes for visitors):"
for k in www apex; do
  gcloud certificate-manager dns-authorizations describe "$P-auth-$k" \
    --format='value(dnsResourceRecord.name,dnsResourceRecord.type,dnsResourceRecord.data)' | awk '{printf "    %-60s %-6s %s\n", $1, $2, $3}'
done
echo
echo "  Certificate: $STATE"
if [ "$STATE" = "ACTIVE" ]; then
  echo
  echo "  Step 2, now (the certificate is ready): point both names at the load balancer:"
  echo "    $DOMAIN.   A      $IP      (replace the old A records; delete any AAAA records)"
  echo "    $WWW.   A      $IP      (replace the CNAME to ghs.googlehosted.com)"
  echo
  echo "  Step 3, once DNS has spread (check: getent hosts $WWW):"
  echo "    PROJECT_ID=$PROJECT_ID bash scripts/setup_lb_cloudrun.sh --cleanup"
  echo "    node scripts/check_seo.mjs https://$WWW"
else
  echo "  Run this script again in 10–30 minutes, after adding the CNAME records. When the certificate"
  echo "  is ACTIVE it tells you which A records to change. Don't change them before that."
fi
