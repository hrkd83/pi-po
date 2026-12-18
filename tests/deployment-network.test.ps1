#Requires -Version 7.4
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$validate = Join-Path $repo 'scripts/deployment/validate-params.ps1'
$settings = Get-Content -Raw -LiteralPath (Join-Path $repo 'params/dev.example.json') | ConvertFrom-Json -AsHashtable
$paramsFile = [IO.Path]::GetTempFileName()

function Test-NetworkCase([string[]]$Spaces, [string]$Containers, [string]$Postgres, [string]$ExpectedError) {
    $settings.network = @{
        addressSpaces = $Spaces
        subnetPrefixes = @{ containers = $Containers; postgres = $Postgres }
    }
    $settings | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $paramsFile
    try {
        & $validate -ParamsFile $paramsFile | Out-Null
    } catch {
        if ($ExpectedError -and $_.Exception.Message.Contains($ExpectedError)) { return }
        throw
    }
    if ($ExpectedError) { throw "Expected validation to fail with '$ExpectedError'." }
}

try {
    $spaces = @('192.0.2.0/24', '198.51.100.0/24')
    Test-NetworkCase $spaces '192.0.2.224/27' '198.51.100.0/28'
    Test-NetworkCase $spaces '192.0.2.0/27' '192.0.2.32/28'
    Test-NetworkCase @('192.0.2.0/25', '192.0.2.0/24') '192.0.2.0/27' '192.0.2.32/28' 'VNet address spaces must not overlap'
    Test-NetworkCase $spaces '192.0.2.0/27' '192.0.2.16/28' 'subnets must not overlap'
    Test-NetworkCase $spaces '192.0.2.1/27' '198.51.100.0/28' 'IPv4'
    Test-NetworkCase $spaces '192.0.2.0/27' '203.0.113.0/28' 'fit within a single VNet address space'
    Test-NetworkCase @('192.0.2.0/28', '198.51.100.0/24') '192.0.2.0/27' '198.51.100.0/28' 'fit within a single VNet address space'
    Test-NetworkCase $spaces '192.0.2.0/28' '198.51.100.0/28' 'Container Apps subnet must be /27 or larger'
    Test-NetworkCase $spaces '192.0.2.0/27' '198.51.100.0/29' 'PostgreSQL subnet must be /28 or larger'
} finally {
    [IO.File]::Delete($paramsFile)
}
Write-Output 'Deployment network validation cases passed.'
