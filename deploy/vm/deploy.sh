#!/usr/bin/env bash
# Deploy Tinderbox's worker to the shared VM. Runs on the laptop (Git Bash). Never pipes into ssh stdin:
# files go up with gcloud compute scp, then one ssh --command runs remote-setup.sh.
#   bash deploy/vm/deploy.sh            # deploys the committed, pushed HEAD
set -euo pipefail
APP="$(cd "$(dirname "$0")/../.." && pwd)"
VM=longtail-workers; ZONE=us-central1-a; PROJECT=project-5523359e-5941-4df4-998
G=(--zone "$ZONE" --project "$PROJECT" --strict-host-key-checking=no)
SHA="$(git -C "$APP" rev-parse HEAD)"
git -C "$APP" fetch --quiet origin
git -C "$APP" branch -r --contains "$SHA" | grep -q . || { echo "HEAD $SHA is not pushed; push first"; exit 1; }
DROP="$(mktemp -d)"
trap 'find "$DROP" -type f -delete; rmdir "$DROP"' EXIT
# env for the VM: names this worker needs, values from the app's .env.local, plus VM settings
KEYS='^(COINGECKO_API_KEY|COINGECKO_BASE|SOLANA_CLUSTER|SOLANA_RPC_DEVNET|SOLANA_RPC_MAINNET|JUPITER_API_KEY|JUPITER_BASE|TREASURY_WALLET|LOOKOUT_PUBKEY|USDC_MINT_DEVNET|WATCH_PRICE_USDC|TELEGRAM_BOT_TOKEN|TELEGRAM_BOT_USERNAME|GCP_PROJECT_ID)='
grep -E "$KEYS" "$APP/.env.local" | tr -d '\015' > "$DROP/env" || true
{
  echo "STORE=gcs"
  echo "GCS_BUCKET=tinderbox-board-1948"
  echo "CG_DAILY_CAP=${CG_DAILY_CAP:-2600}"
  echo "NEXT_PUBLIC_SITE_URL=${SITE_URL:-https://tinderbox-six.vercel.app}"
} >> "$DROP/env"
# the devnet lookout key only (signs the daily memo); never a mainnet key
tar -czf "$DROP/keys.tgz" -C "$HOME/.long-tail/tinderbox" lookout-devnet.json
# warm cache (optional): avoids re-buying responses the laptop already holds
[ -d "$APP/data/cache" ] && tar -czf "$DROP/cache.tgz" -C "$APP/data" cache || true
tr -d '\015' < "$APP/deploy/vm/remote-setup.sh" > "$DROP/remote-setup.sh"
tr -d '\015' < "$APP/deploy/vm/tinderbox-worker.service" > "$DROP/tinderbox-worker.service"
gcloud compute ssh "$VM" "${G[@]}" --command "mkdir -p /tmp/tinderbox-drop && chmod 700 /tmp/tinderbox-drop"
gcloud compute scp "${G[@]}" "$DROP/env" "$DROP/keys.tgz" "$DROP/remote-setup.sh" "$DROP/tinderbox-worker.service" $( [ -f "$DROP/cache.tgz" ] && echo "$DROP/cache.tgz" ) "$VM:/tmp/tinderbox-drop/"
gcloud compute ssh "$VM" "${G[@]}" --command "bash /tmp/tinderbox-drop/remote-setup.sh $SHA"
echo "deployed $SHA to $VM"
