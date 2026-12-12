#Requires -Version 7.2
param([Parameter(Mandatory)][ValidateSet('backend','agent','web')]$Service)
. "$PSScriptRoot/dev.ps1"

# Runs only in a dedicated child process.
Set-Location -LiteralPath $root
switch ($Service) {
    'backend' {
        $env:SPRING_DATASOURCE_PASSWORD = (Read-JobFitConfig).BUSINESS_PASSWORD
        Set-Location backend
        ./mvnw.cmd spring-boot:run
    }
    'agent' {
        $env:PGHOST = '127.0.0.1'
        $env:PGPORT = "$port"
        $env:PGUSER = $env:PGDATABASE = 'jobfit_agent'
        $env:PGPASSWORD = (Read-JobFitConfig).AGENT_PASSWORD
        uv run --directory ./agent --no-sync python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
    }
    'web' { npm --prefix web run dev }
}
Assert-Success
