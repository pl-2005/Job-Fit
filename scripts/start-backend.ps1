param([switch]$Worker)
$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

if (!$Worker) {
    Start-JobFitService backend
    return
}

Set-Location -LiteralPath "$PSScriptRoot/../backend"
$Host.UI.RawUI.WindowTitle = 'Job-Fit | Java Backend'
try {
    $config = Read-JobFitConfig -BackendOnly
    foreach ($key in $config.Keys) {
        if (![Environment]::GetEnvironmentVariable($key)) {
            [Environment]::SetEnvironmentVariable($key, $config[$key])
        }
    }
    ./mvnw.cmd spring-boot:run
    Assert-Success
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    $null = Read-Host '按 Enter 关闭窗口'
    throw
}
