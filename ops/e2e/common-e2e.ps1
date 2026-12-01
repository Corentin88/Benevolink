# Bénévolink — garde-fous communs de l'environnement de recette de bout en bout (C1).
#   benevolink       base principale : JAMAIS ciblée par ces scripts
#   benevolink_test  tests d'intégration du back seulement
#   benevolink_e2e   seed de recette + Cypress de bout en bout (utilisateur MariaDB dédié)
# Aucun secret affiché : les valeurs de back/.env.e2e sont lues en mémoire seulement.

. (Join-Path $PSScriptRoot '..\backup\common.ps1')

$script:E2eDatabase = 'benevolink_e2e'
$script:E2eDbUser = 'benevolink_e2e'
$script:E2eEnvFile = Join-Path $RepoRoot 'back\.env.e2e'
# Stockage commun à la seed et au backend E2E, marqué à sa racine
$script:E2eStorageParent = Join-Path $RepoRoot 'back\storage'
$script:E2eStorage = Join-Path $E2eStorageParent 'e2e'
$script:E2eStorageMarker = '.benevolink-storage'
$script:E2eStorageId = 'benevolink_e2e'
# Zones créées par l'application dans le stockage (seuls dossiers admis à l'adoption)
$script:E2eStorageZones = @('quarantine', 'files', 'evidence', 'tmp', 'media', 'media_quarantine')
$script:E2eRunDir = Join-Path $RepoRoot 'back\storage\e2e-run'
$script:E2ePidFile = Join-Path $E2eRunDir 'pids.json'
$script:LocalSmtpHosts = @('127.0.0.1', 'localhost', '::1', 'mailpit', 'benevolink-mailpit-1')

# Variables de back/.env.e2e (jamais affichées)
function Read-E2eEnv {
  if (-not (Test-Path -LiteralPath $E2eEnvFile)) {
    throw "ÉCHEC : $E2eEnvFile absent (lancer d'abord ops/e2e/setup-e2e-db.ps1)."
  }
  $values = @{}
  foreach ($line in Get-Content -LiteralPath $E2eEnvFile) {
    if ($line -match '^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"]*)"?\s*$') { $values[$Matches[1]] = $Matches[2] }
  }
  return $values
}

# Base ET utilisateur de l'URL contrôlés : benevolink_e2e / benevolink_e2e, jamais root ni le compte applicatif
function Assert-E2eDatabaseUrl([string]$Url) {
  if (-not $Url) { throw 'ÉCHEC : DATABASE_URL absent de back/.env.e2e' }
  $uri = [uri]$Url
  $db = $uri.AbsolutePath.TrimStart('/')
  $user = [uri]::UnescapeDataString(($uri.UserInfo -split ':')[0])
  if ($db -ne $E2eDatabase) { throw "ÉCHEC : base « $db » refusée (seule $E2eDatabase est autorisée)." }
  if ($user -ne $E2eDbUser) { throw "ÉCHEC : utilisateur MariaDB « $user » refusé (utilisateur dédié $E2eDbUser attendu)." }
  Ok "back/.env.e2e cible $E2eDatabase avec l'utilisateur dédié $E2eDbUser"
}

# Aucun envoi réel : transport désactivé, ou Mailpit local sans identifiants
function Assert-LocalMail([hashtable]$Values) {
  if ($Values['MAIL_TRANSPORT'] -eq 'smtp') {
    $mailHost = "$($Values['SMTP_HOST'])".Trim().ToLowerInvariant()
    if ($mailHost -notin $LocalSmtpHosts) { throw "ÉCHEC : SMTP_HOST « $mailHost » refusé (Mailpit local seulement)." }
    if ($Values['SMTP_USER'] -or $Values['SMTP_PASSWORD']) { throw 'ÉCHEC : identifiants SMTP refusés (Mailpit local sans authentification).' }
  }
  Ok 'e-mails : aucun relais externe possible'
}

function Test-ReparsePoint([string]$Path) {
  $item = Get-Item -LiteralPath $Path -Force
  return [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
}

# Contrôle du stockage E2E AVANT tout nettoyage : chemin exact, aucun lien symbolique ni jonction,
# marqueur présent et correct (ou adoption explicite d'un dossier ne contenant que des zones connues).
function Assert-E2eStorage([switch]$Adopt) {
  $expected = [IO.Path]::GetFullPath($E2eStorage)
  $parent = [IO.Path]::GetFullPath($E2eStorageParent)
  if ([IO.Path]::GetDirectoryName($expected) -ne $parent -or (Split-Path $expected -Leaf) -ne 'e2e') {
    throw "ÉCHEC : chemin de stockage inattendu ($expected)."
  }
  foreach ($p in @((Join-Path $RepoRoot 'back'), $parent)) {
    if ((Test-Path -LiteralPath $p) -and (Test-ReparsePoint $p)) { throw "ÉCHEC : $p est un lien (refusé)." }
  }
  if (-not (Test-Path -LiteralPath $expected)) { return 'absent' }
  if (Test-ReparsePoint $expected) { throw "ÉCHEC : $expected est un lien symbolique ou une jonction (refusé)." }
  $marker = Join-Path $expected $E2eStorageMarker
  if (Test-Path -LiteralPath $marker) {
    $found = (Get-Content -LiteralPath $marker -Raw).Trim()
    if ($found -ne $E2eStorageId) { throw "ÉCHEC : marqueur « $found » dans $expected, attendu « $E2eStorageId »." }
    return 'marked'
  }
  $children = @(Get-ChildItem -LiteralPath $expected -Force)
  if (-not $children.Count) { return 'empty' }
  if (-not $Adopt) {
    throw "ÉCHEC : $expected non vide et sans marqueur $E2eStorageMarker : rien supprimé. Vérifier son contenu puis relancer avec -AdoptStorage."
  }
  $unknown = @($children | Where-Object { -not $_.PSIsContainer -or $_.Name -notin $E2eStorageZones -or (Test-ReparsePoint $_.FullName) })
  if ($unknown.Count) { throw "ÉCHEC : adoption refusée, éléments inattendus dans ${expected} : $(($unknown | Select-Object -First 5 -ExpandProperty Name) -join ', ')" }
  return 'adopted'
}

# Vide le stockage contrôlé (aucun lien suivi) puis écrit le marqueur
function Reset-E2eStorage([switch]$Adopt) {
  $state = Assert-E2eStorage -Adopt:$Adopt
  if ($state -eq 'absent') { New-Item -ItemType Directory -Path $E2eStorage | Out-Null }
  # Aucun lien symbolique ni jonction dans toute l'arborescence (vérifié AVANT toute suppression)
  $links = @(Get-ChildItem -LiteralPath $E2eStorage -Recurse -Force -Attributes ReparsePoint)
  if ($links.Count) { throw "ÉCHEC : lien inattendu dans le stockage ($($links[0].FullName)) : rien supprimé." }
  foreach ($child in @(Get-ChildItem -LiteralPath $E2eStorage -Force)) {
    Remove-Item -LiteralPath $child.FullName -Recurse -Force
  }
  [IO.File]::WriteAllText((Join-Path $E2eStorage $E2eStorageMarker), $E2eStorageId)
  Ok "stockage E2E vidé et marqué ($E2eStorage, état initial : $state)"
}

function Assert-E2eStopped {
  if (Test-Path -LiteralPath $E2ePidFile) { throw "ÉCHEC : environnement E2E en cours ($E2ePidFile) : pwsh -File ops/e2e/start-e2e.ps1 -Stop d'abord." }
}
