$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

Invoke-JobFit {
    $config = Read-JobFitConfig
    $admin = Read-Host 'PostgreSQL 管理员用户名（回车使用 postgres）'
    if ([string]::IsNullOrWhiteSpace($admin)) { $admin = 'postgres' }
    if (Test-Path -LiteralPath ./.local/pgpass.conf -PathType Leaf) {
        $env:PGPASSFILE = './.local/pgpass.conf'
    }
    $env:BUSINESS_PASSWORD = $config.BUSINESS_PASSWORD
    $env:AGENT_PASSWORD = $config.AGENT_PASSWORD
    psql -X -h 127.0.0.1 -p $JobFitDbPort -U $admin -d postgres -f db/init.sql
    Assert-Success
    Test-Database $config
}
