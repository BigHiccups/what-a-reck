#requires -Version 5.1
param(
    [string]$SourceDir  = $PSScriptRoot,
    [string]$InstallDir = "$env:ProgramFiles\AudioRecorder",
    [int]$Port          = 3131,
    [switch]$NoLaunch
)

$ErrorActionPreference = "Stop"

# ---- Eleva UAC se preciso ----
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
           ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "Elevando privilégios..." -ForegroundColor Yellow
    $argList = @("-NoProfile","-ExecutionPolicy","Bypass","-File","`"$PSCommandPath`"",
                 "-SourceDir","`"$SourceDir`"","-InstallDir","`"$InstallDir`"","-Port","$Port")
    if ($NoLaunch) { $argList += "-NoLaunch" }
    Start-Process PowerShell.exe -Verb RunAs -ArgumentList $argList
    exit
}

# ---- Valida pré-requisitos ----
$nodeSrc   = Join-Path $SourceDir "node\node.exe"
$ffSrc     = Join-Path $SourceDir "ffmpeg\ffmpeg.exe"
if (-not (Test-Path $nodeSrc)) { throw "node.exe não encontrado em $SourceDir\node\ — rode prepare.ps1 antes." }
if (-not (Test-Path $ffSrc))   { throw "ffmpeg.exe não encontrado em $SourceDir\ffmpeg\ — rode prepare.ps1 antes." }
if (-not (Test-Path (Join-Path $SourceDir "node_modules\node-windows"))) {
    throw "node-windows não encontrado em node_modules — rode 'npm install'."
}

# ---- Para serviço existente ----
$svc = Get-Service -Name AudioRecorder -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -ne "Stopped") {
    Write-Host "Parando serviço existente..." -ForegroundColor Yellow
    Stop-Service -Name AudioRecorder -Force
}

# ---- Copia arquivos ----
if (Test-Path $InstallDir) { Remove-Item $InstallDir -Recurse -Force }
New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $InstallDir "logs") -Force | Out-Null

Write-Host "Copiando arquivos para $InstallDir..."
robocopy $SourceDir $InstallDir /E `
    /XD ".git" ".github" "logs" `
    /XF "*.ps1" "installer.iss" "*.md" `
    /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy falhou (exit $LASTEXITCODE)." }

# ---- Registra serviço ----
$installSvc = Join-Path $InstallDir "install-service.cjs"
if (-not (Test-Path $installSvc)) { throw "install-service.cjs não encontrado em $InstallDir" }

Write-Host "Registrando serviço do Windows..."
$nodeInInstall = Join-Path $InstallDir "node\node.exe"
Push-Location $InstallDir
& $nodeInInstall $installSvc
Pop-Location

# ---- Aguarda subir ----
Start-Sleep -Seconds 3
$svc = Get-Service -Name AudioRecorder -ErrorAction SilentlyContinue
if (-not $svc) { throw "Serviço não foi registrado." }
if ($svc.Status -ne "Running") {
    Write-Host "Iniciando serviço..." -ForegroundColor Yellow
    Start-Service -Name AudioRecorder
    Start-Sleep -Seconds 2
}

# ---- Abre navegador ----
if (-not $NoLaunch) {
    $url = "http://localhost:$Port"
    Write-Host "Abrindo $url" -ForegroundColor Green
    Start-Process $url
}

Write-Host "`nInstalação concluída em $InstallDir" -ForegroundColor Green
Write-Host "Serviço: AudioRecorder (veja services.msc)" -ForegroundColor Cyan