$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

# 并发启动 Java 后端与 Python Agent，两者均通过健康检查后再启动前端。
$modulePath = Join-Path $PSScriptRoot 'lib/JobFit.psm1'
$backends = foreach ($service in 'backend','agent') {
    [pscustomobject]@{
        Service = $service
        Job = Start-Job -ScriptBlock {
            param($ModulePath, $Service)
            Import-Module $ModulePath -Scope Local
            Start-JobFitService $Service
        } -ArgumentList $modulePath, $service
    }
}

$failures = @()
foreach ($entry in $backends) {
    try {
        $null = Wait-Job $entry.Job
        Receive-Job $entry.Job -ErrorAction Stop
        if ($entry.Job.State -ne 'Completed') {
            $reason = $entry.Job.ChildJobs[0].JobStateInfo.Reason
            throw $(if ($reason) { $reason.Message } else { "任务状态 $($entry.Job.State)" })
        }
    } catch {
        $failures += "$($entry.Service) 启动失败：$($_.Exception.Message)"
    } finally {
        Remove-Job $entry.Job -Force
    }
}
if ($failures) { throw ($failures -join [Environment]::NewLine) }

Start-JobFitService web
