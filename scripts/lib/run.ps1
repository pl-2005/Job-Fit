#Requires -Version 7.2
param([ValidateSet('backend','agent','web')]$Worker)
. "$PSScriptRoot/dev.ps1"

# Only the child process runs a service. Entry scripts load the functions below.
if ($Worker) {
    Set-Location -LiteralPath $root
    switch ($Worker) {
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
    return
}

function Get-JobFitCommand($Service) {
    '-NoProfile -File "{0}" {1}' -f $PSCommandPath, $Service
}

$ports = @{ backend = 8080; agent = 8000; web = 5173 }

function Get-JobFitProcess($Service) {
    # Match the absolute runner path so another checkout or port owner is never stopped.
    $suffix = Get-JobFitCommand $Service
    Get-CimInstance Win32_Process -Filter "Name = 'pwsh.exe'" | Where-Object {
        $_.CommandLine -and $_.CommandLine.EndsWith($suffix, [StringComparison]::OrdinalIgnoreCase)
    }
}

function Stop-JobFitTree($Process, $Service) {
    # Snapshot the whole Windows tree before terminating uvicorn's reload parent.
    taskkill.exe /PID $Process.Id /T /F | Out-Null
    Assert-Success
    if (!$Process.WaitForExit(10000)) { throw "$Service 未能停止。" }
    for ($i = 0; $i -lt 50; $i++) {
        if ($ports[$Service] -notin [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port) { return }
        Start-Sleep -Milliseconds 100
    }
    throw "$Service 已停止，但端口 $($ports[$Service]) 尚未释放。"
}

function Stop-JobFitService($Service) {
    foreach ($worker in Get-JobFitProcess $Service) {
        $process = Get-Process -Id $worker.ProcessId -ErrorAction SilentlyContinue
        # CIM creation times have microsecond precision (10 ticks).
        if (!$process -or [Math]::Abs($process.StartTime.Ticks - $worker.CreationDate.Ticks) -ge 10) { continue }
        Stop-JobFitTree $process $Service
        Write-Host "$Service 已停止。"
    }
}

function Start-JobFitService($Service, [switch]$Restart) {
    if ($Restart) { Stop-JobFitService $Service }
    if (Get-JobFitProcess $Service) {
        Write-Host "$Service 已在运行。"
        return
    }
    $number = $ports[$Service]
    if ($number -in [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port) {
        throw "端口 $number 被占用。未停止其他进程。"
    }
    $logs = Join-Path $root '.local'
    New-Item -ItemType Directory -Path $logs -Force | Out-Null
    $process = Start-Process pwsh -WorkingDirectory $root -WindowStyle Hidden -PassThru `
        -ArgumentList (Get-JobFitCommand $Service) `
        -RedirectStandardOutput "$logs/$Service.out" -RedirectStandardError "$logs/$Service.err"

    $url = "http://127.0.0.1:$number" + @{backend='/actuator/health'; agent='/health'; web='/'}[$Service]
    for ($i = 0; $i -lt 60; $i++) {
        if ($process.WaitForExit(1000)) { break }
        try {
            $response = Invoke-RestMethod $url -TimeoutSec 2
            if ($Service -eq 'web' -or $response.status -eq 'UP') {
                Write-Host "$Service 已启动 (PID $($process.Id)) $url"
                return
            }
        } catch { continue }
    }
    if (!$process.HasExited) { Stop-JobFitTree $process $Service }
    throw "$Service 启动失败，请查看 .local/$Service.out 和 .local/$Service.err。"
}
