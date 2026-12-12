$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

Invoke-JobFit {
    $config = Read-JobFitConfig
    Test-Database $config
    $proxy = [uri]::new((Get-JobFitEndpoint web), '/actuator/health')
    foreach ($url in $proxy, (Get-JobFitEndpoint agent)) {
        if ((Invoke-RestMethod $url -TimeoutSec 5).status -ne 'UP') { throw "$url unavailable" }
        Write-Host "$url UP"
    }
}
