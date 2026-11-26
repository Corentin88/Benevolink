#!/bin/sh
# Bénévolink — sauvegarde cohérente sur VPS Linux (équivalent de backup.ps1).
#
# Fenêtre cohérente : backend arrêté (seul écrivain), dump MariaDB + archive du stockage, backend
# relancé même en cas d'échec. Aucun autre conteneur touché ; `db` jamais arrêté.
#
# Variables :
#   BACKUP_DIR      destination (défaut /srv/benevolink/backups)
#   STORAGE_SOURCE  volume Docker OU chemin absolu du bind mount (défaut /srv/benevolink/storage)
#   DB_CONTAINER    conteneur MariaDB (défaut db) ; DATABASE (défaut benevolink)
#   COMPOSE         commande compose (défaut : docker compose -f compose.yaml -f compose.prod.yaml)
#
# Copie hors serveur : à configurer (restic, rsync vers une autre machine…) — voir ops/README.md.
# Les anciennes sauvegardes ne sont jamais supprimées par ce script.
set -eu

REPO_ROOT=$(cd "$(dirname "$0")/../.." && pwd)
BACKUP_DIR=${BACKUP_DIR:-/srv/benevolink/backups}
STORAGE_SOURCE=${STORAGE_SOURCE:-/srv/benevolink/storage}
DB_CONTAINER=${DB_CONTAINER:-db}
DATABASE=${DATABASE:-benevolink}
COMPOSE=${COMPOSE:-docker compose --project-directory "$REPO_ROOT" -f "$REPO_ROOT/compose.yaml" -f "$REPO_ROOT/compose.prod.yaml"}
IMAGE=${BACKEND_IMAGE:-benevolink-backend}

STAMP=$(date +%Y%m%d_%H%M%S)
DIR="$BACKUP_DIR/$STAMP"
umask 077
mkdir -p "$DIR"
echo "=== Sauvegarde dans $DIR"

restart() {
  echo "=== Relance du backend"
  eval "$COMPOSE start backend" >/dev/null || echo "ATTENTION : relance du backend à vérifier"
}
eval "$COMPOSE stop backend" >/dev/null
trap restart EXIT

echo "=== Dump MariaDB ($DATABASE)"
docker exec "$DB_CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mariadb-dump -uroot --single-transaction --routines --triggers --events --hex-blob --default-character-set=utf8mb4 "$0"' "$DATABASE" >"$DIR/benevolink.sql"
tail -n 1 "$DIR/benevolink.sql" | grep -q 'Dump completed' || { echo "ÉCHEC : dump incomplet"; exit 1; }
if grep -Eq '^(USE|CREATE DATABASE) ' "$DIR/benevolink.sql"; then echo "ÉCHEC : dump lié à une base"; exit 1; fi

echo "=== Archive du stockage ($STORAGE_SOURCE, lecture seule)"
docker run --rm --network none --user root -v "$STORAGE_SOURCE:/data/files:ro" -v "$DIR:/backup" \
  --entrypoint tar "$IMAGE" -czf /backup/files.tar.gz --exclude=./tmp -C /data/files .

(cd "$DIR" && sha256sum benevolink.sql files.tar.gz >SHA256SUMS)
echo "OK : $(tar -tzf "$DIR/files.tar.gz" | grep -c '^\./[a-z_]*/.') fichiers archivés"
echo "SAUVEGARDE TERMINÉE : $DIR (vérifier avec : cd $DIR && sha256sum -c SHA256SUMS)"
