#!/bin/bash
set -euo pipefail
umask 077
cd /opt/fridge-notes
exec 9>/run/fridge-notes-release.lock
flock -w 300 9

IFS= read -r sha
IFS= read -r run
IFS= read -r api
IFS= read -r web
IFS= read -r renderer
IFS= read -r actor
IFS= read -r token
[[ $sha =~ ^[0-9a-f]{40}$ && $run =~ ^[1-9][0-9]{0,11}$ && $actor =~ ^[a-zA-Z0-9_-]+(\[bot\])?$ && -n $token ]]
for digest in "$api" "$web" "$renderer"; do
    [[ $digest =~ ^sha256:[a-f0-9]{64}$ ]]
done
if [[ -f active.env ]]; then
    previous_run=$(sed -n 's/^RUN_NUMBER=//p' active.env)
    if (( run < previous_run )); then
        echo "Skipping older release $sha"
        exit 0
    fi
fi

candidate=$(mktemp /opt/fridge-notes/candidate.XXXXXX)
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d /run/fridge-registry.XXXXXX)
cleanup() {
    rm -f -- "$candidate"
    rm -f -- "$DOCKER_CONFIG/config.json"
    rmdir -- "$DOCKER_CONFIG" 2>/dev/null || true
}
trap cleanup EXIT
printf 'APP_SHA=%s\nRUN_NUMBER=%s\nAPI_DIGEST=%s\nWEB_DIGEST=%s\nRENDERER_DIGEST=%s\n' \
    "$sha" "$run" "$api" "$web" "$renderer" >"$candidate"
compose=(docker compose --env-file secrets.env)
candidate_compose=("${compose[@]}" --env-file "$candidate")
active_compose=("${compose[@]}" --env-file active.env)
printf '%s' "$token" | docker login ghcr.io --username "$actor" --password-stdin >/dev/null
unset token
"${candidate_compose[@]}" config --quiet
"${candidate_compose[@]}" pull api web renderer
if [[ -f active.env ]]; then
    backup=$(mktemp backups/.before-release.XXXXXX)
    if ! "${active_compose[@]}" exec -T db pg_dump -U fridge -d fridge -Fc >"$backup"; then
        rm -f -- "$backup"
        exit 1
    fi
    mv -- "$backup" "backups/$(date -u +%Y%m%dT%H%M%SZ)-$sha.dump"
fi
if ! "${candidate_compose[@]}" up -d --wait --wait-timeout 180; then
    if [[ -f active.env ]]; then
        "${active_compose[@]}" up -d --wait --wait-timeout 180 || true
    fi
    exit 1
fi
mv -- "$candidate" active.env
find backups -maxdepth 1 -type f -name '*.dump' -mtime +14 -delete
logger -t fridge-notes-release -- "deployed sha=$sha run=$run"
echo "Deployed $sha"
