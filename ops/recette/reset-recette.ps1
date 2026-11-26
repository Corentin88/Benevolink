<#
.SYNOPSIS
  Réinitialise une base Bénévolink en CONSERVANT les comptes administrateurs désignés, puis charge
  la seed de recette. Validé sur `benevolink_test` ; la base principale exige une autorisation
  explicite (-ConfirmMainDatabase benevolink) et une sauvegarde vérifiée par restauration isolée.

.DESCRIPTION
  1. Contrôles : base autorisée, administrateurs désignés existants (rôle admin).
  2. Sauvegarde (principale : backup.ps1 + verify-backup.ps1 -RestoreTest obligatoires).
  3. Export des SEULES lignes des administrateurs (user, profil, adresse du profil) + empreinte.
  4. Base recréée VIDE puis schéma par `prisma migrate deploy` (historique réel) + diff vide.
  5. Réimport des administrateurs (identifiant, e-mail, hachage, rôle, dates inchangés).
  6. Seed de recette (conteneur temporaire de l'image backend, stockage dédié marqué
     `.benevolink-volume`, progression en direct + journal docs/recette/seed-*.log, délai maximal
     SEED_TIMEOUT_MINUTES (90 par défaut), veille Windows bloquée pendant l'exécution, aucune relance).
  7. Vérifications : empreinte des administrateurs identique, rôle admin, aucun autre compte
     préexistant, clés étrangères, références base ↔ fichiers.

  Ne touche JAMAIS : le conteneur `db`, ses volumes, les autres bases, `benevolink_files` en
  recette. Aucun mot de passe ni secret affiché.

.EXAMPLE
  # Validation (base de test, administrateurs copiés depuis la base principale en LECTURE seule)
  $env:SEED_PASSWORD = '<mot de passe de démonstration, 12 caractères min.>'
  pwsh -File ops/recette/reset-recette.ps1 -Database benevolink_test -AdminSource benevolink -AdminIds 2,11,12
#>
param(
  [Parameter(Mandatory)] [ValidateSet('benevolink_test', 'benevolink')] [string]$Database,
  # Identifiants séparés par des virgules (ex. 2,11,12)
  [Parameter(Mandatory)] [string]$AdminIds,
  # Base d'où proviennent les administrateurs (lecture seule) ; par défaut la base réinitialisée
  [string]$AdminSource,
  [string]$ConfirmMainDatabase,
  [switch]$SkipSeed,
  # Itérations sur la base de test seulement (jamais pour la base principale)
  [switch]$SkipBackup,
  # Contrôles en lecture seule (identifiants lus, administrateurs trouvés) puis arrêt, aucune écriture
  [switch]$CheckOnly
)

. (Join-Path $PSScriptRoot '..\backup\common.ps1')

$main = $Database -eq 'benevolink'
if (-not $AdminSource) { $AdminSource = $Database }
if ($main -and $SkipBackup) { throw 'Base principale : sauvegarde obligatoire.' }
if ($main -and -not $CheckOnly -and $ConfirmMainDatabase -ne 'benevolink') {
  throw 'Base principale : ajouter -ConfirmMainDatabase benevolink (autorisation explicite requise).'
}
$volume = if ($main) { $FilesVolume } else { 'benevolink_files_recette' }
$envFile = Join-Path $RepoRoot $(if ($main) { 'back\.env' } else { 'back\.env.test' })
$snapshots = 'D:\Sites Internet\Benevolink-backups\snapshots'
$report = Join-Path $RepoRoot 'docs\recette'
# `-AdminIds 2,11,12` arrive en une chaîne (pwsh -File) ou « 2 11 12 » (appel depuis une session) :
# les deux formes sont découpées ; tout élément non entier est refusé.
$parts = @($AdminIds -split '[,\s]+' | Where-Object { $_ })
if ($parts | Where-Object { $_ -notmatch '^\d+$' }) { throw "AdminIds invalide : « $AdminIds » (entiers séparés par des virgules)" }
$AdminList = @($parts | ForEach-Object { [int]$_ } | Sort-Object -Unique)
if (-not $AdminList.Count) { throw 'AdminIds vide' }
$ids = $AdminList -join ','

function Get-DatabaseUrl([string]$File, [switch]$ForContainer) {
  $line = Get-Content -LiteralPath $File | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1
  if (-not $line) { throw "DATABASE_URL absent de $File" }
  $url = ($line -replace '^\s*DATABASE_URL\s*=\s*', '').Trim().Trim('"').Trim("'")
  if ($url -notmatch "/$Database(\?|$)") { throw "DATABASE_URL de $File ne cible pas $Database" }
  if ($ForContainer) { $url = $url -replace '@[^/@]+/', '@db:3306/' }
  return $url
}

# Empreinte des colonnes d'authentification et d'identité (jamais affichées)
function Get-AdminFingerprint([string]$Db) {
  Invoke-RootSql "SELECT id, SHA2(CONCAT_WS('|', id, mail, password, role, IFNULL(email_verified_at,''), IFNULL(deleted_at,''), IFNULL(suspended_at,''), created_at), 256) FROM user WHERE id IN ($ids) ORDER BY id" $Db
}

Step '1. Contrôles'
Assert ((docker inspect -f '{{.State.Running}}' $DbContainer) -eq 'true') "conteneur $DbContainer démarré"
$admins = @(Invoke-RootSql "SELECT id FROM user WHERE id IN ($ids) AND role = 'admin' AND deleted_at IS NULL" $AdminSource)
Assert ($admins.Count -eq $AdminList.Count) "$($AdminList.Count) administrateur(s) désigné(s) trouvé(s) dans $AdminSource (rôle admin, actifs)"
$fingerprint = @(Get-AdminFingerprint $AdminSource)
Ok "identifiants conservés lus : $($AdminList -join ', ') ($($AdminList.Count) compte(s))"
$others = [int](Invoke-RootSql "SELECT COUNT(*) FROM user WHERE id NOT IN ($ids)" $AdminSource)
Ok "$others autre(s) compte(s) dans $AdminSource : seront remplacés par la seed (aucun conservé)"
if ($CheckOnly) {
  Write-Host "`nCONTRÔLES TERMINÉS (-CheckOnly) : aucune écriture, aucune sauvegarde." -ForegroundColor Green
  exit 0
}
if (-not $SkipSeed) {
  Assert ([bool]$env:SEED_PASSWORD -and $env:SEED_PASSWORD.Length -ge 12) 'SEED_PASSWORD défini (12 caractères min., jamais affiché)'
  Assert ([bool](docker image ls -q $BackendImage)) "image $BackendImage disponible (contient la seed compilée)"
}

Step '2. Sauvegarde préalable'
$dbExists = [int](Invoke-RootSql "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = '$Database'")
if ($main) {
  $backupStart = Get-Date
  & (Join-Path $PSScriptRoot '..\backup\backup.ps1')
  $last = Get-ChildItem -LiteralPath $snapshots -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'manifest.json') } | Sort-Object Name | Select-Object -Last 1
  Assert ($last -and $last.CreationTime -ge $backupStart.AddSeconds(-5)) "sauvegarde créée par cette exécution : $($last.Name)"
  # Restauration isolée CONSERVÉE le temps de contrôler les administrateurs, puis supprimée
  try {
    & (Join-Path $PSScriptRoot '..\backup\verify-backup.ps1') -Snapshot $last.FullName -RestoreTest -Keep
    $restored = @(Get-AdminFingerprint $ScratchDatabases[0])
    Assert (($restored -join ';') -eq ($fingerprint -join ';')) "les $($AdminList.Count) administrateurs sont présents et identiques dans la copie restaurée"
  } finally {
    Invoke-RootSql "DROP DATABASE IF EXISTS ``$($ScratchDatabases[0])``" | Out-Null
    if (docker volume ls -q --filter "name=^${ScratchVolume}$") { docker volume rm $ScratchVolume | Out-Null }
  }
  Ok "sauvegarde valide et restaurable : $($last.Name) (copie isolée supprimée)"
} elseif ($SkipBackup) {
  Warn 'sauvegarde de la base de test ignorée (-SkipBackup)'
} elseif ($dbExists) {
  $hasVolume = [bool](docker volume ls -q --filter "name=^${volume}$")
  if (-not $hasVolume) { docker volume create $volume | Out-Null }
  & (Join-Path $PSScriptRoot '..\backup\backup.ps1') -Database $Database -Volume $volume
}

Step '3. Export des administrateurs conservés'
$adminDump = "admins_$(Get-Date -Format 'yyyyMMdd_HHmmss').sql"
$profilWhere = "user_id IN ($ids)"
$addressIds = @(Invoke-RootSql "SELECT DISTINCT address_id FROM profil WHERE user_id IN ($ids) AND address_id IS NOT NULL" $AdminSource)
$dumpArgs = '--no-create-info --complete-insert --skip-triggers --single-transaction --hex-blob --default-character-set=utf8mb4'
$cmd = "MYSQL_PWD=`"`$MYSQL_ROOT_PASSWORD`" mariadb-dump -uroot $dumpArgs --where='id IN ($ids)' $AdminSource user > /tmp/$adminDump && " +
  "MYSQL_PWD=`"`$MYSQL_ROOT_PASSWORD`" mariadb-dump -uroot $dumpArgs --where='$profilWhere' $AdminSource profil >> /tmp/$adminDump"
if ($addressIds.Count) {
  $cmd += " && MYSQL_PWD=`"`$MYSQL_ROOT_PASSWORD`" mariadb-dump -uroot $dumpArgs --where='id IN ($($addressIds -join ','))' $AdminSource address >> /tmp/$adminDump"
}
Invoke-Native { docker exec $DbContainer sh -c $cmd } 'export des administrateurs' | Out-Null
Ok "$($AdminList.Count) compte(s), $($addressIds.Count) adresse(s) exportés (fichier temporaire dans le conteneur db)"

if ($main) {
  # Backend arrêté : aucun planificateur ni requête sur la base pendant sa recréation et la seed
  Invoke-Native { docker compose -f (Join-Path $RepoRoot 'compose.yaml') stop backend } 'arrêt du backend' | Out-Null
  Ok 'backend arrêté (relancé à la fin, même en cas d''échec)'
}
function Invoke-Migrations {
  # Base principale : compte applicatif sans droits DDL → URL root construite en mémoire (jamais affichée)
  if ($main) {
    $secret = (docker exec $DbContainer printenv MYSQL_ROOT_PASSWORD).Trim()
    $env:DATABASE_URL = "mysql://root:$([uri]::EscapeDataString($secret))@localhost:3310/$Database"
    Remove-Variable secret
  } else { $env:DATABASE_URL = Get-DatabaseUrl $envFile }
  Push-Location (Join-Path $RepoRoot 'back')
  try {
    Invoke-Native { npx prisma migrate deploy } 'prisma migrate deploy' | Out-Null
    $diff = Invoke-Native { npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script } 'prisma migrate diff'
    Assert (($diff -join "`n") -match 'empty migration') 'schéma conforme (diff vide)'
  } finally { Pop-Location; Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue }
  Ok "$(Get-MigrationCount $Database) migrations appliquées"
}

try {
try {
  if ($main) {
    # Base principale : schéma et historique `_prisma_migrations` CONSERVÉS (aucun DROP DATABASE)
    Step "4. Migrations en attente puis purge des données de $Database (schéma et historique conservés)"
    Invoke-Migrations
    $purged = Invoke-DataPurge $Database $AdminList
    Ok "$purged tables vidées ; administrateurs, leur profil et leur adresse conservés en place"
    $left = @(Invoke-RootSql 'SELECT id FROM `user` ORDER BY id' $Database)
    Assert (($left -join ',') -eq $ids) "seuls les comptes $ids subsistent avant la seed"
  } else {
    Step "4. Base $Database recréée vide + migrations"
    Invoke-RootSql "DROP DATABASE IF EXISTS ``$Database``; CREATE DATABASE ``$Database`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" | Out-Null
    Invoke-Migrations

    Step '5. Réimport des administrateurs'
    Invoke-Native {
      docker exec $DbContainer sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mariadb -uroot "$0" < "/tmp/$1"' $Database $adminDump
    } 'réimport des administrateurs' | Out-Null
  }
} finally {
  docker exec $DbContainer rm -f "/tmp/$adminDump" | Out-Null
}
$after = @(Get-AdminFingerprint $Database)
Assert (($after -join ';') -eq ($fingerprint -join ';')) 'administrateurs identiques (identifiant, e-mail, hachage, rôle, dates)'

if (-not $SkipSeed) {
  Step '6. Seed de recette'
  if (-not $main) {
    if (docker volume ls -q --filter "name=^${volume}$") { docker volume rm $volume | Out-Null }
    docker volume create $volume | Out-Null
    Ok "stockage de recette $volume vierge (benevolink_files jamais touché)"
  }
  # Marqueur du volume : la seed refuse de démarrer si le stockage monté n'est pas celui attendu
  Invoke-Native {
    docker run --rm --network none --user root -v "${volume}:/data/files" --entrypoint sh $BackendImage -c "printf '%s' '$volume' > /data/files/.benevolink-volume && chown node:node /data/files /data/files/.benevolink-volume"
  } 'marqueur du stockage' | Out-Null
  Ok "stockage $volume marqué (.benevolink-volume)"
  New-Item -ItemType Directory -Force -Path $report | Out-Null
  $url = Get-DatabaseUrl $envFile -ForContainer
  $log = Join-Path $report "seed-$(Get-Date -Format 'yyyyMMdd-HHmmss').log"
  $timeout = if ($env:SEED_TIMEOUT_MINUTES) { $env:SEED_TIMEOUT_MINUTES } else { '90' }
  # Veille Windows bloquée pendant la seed (une veille gèle le processus et ses connexions)
  Add-Type -Namespace Seed -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);' -ErrorAction SilentlyContinue
  [Seed.Power]::SetThreadExecutionState([uint32]'0x80000001') | Out-Null
  try {
    # Progression affichée en direct et conservée dans le journal (aucune relance automatique)
    docker run --rm --network sgbd_default --user node `
      -e "DATABASE_URL=$url" -e FILE_STORAGE_DIR=/data/files -e "SEED_STORAGE_VOLUME=$volume" `
      -e SEED_PASSWORD -e SEED_REPORT_DIR=/report -e "SEED_TIMEOUT_MINUTES=$timeout" `
      -e "SEED_ALLOW_MAIN=$(if ($main) { 'benevolink' } else { '' })" `
      -v "${volume}:/data/files" -v "${report}:/report" `
      $BackendImage node dist/src/seed/recette-seed.cli.js --apply 2>&1 | Tee-Object -FilePath $log | Out-Host
    $code = $LASTEXITCODE
  } finally {
    [Seed.Power]::SetThreadExecutionState([uint32]'0x80000000') | Out-Null
  }
  if ($code -ne 0) { throw "ÉCHEC : seed de recette (code $code). Journal : $log. Aucune relance automatique." }
  Ok "seed terminée, journal : $log"
}

Step '7. Vérifications'
$after = @(Get-AdminFingerprint $Database)
Assert (($after -join ';') -eq ($fingerprint -join ';')) 'administrateurs toujours identiques après la seed'
$roles = Invoke-RootSql "SELECT COUNT(*) FROM user WHERE id IN ($ids) AND role = 'admin' AND suspended_at IS NULL AND deleted_at IS NULL AND email_verified_at IS NOT NULL" $Database
Assert ([int]$roles -eq $AdminList.Count) 'administrateurs actifs, adresse vérifiée, non suspendus (connexion possible)'
# Compte anonymisé par la seed (suppression de compte) : adresse `supprime-<id>@…`, deleted_at renseigné
$others = [int](Invoke-RootSql "SELECT COUNT(*) FROM user WHERE id NOT IN ($ids) AND mail NOT LIKE '%@recette.benevolink.test' AND NOT (deleted_at IS NOT NULL AND mail LIKE 'supprime-%')" $Database)
Assert ($others -eq 0) 'aucun autre compte préexistant'
$extraAdmins = [int](Invoke-RootSql "SELECT COUNT(*) FROM user WHERE role = 'admin' AND id NOT IN ($ids)" $Database)
Assert ($extraAdmins -eq 0) 'aucun compte de démonstration administrateur'
$expected = @(Get-ExpectedFiles $Database)
$present = @(Invoke-Native {
  docker run --rm --network none -v "${volume}:/data/files:ro" --entrypoint sh $BackendImage -c 'cd /data/files && find . -type f | sed "s#^\./##"'
} 'inventaire du stockage' | Where-Object { $_ })
$cmp = Compare-References $expected $present
Assert ($cmp.Missing.Count -eq 0) "$($expected.Count) fichiers référencés, tous présents"
if ($cmp.Orphans.Count) { Warn "$($cmp.Orphans.Count) fichiers sans ligne (supprimés par le balayage de l'application)" }
Write-Host "`nRÉINITIALISATION TERMINÉE : $Database (stockage $volume). Rapport : $report" -ForegroundColor Green
Write-Host 'Reste à vérifier : connexion réelle d''un administrateur conservé dans le navigateur.'
} finally {
  if ($main) {
    docker compose -f (Join-Path $RepoRoot 'compose.yaml') start backend | Out-Null
    if (Wait-Healthy 'benevolink-backend-1') { Ok 'backend relancé, healthy' } else { Warn 'backend relancé mais non healthy : vérifier les journaux' }
  }
}
