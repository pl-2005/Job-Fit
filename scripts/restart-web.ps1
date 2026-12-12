$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/lib/JobFit.psm1" -Scope Local

Stop-JobFitService web
& "$PSScriptRoot/start-web.ps1"
