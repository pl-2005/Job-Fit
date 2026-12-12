param([switch]$Worker)
$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

if (!$Worker) {
    Start-JobFitService web
    return
}

Set-Location -LiteralPath "$PSScriptRoot/.."
$Host.UI.RawUI.WindowTitle = 'Job-Fit | Web'
try {
    npm --prefix web run dev
    Assert-Success
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    $null = Read-Host '按 Enter 关闭窗口'
    throw
}
