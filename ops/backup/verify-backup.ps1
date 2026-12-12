<#
.SYNOPSIS
  Vérifie une sauvegarde Bénévolink ; avec -RestoreTest, la restaure dans un environnement ISOLÉ.

.DESCRIPTION
  Toujours : empreintes SHA-256, dump complet et restaurable sous un autre nom, archive lisible,
  références base ↔ fichiers.
  -RestoreTest : base de contrôle `benevolink_restore_check` + volume `benevolink_files_restore_check`
  (créés puis supprimés par ce script, jamais `benevolink` ni `benevolink_files`), comparaison des
  lignes par table avec le manifeste, références base ↔ fichiers RESTAURÉS.
  Ne restaure JAMAIS sur la base principale.

.EXAMPLE
  pwsh -File ops/backup/verify-backup.ps1 -Snapshot 'D:\Sites Internet\Benevolink-backups\snapshots\20261125_150000' -RestoreTest
#>
param(
  [Parameter(Mandatory)] [string]$Snapshot,
  [switch]$RestoreTest,
  [switch]$Keep
)

. (Join-Path $PSScriptRoot 'common.ps1')

$dir = (Resolve-Path -LiteralPath $Snapshot).Path
$manifest = Get-Content -LiteralPath (Join-Path $dir 'manifest.json') -Raw | ConvertFrom-Json

Step '1. Intégrité'
foreach ($name in 'benevolink.sql', 'files.tar.gz') {
  $path = Join-Path $dir $name
  Assert (Test-Path -LiteralPath $path) "$name présent"
  Assert ((Get-Sha256 $path) -eq $manifest.sha256.$name) "$name : empreinte SHA-256 conforme"
}
$sqlPath = Join-Path $dir 'benevolink.sql'
Assert ((Get-Content -LiteralPath $sqlPath -Tail 1) -match 'Dump completed') 'dump complet'
Assert (-not (Select-String -LiteralPath $sqlPath -Pattern '^(USE|CREATE DATABASE) ' -Quiet)) 'dump restaurable sous un autre nom (sans USE / CREATE DATABASE)'
$present = @(Get-ArchiveFiles $dir)
Assert ($present.Count -eq $manifest.files.archived) "archive lisible : $($present.Count) fichiers, conforme au manifeste"

if (-not $RestoreTest) {
  Write-Host "`nVÉRIFICATION TERMINÉE (sans restauration). Ajouter -RestoreTest pour une restauration isolée." -ForegroundColor Green
  exit 0
}

$scratchDb = $ScratchDatabases[0]
try {
  Step "2. Restauration isolée de la base ($scratchDb)"
  Invoke-RootSql "DROP DATABASE IF EXISTS ``$scratchDb``; CREATE DATABASE ``$scratchDb`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" | Out-Null
  Invoke-Native { docker cp $sqlPath "${DbContainer}:/tmp/restore_check.sql" } 'copie du dump' | Out-Null
  Invoke-Native {
    docker exec $DbContainer sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mariadb -uroot "$0" < /tmp/restore_check.sql' $scratchDb
  } 'import du dump' | Out-Null
  docker exec $DbContainer rm -f /tmp/restore_check.sql | Out-Null
  Assert ((Get-MigrationCount $scratchDb) -eq $manifest.migrations) "$($manifest.migrations) migrations restaurées"
  $counts = Get-TableCounts $scratchDb
  Assert ($counts.Count -eq $manifest.tables) "$($counts.Count) tables restaurées"
  $diff = @($manifest.rows.PSObject.Properties | Where-Object { $counts[$_.Name] -ne [long]$_.Value })
  Assert ($diff.Count -eq 0) 'lignes par table identiques au manifeste'
  $fk = Invoke-RootSql "SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = '$scratchDb'"
  Ok "$fk clés étrangères recréées (vérifiées par MariaDB à l'import)"

  Step "3. Restauration isolée des fichiers ($ScratchVolume)"
  if (docker volume ls -q --filter "name=^${ScratchVolume}$") { docker volume rm $ScratchVolume | Out-Null }
  docker volume create $ScratchVolume | Out-Null
  Invoke-Native {
    docker run --rm --network none --user root -v "${ScratchVolume}:/data/files" -v "${dir}:/backup:ro" --entrypoint sh $BackendImage -c 'tar -xzf /backup/files.tar.gz -C /data/files && chown -R node:node /data/files && find /data/files -type f | wc -l'
  } 'extraction des fichiers' | Out-Null
  $restored = Invoke-Native {
    docker run --rm --network none -v "${ScratchVolume}:/data/files:ro" --entrypoint sh $BackendImage -c 'cd /data/files && find . -type f | sed "s#^\./##"'
  } 'inventaire des fichiers restaurés'
  $restored = @($restored | Where-Object { $_ })
  Assert ($restored.Count -eq $present.Count) "$($restored.Count) fichiers restaurés"

  Step '4. Références base restaurée ↔ fichiers restaurés'
  $expected = @(Get-ExpectedFiles $scratchDb)
  $cmp = Compare-References $expected $restored
  Assert ($cmp.Missing.Count -eq 0) "$($expected.Count) fichiers référencés, tous restaurés"
  if ($cmp.Orphans.Count) { Warn "$($cmp.Orphans.Count) fichiers sans ligne (sans effet : supprimés par le balayage de l'application)" }
}
finally {
  if (-not $Keep) {
    Step '5. Nettoyage de l''environnement isolé'
    Invoke-RootSql "DROP DATABASE IF EXISTS ``$scratchDb``" | Out-Null
    if (docker volume ls -q --filter "name=^${ScratchVolume}$") { docker volume rm $ScratchVolume | Out-Null }
    Ok "$scratchDb et $ScratchVolume supprimés (base principale et volume principal jamais touchés)"
  }
}

Write-Host "`nRESTAURATION ISOLÉE VALIDÉE : $dir" -ForegroundColor Green
