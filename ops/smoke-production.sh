#!/usr/bin/env bash
# Qualification des images contre une MariaDB jetable et Caddy en HTTPS local.
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
project="benevolink-smoke-$(openssl rand -hex 5)"
temp=$(mktemp -d)
docker_temp=$temp
if command -v cygpath >/dev/null; then
  docker_temp=$(cygpath -am "$temp")
  repo=$(cygpath -am "$repo")
  export MSYS_NO_PATHCONV=1
fi

export BENEVOLINK_DB_NETWORK="$project-db"
export BENEVOLINK_EDGE_NETWORK="$project-edge"
export BENEVOLINK_HOST=localhost
export BENEVOLINK_STORAGE_PATH="$docker_temp"
export BACKEND_ENV_FILE="$docker_temp/backend.env"
export BENEVOLINK_CADDY_TRUSTED_PROXY=
export BACKEND_IMAGE="${BACKEND_IMAGE:?Image backend requise}"
export FRONTEND_IMAGE="${FRONTEND_IMAGE:?Image frontend requise}"
db="$project-db"
caddy="$project-caddy"

compose() {
  docker compose --env-file "$docker_temp/backend.env" -p "$project" \
    -f "$repo/compose.prod.yaml" -f "$docker_temp/compose.yaml" "$@"
}

cleanup() {
  local result=$?
  trap - EXIT
  if [[ -f "$temp/compose.yaml" && -n "$BENEVOLINK_CADDY_TRUSTED_PROXY" ]]; then
    compose down --volumes --remove-orphans || result=1
  fi
  for container in "$caddy" "$db"; do
    if docker container inspect "$container" >/dev/null 2>&1; then
      docker rm -fv "$container" >/dev/null || result=1
    fi
  done
  for network in "$BENEVOLINK_EDGE_NETWORK" "$BENEVOLINK_DB_NETWORK"; do
    if docker network inspect "$network" >/dev/null 2>&1; then
      docker network rm "$network" >/dev/null || result=1
    fi
  done
  rm -f -- "$temp/backend.env" "$temp/compose.yaml" "$temp/health" "$temp/headers"
  rmdir -- "$temp"
  exit "$result"
}
trap cleanup EXIT
umask 077

export MARIADB_ROOT_PASSWORD=$(openssl rand -hex 32)
export MARIADB_PASSWORD=$(openssl rand -hex 32)
access_secret=$(openssl rand -hex 32)
refresh_secret=$(openssl rand -hex 32)
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  for secret in "$MARIADB_ROOT_PASSWORD" "$MARIADB_PASSWORD" "$access_secret" "$refresh_secret"; do
    printf '::add-mask::%s\n' "$secret"
  done
fi
printf 'DATABASE_URL=mysql://smoke:%s@db:3306/benevolink_smoke\nSECRET_KEY=%s\nREFRESH_SECRET_KEY=%s\nTIME_ACCESS_TOKEN=30m\nTIME_REFRESH_TOKEN=1w\n' \
  "$MARIADB_PASSWORD" "$access_secret" "$refresh_secret" > "$temp/backend.env"
cat > "$temp/compose.yaml" <<'YAML'
services:
  backend:
    volumes:
      - qualification-files:/data/files
volumes:
  qualification-files:
YAML

docker network create "$BENEVOLINK_DB_NETWORK" >/dev/null
docker network create "$BENEVOLINK_EDGE_NETWORK" >/dev/null
docker run -d --name "$db" --network "$BENEVOLINK_DB_NETWORK" --network-alias db \
  -e MARIADB_ROOT_PASSWORD -e MARIADB_PASSWORD -e MARIADB_DATABASE=benevolink_smoke -e MARIADB_USER=smoke \
  mariadb:12.3.4 >/dev/null
docker run -d --name "$caddy" --network "$BENEVOLINK_EDGE_NETWORK" -p 127.0.0.1::443 \
  caddy:2.11.9-alpine caddy reverse-proxy --from https://localhost \
  --to http://benevolink-web:8080 --internal-certs >/dev/null
BENEVOLINK_CADDY_TRUSTED_PROXY=$(docker inspect -f \
  "{{(index .NetworkSettings.Networks \"$BENEVOLINK_EDGE_NETWORK\").IPAddress}}" "$caddy")
test -n "$BENEVOLINK_CADDY_TRUSTED_PROXY"

for _ in {1..60}; do
  if docker exec "$db" healthcheck.sh --connect --innodb_initialized >/dev/null 2>&1; then
    break
  fi
  sleep 2
done
docker exec "$db" healthcheck.sh --connect --innodb_initialized
compose run --rm --no-deps backend ./node_modules/.bin/prisma migrate deploy
compose run --rm --no-deps backend ./node_modules/.bin/prisma migrate diff \
  --from-config-datasource --to-schema prisma/schema.prisma --exit-code
compose up -d --wait --wait-timeout 240

port=$(docker port "$caddy" 443/tcp)
origin="https://localhost:${port##*:}"
curl_https() { curl --insecure --silent --show-error --max-time 10 "$@"; }
curl_https --fail "$origin/api/health" > "$temp/health"
curl_https --fail "$origin/login" > "$temp/health"
grep -q '<div id="root"' "$temp/health"
[[ $(curl_https -o "$docker_temp/health" -w '%{http_code}' "$origin/api/admin/storage") == 401 ]]
# Adresses fictives et mot de passe éphémère, utilisés uniquement dans la base de ce test.
password=$(openssl rand -hex 16)
mail=smoke@example.invalid
signup=$(printf '{"mail":"%s","password":"%s","profil":{"first_name":"Demo","last_name":"Smoke","phone_number":"0600000000"}}' "$mail" "$password")
login=$(printf '{"mail":"%s","password":"%s"}' "$mail" "$password")
[[ $(curl_https -o "$docker_temp/health" -w '%{http_code}' \
  -H 'Content-Type: application/json' --data "$signup" "$origin/api/auth/signup") == 201 ]]
curl_https --fail --dump-header "$docker_temp/headers" \
  -H 'Origin: https://localhost' -H 'Content-Type: application/json' \
  --data "$login" "$origin/api/auth/login" > "$temp/health"
grep -Eiq '^access-control-allow-origin: https://localhost' "$temp/headers"
grep -Eiq '^set-cookie: refresh_token=.*Path=/api/auth.*HttpOnly.*Secure.*SameSite=Strict' "$temp/headers"
grep -q '"accessToken"' "$temp/health"
curl_https --fail "$origin/api/socket.io/?EIO=4&transport=polling" > "$temp/health"
grep -q '^0{"sid":' "$temp/health"
# curl attend ensuite sur le flux, ce qui peut produire un code 28.
curl --insecure --silent --http1.1 --max-time 3 --dump-header "$docker_temp/headers" \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H "Sec-WebSocket-Key: $(openssl rand -base64 16)" \
  "$origin/api/socket.io/?EIO=4&transport=websocket" > /dev/null || [[ $? == 28 ]]
grep -q '^HTTP/1.1 101 ' "$temp/headers"
[[ $(compose exec -T backend printenv MAIL_TRANSPORT) == disabled ]]
echo 'Production : migrations, schéma, santé, navigation, authentification, cookies, CORS, accès admin, WebSocket, ClamAV et SMTP neutralisé.'
