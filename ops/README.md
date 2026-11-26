# Bénévolink — exploitation : stockage, sauvegardes, restauration, recette

## 1. Stockage des fichiers

| Élément | Développement (Windows, Docker Desktop) | Production (VPS Linux) |
|---|---|---|
| Chemin dans le conteneur | `/data/files` (`FILE_STORAGE_DIR`) | `/data/files` (inchangé) |
| Support | volume nommé `benevolink_files` | bind mount `${BENEVOLINK_STORAGE_PATH:-/srv/benevolink/storage}` (`compose.prod.yaml`) |
| Droits | gérés par Docker | `sudo install -d -o 1000 -g 1000 -m 700 /srv/benevolink/storage` (utilisateur `node`) |

Zones (créées par l'application, droits 700, fichiers 600, noms opaques de 32 caractères hexadécimaux) :

| Zone | Contenu | Règles |
|---|---|---|
| `quarantine` → `files` | pièces jointes du chat | quotas, droits par salon, ClamAV, purge J+7 du salon |
| `evidence` | preuves de modération | conservation des signalements, purge à échéance |
| `media_quarantine` → `media` | galerie d'événement, logo / couverture d'association, avatar | Sharp (WebP sans métadonnées), ClamAV, balayage des orphelins commun |
| `tmp` | écritures atomiques en cours | jamais sauvegardée |

Les justificatifs (désistements, contestations) restent dans MariaDB (`withdrawal_attachment`, 2 Mo,
purge à échéance). Aucun fichier n'est servi par nginx : tout passe par l'API, droits revérifiés.

Capacité : limitée par le disque. Alerte journalisée et visible par l'administration
(`GET /admin/storage`) au-delà de `STORAGE_ALERT_PERCENT` (80 % par défaut).

Quotas d'images : galerie 10 images de 10 Mo (source) par événement ; logo 5 Mo ; couverture 10 Mo ;
avatar 5 Mo ; une image en service par usage. Plafond global par association (500 Mo) : NON activé
(voir recommandation dans le rapport de recette).

## 2. Sauvegarde (PowerShell 7, poste de développement)

```powershell
pwsh -File ops/backup/backup.ps1                       # benevolink + benevolink_files
pwsh -File ops/backup/list-backups.ps1 -CheckHashes    # inventaire
pwsh -File ops/backup/verify-backup.ps1 -Snapshot '<dossier>' -RestoreTest
```

Cohérence : le backend (seul écrivain des fichiers et des métadonnées) est ARRÊTÉ pendant le dump
et l'archivage, puis relancé même en cas d'échec. Aucun envoi ni suppression ne peut donc survenir
entre le dump et l'archive. Le frontend reste en ligne (API indisponible quelques secondes) ;
`db` n'est jamais arrêté.

Contenu d'une sauvegarde (`D:\Sites Internet\Benevolink-backups\snapshots\<horodatage>\`) :
`benevolink.sql` (sans `USE`/`CREATE DATABASE`), `files.tar.gz`, `manifest.json` (migrations, lignes
par table, fichiers attendus / archivés / orphelins, empreintes), `SHA256SUMS`.

Les scripts ne suppriment jamais d'anciennes sauvegardes. Rotation : manuelle, après vérification
de la plus récente (`verify-backup.ps1 -RestoreTest`).

Secrets : jamais dans les sauvegardes ni dans Git. À conserver à part pour une restauration :
`back/.env.docker`, `.env` racine (copie chiffrée hors serveur).

## 3. Vérification et restauration

`verify-backup.ps1` : empreintes, dump complet, archive lisible ; avec `-RestoreTest`, restauration
dans `benevolink_restore_check` + volume `benevolink_files_restore_check` (supprimés ensuite), lignes
par table comparées au manifeste, références base ↔ fichiers restaurés.

Restauration réelle (manuelle, jamais automatique, après accord) :

1. `pwsh -File ops/backup/backup.ps1` (sauvegarde de l'état actuel).
2. `docker compose stop backend`.
3. Base : `docker cp benevolink.sql db:/tmp/r.sql` puis, dans `db`,
   `mariadb -uroot benevolink < /tmp/r.sql` (base vidée au préalable : `DROP`/`CREATE DATABASE`).
4. Fichiers : vider le volume puis `tar -xzf files.tar.gz -C /data/files` dans un conteneur
   temporaire monté sur le volume, `chown -R node:node`.
5. `docker compose start backend`, contrôle `verify-backup.ps1` sur une nouvelle sauvegarde.

## 4. VPS Linux (préparé, non déployé)

```sh
sudo install -d -o 1000 -g 1000 -m 700 /srv/benevolink/storage /srv/benevolink/backups
docker compose -f compose.yaml -f compose.prod.yaml up -d
BACKUP_DIR=/srv/benevolink/backups sh ops/backup/backup.sh   # cron quotidien conseillé
```

Restauration sur VPS vierge : installer Docker, le conteneur MariaDB, créer les dossiers ci-dessus,
restaurer `benevolink.sql` puis `files.tar.gz` dans `/srv/benevolink/storage` (`chown -R 1000:1000`),
démarrer avec la surcharge de production.

Copie hors serveur : À CONFIGURER (aucune destination définie). Outil libre conseillé : `restic`
(chiffrement, déduplication, rétention) vers un support que vous possédez (disque externe, NAS,
autre machine) ; non installé, aucun service payant.

## 5. Recette : réinitialisation avec conservation des administrateurs

```powershell
$env:SEED_PASSWORD = '<mot de passe de démonstration>'   # jamais écrit dans un fichier versionné
pwsh -File ops/recette/reset-recette.ps1 -Database benevolink_test -AdminSource benevolink -AdminIds "2,11,12"
```

Étapes (base de test) : sauvegarde → export des seules lignes des administrateurs désignés
(`user`, `profil`, adresse) avec empreinte → base recréée vide + `prisma migrate deploy` + diff vide
→ réimport des administrateurs → seed (conteneur temporaire de l'image backend, stockage
`benevolink_files_recette`) → vérifications (empreintes identiques, rôle admin actif, aucun autre
compte préexistant hors compte anonymisé par la seed, aucun admin de démonstration, références
base ↔ fichiers). Rapport, journal et mot de passe de démonstration : `docs/recette/` (ignoré par Git).

Garde-fous de la seed (`back/src/seed/recette-seed.cli.ts`) : base `benevolink_test` seulement
(`benevolink` exige `SEED_ALLOW_MAIN=benevolink`) ; stockage vérifié — `SEED_STORAGE_VOLUME` doit
valoir `benevolink_files_recette` (test) ou `benevolink_files` (principale) ET le dossier monté doit
contenir le marqueur `.benevolink-volume` portant ce nom (écrit par le script) ; base sans compte non
administrateur ; délai maximal `SEED_TIMEOUT_MINUTES` (90 par défaut, arrêt forcé 5 min après) ; un
même refus répété plus de 25 fois arrête la seed ; progression par étape (prévu, lignes créées,
durée, refus). Le script bloque la veille Windows pendant la seed (une veille gèle le processus).
Durée mesurée : ~2 min dans le réseau Docker (contre ~50 min lancée depuis Windows via le port 3310).

Base principale (administrateurs conservés : 2, 11, 12) :

```powershell
pwsh -File ops/recette/reset-recette.ps1 -Database benevolink -AdminIds 2,11,12 -CheckOnly   # lecture seule
pwsh -File ops/recette/reset-recette.ps1 -Database benevolink -ConfirmMainDatabase benevolink -AdminIds 2,11,12
```

Différences : sauvegarde + restauration isolée obligatoires (administrateurs contrôlés dans la copie
restaurée avant toute écriture ; après la purge, seuls les comptes désignés doivent subsister) ; backend arrêté pendant l'opération
(relancé à la fin) ; **aucun `DROP DATABASE`** : migrations en attente appliquées (URL root en
mémoire, le compte applicatif n'a pas de droits DDL) puis purge des données (`Invoke-DataPurge` :
toutes les tables vidées sauf `_prisma_migrations` et les lignes `user` / `profil` / adresse des
administrateurs conservés) ; stockage `benevolink_files` (fichiers des anciennes lignes devenus
orphelins, supprimés par le balayage de l'application). Prérequis : image backend reconstruite
(seed + migration `image_assets`), puis `docker compose up -d --no-deps backend frontend` pour
déployer le nouveau code. **Uniquement après accord explicite.**
