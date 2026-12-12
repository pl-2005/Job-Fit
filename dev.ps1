#Requires -Version 7.2
param(
    [ValidateSet('setup','db','web','backend','agent','check')]$Task = 'setup',
    [string]$Admin = 'postgres'
)
$ErrorActionPreference = 'Stop'
$port = 5432

function Assert-Success {
    if ($LASTEXITCODE -ne 0) { throw "Command failed with exit code $LASTEXITCODE" }
}

function Test-Database {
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

function Initialize-Database {
    if (Test-Path -LiteralPath ./.local/pgpass.conf -PathType Leaf) {
        $env:PGPASSFILE = './.local/pgpass.conf'
    }
    $env:BUSINESS_PASSWORD = $config.BUSINESS_PASSWORD
    $env:AGENT_PASSWORD = $config.AGENT_PASSWORD
    psql -X -h 127.0.0.1 -p $port -U $Admin -d postgres -f db/init.sql
    Assert-Success
    Test-Database
}

# Keep service credentials and the working directory scoped to this invocation.
$previous = @{}
foreach ($name in 'PGPASSFILE','PGPASSWORD','PGHOST','PGPORT','PGUSER','PGDATABASE','BUSINESS_PASSWORD','AGENT_PASSWORD','SPRING_DATASOURCE_PASSWORD') {
    $previous[$name] = [Environment]::GetEnvironmentVariable($name)
}
Push-Location -LiteralPath $PSScriptRoot
try {
    if ($Task -eq 'setup' -and !(Test-Path .env)) {
        Get-Content .env.example | ForEach-Object {
            $_ + [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
        } | Set-Content .env -Encoding ascii
    }
    $config = Get-Content .env -Raw | ConvertFrom-StringData
    foreach ($key in 'POSTGRES_PASSWORD','BUSINESS_PASSWORD','AGENT_PASSWORD') {
        if (!$config[$key]) { throw "Missing $key in .env" }
    }

    switch ($Task) {
        'setup' {
            npm --prefix web ci --no-audit
            Assert-Success
            if (!(Test-Path -LiteralPath ./agent/.venv)) {
                uv venv --relocatable --python 3.13 ./agent/.venv
                Assert-Success
            }
            uv sync --project ./agent --locked --default-index https://pypi.org/simple
            Assert-Success
            Push-Location backend
            try { ./mvnw.cmd package; Assert-Success } finally { Pop-Location }
        }
        'db' { Initialize-Database }
        'web' { npm --prefix web run dev; Assert-Success }
        'backend' {
            $env:SPRING_DATASOURCE_PASSWORD = $config.BUSINESS_PASSWORD
            Push-Location backend
            try { ./mvnw.cmd spring-boot:run; Assert-Success } finally { Pop-Location }
        }
        'agent' {
            $env:PGHOST = '127.0.0.1'
            $env:PGPORT = "$port"
            $env:PGUSER = $env:PGDATABASE = 'jobfit_agent'
            $env:PGPASSWORD = $config.AGENT_PASSWORD
            uv run --directory ./agent --no-sync python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
            Assert-Success
        }
        'check' {
            Test-Database
            foreach ($url in 'http://127.0.0.1:5173/actuator/health','http://127.0.0.1:8000/health') {
                if ((Invoke-RestMethod $url).status -ne 'UP') { throw "$url unavailable" }
                Write-Host "$url UP"
            }
        }
    }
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
