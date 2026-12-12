#Requires -Version 7.2
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath "$PSScriptRoot/../..").Path
$port = 5432

function Assert-Success {
    if ($LASTEXITCODE -ne 0) { throw "Command failed with exit code $LASTEXITCODE" }
}

function Test-Database($Config) {
    foreach ($service in 'business','agent') {
        $role = "jobfit_$service"
        $env:PGPASSWORD = $config["${service}_PASSWORD"]
        $query = @"
SELECT count(*) = 2 AND bool_and(has_database_privilege(current_user, datname, 'CONNECT')
    = (datname = current_user)) AND current_database() = current_user
FROM pg_database WHERE datname IN ('jobfit_business','jobfit_agent');
"@
        $ok = psql -X -w -h 127.0.0.1 -p $port -U $role -d $role -Atc $query
        Assert-Success
        if ($ok -ne 't') { throw "Check database isolation for $role" }
        Write-Host "$role OK"
    }
}

function Read-JobFitConfig {
    if (!(Test-Path .env)) { throw '请先运行 scripts/setup.ps1。' }
    $config = @{}
    foreach ($line in Get-Content .env -Encoding utf8) {
        if ($line -match "^(POSTGRES_PASSWORD|BUSINESS_PASSWORD|AGENT_PASSWORD)=(.*)$") {
            $config[$Matches[1]] = $Matches[2] -replace "^'(.*)'$", '$1'
        }
    }
    foreach ($key in 'POSTGRES_PASSWORD','BUSINESS_PASSWORD','AGENT_PASSWORD') {
        if (!$config[$key]) { throw "Missing $key in .env" }
    }

    return $config
}

function Invoke-JobFit([scriptblock]$Action) {
    $previous = @{}
    foreach ($name in 'PGPASSFILE','PGPASSWORD','BUSINESS_PASSWORD','AGENT_PASSWORD') {
        $previous[$name] = [Environment]::GetEnvironmentVariable($name)
    }
    Push-Location -LiteralPath $root
    try {
        & $Action
    } finally {
        Pop-Location
        foreach ($name in $previous.Keys) {
            if ($null -eq $previous[$name]) {
                Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
            } else {
                [Environment]::SetEnvironmentVariable($name, $previous[$name])
            }
        }
    }
}
