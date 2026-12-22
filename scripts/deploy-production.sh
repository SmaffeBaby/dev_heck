#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

readonly app=/srv/dev-check
readonly remote=https://github.com/SmaffeBaby/dev_heck.git
readonly site=https://dev-check.app.devcheck.ru
readonly registry=ghcr.io/smaffebaby/dev_heck
readonly sha=${1:-}
[[ $# == 1 && $sha =~ ^[0-9a-f]{40}$ ]]

exec 9>/run/lock/dev-check-deploy.lock
flock -w 120 9

repo=$app/deployment/repository.git
if [[ ! -d $repo ]]; then
    git init --bare "$repo"
fi
git --git-dir="$repo" fetch --no-tags --force "$remote" '+refs/heads/main:refs/remotes/origin/main'
main=$(git --git-dir="$repo" rev-parse --verify refs/remotes/origin/main)
if [[ $main != "$sha" ]]; then
    echo "Requested commit is no longer the tip of origin/main."
    exit 1
fi

previous_target=$(readlink "$app/current")
[[ $previous_target =~ ^releases/[a-zA-Z0-9-]+$ ]]
previous=$app/$previous_target
release=$app/releases/$sha

health() {
    curl --noproxy '*' -fsS --max-time 8 \
        --connect-to dev-check.app.devcheck.ru:443:172.29.250.3:32777 "$site/api/health" |
        python3 -c 'import json,sys; sys.exit(json.load(sys.stdin).get("status") != "ok")'
}

activate() {
    local directory=$1
    local flags=(-f compose.production.yaml)
    if [[ -f $directory/compose.release.yaml ]]; then
        flags+=(-f compose.release.yaml)
    fi
    if [[ -f $directory/compose.website-metrics.yaml ]]; then
        flags+=(-f compose.website-metrics.yaml)
    fi
    if [[ -f $directory/compose.production-cache.yaml ]]; then
        flags+=(-f compose.production-cache.yaml)
    fi
    (cd "$directory" && docker compose --env-file .env.production "${flags[@]}" \
        up -d --no-build --wait --wait-timeout 120)
}

switch_current() {
    local temporary
    temporary=$(mktemp -d "$app/.current.XXXXXXXX") || return
    ln -s "$1" "$temporary/current" || return
    mv -Tf "$temporary/current" "$app/current" || return
    rmdir "$temporary"
}

if [[ $previous == "$release" ]]; then
    health
    printf 'Release %s is already live and healthy.\n' "$sha"
    exit 0
fi

IFS= read -r -t 10 -n 129 registry_user
IFS= read -r -t 10 -n 8193 registry_token
[[ ${#registry_user} -le 128 && $registry_user =~ ^[[:graph:]]+$ &&
   ${#registry_token} -le 8192 && $registry_token =~ ^[[:graph:]]+$ ]]

registry_config=$(mktemp -d)
trap 'rm -rf -- "$registry_config"' EXIT
printf '%s\n' "$registry_token" | docker --config "$registry_config" login ghcr.io \
    --username "$registry_user" --password-stdin
unset registry_token

for component in frontend backend website-browser; do
    image=$registry-$component:$sha
    for attempt in 1 2 3 4; do
        if docker --config "$registry_config" pull "$image"; then
            break
        fi
        if [[ $attempt == 4 ]]; then
            echo "Could not pull $component after $attempt attempts." >&2
            exit 1
        fi
        echo "Retrying $component image pull in $((attempt * 5)) seconds."
        sleep "$((attempt * 5))"
    done
    docker tag "$image" "dev-check-production-$component:$sha"
done

if [[ ! -f $release/.prepared ]]; then
    staging=$(mktemp -d "$app/releases/.stage.XXXXXXXX")
    git --git-dir="$repo" archive "$sha" | tar -xf - -C "$staging"
    install -m 644 "$app/deployment/compose.production.yaml" "$staging/compose.production.yaml"
    install -m 600 "$app/deployment/.env.production" "$staging/.env.production"
    install -m 600 "$app/deployment/.env.server-inventory.local" "$staging/.env.server-inventory.local"
    cat > "$staging/compose.release.yaml" <<EOF
services:
  frontend:
    image: dev-check-production-frontend:$sha
  backend:
    image: dev-check-production-backend:$sha
  website-browser:
    image: dev-check-production-website-browser:$sha
EOF
    printf '%s\n' "$sha" > "$staging/RELEASE"
    find "$staging" -type d -exec chmod 755 {} +
    find "$staging" -type f ! -name '.env*' -exec chmod a+r {} +
    chmod 644 "$staging/.env.example"
    touch "$staging/.prepared"
    mv -T "$staging" "$release"
fi

(
    cd "$release"
    if [[ ! -f docker/Production.Caddyfile || ! -s docker/Production.Caddyfile ]]; then
        echo "Release is missing docker/Production.Caddyfile." >&2
        exit 1
    fi
    flags=(-f compose.production.yaml -f compose.release.yaml)
    if [[ -f compose.website-metrics.yaml ]]; then
        flags+=(-f compose.website-metrics.yaml)
    fi
    if [[ -f compose.production-cache.yaml ]]; then
        flags+=(-f compose.production-cache.yaml)
    fi
    docker compose --env-file .env.production "${flags[@]}" config --quiet
    if [[ -f compose.production-cache.yaml ]]; then
        docker compose --env-file .env.production "${flags[@]}" pull redis
    fi
)

if activate "$release" && switch_current "releases/$sha" && health; then
    printf 'Release %s is live and healthy.\n' "$sha"
else
    echo "Deploy failed. Restoring previous release." >&2
    switch_current "$previous_target"
    activate "$previous"
    health
    exit 1
fi
