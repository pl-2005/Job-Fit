#Requires -Version 7.2
param(
    [ValidateSet('replay','check','publish','sample')]
    [string]$Action = 'replay',
    [string]$Responses
)
$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local
$start = [System.Diagnostics.ProcessStartInfo]::new()
$start.FileName = 'uv'
$start.WorkingDirectory = (Resolve-Path "$PSScriptRoot/../agent").Path
$start.UseShellExecute = $false
$start.RedirectStandardOutput = $true
$start.StandardOutputEncoding = [Text.Encoding]::UTF8
foreach ($arg in 'run','--no-sync','python','-X','utf8') { $start.ArgumentList.Add($arg) }
if ($Action -in 'check','publish') {
    $config = Read-JobFitConfig -Scope agent
    foreach ($key in $config.Keys) {
        if ($key.StartsWith('LANGSMITH_')) { $start.Environment[$key] = $config[$key] }
    }
}
if ($Action -eq 'check') {
    $start.ArgumentList.Add('-m')
    $start.ArgumentList.Add('observability.check')
} else {
    $start.ArgumentList.Add('evaluate.py')
    if ($Action -ne 'replay') { $start.ArgumentList.Add("--$Action") }
    if ($Responses) {
        $start.ArgumentList.Add('--responses')
        $start.ArgumentList.Add((Resolve-Path -LiteralPath $Responses).Path)
    }
}
$process = [System.Diagnostics.Process]::Start($start)
$process.StandardOutput.ReadToEnd().TrimEnd()
$process.WaitForExit()
if ($process.ExitCode -ne 0) { throw "LangSmith $Action failed ($($process.ExitCode))" }
