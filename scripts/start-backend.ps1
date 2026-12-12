param([switch]$Worker)
$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

if (!$Worker) {
    Start-JobFitService backend
    return
}

Set-Location -LiteralPath "$PSScriptRoot/.."
$env:SPRING_DATASOURCE_PASSWORD = (Read-JobFitConfig).BUSINESS_PASSWORD
Set-Location backend
./mvnw.cmd spring-boot:run
Assert-Success
