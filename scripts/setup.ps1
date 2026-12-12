$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

Invoke-JobFit {
    if (!(Test-Path -LiteralPath ./agent/.venv)) {
        uv venv --relocatable --python 3.13 ./agent/.venv
        Assert-Success
    }
    uv sync --project ./agent --locked --default-index https://pypi.org/simple
    Assert-Success
    if (!(Test-Path .env)) {
        uv run --project ./agent --no-sync python ./db/passwords.py setup
        if ($LASTEXITCODE -eq 2) { return }
        Assert-Success
    }
    $null = Read-JobFitConfig
    npm --prefix web ci --no-audit
    Assert-Success
    Push-Location backend
    try { ./mvnw.cmd package; Assert-Success } finally { Pop-Location }
}
