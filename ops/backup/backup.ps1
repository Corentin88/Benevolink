<#
.SYNOPSIS
  Sauvegarde cohérente de Bénévolink : base MariaDB `benevolink` + volume des fichiers.

.DESCRIPTION
  Fenêtre cohérente : le backend (seul écrivain des fichiers et des métadonnées) est arrêté pendant
  le dump et l'archivage, puis relancé — même en cas d'échec. Le frontend reste en ligne (API
  indisponible quelques secondes). Aucun autre conteneur n'est touché ; `db` n'est jamais arrêté.

  Produit, dans <Destination>\<horodatage>\ :
    benevolink.sql      dump sans CREATE DATABASE / USE (restaurable sous n'importe quel nom)
    files.tar.gz        contenu du volume `benevolink_files` (zone `tmp` exclue)
    manifest.json       migrations, lignes par table, fichiers attendus / présents, empreintes
    SHA256SUMS          empreintes des deux archives

  Les anciennes sauvegardes ne sont JAMAIS supprimées par ce script.

.EXAMPLE
  pwsh -File ops/backup/backup.ps1
  pwsh -File ops/backup/backup.ps1 -Database benevolink_test -Volume benevolink_files_recette
  pwsh -File ops/backup/backup.ps1 -Destination 'E:\Sauvegardes\Benevolink'
#>
param(
  [string]$Destination = 'D:\Sites Internet\Benevolink-backups\snapshots',
  [string]$Database = 'benevolink',
  # Environnement de recette : -Database benevolink_test -Volume benevolink_files_recette
  [string]$Volume = 'benevolink_files'
)

. (Join-Path $PSScriptRoot 'common.ps1')

Step '0. Préconditions'
Assert ((docker inspect -f '{{.State.Running}}' $DbContainer) -eq 'true') "conteneur $DbContainer démarré (jamais arrêté par ce script)"
Assert ([bool](docker volume ls -q --filter "name=^${Volume}$")) "volume $Volume présent"
Assert ([bool](docker image ls -q $BackendImage)) "image $BackendImage disponible (outil d'archivage, aucun téléchargement)"
$exists = [int](Invoke-RootSql "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = '$Database'")
Assert ($exists -eq 1) "base $Database présente"
New-Item -ItemType Directory -Force -Path $Destination | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$dir = Join-Path $Destination $stamp
New-Item -ItemType Directory -Path $dir | Out-Null
Ok "dossier $dir"

# Le backend n'écrit que dans l'environnement principal : fenêtre cohérente = arrêt du backend.
# Recette (autre base / autre volume) : aucun écrivain, le backend reste en ligne.
$main = ($Database -eq 'benevolink' -and $Volume -eq $FilesVolume)
$backend = docker compose --project-directory $RepoRoot ps -q backend
$wasRunning = $main -and [bool]$backend -and ((docker inspect -f '{{.State.Running}}' $backend) -eq 'true')

try {
  Step '1. Fenêtre cohérente : arrêt du backend seul'
  if ($wasRunning) {
    Invoke-Native { docker compose --project-directory $RepoRoot stop backend } 'arrêt du backend' | Out-Null
    Ok 'backend arrêté (aucun envoi ni suppression de fichier possible)'
  } elseif ($main) { Warn 'backend déjà arrêté' } else { Ok 'environnement de recette : backend non concerné' }

  Step '2. Dump MariaDB'
  $sqlName = "benevolink_$stamp.sql"
  Invoke-Native {
    docker exec $DbContainer sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mariadb-dump -uroot --single-transaction --routines --triggers --events --hex-blob --default-character-set=utf8mb4 --result-file="/tmp/$1" "$0"' $Database $sqlName
  } 'dump MariaDB' | Out-Null
  Invoke-Native { docker cp "${DbContainer}:/tmp/$sqlName" (Join-Path $dir 'benevolink.sql') } 'copie du dump' | Out-Null
  docker exec $DbContainer rm -f "/tmp/$sqlName" | Out-Null
  $sqlPath = Join-Path $dir 'benevolink.sql'
  $tail = Get-Content -LiteralPath $sqlPath -Tail 1
  Assert ($tail -match 'Dump completed') 'dump complet'
  Assert (-not (Select-String -LiteralPath $sqlPath -Pattern '^(USE|CREATE DATABASE) ' -Quiet)) 'dump sans USE / CREATE DATABASE'

  Step '3. Archive des fichiers (volume en lecture seule)'
  Invoke-Native {
    docker run --rm --network none --user root -v "${Volume}:/data/files:ro" -v "${dir}:/backup" --entrypoint tar $BackendImage -czf /backup/files.tar.gz --exclude=./tmp -C /data/files .
  } 'archivage du volume' | Out-Null
  $present = @(Get-ArchiveFiles $dir)
  Ok "$($present.Count) fichiers archivés"

  Step '4. Références base ↔ fichiers'
  $expected = @(Get-ExpectedFiles $Database)
  $cmp = Compare-References $expected $present
  Assert ($cmp.Missing.Count -eq 0) "$($expected.Count) fichiers attendus, tous présents dans l'archive"
  if ($cmp.Orphans.Count) { Warn "$($cmp.Orphans.Count) fichiers sans ligne (orphelins, supprimés par le balayage de l'application)" }

  Step '5. Manifeste et empreintes'
  $counts = Get-TableCounts $Database
  $manifest = [ordered]@{
    createdAt     = (Get-Date).ToString('o')
    database      = $Database
    volume        = $Volume
    migrations    = Get-MigrationCount $Database
    tables        = $counts.Count
    rows          = $counts
    files         = [ordered]@{ archived = $present.Count; expected = $expected.Count; orphans = $cmp.Orphans.Count }
    sha256        = [ordered]@{ 'benevolink.sql' = Get-Sha256 $sqlPath; 'files.tar.gz' = Get-Sha256 (Join-Path $dir 'files.tar.gz') }
  }
  $manifest | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $dir 'manifest.json') -Encoding utf8NoBOM
  "$($manifest.sha256['benevolink.sql'])  benevolink.sql`n$($manifest.sha256['files.tar.gz'])  files.tar.gz`n" |
    Set-Content -LiteralPath (Join-Path $dir 'SHA256SUMS') -Encoding utf8NoBOM -NoNewline
  Ok "manifeste : $($manifest.migrations) migrations, $($manifest.tables) tables"
}
finally {
  if ($wasRunning) {
    Step '6. Relance du backend'
    docker compose --project-directory $RepoRoot start backend | Out-Null
    $healthy = Wait-Healthy (docker compose --project-directory $RepoRoot ps -q backend)
    if ($healthy) { Ok 'backend relancé (healthy)' } else { Warn 'backend relancé mais pas encore healthy : vérifier `docker compose ps`' }
  }
}

Write-Host "`nSAUVEGARDE TERMINÉE : $dir" -ForegroundColor Green
Write-Host "Vérification complète (restauration isolée) : pwsh -File ops/backup/verify-backup.ps1 -Snapshot '$dir' -RestoreTest"
