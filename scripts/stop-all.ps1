$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

$failures = @()
foreach ($service in 'web','agent','backend') {
    try { Stop-JobFitService $service }
    catch { $failures += "$service 停止失败，$($_.Exception.Message)" }
}
if ($failures) { throw ($failures -join [Environment]::NewLine) }
Write-Host 'Job-Fit 应用服务已全部停止。'
