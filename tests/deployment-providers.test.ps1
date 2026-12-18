#Requires -Version 7.4
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$hook = Join-Path $repo 'scripts/deployment/preprovision.ps1'
$fixture = Get-Content -Raw -LiteralPath (Join-Path $repo 'params/dev.example.json') | ConvertFrom-Json -AsHashtable
$namespaces = @(
    'Microsoft.App', 'Microsoft.ContainerRegistry', 'Microsoft.DBforPostgreSQL', 'Microsoft.KeyVault',
    'Microsoft.ManagedIdentity', 'Microsoft.Network', 'Microsoft.OperationalInsights'
)
$states = @{}
$reads = @{}
$writes = [Collections.Generic.List[string]]::new()
$waits = [Collections.Generic.List[int]]::new()
$failOperation = ''

# These commands shadow the real CLI and clock for the hook and its child scripts.
function az {
    $operation, $namespace = $args[1], $args[3]
    if ($namespace -notin $namespaces -or $operation -notin 'show', 'register') { throw "Unexpected az call: $args" }
    $outputArgs = if ($operation -eq 'show') { '--query registrationState --output tsv' } else { '--output none' }
    $expected = "provider $operation --namespace $namespace --subscription $($fixture.subscriptionId) $outputArgs --only-show-errors"
    if (($args -join ' ') -cne $expected) { throw "Unexpected az arguments: $args" }
    $exitCode = [int]($operation -eq $failOperation)
    Set-Variable -Scope 1 -Name LASTEXITCODE -Value $exitCode
    if ($operation -eq 'register') {
        $writes.Add($namespace)
    } else {
        $index = [int]$reads[$namespace]
        $reads[$namespace] = $index + 1
        if ($states.ContainsKey($namespace)) {
            return $states[$namespace][[Math]::Min($index, $states[$namespace].Length - 1)]
        }
        return 'Registered'
    }
}
function Start-Sleep([int]$Seconds) {
    $waits.Add($Seconds)
    if ($waits.Count -gt 8) { throw 'Unexpected repeated polling.' }
}
function Assert-HookError([string]$Expected) {
    try { & $hook -ParamsFile $fixturePath }
    catch {
        if ($_.Exception.Message -like "*$Expected*") { return }
        throw
    }
    throw "Expected the hook to fail with '$Expected'."
}

$previousSubscription = $env:AZURE_SUBSCRIPTION_ID
$fixturePath = [IO.Path]::GetTempFileName()
try {
    $fixture | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $fixturePath
    $env:AZURE_SUBSCRIPTION_ID = $fixture.subscriptionId
    $states['Microsoft.App'] = @('NotRegistered', 'NotRegistered', 'Registering', 'Registered')
    $states['Microsoft.Network'] = @('Registering', 'Registered')
    $states['Microsoft.KeyVault'] = @('Unregistering', 'Unregistered', 'Registered')
    & $hook -ParamsFile $fixturePath
    if ((($writes | Sort-Object) -join ',') -ne 'Microsoft.App,Microsoft.KeyVault') { throw "Unexpected registrations: $writes" }
    if ($reads.Count -ne $namespaces.Count) { throw 'Some foundation namespaces were never checked.' }
    foreach ($namespace in $states.Keys) {
        if ($reads[$namespace] -lt $states[$namespace].Length) { throw "$namespace was not observed as Registered." }
    }

    $states.Clear()
    $reads.Clear()
    $writes.Clear()
    $waits.Clear()
    & $hook -ParamsFile $fixturePath
    if ($reads.Count -ne $namespaces.Count -or $writes.Count -or $waits.Count) { throw 'A registered subscription should need only reads.' }

    $states['Microsoft.App'] = @('Unexpected')
    Assert-HookError 'Unexpected registration state'
    $states['Microsoft.App'] = @('NotRegistered')
    $failOperation = 'show'
    Assert-HookError 'Could not read registration'
    if ($writes.Count) { throw 'Invalid or unreadable state triggered registration.' }
    $failOperation = 'register'
    Assert-HookError 'Could not register'

    $failOperation = ''
    $reads.Clear()
    $writes.Clear()
    $env:AZURE_SUBSCRIPTION_ID = [guid]::Empty.ToString()
    Assert-HookError 'AZURE_SUBSCRIPTION_ID'
    $env:AZURE_SUBSCRIPTION_ID = $null
    Assert-HookError 'AZURE_SUBSCRIPTION_ID'
    foreach ($field in 'environmentId', 'environmentDomain', 'registryServer', 'registryIdentityId') { $fixture[$field] = 'fixture' }
    foreach ($field in 'gatewayImageDigest', 'imageDigest', 'registrationImageDigest', 'webImageDigest') {
        $fixture[$field] = 'sha256:' + ('a' * 64)
    }
    $fixture.entraTenantId = $fixture.entraClientId = $fixture.subscriptionId
    foreach ($phase in 'gateway', 'migration', 'apps') {
        $fixture.phase = $phase
        $fixture | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $fixturePath
        & $hook -ParamsFile $fixturePath
    }
    if ($reads.Count -or $writes.Count) { throw 'Mismatched, missing, or non-foundation targets called Azure.' }
} finally {
    $env:AZURE_SUBSCRIPTION_ID = $previousSubscription
    [IO.File]::Delete($fixturePath)
}
Write-Output 'Deployment provider registration cases passed.'
