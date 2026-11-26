<#
.SYNOPSIS
  Inventaire des sauvegardes Bénévolink (lecture seule) : date, migrations, tables, fichiers,
  tailles, empreintes vérifiées ou non.

.EXAMPLE
  pwsh -File ops/backup/list-backups.ps1
  pwsh -File ops/backup/list-backups.ps1 -CheckHashes
#>
param(
  [string]$Destination = 'D:\Sites Internet\Benevolink-backups\snapshots',
  [switch]$CheckHashes
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Destination)) { Write-Host "Aucune sauvegarde dans $Destination"; exit 0 }

Get-ChildItem -LiteralPath $Destination -Directory | Sort-Object Name | ForEach-Object {
  $m = Join-Path $_.FullName 'manifest.json'
  if (-not (Test-Path -LiteralPath $m)) {
    [pscustomobject]@{ Sauvegarde = $_.Name; Etat = 'INCOMPLÈTE (pas de manifeste)' }
    return
  }
  $manifest = Get-Content -LiteralPath $m -Raw | ConvertFrom-Json
  $sql = Join-Path $_.FullName 'benevolink.sql'
  $tar = Join-Path $_.FullName 'files.tar.gz'
  $state = 'non vérifiée'
  if ($CheckHashes) {
    $okSql = (Test-Path -LiteralPath $sql) -and ((Get-FileHash -Algorithm SHA256 -LiteralPath $sql).Hash.ToLowerInvariant() -eq $manifest.sha256.'benevolink.sql')
    $okTar = (Test-Path -LiteralPath $tar) -and ((Get-FileHash -Algorithm SHA256 -LiteralPath $tar).Hash.ToLowerInvariant() -eq $manifest.sha256.'files.tar.gz')
    $state = if ($okSql -and $okTar) { 'empreintes OK' } else { 'EMPREINTES INVALIDES' }
  }
  [pscustomobject]@{
    Sauvegarde = $_.Name
    Migrations = $manifest.migrations
    Tables     = $manifest.tables
    Fichiers   = $manifest.files.archived
    'SQL (Mo)' = [math]::Round((Get-Item -LiteralPath $sql).Length / 1MB, 1)
    'Fichiers (Mo)' = [math]::Round((Get-Item -LiteralPath $tar).Length / 1MB, 1)
    Etat       = $state
  }
} | Format-Table -AutoSize
