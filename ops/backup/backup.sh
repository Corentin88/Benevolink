#!/bin/sh
# Bénévolink — sauvegarde cohérente sur VPS Linux (équivalent de backup.ps1).
#
# Fenêtre cohérente : backend arrêté (seul écrivain), dump MariaDB + archive du stockage, backend
# relancé même en cas d'échec. Aucun autre conteneur touché ; `db` jamais arrêté.
#
# Variables :
#   BACKUP_DIR      destination (défaut /srv/benevolink/backups)
#   STOCKAGE        déterminé depuis le montage /data/files du backend en cours
#   DB_CONTAINER    conteneur MariaDB (défaut db) ; DATABASE (défaut benevolink)
#   COMPOSE_FILE    fichiers Compose (défaut : compose.prod.yaml)
#
# Les anciennes sauvegardes ne sont jamais supprimées par ce script.
set -eu

REPO_ROOT=$(cd "$(dirname "$0")/../.." && pwd)
BACKUP_DIR=${BACKUP_DIR:-/srv/benevolink/backups}
DB_CONTAINER=${DB_CONTAINER:-db}
DATABASE=${DATABASE:-benevolink}
export COMPOSE_FILE="${COMPOSE_FILE:-$REPO_ROOT/compose.prod.yaml}"
compose() { docker compose --project-directory "$REPO_ROOT" "$@"; }

umask 077
mkdir -p "$BACKUP_DIR"
# Une seule sauvegarde à la fois pour éviter de redémarrer le backend pendant une autre copie.
exec 9>"$BACKUP_DIR/.backup.lock"
flock -n 9 || { echo "Une sauvegarde est déjà en cours" >&2; exit 1; }

BACKEND=$(compose ps -q backend)
[ -n "$BACKEND" ] || { echo "Le backend doit être démarré" >&2; exit 1; }
IMAGE=$(docker inspect --format '{{.Image}}' "$BACKEND")
STORAGE_SOURCE=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data/files"}}{{if eq .Type "volume"}}{{.Name}}{{else}}{{.Source}}{{end}}{{end}}{{end}}' "$BACKEND")
[ -n "$STORAGE_SOURCE" ] || { echo "Montage /data/files introuvable" >&2; exit 1; }

STAMP=$(date +%Y%m%d_%H%M%S)
DIR="$BACKUP_DIR/$STAMP"
mkdir "$DIR"
echo "=== Sauvegarde dans $DIR"

restart() {
  echo "=== Relance du backend"
  compose start backend >/dev/null
}
trap restart EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
compose stop backend >/dev/null

echo "=== Dump MariaDB ($DATABASE)"
docker exec "$DB_CONTAINER" sh -eu -c '
  password_file=${MARIADB_ROOT_PASSWORD_FILE:-${MYSQL_ROOT_PASSWORD_FILE:-}}
  if [ -n "$password_file" ]; then
    MYSQL_PWD=$(cat "$password_file")
  else
    MYSQL_PWD=${MARIADB_ROOT_PASSWORD:-${MYSQL_ROOT_PASSWORD:-}}
  fi
  export MYSQL_PWD
  exec mariadb-dump -uroot --single-transaction --routines --triggers --events --hex-blob --default-character-set=utf8mb4 "$1"
' sh "$DATABASE" >"$DIR/benevolink.sql"
tail -n 1 "$DIR/benevolink.sql" | grep -q 'Dump completed' || { echo "ÉCHEC : dump incomplet"; exit 1; }
if grep -Eq '^(USE|CREATE DATABASE) ' "$DIR/benevolink.sql"; then echo "ÉCHEC : dump lié à une base"; exit 1; fi

echo "=== Archive du stockage ($STORAGE_SOURCE, lecture seule)"
docker run --rm --network none --user root -v "$STORAGE_SOURCE:/data/files:ro" \
  --entrypoint tar "$IMAGE" -czf - --exclude=./tmp -C /data/files . >"$DIR/files.tar.gz"

(cd "$DIR" && sha256sum benevolink.sql files.tar.gz >SHA256SUMS)
echo "OK : $(tar -tzf "$DIR/files.tar.gz" | grep -c '^\./[a-z_]*/.') fichiers archivés"
restart
trap - EXIT INT TERM
echo "SAUVEGARDE TERMINÉE : $DIR (vérifier avec : cd $DIR && sha256sum -c SHA256SUMS)"
