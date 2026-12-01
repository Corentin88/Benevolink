<#
.SYNOPSIS
  Remet la base de recette `benevolink_e2e` et son stockage `back/storage/e2e` dans l'état initial
  de la seed de recette. Cible FIGÉE : aucune autre base (ni `benevolink`, ni `benevolink_test`).

.DESCRIPTION
  1. Contrôles : back/.env.e2e (base benevolink_e2e + utilisateur dédié), e-mails locaux,
     environnement E2E arrêté, SEED_PASSWORD, image backend, stockage (chemin exact, aucun lien,
     marqueur `.benevolink-storage` ou adoption explicite).
  2. Stockage vidé puis marqué (rien n'est supprimé avant les contrôles).
  3. Base recréée vide (DROP/CREATE de `benevolink_e2e` seulement) + `prisma migrate deploy` +
     diff vide, avec l'utilisateur dédié.
  4. Seed de recette : conteneur temporaire de l'image backend, code compilé du dépôt (back/dist)
     monté en lecture seule, stockage monté, transport d'e-mail désactivé ; administrateurs
     FICTIFS créés par la seed (aucun compte réel copié).
  5. Vérifications : comptes tous fictifs, 2 administrateurs, références base ↔ fichiers.
  Deux exécutions successives produisent le même état initial (dates relatives à l'exécution).
  Ne touche JAMAIS : `benevolink`, `benevolink_test`, `benevolink_files`, `benevolink_files_recette`,
  le conteneur `db` et ses volumes. Aucun secret affiché.

.EXAMPLE
  $env:SEED_PASSWORD = '<mot de passe de démonstration, 12 caractères min.>'
  pwsh -File ops/recette/reset-recette.ps1
  pwsh -File ops/recette/reset-recette.ps1 -CheckOnly        # contrôles seuls, aucune écriture
#>
param(
  # Contrôles seulement, aucune écriture
  [switch]$CheckOnly,
  # back/dist déjà compilé (appel depuis start-e2e.ps1)
  [switch]$SkipBuild,
  # Première utilisation d'un back/storage/e2e non marqué ne contenant que des zones applicatives
  [switch]$AdoptStorage
)

. (Join-Path $PSScriptRoot '..\e2e\common-e2e.ps1')

$Database = $E2eDatabase
if ($Database -ne 'benevolink_e2e') { throw 'ÉCHEC : cible figée benevolink_e2e' }
$report = Join-Path $RepoRoot 'docs\recette'
$seedDomain = 'recette.benevolink.test'

Step '1. Contrôles'
Assert ((docker inspect -f '{{.State.Running}}' $DbContainer) -eq 'true') "conteneur $DbContainer démarré"
$envE2e = Read-E2eEnv
Assert-E2eDatabaseUrl $envE2e['DATABASE_URL']
Assert-LocalMail $envE2e
Assert-E2eStopped
Ok 'environnement E2E arrêté'
Assert ([bool]$env:SEED_PASSWORD -and $env:SEED_PASSWORD.Length -ge 12) 'SEED_PASSWORD défini (12 caractères min., jamais affiché)'
Assert ([bool](docker image ls -q $BackendImage)) "image $BackendImage disponible (dépendances de production)"
$exists = [int](Invoke-RootSql "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = '$Database'")
Assert ($exists -eq 1) "base $Database présente (sinon : ops/e2e/setup-e2e-db.ps1)"
$grants = @(Invoke-RootSql "SHOW GRANTS FOR '$E2eDbUser'@'%'" | ForEach-Object { $_ -replace 'IDENTIFIED BY PASSWORD .*', '' })
Assert (@($grants | Where-Object { $_ -match "ON ``$Database``\.\*" }).Count -eq 1) "droits de $E2eDbUser sur $Database"
$storageState = Assert-E2eStorage -Adopt:$AdoptStorage
Ok "stockage $E2eStorage contrôlé ($storageState)"
foreach ($p in @($E2eEnvFile, $E2eStorage, $report)) {
  $rel = [IO.Path]::GetRelativePath($RepoRoot, $p) -replace '\\', '/'
  Assert ([bool](git -C $RepoRoot check-ignore $rel)) "$rel ignoré par Git"
}
if ($CheckOnly) { Write-Host "`nCONTRÔLES OK (aucune écriture)." -ForegroundColor Green; exit 0 }

Step '2. Stockage E2E'
Reset-E2eStorage -Adopt:$AdoptStorage

Step "3. Base $Database recréée vide + migrations"
Invoke-RootSql "DROP DATABASE IF EXISTS ``benevolink_e2e``; CREATE DATABASE ``benevolink_e2e`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" | Out-Null
$env:DATABASE_URL = $envE2e['DATABASE_URL']
Push-Location (Join-Path $RepoRoot 'back')
try {
  Invoke-Native { npx prisma migrate deploy } 'prisma migrate deploy' | Out-Null
  $diff = Invoke-Native { npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script } 'prisma migrate diff'
  Assert (($diff -join "`n") -match 'empty migration') 'schéma conforme (diff vide)'
  if (-not $SkipBuild) { Invoke-Native { npm run build } 'build backend' | Out-Null; Ok 'back/dist compilé' }
} finally { Pop-Location }
$expectedMigrations = @(Get-ChildItem -LiteralPath (Join-Path $RepoRoot 'back\prisma\migrations') -Directory).Count
Assert ((Get-MigrationCount $Database) -eq $expectedMigrations) "$expectedMigrations migrations appliquées"

Step '4. Seed de recette'
New-Item -ItemType Directory -Force -Path $report | Out-Null
# Hôte du conteneur db vu depuis le réseau Docker ; URL passée par l'environnement (jamais en argument)
$env:DATABASE_URL = $envE2e['DATABASE_URL'] -replace '@[^/@]+/', '@db:3306/'
$log = Join-Path $report "seed-e2e-$(Get-Date -Format 'yyyyMMdd-HHmmss').log"
$timeout = if ($env:SEED_TIMEOUT_MINUTES) { $env:SEED_TIMEOUT_MINUTES } else { '90' }
$dist = Join-Path $RepoRoot 'back\dist'
# Veille Windows bloquée pendant la seed (une veille gèle le processus et ses connexions)
Add-Type -Namespace Seed -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);' -ErrorAction SilentlyContinue
[Seed.Power]::SetThreadExecutionState([uint32]'0x80000001') | Out-Null
try {
  docker run --rm --network sgbd_default --user node `
    -e DATABASE_URL -e SEED_PASSWORD -e FILE_STORAGE_DIR=/data/files -e "SEED_STORAGE_ID=$E2eStorageId" `
    -e SEED_REPORT_DIR=/report -e "SEED_TIMEOUT_MINUTES=$timeout" -e MAIL_TRANSPORT=disabled -e NATS_LOGS_ENABLED=false `
    -v "${dist}:/app/dist:ro" -v "${E2eStorage}:/data/files" -v "${report}:/report" `
    $BackendImage node dist/src/seed/recette-seed.cli.js --apply 2>&1 | Tee-Object -FilePath $log | Out-Host
  $code = $LASTEXITCODE
} finally {
  [Seed.Power]::SetThreadExecutionState([uint32]'0x80000000') | Out-Null
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
}
if ($code -ne 0) { throw "ÉCHEC : seed de recette (code $code). Journal : $log. Relancer ce script (état reconstruit de zéro)." }
Ok "seed terminée, journal : $log"

Step '5. Vérifications'
$foreign = [int](Invoke-RootSql "SELECT COUNT(*) FROM ``user`` WHERE mail NOT LIKE '%@$seedDomain' AND NOT (deleted_at IS NOT NULL AND mail LIKE 'supprime-%')" $Database)
Assert ($foreign -eq 0) 'tous les comptes sont fictifs (@recette.benevolink.test ou anonymisés par la seed)'
$admins = [int](Invoke-RootSql "SELECT COUNT(*) FROM ``user`` WHERE role = 'admin' AND mail LIKE '%@$seedDomain' AND email_verified_at IS NOT NULL AND deleted_at IS NULL AND suspended_at IS NULL" $Database)
$allAdmins = [int](Invoke-RootSql "SELECT COUNT(*) FROM ``user`` WHERE role = 'admin'" $Database)
Assert ($admins -eq 2 -and $allAdmins -eq 2) '2 administrateurs fictifs actifs, aucun autre'
$expected = @(Get-ExpectedFiles $Database)
$root = (Resolve-Path -LiteralPath $E2eStorage).Path
$present = @(Get-ChildItem -LiteralPath $root -Recurse -File -Force | ForEach-Object { $_.FullName.Substring($root.Length + 1) -replace '\\', '/' })
$cmp = Compare-References $expected $present
Assert ($cmp.Missing.Count -eq 0) "$($expected.Count) fichiers référencés, tous présents dans le stockage E2E"
if ($cmp.Orphans.Count) { Warn "$($cmp.Orphans.Count) fichiers sans ligne (supprimés par le balayage de l'application)" }
Write-Host "`nRÉINITIALISATION TERMINÉE : $Database, stockage $E2eStorage. Rapport : $report" -ForegroundColor Green
