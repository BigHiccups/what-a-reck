#requires -Version 5.1
param(
    [string]$NodeVersion = "22.11.0",
    [string]$ProjectDir  = $PSScriptRoot
)

$ErrorActionPreference = "Stop"
$NodeDir   = Join-Path $ProjectDir "node"
$FfmpegDir = Join-Path $ProjectDir "ffmpeg"
$NodeExe   = Join-Path $NodeDir   "node.exe"
$FfmpegExe = Join-Path $FfmpegDir "ffmpeg.exe"

# ---- Node.js portátil ----
if (-not (Test-Path $NodeExe)) {
    Write-Host "Baixando Node.js v$NodeVersion portátil..."
    $url = "https://nodejs.org/dist/v$NodeVersion/node-v$NodeVersion-win-x64.zip"
    $zip = Join-Path $env:TEMP "node-portable.zip"
    Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing

    $tmp = Join-Path $env:TEMP "node-extract"
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
    Expand-Archive -Path $zip -DestinationPath $tmp -Force

    New-Item -ItemType Directory -Path $NodeDir -Force | Out-Null
    $root = Get-ChildItem $tmp -Directory | Select-Object -First 1
    Copy-Item "$($root.FullName)\node.exe" $NodeExe -Force
    Copy-Item "$($root.FullName)\npm.cmd"  $NodeDir -Force -ErrorAction SilentlyContinue
    Copy-Item "$($root.FullName)\npx.cmd"  $NodeDir -Force -ErrorAction SilentlyContinue
    if (Test-Path "$($root.FullName)\node_modules") {
        Copy-Item "$($root.FullName)\node_modules" $NodeDir -Recurse -Force
    }
    Remove-Item $zip, $tmp -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "Node.js portátil em $NodeDir"
} else {
    Write-Host "Node.js portátil já existe."
}

# ---- FFmpeg ----
if (-not (Test-Path $FfmpegExe)) {
    Write-Host "Baixando FFmpeg..."
    $url = "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip"
    $zip = Join-Path $env:TEMP "ffmpeg.zip"
    Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing

    $tmp = Join-Path $env:TEMP "ffmpeg-extract"
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
    Expand-Archive -Path $zip -DestinationPath $tmp -Force

    New-Item -ItemType Directory -Path $FfmpegDir -Force | Out-Null
    $exe = Get-ChildItem $tmp -Recurse -Filter "ffmpeg.exe" | Select-Object -First 1
    Copy-Item $exe.FullName $FfmpegExe -Force
    Remove-Item $zip, $tmp -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "FFmpeg em $FfmpegDir"
} else {
    Write-Host "FFmpeg já existe."
}

# ---- npm install (instala node-windows entre outros) ----
$npm = Join-Path $NodeDir "npm.cmd"
if (Test-Path $npm) {
    Push-Location $ProjectDir
    Write-Host "Instalando dependências npm..."
    & $npm install
    Pop-Location
} else {
    Write-Warning "npm.cmd não encontrado; rode 'npm install' manualmente."
}

Write-Host "`nPronto. Agora você pode rodar .\install.ps1 ou gerar o instalador Inno Setup." -ForegroundColor Green