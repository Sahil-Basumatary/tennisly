#!/usr/bin/env bash
# Publishes the 3D models and every finished match's replay to Cloudflare Pages.
#
#   npx wrangler@4 login
#   ./scripts/publish-court-assets.sh
#
# Safe to rerun: only matches without a file are generated. If the backend fails part way,
# nothing is published and the next run carries on from there.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UPSTREAM="${REPLAY_EXPORT_UPSTREAM:-https://api-gateway-lryh.onrender.com}"
PROJECT="${CLOUDFLARE_PAGES_PROJECT:-tennisly-assets}"
OUT="${COURT_ASSETS_DIR:-$ROOT/.run/court-assets}"
MODELS="$ROOT/apps/web/public/models"
JAR="$ROOT/services/replay-service/target/replay-service-0.0.1-SNAPSHOT.jar"

if [[ -z "${JAVA_HOME:-}" ]]; then
  JAVA_HOME="$(/usr/libexec/java_home -v 21 2>/dev/null || true)"
  export JAVA_HOME
fi
if [[ -n "${JAVA_HOME:-}" ]]; then
  export PATH="$JAVA_HOME/bin:$PATH"
fi

for model in players/player_male.glb players/player_female.glb stadium_hard.glb stadium_grass.glb; do
  if [[ ! -s "$MODELS/$model" ]]; then
    echo "missing $MODELS/$model, see apps/web/ASSETS.md" >&2
    exit 1
  fi
done

cd "$ROOT"
./mvnw -pl services/replay-service -am package -DskipTests -q
mkdir -p "$OUT/replays"
java -cp "$JAR" \
  -Dloader.main=dev.sahilbasumatary.replayservice.export.ReplayExporter \
  org.springframework.boot.loader.launch.PropertiesLauncher "$UPSTREAM" "$OUT/replays"

# Each publish replaces the whole site, so the folder has to hold everything, not just new files.
rsync -a --delete "$MODELS/" "$OUT/models/"
cp infrastructure/cloudflare/court-assets/_headers infrastructure/cloudflare/court-assets/404.html "$OUT/"

# The free plan stops at 20,000 files, and moving to R2 takes some planning, so warn early.
FILES="$(find "$OUT" -type f | wc -l | tr -d ' ')"
echo "$FILES of 20000 files used on the free Cloudflare plan"
if (( FILES > 15000 )); then
  echo "WARNING: close to the free limit, plan the move to R2 storage" >&2
fi
npx --yes wrangler@4 pages deploy "$OUT" --project-name "$PROJECT" --branch main --commit-dirty=true
