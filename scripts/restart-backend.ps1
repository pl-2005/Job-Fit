$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

Stop-JobFitService backend
& "$PSScriptRoot/start-backend.ps1"
