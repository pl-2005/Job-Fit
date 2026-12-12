. "$PSScriptRoot/lib/dev.ps1"
Invoke-JobFit {
    $config = Read-JobFitConfig
    Test-Database $config
    foreach ($url in 'http://127.0.0.1:5173/actuator/health','http://127.0.0.1:8000/health') {
        if ((Invoke-RestMethod $url -TimeoutSec 5).status -ne 'UP') { throw "$url unavailable" }
        Write-Host "$url UP"
    }
}
