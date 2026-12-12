param([switch]$Worker)
$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

if (!$Worker) {
    Start-JobFitService web
    return
}

Set-Location -LiteralPath "$PSScriptRoot/.."
npm --prefix web run dev
Assert-Success
