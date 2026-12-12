# Bénévolink — environnement de recette de BOUT EN BOUT (Cypress), isolé de la base principale.
#   $env:SEED_PASSWORD = '<mot de passe de démonstration>'   # = CYPRESS_SEED_PASSWORD
#   pwsh -File ops/e2e/start-e2e.ps1          # reset (base + stockage + seed) puis backend + front
#   pwsh -File ops/e2e/start-e2e.ps1 -Stop    # arrête les deux processus
# Puis : cd front ; npx cypress run --config-file cypress.e2e-real.config.ts
# Chaque démarrage repart du MÊME état initial (seed rejouée, limites d'API en mémoire remises à
# zéro par le nouveau processus) : une campagne = start → cypress run → -Stop.
#
# Garde-fous (ops/e2e/common-e2e.ps1) :
#  - base lue dans back/.env.e2e, REFUSÉE si ce n'est pas `benevolink_e2e` avec l'utilisateur dédié ;
#  - le backend tourne depuis un dossier sans .env (aucune variable de la base principale chargée) ;
#  - fichiers dans back/storage/e2e (marqué, ignoré par Git), jamais dans un volume Docker ;
#  - e-mails vers Mailpit local seul (127.0.0.1, aucun identifiant, aucun relais) ;
#  - ClamAV existant, accessible sur la boucle locale via la surcharge de recette :
#    docker compose -f compose.yaml -f compose.e2e.yaml up -d --no-deps --wait clamav
param(
  [switch]$Stop,
  # Réutilise l'état courant de benevolink_e2e (pas de reset) : campagne NON rejouable
  [switch]$SkipReset,
  [switch]$AdoptStorage,
  [int]$ApiPort = 3100,
  [int]$FrontPort = 5174,
  [int]$SmtpPort = 1026
)

. (Join-Path $PSScriptRoot 'common-e2e.ps1')

$back = Join-Path $RepoRoot 'back'
$front = Join-Path $RepoRoot 'front'

function Stop-E2e {
  if (-not (Test-Path $E2ePidFile)) { Write-Host 'Aucun environnement E2E en cours.'; return }
  $pids = Get-Content $E2ePidFile | ConvertFrom-Json
  foreach ($p in @($pids.backend, $pids.front)) {
    # Arbre complet (npm → vite) : taskkill /T
    if ($p -and (Get-Process -Id $p -ErrorAction SilentlyContinue)) { taskkill /PID $p /T /F | Out-Null }
  }
  Remove-Item $E2ePidFile
  Write-Host 'Environnement E2E arrêté.'
}

if ($Stop) { Stop-E2e; exit 0 }
Assert-E2eStopped

$envE2e = Read-E2eEnv
Assert-E2eDatabaseUrl $envE2e['DATABASE_URL']

$clamHost = '127.0.0.1'
$clamPort = '3399'
# Vérifier le protocole avant le build et le reset de la base E2E.
$clamPing = @"
const socket = require('node:net').createConnection({host: process.argv[1], port: Number(process.argv[2])});
let response = '';
socket.setTimeout(3000, () => socket.destroy());
socket.on('connect', () => socket.write('nPING\n'));
socket.on('data', chunk => { response += chunk; });
socket.on('error', () => socket.destroy());
socket.on('close', () => { process.exitCode = response.trim() === 'PONG' ? 0 : 1; });
"@
node -e $clamPing $clamHost $clamPort
if ($LASTEXITCODE -ne 0) {
  throw "ClamAV E2E indisponible sur ${clamHost}:${clamPort}. Activer la surcharge : docker compose -f compose.yaml -f compose.e2e.yaml up -d --no-deps --wait clamav"
}
Write-Host "OK : ClamAV E2E joignable sur ${clamHost}:${clamPort}"

New-Item -ItemType Directory -Force $E2eRunDir | Out-Null
Push-Location $back
try { npm run build | Out-Host; if ($LASTEXITCODE) { throw 'build backend en échec' } } finally { Pop-Location }

if ($SkipReset) {
  Warn 'reset ignoré (-SkipReset) : état de la campagne précédente conservé'
  Assert ((Assert-E2eStorage) -eq 'marked') 'stockage E2E marqué'
} else {
  & (Join-Path $RepoRoot 'ops\recette\reset-recette.ps1') -SkipBuild -AdoptStorage:$AdoptStorage
}

$backendEnv = @{
  DATABASE_URL = $envE2e['DATABASE_URL']
  SECRET_KEY = $envE2e['SECRET_KEY']
  REFRESH_SECRET_KEY = $envE2e['REFRESH_SECRET_KEY']
  TIME_ACCESS_TOKEN = $envE2e['TIME_ACCESS_TOKEN']
  TIME_REFRESH_TOKEN = $envE2e['TIME_REFRESH_TOKEN']
  PORT = "$ApiPort"
  FRONTEND_URL = "http://localhost:$FrontPort"
  MAIL_TRANSPORT = 'smtp'
  SMTP_HOST = '127.0.0.1'
  SMTP_PORT = "$SmtpPort"
  # Variables éventuellement héritées du poste : effacées (aucune authentification, aucun relais)
  SMTP_USER = $null
  SMTP_PASSWORD = $null
  SMTP_SECURE = 'false'
  MAIL_FROM = 'Bénévolink E2E <no-reply@e2e.test>'
  FILE_STORAGE_DIR = $E2eStorage
  CLAMAV_HOST = $clamHost
  CLAMAV_PORT = $clamPort
  NODE_ENV = 'development'
}
Assert-LocalMail $backendEnv
foreach ($k in $backendEnv.Keys) { [Environment]::SetEnvironmentVariable($k, $backendEnv[$k], 'Process') }
$backend = Start-Process node -ArgumentList "`"$back\dist\src\main.js`"" -WorkingDirectory $E2eRunDir -PassThru -NoNewWindow `
  -RedirectStandardOutput (Join-Path $E2eRunDir 'backend.log') -RedirectStandardError (Join-Path $E2eRunDir 'backend.err.log')

# Front = BUILD de production servi par `vite preview` (le mode dev rejoue les effets en
# StrictMode et ne reflète pas l'application déployée), dans un dossier distinct de front/dist
[Environment]::SetEnvironmentVariable('VITE_API_URL', "http://localhost:$ApiPort", 'Process')
$frontDist = Join-Path $E2eRunDir 'front-dist'
Push-Location $front
try { npx vite build --outDir $frontDist --emptyOutDir | Out-Host; if ($LASTEXITCODE) { throw 'build front en échec' } } finally { Pop-Location }
$vite = Start-Process npx.cmd -ArgumentList 'vite', 'preview', '--outDir', "`"$frontDist`"", '--port', "$FrontPort", '--strictPort' -WorkingDirectory $front -PassThru -NoNewWindow `
  -RedirectStandardOutput (Join-Path $E2eRunDir 'front.log') -RedirectStandardError (Join-Path $E2eRunDir 'front.err.log')
@{ backend = $backend.Id; front = $vite.Id } | ConvertTo-Json | Set-Content $E2ePidFile

# Attente bornée (60 s) des deux services
$deadline = (Get-Date).AddSeconds(60)
$ready = $false
while ((Get-Date) -lt $deadline -and -not $ready) {
  Start-Sleep -Seconds 2
  try {
    $a = (Invoke-WebRequest "http://localhost:$ApiPort/skill_category" -UseBasicParsing -TimeoutSec 3).StatusCode
    $b = (Invoke-WebRequest "http://localhost:$FrontPort/" -UseBasicParsing -TimeoutSec 3).StatusCode
    $ready = ($a -eq 200 -and $b -eq 200)
  } catch { }
}
if (-not $ready) { Stop-E2e; throw "Environnement E2E non disponible après 60 s (journaux : $E2eRunDir)." }
Write-Host "OK : backend http://localhost:$ApiPort ($E2eDatabase), front http://localhost:$FrontPort, Mailpit SMTP 127.0.0.1:$SmtpPort"
if ($ApiPort -ne 3100 -or $FrontPort -ne 5174) {
  Write-Host "Cypress : `$env:E2E_API_URL = 'http://localhost:$ApiPort' ; `$env:E2E_FRONT_URL = 'http://localhost:$FrontPort'"
}
