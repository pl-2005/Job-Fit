param([switch]$Worker)
$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

if (!$Worker) {
    Start-JobFitService agent
    return
}

Set-Location -LiteralPath "$PSScriptRoot/.."
$env:PGHOST = '127.0.0.1'
$env:PGPORT = "$JobFitDbPort"
$env:PGUSER = $env:PGDATABASE = 'jobfit_agent'
$env:PGPASSWORD = (Read-JobFitConfig).AGENT_PASSWORD
uv run --directory ./agent --no-sync python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
Assert-Success
