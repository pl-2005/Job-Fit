#Requires -Version 7.2
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath "$PSScriptRoot/../..").Path

function Assert-Success {
    if ($LASTEXITCODE -ne 0) { throw "Command failed with exit code $LASTEXITCODE" }
}

function Test-Database($Config) {
    foreach ($service in 'business','agent') {
        $role = $config["${service}_USER"]
        $database = $config["${service}_DB"]
        $env:PGPASSWORD = $config["${service}_PASSWORD"]
        $query = @"
SELECT count(*) = 2 AND bool_and(has_database_privilege(current_user, datname, 'CONNECT')
    = (datname = current_database()))
FROM pg_database WHERE datname IN (:'business', :'agent');
"@
        $ok = $query | psql -X -w -h $config.DB_HOST -p $config.DB_PORT -U $role -d $database -At -v ON_ERROR_STOP=1 `
            -v "business=$($config.BUSINESS_DB)" -v "agent=$($config.AGENT_DB)"
        Assert-Success
        if ($ok -ne 't') { throw "Check database isolation for $role" }
        Write-Host "$role OK"
    }
}

function Read-JobFitConfig([switch]$SettingsOnly, [switch]$BackendOnly) {
    $config = @{}
    foreach ($file in '.env.example', '.env') {
        $path = Join-Path $root $file
        if (!(Test-Path -LiteralPath $path)) { continue }
        foreach ($line in Get-Content -LiteralPath $path -Encoding utf8) {
            if ($line -match '^([A-Z_]+)=(.*)$') {
                $key = $Matches[1]
                if ($BackendOnly -and $key -notin 'BUSINESS_USER','BUSINESS_DB','BUSINESS_PASSWORD','DB_HOST','DB_PORT','BACKEND_HOST','BACKEND_PORT','AGENT_PORT','AGENT_TOKEN','BUSINESS_TOKEN','MINIO_ENDPOINT','MINIO_BUCKET','MINIO_ACCESS_KEY','MINIO_SECRET_KEY') { continue }
                if ($SettingsOnly -and $key.EndsWith('_PASSWORD')) { continue }
                if ($file -eq '.env.example' -or $config.ContainsKey($key)) {
                    $config[$key] = $Matches[2].Trim() -replace "^'(.*)'$", '$1'
                }
            }
        }
    }
    foreach ($key in @($config.Keys)) {
        $override = [Environment]::GetEnvironmentVariable($key)
        if ($override -and !$key.EndsWith('_PASSWORD')) { $config[$key] = $override }
        if ($key.EndsWith('_PORT')) {
            $config[$key] = [int]$config[$key]
            if ($config[$key] -lt 1 -or $config[$key] -gt 65535) { throw "Invalid $key" }
        }
    }
    if ($SettingsOnly -or $BackendOnly) { return $config }
    foreach ($key in 'POSTGRES_PASSWORD','BUSINESS_PASSWORD','AGENT_PASSWORD') {
        if (!$config[$key]) { throw "Missing $key in .env" }
    }

    return $config
}

function Assert-JobFitLocalDatabase($Config) {
    if ($Config.DB_HOST -notin '127.0.0.1','localhost' -or
        $Config.BUSINESS_DB -cne 'jobfit_business' -or $Config.BUSINESS_USER -cne 'jobfit_business' -or
        $Config.AGENT_DB -cne 'jobfit_agent' -or $Config.AGENT_USER -cne 'jobfit_agent') {
        throw '建库和改密脚本只管理本机 jobfit_business、jobfit_agent 两个标准库及同名账号。'
    }
}

function Invoke-JobFit([scriptblock]$Action) {
    $previous = @{}
    foreach ($name in 'PGPASSFILE','PGPASSWORD','BUSINESS_PASSWORD','AGENT_PASSWORD','DB_HOST','DB_PORT') {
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

function Get-JobFitEndpoint($Service) {
    $settings = Read-JobFitConfig -SettingsOnly
    $address = if ($Service -eq 'backend') { $settings.BACKEND_HOST } else { '127.0.0.1' }
    $number = $settings["${Service}_PORT"]
    $path = @{backend='/actuator/health'; agent='/health'; web='/'}[$Service]
    return [uri]"http://${address}:$number$path"
}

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
    $number = (Get-JobFitEndpoint $Service).Port
    for ($i = 0; $i -lt 50; $i++) {
        if ($number -notin [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port) { return }
        Start-Sleep -Milliseconds 100
    }
    throw "$Service 已停止，但端口 $number 尚未释放。"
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
    $url = Get-JobFitEndpoint $Service
    $number = $url.Port
    if ($number -in [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port) {
        throw "端口 $number 被占用。未停止其他进程。"
    }
    $process = Start-Process pwsh -WorkingDirectory $root -WindowStyle Normal -PassThru `
        -ArgumentList (Get-JobFitCommand $Service)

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
    if ($process.HasExited) {
        throw "$Service 已退出（退出码 $($process.ExitCode)）。"
    }
    throw "$Service 尚未通过健康检查，请在服务窗口查看日志。"
}

Export-ModuleMember -Function Assert-Success, Test-Database, Read-JobFitConfig, Invoke-JobFit, Start-JobFitService, Stop-JobFitService, Get-JobFitEndpoint, Assert-JobFitLocalDatabase
