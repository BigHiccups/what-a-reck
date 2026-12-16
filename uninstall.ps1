#requires -Version 5.1
param(
    [string]$InstallDir = "$env:ProgramFiles\AudioRecorder"
)

$ErrorActionPreference = "Stop"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
           ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Start-Process PowerShell.exe -Verb RunAs -ArgumentList "-NoProfile","-ExecutionPolicy","Bypass","-File","`"$PSCommandPath`""
    exit
}

$svc = Get-Service -Name AudioRecorder -ErrorAction SilentlyContinue
if ($svc) {
    Write-Host "Removendo serviço..." -ForegroundColor Yellow
    $nodeExe    = Join-Path $InstallDir "node\node.exe"
    $uninstall  = Join-Path $InstallDir "uninstall-service.cjs"
    if (Test-Path $uninstall) {
        Push-Location $InstallDir
        & $nodeExe $uninstall
        Pop-Location
    } else {
        Stop-Service -Name AudioRecorder -Force -ErrorAction SilentlyContinue
        & sc.exe delete AudioRecorder | Out-Null
    }
    Start-Sleep -Seconds 2
}

if (Test-Path $InstallDir) {
    Write-Host "Removendo $InstallDir..." -ForegroundColor Yellow
    Remove-Item $InstallDir -Recurse -Force
}

Write-Host "Desinstalação completa." -ForegroundColor Green