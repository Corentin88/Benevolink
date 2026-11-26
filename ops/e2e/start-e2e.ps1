# Bénévolink — environnement de recette de BOUT EN BOUT (Cypress), isolé de la base principale.
#   pwsh -File ops/e2e/start-e2e.ps1          # démarre backend :3100 + front (build) :5174
#   pwsh -File ops/e2e/start-e2e.ps1 -Stop    # arrête les deux processus
# Puis : cd front ; npx cypress run --config-file cypress.e2e-real.config.ts
#
# Garde-fous :
#  - base lue dans back/.env.test et REFUSÉE si ce n'est pas `benevolink_test` ;
#  - le backend tourne depuis un dossier sans .env (aucune variable de la base principale chargée) ;
#  - fichiers dans back/storage/e2e (ignoré par Git), jamais dans le volume `benevolink_files` ;
#  - e-mails vers Mailpit seul (127.0.0.1:1026, aucun relais) ;
#  - ClamAV n'est pas joignable depuis l'hôte : les images restent « en analyse » (attendu).
# Attention : le backend exécute ses traitements planifiés sur `benevolink_test` (cycle de vie,
# outbox → Mailpit). Ne pas lancer les tests d'intégration en même temps.
param([switch]$Stop)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$back = Join-Path $repo 'back'
$front = Join-Path $repo 'front'
$run = Join-Path $back 'storage\e2e-run'
$storage = Join-Path $back 'storage\e2e'
$pidFile = Join-Path $run 'pids.json'

function Stop-E2e {
  if (-not (Test-Path $pidFile)) { Write-Host 'Aucun environnement E2E en cours.'; return }
  $pids = Get-Content $pidFile | ConvertFrom-Json
  foreach ($p in @($pids.backend, $pids.front)) {
    # Arbre complet (npm → vite) : taskkill /T
    if ($p -and (Get-Process -Id $p -ErrorAction SilentlyContinue)) { taskkill /PID $p /T /F | Out-Null }
  }
  Remove-Item $pidFile
  Write-Host 'Environnement E2E arrêté.'
}

if ($Stop) { Stop-E2e; exit 0 }
if (Test-Path $pidFile) { throw "Environnement E2E déjà lancé (voir $pidFile) : -Stop d'abord." }

# Variables de back/.env.test (jamais affichées)
$envTest = @{}
foreach ($line in Get-Content (Join-Path $back '.env.test')) {
  if ($line -match '^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$') { $envTest[$Matches[1]] = $Matches[2] }
}
$db = ([uri]$envTest['DATABASE_URL']).AbsolutePath.TrimStart('/')
if ($db -ne 'benevolink_test') { throw "Base refusée : « $db » (seule benevolink_test est autorisée)." }

New-Item -ItemType Directory -Force $run, $storage | Out-Null
Push-Location $back
try { npm run build | Out-Host; if ($LASTEXITCODE) { throw 'build backend en échec' } } finally { Pop-Location }

$backendEnv = @{
  DATABASE_URL = $envTest['DATABASE_URL']
  SECRET_KEY = $envTest['SECRET_KEY']
  REFRESH_SECRET_KEY = $envTest['REFRESH_SECRET_KEY']
  TIME_ACCESS_TOKEN = $envTest['TIME_ACCESS_TOKEN']
  TIME_REFRESH_TOKEN = $envTest['TIME_REFRESH_TOKEN']
  PORT = '3100'
  FRONTEND_URL = 'http://localhost:5174'
  MAIL_TRANSPORT = 'smtp'
  SMTP_HOST = '127.0.0.1'
  SMTP_PORT = '1026'
  MAIL_FROM = 'Bénévolink E2E <no-reply@e2e.test>'
  FILE_STORAGE_DIR = $storage
  CLAMAV_HOST = '127.0.0.1'
  CLAMAV_PORT = '3399'
  NODE_ENV = 'development'
}
foreach ($k in $backendEnv.Keys) { [Environment]::SetEnvironmentVariable($k, $backendEnv[$k], 'Process') }
$backend = Start-Process node -ArgumentList "`"$back\dist\src\main.js`"" -WorkingDirectory $run -PassThru -NoNewWindow `
  -RedirectStandardOutput (Join-Path $run 'backend.log') -RedirectStandardError (Join-Path $run 'backend.err.log')

# Front = BUILD de production servi par `vite preview` (le mode dev rejoue les effets en
# StrictMode et ne reflète pas l'application déployée), dans un dossier distinct de front/dist
[Environment]::SetEnvironmentVariable('VITE_API_URL', 'http://localhost:3100', 'Process')
$frontDist = Join-Path $run 'front-dist'
Push-Location $front
try { npx vite build --outDir $frontDist --emptyOutDir | Out-Host; if ($LASTEXITCODE) { throw 'build front en échec' } } finally { Pop-Location }
$vite = Start-Process npx.cmd -ArgumentList 'vite', 'preview', '--outDir', "`"$frontDist`"", '--port', '5174', '--strictPort' -WorkingDirectory $front -PassThru -NoNewWindow `
  -RedirectStandardOutput (Join-Path $run 'front.log') -RedirectStandardError (Join-Path $run 'front.err.log')
@{ backend = $backend.Id; front = $vite.Id } | ConvertTo-Json | Set-Content $pidFile

# Attente bornée (60 s) des deux services
$deadline = (Get-Date).AddSeconds(60)
$ready = $false
while ((Get-Date) -lt $deadline -and -not $ready) {
  Start-Sleep -Seconds 2
  try {
    $a = (Invoke-WebRequest 'http://localhost:3100/skill_category' -UseBasicParsing -TimeoutSec 3).StatusCode
    $b = (Invoke-WebRequest 'http://localhost:5174/' -UseBasicParsing -TimeoutSec 3).StatusCode
    $ready = ($a -eq 200 -and $b -eq 200)
  } catch { }
}
if (-not $ready) { Stop-E2e; throw "Environnement E2E non disponible après 60 s (journaux : $run)." }
Write-Host "OK : backend http://localhost:3100 (benevolink_test), front http://localhost:5174, Mailpit http://127.0.0.1:8026"
