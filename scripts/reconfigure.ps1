$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

Invoke-JobFit {
    $settings = Read-JobFitConfig -SettingsOnly
    Assert-JobFitLocalDatabase $settings
    $env:DB_HOST = $settings.DB_HOST
    $env:DB_PORT = $settings.DB_PORT
    uv run --project ./agent --no-sync python ./db/passwords.py reconfigure
    if ($LASTEXITCODE -eq 2) { return }
    Assert-Success
    $config = Read-JobFitConfig
    Test-Database $config
    Write-Host '请运行 restart-backend.ps1 和 restart-agent.ps1，再运行 check.ps1。'
}
