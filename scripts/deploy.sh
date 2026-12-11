#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PROJECT_ID:?Set PROJECT_ID to the Google Cloud project ID}"
region="${REGION:-us-central1}"
bucket="${RUN_BUCKET:-${PROJECT_ID}-portoptim-runs}"
service=portoptim
account="portoptim-runtime@${PROJECT_ID}.iam.gserviceaccount.com"
secret=portoptim-nm-license
image="${region}-docker.pkg.dev/${PROJECT_ID}/portoptim/portoptim:$(git rev-parse --short HEAD)"
cloud=(gcloud --project="$PROJECT_ID" --quiet)

"${cloud[@]}" services enable secretmanager.googleapis.com

license_exists=0
if "${cloud[@]}" secrets describe "$secret" >/dev/null 2>&1; then
  license_exists=1
elif [[ ! -r "${NM_LICENSE_FILE:-}" ]]; then
  echo "Provide NM_LICENSE_FILE or an existing $secret Secret Manager secret." >&2
  exit 1
fi

./scripts/dependencies.sh
"${cloud[@]}" services enable run.googleapis.com artifactregistry.googleapis.com \
  cloudbuild.googleapis.com storage.googleapis.com iam.googleapis.com

if ! "${cloud[@]}" iam service-accounts describe "$account" >/dev/null 2>&1; then
  "${cloud[@]}" iam service-accounts create portoptim-runtime --display-name="PortOptim runtime"
fi
if ! "${cloud[@]}" storage buckets describe "gs://$bucket" >/dev/null 2>&1; then
  "${cloud[@]}" storage buckets create "gs://$bucket" --location="$region" \
    --uniform-bucket-level-access --public-access-prevention
fi
for role in roles/storage.objectCreator roles/storage.objectViewer; do
  "${cloud[@]}" storage buckets add-iam-policy-binding "gs://$bucket" \
    --member="serviceAccount:$account" --role="$role" >/dev/null
done
if [[ "$license_exists" == 0 ]]; then
  "${cloud[@]}" secrets create "$secret" --replication-policy=automatic --data-file="$NM_LICENSE_FILE"
fi
"${cloud[@]}" secrets add-iam-policy-binding "$secret" \
  --member="serviceAccount:$account" --role=roles/secretmanager.secretAccessor >/dev/null
if ! "${cloud[@]}" artifacts repositories describe portoptim --location="$region" >/dev/null 2>&1; then
  "${cloud[@]}" artifacts repositories create portoptim --repository-format=docker --location="$region"
fi
"${cloud[@]}" builds submit --region="$region" --config=scripts/cloudbuild.yaml --substitutions="_IMAGE=$image" .
# Reachable only through the load balancer at portoptim.nmfin.tech, which serves everyone.
"${cloud[@]}" run deploy "$service" --image="$image" --region="$region" --execution-environment=gen2 \
  --service-account="$account" --port=3000 --memory=768Mi --cpu=1 --concurrency=8 \
  --min-instances=1 --max-instances=3 --cpu-boost --timeout=60 \
  --set-env-vars="RUN_BUCKET=$bucket" --set-secrets="/secrets/nm.lic=$secret:latest" \
  --ingress=internal-and-cloud-load-balancing --no-invoker-iam-check
