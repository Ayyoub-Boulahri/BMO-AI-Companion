# One-time BMO setup (Windows): app packages, Docker containers, AI model, desktop shortcuts.
# Easiest: double-click install.cmd. Or from PowerShell:
#
#   docker\install.ps1 [-Model NAME] [-NoVoice] [-SttModel NAME] [-Monitoring] [-NoGpu] [-NoShortcuts]
#
#   -Model NAME      Ollama model to download (default llama3.1:8b, ~4.9 GB; llama3.2:3b is ~2 GB)
#   -NoVoice         skip the voice container (no talking / push-to-talk, saves ~1.5 GB)
#   -SttModel NAME   Whisper model for push-to-talk (default small.en; base.en is smaller)
#   -Monitoring      also install the monitoring stack (Grafana on http://localhost:3030,
#                    ~1.5 GB) and start it with BMO
#   -NoGpu           run the AI model on the CPU even if there is an NVIDIA GPU (slower)
#   -NoShortcuts     don't create the desktop / Start menu shortcuts
#
# Safe to run again (to change the model, or after pulling new code).
param(
  [string]$Model = 'llama3.1:8b',
  [switch]$NoVoice,
  [string]$SttModel = 'small.en',
  [switch]$Monitoring,
  [switch]$NoGpu,
  [switch]$NoShortcuts
)
$ErrorActionPreference = 'Continue'

$DockerDir = $PSScriptRoot
$Root = Split-Path (Split-Path $DockerDir -Parent) -Parent  # the project folder
$ComposeFile = Join-Path $DockerDir 'docker-compose.yml'
$Voice = -not $NoVoice

function Step([string]$Msg) { Write-Host "`n==> $Msg" -ForegroundColor Cyan }
function Die([string]$Msg) { Write-Host "Error: $Msg" -ForegroundColor Red; exit 1 }
$ComposeFiles = @('-f', $ComposeFile) # + gpu.yml once the GPU works
function Compose { & docker compose @ComposeFiles @args; if ($LASTEXITCODE -ne 0) { Die "docker compose $args failed" } }

# ---------- checks ----------
Step "Checking what's needed"
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Die 'Docker Desktop is not installed: https://www.docker.com/products/docker-desktop/' }
& docker info *> $null
if ($LASTEXITCODE -ne 0) { Die 'Docker Desktop is not running. Start it and run this again.' }
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Die 'Node.js is not installed (version 20 or newer): https://nodejs.org' }
Write-Host 'Docker and Node.js found.'

# Rough space needed, in GB (Docker Desktop keeps its data on the system drive by default).
$modelGb = switch -Regex ($Model) {
  '70b' { 40; break } '1[34]b' { 9; break } '[789]b' { 5; break } '[34]b' { 2; break } '[12]b|mini' { 1; break } default { 5 }
}
$needGb = 3 + $modelGb + $(if ($Voice) { 2 } else { 0 }) + 1 + $(if ($Monitoring) { 2 } else { 0 })
$drive = (Get-Item $env:LOCALAPPDATA).PSDrive
$freeGb = [math]::Floor($drive.Free / 1GB)
Write-Host "Space: about $needGb GB needed, $freeGb GB free on $($drive.Name):"
if ($freeGb -lt $needGb) {
  Write-Host "Not enough free space. Ideas: 'docker builder prune', 'docker image prune', or a smaller -Model."
  if ((Read-Host 'Continue anyway? [y/N]') -notmatch '^[Yy]') { exit 1 }
}

# ---------- app ----------
Step "Installing the app's packages (npm)"
Push-Location $Root
& npm ci --no-audit --no-fund
$npmOk = $LASTEXITCODE -eq 0
Pop-Location
if (-not $npmOk) { Die 'npm ci failed' }

# ---------- containers ----------
Step 'Getting the containers ready'
Compose pull ollama

# ---------- GPU ----------
# Docker Desktop (WSL 2) passes an NVIDIA GPU to containers when asked; without it Ollama
# runs on the CPU, several times slower.
$gpu = $false
if (-not $NoGpu -and (Get-Command nvidia-smi -ErrorAction SilentlyContinue)) {
  Step 'Checking the NVIDIA GPU for the AI model'
  & nvidia-smi -L
  & docker run --rm --gpus all --entrypoint nvidia-smi ollama/ollama:latest -L *> $null
  if ($LASTEXITCODE -eq 0) {
    $gpu = $true
    $ComposeFiles += @('-f', (Join-Path $DockerDir 'gpu.yml'))
    Write-Host 'The AI model will run on the GPU.'
  } else {
    Write-Host "Docker can't use the GPU, so the AI model runs on the CPU (slower)."
    Write-Host 'Update the NVIDIA driver and Docker Desktop (WSL 2 backend), then run this again.'
  }
}

$envText = "# Written by install.ps1, read by docker-compose and bmo.ps1.`nBMO_VOICE=$(if ($Voice) { 1 } else { 0 })`nBMO_STT_MODEL=$SttModel`nBMO_MONITORING=$(if ($Monitoring) { 1 } else { 0 })`nBMO_GPU=$(if ($gpu) { 1 } else { 0 })`n"
[IO.File]::WriteAllText((Join-Path $DockerDir '.env'), $envText) # UTF-8 without BOM
$services = @('ollama')
if ($Voice) { Compose build voice; $services += 'voice' }
if ($Monitoring) { Compose --profile monitoring pull otel-collector prometheus alertmanager loki grafana }
Compose (@('up', '-d') + $services)
Write-Host -NoNewline 'Waiting for Ollama'
for ($i = 0; $i -lt 90; $i++) {
  if ((& docker inspect -f '{{.State.Health.Status}}' bmo-ollama 2>$null) -eq 'healthy') { break }
  Write-Host -NoNewline '.'; Start-Sleep -Seconds 1
}
Write-Host ''

Step "Downloading the AI model $Model (the big one, this takes a while)"
& docker exec bmo-ollama ollama pull $Model
if ($LASTEXITCODE -ne 0) { Die "Couldn't download $Model" }
if ($gpu) { # load it once: checks it really is on the GPU (and warms it up)
  & docker exec bmo-ollama ollama run $Model 'Say hi' *> $null
  & docker exec bmo-ollama ollama ps
}

if ($Voice) {
  Step "Downloading the speech model $SttModel"
  & docker exec bmo-voice python -c "from faster_whisper import WhisperModel; WhisperModel('$SttModel', device='cpu', compute_type='int8'); print('ok')"
  if ($LASTEXITCODE -ne 0) { Die "Couldn't download the speech model $SttModel" }
}
& docker compose @ComposeFiles --profile monitoring stop *> $null

# ---------- shortcuts ----------
if (-not $NoShortcuts) {
  Step 'Creating shortcuts'
  # Windows shortcuts need an .ico: wrap assets\icon.png (256x256) in a one-image ICO file.
  $png = [IO.File]::ReadAllBytes((Join-Path $Root 'assets\icon.png'))
  $ico = Join-Path $DockerDir 'bmo.ico'
  $ms = New-Object IO.MemoryStream
  $w = New-Object IO.BinaryWriter($ms)
  $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]1)    # reserved, type = icon, 1 image
  $w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0) # 256x256, no palette
  $w.Write([uint16]1); $w.Write([uint16]32)                        # planes, bits per pixel
  $w.Write([uint32]$png.Length); $w.Write([uint32]22)              # image size, offset
  $w.Write($png); $w.Flush()
  [IO.File]::WriteAllBytes($ico, $ms.ToArray())

  $shell = New-Object -ComObject WScript.Shell
  $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $launcher = Join-Path $DockerDir 'bmo.ps1'
  function New-Shortcut([string]$Path, [string]$Action, [string]$Description) {
    $s = $shell.CreateShortcut($Path)
    $s.TargetPath = $ps
    $s.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$launcher`" $Action"
    $s.WorkingDirectory = $Root
    $s.IconLocation = "$ico,0"
    $s.Description = $Description
    $s.WindowStyle = 7 # minimized
    $s.Save()
  }
  foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
    New-Shortcut (Join-Path $dir 'BMO.lnk') 'start' 'Your little desktop friend'
    New-Shortcut (Join-Path $dir 'Stop BMO.lnk') 'stop' 'Close BMO and stop its containers'
    if ($Monitoring) { New-Shortcut (Join-Path $dir 'BMO Dashboard.lnk') 'dashboard' 'Open the BMO monitoring dashboard (Grafana)' }
  }
  Write-Host "Desktop and Start menu: BMO, Stop BMO$(if ($Monitoring) { ', BMO Dashboard' })"
}

Step 'Done!'
Write-Host 'Start BMO with the desktop icon, from the Start menu, or: docker\bmo.ps1 start'
Write-Host "Stop it with 'Stop BMO', tray > Quit BMO, or: docker\bmo.ps1 stop"
if ($Monitoring) { Write-Host 'Monitoring starts with BMO: http://localhost:3030 (or the BMO Dashboard shortcut)' }
