param([switch]$Worker)
$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

if (!$Worker) {
    Start-JobFitService agent
    return
}

Set-Location -LiteralPath "$PSScriptRoot/.."
$Host.UI.RawUI.WindowTitle = 'Job-Fit | Python Agent'
try {
    $config = Read-JobFitConfig -Scope agent
    Set-JobFitEnvironment $config
    uv run --directory ./agent --no-sync python -m uvicorn main:app --reload --host 127.0.0.1 --port $config.AGENT_PORT
    Assert-Success
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    $null = Read-Host '按 Enter 关闭窗口'
    throw
}
