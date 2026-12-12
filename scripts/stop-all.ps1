. "$PSScriptRoot/lib/services.ps1"
$failures = @()
foreach ($service in 'web','agent','backend') {
    try { Stop-JobFitService $service }
    catch { $failures += "$service 停止失败，$($_.Exception.Message)" }
}
if ($failures) { throw ($failures -join [Environment]::NewLine) }
Write-Host 'Job-Fit 后台服务已全部停止。'
