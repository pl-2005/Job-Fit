$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

Stop-JobFitService agent
& "$PSScriptRoot/start-agent.ps1"
