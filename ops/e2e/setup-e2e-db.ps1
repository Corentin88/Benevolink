<#
.SYNOPSIS
  Création UNIQUE de l'environnement de recette E2E : base `benevolink_e2e`, utilisateur MariaDB
  dédié `benevolink_e2e` (droits sur cette base seulement) et fichier back/.env.e2e (ignoré par Git).

.DESCRIPTION
  Idempotent : base et utilisateur créés s'ils manquent. Si back/.env.e2e existe déjà, rien n'est
  régénéré (contrôle seulement). Sinon : mot de passe et clés JWT aléatoires, écrits dans
  back/.env.e2e et jamais affichés (SQL transmis par l'entrée standard du conteneur `db`).
  Ne touche à aucune autre base ni à aucun autre utilisateur. Le schéma est appliqué par le reset.

.EXAMPLE
  pwsh -File ops/e2e/setup-e2e-db.ps1
#>
param(
  # Hôte:port MariaDB vu depuis le poste (port publié du conteneur `db`)
  [string]$DbHostPort = 'localhost:3310'
)

. (Join-Path $PSScriptRoot 'common-e2e.ps1')

function New-Secret([int]$Length) {
  $chars = [char[]]'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  $bytes = [byte[]]::new($Length)
  [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}

Step '1. Contrôles'
Assert ((docker inspect -f '{{.State.Running}}' $DbContainer) -eq 'true') "conteneur $DbContainer démarré"
Assert ($E2eDatabase -eq 'benevolink_e2e' -and $E2eDbUser -eq 'benevolink_e2e') 'cible figée : benevolink_e2e'

Step '2. Base et utilisateur dédié'
$exists = [int](Invoke-RootSql "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = '$E2eDatabase'")
if (-not $exists) {
  Invoke-RootSql "CREATE DATABASE ``$E2eDatabase`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" | Out-Null
  Ok "base $E2eDatabase créée"
} else { Ok "base $E2eDatabase déjà présente" }

$userExists = [int](Invoke-RootSql "SELECT COUNT(*) FROM mysql.user WHERE user = '$E2eDbUser' AND host = '%'")
if (Test-Path -LiteralPath $E2eEnvFile) {
  Assert ($userExists -eq 1) "utilisateur $E2eDbUser présent (back/.env.e2e existant conservé)"
  Assert-E2eDatabaseUrl (Read-E2eEnv)['DATABASE_URL']
} else {
  $password = New-Secret 32
  # Mot de passe transmis par l'entrée standard (jamais dans les arguments ni à l'écran)
  Invoke-RootSql @"
CREATE USER IF NOT EXISTS '$E2eDbUser'@'%' IDENTIFIED BY '$password';
ALTER USER '$E2eDbUser'@'%' IDENTIFIED BY '$password';
"@ | Out-Null
  $content = @(
    '# Environnement de recette E2E (généré par ops/e2e/setup-e2e-db.ps1, ignoré par Git, ne pas versionner)'
    "DATABASE_URL=`"mysql://${E2eDbUser}:$password@$DbHostPort/$E2eDatabase`""
    "SECRET_KEY=`"$(New-Secret 48)`""
    "REFRESH_SECRET_KEY=`"$(New-Secret 48)`""
    'TIME_ACCESS_TOKEN="30m"'
    'TIME_REFRESH_TOKEN="1w"'
    '# Aucun envoi réel : Mailpit local imposé par start-e2e.ps1, transport coupé pendant la seed'
    'MAIL_TRANSPORT=disabled'
  ) -join "`n"
  [IO.File]::WriteAllText($E2eEnvFile, "$content`n")
  Remove-Variable password
  Ok "utilisateur $E2eDbUser (mot de passe aléatoire) et back/.env.e2e écrits (valeurs non affichées)"
}
# Droits limités à la seule base E2E (y compris DDL pour les migrations de cette base)
Invoke-RootSql "GRANT ALL PRIVILEGES ON ``$E2eDatabase``.* TO '$E2eDbUser'@'%'" | Out-Null
$grants = @(Invoke-RootSql "SHOW GRANTS FOR '$E2eDbUser'@'%'" | ForEach-Object { $_ -replace 'IDENTIFIED BY PASSWORD .*', '' })
$foreign = @($grants | Where-Object { $_ -notmatch "^GRANT USAGE ON \*\.\*" -and $_ -notmatch "ON ``$E2eDatabase``\.\*" })
Assert ($foreign.Count -eq 0) "droits de $E2eDbUser limités à $E2eDatabase"
Assert ([bool](git -C $RepoRoot check-ignore back/.env.e2e)) 'back/.env.e2e ignoré par Git'
Write-Host "`nPRÊT : lancer ops/recette/reset-recette.ps1 (schéma + seed) ou ops/e2e/start-e2e.ps1." -ForegroundColor Green
