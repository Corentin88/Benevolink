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

## 5. Environnements de test et recette de bout en bout

| Base | Usage | Stockage | Lancement |
|---|---|---|---|
| `benevolink` | application (Docker) | volume `benevolink_files` | jamais ciblée par un test, un reset ou une seed |
| `benevolink_test` | tests d'intégration du back SEULEMENT | aucun | `npm run test:integration` (`back/.env.test`) |
| `benevolink_e2e` | seed de recette + Cypress de bout en bout | `back/storage/e2e` | `ops/e2e/start-e2e.ps1` |

Le volume `benevolink_files_recette` (ancienne recette sur `benevolink_test`) n'est plus utilisé :
il est conservé tel quel, sans aucun script qui l'écrive.

Garde-fous :
- intégration : `back/src/testing/integration-global-setup.ts` (setup global Jest) refuse toute base
  autre que `benevolink_test` et tout SMTP non local ;
- seed (`back/src/seed/recette-seed.cli.ts`) : base `benevolink_e2e` seulement, vide de tout compte,
  stockage marqué (`.benevolink-storage` = `benevolink_e2e`), aucun SMTP externe ; administrateurs
  FICTIFS créés par la seed (`admin.recette@…`, `moderation.recette@…`), aucun compte réel copié ;
- scripts (`ops/e2e/common-e2e.ps1`) : `back/.env.e2e` doit cibler `benevolink_e2e` avec
  l'utilisateur dédié `benevolink_e2e` (droits limités à cette base) ; stockage contrôlé avant tout
  nettoyage (chemin exact `back/storage/e2e`, aucun lien symbolique ni jonction, marqueur correct ;
  dossier non marqué = refus, sauf `-AdoptStorage` explicite s'il ne contient que des zones de
  l'application) ; e-mails vers Mailpit local seul ; `.env.e2e`, stockage et `docs/` ignorés par Git.

Création unique (base, utilisateur dédié à mot de passe aléatoire, `back/.env.e2e`) :

```powershell
pwsh -File ops/e2e/setup-e2e-db.ps1
```

Campagne (repart toujours du même état initial : base recréée, migrations, stockage vidé, seed) :

```powershell
$env:SEED_PASSWORD = '<mot de passe de démonstration>'   # jamais écrit dans un fichier versionné
pwsh -File ops/e2e/start-e2e.ps1                          # reset + backend :3100 + front :5174
cd front; $env:CYPRESS_SEED_PASSWORD = $env:SEED_PASSWORD
npx cypress run --config-file cypress.e2e-real.config.ts
pwsh -File ops/e2e/start-e2e.ps1 -Stop
```

Réinitialisation seule : `pwsh -File ops/recette/reset-recette.ps1` (`-CheckOnly` : contrôles sans
écriture). Ports : `start-e2e.ps1 -ApiPort -FrontPort -SmtpPort`, côté Cypress `E2E_API_URL`,
`E2E_FRONT_URL`, `E2E_MAILPIT_URL` ; specs simulées : `CYPRESS_APP_URL` (défaut
`http://localhost:5173`). La seed tourne dans un conteneur temporaire de l'image backend (dépendances)
avec le code compilé du dépôt (`back/dist`) monté en lecture seule, dans le réseau `sgbd_default`.
Rapport et journaux : `docs/recette/` (ignoré par Git). La base principale n'a plus de procédure de
réinitialisation.
