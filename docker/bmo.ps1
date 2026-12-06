# BMO launcher (Windows).
#   bmo.ps1 start       start the containers, then the BMO window
#   bmo.ps1 stop        close BMO and stop the containers (frees the model's memory)
#   bmo.ps1 restart
#   bmo.ps1 status
#   bmo.ps1 logs
#   bmo.ps1 uninstall [-Purge]   remove shortcuts and containers (-Purge: also the downloaded models)
# Quitting BMO from its tray menu stops the containers too.
param(
  [ValidateSet('start', 'stop', 'restart', 'status', 'logs', 'uninstall', 'watch')]
  [string]$Action = 'start',
  [int]$WatchPid = 0,
  [switch]$Purge
)
$ErrorActionPreference = 'Continue'

$DockerDir = $PSScriptRoot
$Root = Split-Path $DockerDir -Parent
$ComposeFile = Join-Path $DockerDir 'docker-compose.yml'
$PidFile = Join-Path $DockerDir '.bmo.pid'
$Log = Join-Path $DockerDir 'bmo.log'
$Electron = Join-Path $Root 'node_modules\electron\dist\electron.exe'

$Config = @{ BMO_VOICE = '1' }
$EnvFile = Join-Path $DockerDir '.env'
if (Test-Path $EnvFile) {
  foreach ($line in Get-Content $EnvFile) {
    if ($line -match '^\s*([A-Z_]+)=(.*)$') { $Config[$Matches[1]] = $Matches[2].Trim() }
  }
}
$Voice = $Config.BMO_VOICE -eq '1'

# Messages go to the console, plus a pop-up for problems (shortcuts run without a console).
function Say([string]$Msg, [switch]$Problem) {
  Write-Host "BMO: $Msg"
  if ($Problem) {
    Add-Type -AssemblyName PresentationFramework
    [void][System.Windows.MessageBox]::Show($Msg, 'BMO')
  }
}

function Invoke-Compose([string[]]$ComposeArgs) {
  $out = & docker compose -f $ComposeFile @ComposeArgs 2>&1 | Out-String
  Add-Content -Path $Log -Value $out
  return $LASTEXITCODE -eq 0
}

function Get-BmoProcess {
  if (-not (Test-Path $PidFile)) { return $null }
  $p = Get-Process -Id ([int](Get-Content $PidFile)) -ErrorAction SilentlyContinue
  if ($p -and $p.ProcessName -eq 'electron') { return $p }
  return $null
}

function Set-AppEnv {
  $env:OLLAMA_HOST = 'http://127.0.0.1:11434'
  if ($Config.BMO_STT_MODEL) { $env:BMO_STT_MODEL = $Config.BMO_STT_MODEL }
  if ($Voice) { $env:BMO_VOICE_CONTAINER = 'bmo-voice' }
}

function Start-Bmo {
  if (-not (Test-Path $Electron)) { Say 'BMO is not installed yet. Run docker\install.cmd first.' -Problem; exit 1 }
  if (Get-BmoProcess) {
    # Already running (maybe hidden in the tray): a second launch just shows the window.
    Set-AppEnv
    Start-Process -FilePath $Electron -ArgumentList '.' -WorkingDirectory $Root
    return
  }
  & docker info *> $null
  if ($LASTEXITCODE -ne 0) { Say 'Docker Desktop is not running. Start it and try again.' -Problem; exit 1 }

  Write-Host 'BMO: starting the containers...'
  $services = @('ollama'); if ($Voice) { $services += 'voice' }
  if (-not (Invoke-Compose (@('up', '-d') + $services))) { Say "Couldn't start the containers (see $Log)." -Problem; exit 1 }

  $healthy = $false
  for ($i = 0; $i -lt 90 -and -not $healthy; $i++) {
    $healthy = (& docker inspect -f '{{.State.Health.Status}}' bmo-ollama 2>$null) -eq 'healthy'
    if (-not $healthy) { Start-Sleep -Seconds 1 }
  }
  if (-not $healthy) { Say "Ollama didn't start (see $Log)." -Problem; exit 1 }

  Set-AppEnv
  $p = Start-Process -FilePath $Electron -ArgumentList '.' -WorkingDirectory $Root -PassThru
  Set-Content -Path $PidFile -Value $p.Id
  # A hidden helper waits for BMO to quit (tray > Quit BMO) and then stops the containers.
  Start-Process -FilePath powershell.exe -WindowStyle Hidden -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", 'watch', '-WatchPid', $p.Id)
  Write-Host "BMO: running. Logs: $Log"
}

function Stop-Services {
  [void](Invoke-Compose @('stop'))
  Remove-Item $PidFile -ErrorAction SilentlyContinue
}

function Stop-Bmo {
  $p = Get-BmoProcess
  if ($p) { & taskkill.exe /PID $p.Id /T /F *> $null }
  Stop-Services
  Say 'BMO is off.'
}

function Remove-Bmo {
  Stop-Bmo
  foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
    Remove-Item (Join-Path $dir 'BMO.lnk'), (Join-Path $dir 'Stop BMO.lnk') -ErrorAction SilentlyContinue
  }
  if ($Purge) {
    & docker compose -f $ComposeFile down --volumes --rmi local
    Write-Host 'Removed the shortcuts, containers, voice image and downloaded models.'
  } else {
    & docker compose -f $ComposeFile down
    Write-Host 'Removed the shortcuts and containers. Models are kept (use -Purge to delete them).'
  }
}

switch ($Action) {
  'start' { Start-Bmo }
  'stop' { Stop-Bmo }
  'restart' { Stop-Bmo; Start-Bmo }
  'status' {
    $p = Get-BmoProcess
    if ($p) { Write-Host "BMO window: running (pid $($p.Id))" } else { Write-Host 'BMO window: not running' }
    & docker compose -f $ComposeFile ps --all
  }
  'logs' { if (Test-Path $Log) { Get-Content $Log -Tail 60 } }
  'uninstall' { Remove-Bmo }
  'watch' {
    Wait-Process -Id $WatchPid -ErrorAction SilentlyContinue
    # Only clean up if BMO wasn't started again in the meantime.
    if (-not (Get-BmoProcess)) { Stop-Services }
  }
}
