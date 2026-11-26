# Bénévolink — fonctions communes des scripts de sauvegarde (PowerShell 7, Docker Desktop).
# Aucun secret affiché : le mot de passe root MariaDB est lu DANS le conteneur `db`.

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$script:RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$script:FilesVolume = 'benevolink_files'
$script:BackendImage = 'benevolink-backend'
$script:DbContainer = 'db'
# Bases de contrôle autorisées (jamais `benevolink` ni une base d'un autre projet)
$script:ScratchDatabases = @('benevolink_restore_check')
$script:ScratchVolume = 'benevolink_files_restore_check'

function Step([string]$Text) { Write-Host "`n=== $Text" -ForegroundColor Cyan }
function Ok([string]$Text) { Write-Host "OK : $Text" -ForegroundColor Green }
function Warn([string]$Text) { Write-Host "ATTENTION : $Text" -ForegroundColor Yellow }
function Assert([bool]$Condition, [string]$Message) {
  if (-not $Condition) { throw "ÉCHEC : $Message" }
  Ok $Message
}

function Invoke-Native([scriptblock]$Command, [string]$What) {
  $out = & $Command
  if ($LASTEXITCODE -ne 0) { throw "ÉCHEC : $What (code $LASTEXITCODE)" }
  return $out
}

function Invoke-RootSql([string]$Sql, [string]$Database = 'information_schema') {
  $out = $Sql | docker exec -i $script:DbContainer sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mariadb -uroot -N --batch "$0"' $Database
  if ($LASTEXITCODE -ne 0) { throw "ÉCHEC : requête SQL sur $Database" }
  return $out
}

function Get-Sha256([string]$Path) { (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant() }

function Get-MigrationCount([string]$Database) {
  [int](Invoke-RootSql 'SELECT COUNT(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL' $Database)
}

function Get-TableCounts([string]$Database) {
  $tables = Invoke-RootSql "SELECT table_name FROM information_schema.tables WHERE table_schema = '$Database' AND table_type = 'BASE TABLE' ORDER BY table_name"
  $counts = [ordered]@{}
  foreach ($t in $tables) { $counts[$t] = [long](Invoke-RootSql "SELECT COUNT(*) FROM ``$t``" $Database) }
  return $counts
}

# Fichiers attendus sur le disque d'après les métadonnées (lignes en service ou en quarantaine).
# Règles : galerie / images = une variante par largeur ; chat = zone `files` (disponible) ou
# `quarantine` ; preuves de modération = zone `evidence`. Les justificatifs sont dans MariaDB.
$script:ExpectedFilesSql = @'
SELECT CONCAT(IF(m.status = 'available', 'media', 'media_quarantine'), '/', m.storage_key, '-w', j.w)
  FROM event_media m, JSON_TABLE(m.variants, '$[*]' COLUMNS (w INT PATH '$')) j
  WHERE m.status IN ('available', 'quarantined')
UNION ALL
SELECT CONCAT(IF(a.status = 'available', 'media', 'media_quarantine'), '/', a.storage_key, '-w', j.w)
  FROM image_asset a, JSON_TABLE(a.variants, '$[*]' COLUMNS (w INT PATH '$')) j
  WHERE a.status IN ('available', 'quarantined')
UNION ALL
SELECT CONCAT(IF(status = 'available', 'files', 'quarantine'), '/', storage_key)
  FROM chat_attachment WHERE status IN ('available', 'quarantined')
UNION ALL
SELECT CONCAT('evidence/', storage_key) FROM chat_evidence WHERE storage_key IS NOT NULL
'@

function Get-ExpectedFiles([string]$Database) {
  # `image_asset` absente d'une ancienne base : requête sans elle
  $hasAssets = [int](Invoke-RootSql "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$Database' AND table_name = 'image_asset'")
  $sql = $script:ExpectedFilesSql
  if (-not $hasAssets) {
    $sql = ($sql -split 'UNION ALL' | Where-Object { $_ -notmatch 'image_asset' }) -join 'UNION ALL'
  }
  @(Invoke-RootSql $sql $Database | Where-Object { $_ })
}

# Liste des fichiers d'une archive (chemins `zone/nom`, sans `./`)
function Get-ArchiveFiles([string]$SnapshotDir) {
  $list = Invoke-Native { docker run --rm --network none -v "${SnapshotDir}:/backup:ro" --entrypoint tar $script:BackendImage -tzf /backup/files.tar.gz } 'lecture de l''archive des fichiers'
  @($list | ForEach-Object { $_ -replace '^\./', '' } | Where-Object { $_ -match '^[a-z_]+/[^/]+$' })
}

function Compare-References([string[]]$Expected, [string[]]$Present) {
  if ($null -eq $Expected) { $Expected = @() }
  if ($null -eq $Present) { $Present = @() }
  $presentSet = [System.Collections.Generic.HashSet[string]]::new([string[]]$Present)
  $expectedSet = [System.Collections.Generic.HashSet[string]]::new([string[]]$Expected)
  $missing = @($Expected | Where-Object { -not $presentSet.Contains($_) })
  # tmp/ et fichiers à la racine (marqueur `.benevolink-volume`) : jamais des fichiers applicatifs
  $orphans = @($Present | Where-Object { -not $expectedSet.Contains($_) -and $_ -notmatch '^tmp/' -and $_ -match '/' })
  [pscustomobject]@{ Missing = @($missing); Orphans = @($orphans) }
}

# Purge des données applicatives SANS toucher au schéma ni à `_prisma_migrations` : toutes les
# tables vidées sauf les lignes des administrateurs conservés (`user`, leur `profil`, l'adresse de
# ce profil — seules dépendances de l'authentification). Une seule session SQL, contraintes
# réactivées à la fin, puis contrôle d'intégrité des clés étrangères restantes.
function Invoke-DataPurge([string]$Database, [int[]]$AdminIds) {
  if ($Database -notin @('benevolink', 'benevolink_test', 'benevolink_restore_check')) { throw "Purge refusée sur $Database" }
  $ids = ($AdminIds | Sort-Object -Unique) -join ','
  if (-not $ids) { throw 'AdminIds vide' }
  $keep = @('_prisma_migrations', 'user', 'profil', 'address')
  $tables = @(Invoke-RootSql "SELECT table_name FROM information_schema.tables WHERE table_schema = '$Database' AND table_type = 'BASE TABLE' ORDER BY table_name" | Where-Object { $_ -and $_ -notin $keep })
  $sql = @('SET FOREIGN_KEY_CHECKS = 0;')
  $sql += $tables | ForEach-Object { "TRUNCATE TABLE ``$_``;" }
  $sql += "DELETE FROM profil WHERE user_id NOT IN ($ids);"
  $sql += 'DELETE FROM address WHERE id NOT IN (SELECT address_id FROM (SELECT address_id FROM profil WHERE address_id IS NOT NULL) k);'
  $sql += "DELETE FROM ``user`` WHERE id NOT IN ($ids);"
  $sql += 'SET FOREIGN_KEY_CHECKS = 1;'
  Invoke-RootSql ($sql -join "`n") $Database | Out-Null
  $orphans = [int](Invoke-RootSql "SELECT (SELECT COUNT(*) FROM profil p LEFT JOIN ``user`` u ON u.id = p.user_id WHERE u.id IS NULL) + (SELECT COUNT(*) FROM profil p LEFT JOIN address a ON a.id = p.address_id WHERE p.address_id IS NOT NULL AND a.id IS NULL)" $Database)
  if ($orphans) { throw "ÉCHEC : $orphans référence(s) orpheline(s) après la purge" }
  return $tables.Count
}

function Wait-Healthy([string]$Container, [int]$TimeoutSeconds = 180) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    $state = docker inspect -f '{{.State.Health.Status}}' $Container 2>$null
    if ($state -eq 'healthy') { return $true }
    Start-Sleep -Seconds 3
  }
  return $false
}
