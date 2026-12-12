#Requires -Version 7.2
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath "$PSScriptRoot/../..").Path
$JobFitDbPort = 5432

function Assert-Success {
    if ($LASTEXITCODE -ne 0) { throw "Command failed with exit code $LASTEXITCODE" }
}

function Test-Database($Config) {
    foreach ($service in 'business','agent') {
        $role = "jobfit_$service"
        $env:PGPASSWORD = $config["${service}_PASSWORD"]
        $query = @"
SELECT count(*) = 2 AND bool_and(has_database_privilege(current_user, datname, 'CONNECT')
    = (datname = current_user)) AND current_database() = current_user
FROM pg_database WHERE datname IN ('jobfit_business','jobfit_agent');
"@
        $ok = psql -X -w -h 127.0.0.1 -p $JobFitDbPort -U $role -d $role -Atc $query
        Assert-Success
        if ($ok -ne 't') { throw "Check database isolation for $role" }
        Write-Host "$role OK"
    }
}

function Read-JobFitConfig {
    if (!(Test-Path .env)) { throw '请先运行 scripts/setup.ps1。' }
    $config = @{}
    foreach ($line in Get-Content .env -Encoding utf8) {
        if ($line -match "^(POSTGRES_PASSWORD|BUSINESS_PASSWORD|AGENT_PASSWORD)=(.*)$") {
            $config[$Matches[1]] = $Matches[2] -replace "^'(.*)'$", '$1'
        }
    }
    foreach ($key in 'POSTGRES_PASSWORD','BUSINESS_PASSWORD','AGENT_PASSWORD') {
        if (!$config[$key]) { throw "Missing $key in .env" }
    }

    return $config
}

function Invoke-JobFit([scriptblock]$Action) {
    $previous = @{}
    foreach ($name in 'PGPASSFILE','PGPASSWORD','BUSINESS_PASSWORD','AGENT_PASSWORD') {
        $previous[$name] = [Environment]::GetEnvironmentVariable($name)
    }
    Push-Location -LiteralPath $root
    try {
        & $Action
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
}

function Get-JobFitCommand($Service) {
    '-NoProfile -File "{0}" -Worker' -f (Join-Path $root "scripts/start-$Service.ps1")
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

function Start-JobFitService($Service) {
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

Export-ModuleMember -Function Assert-Success, Test-Database, Read-JobFitConfig, Invoke-JobFit, Start-JobFitService, Stop-JobFitService -Variable JobFitDbPort
