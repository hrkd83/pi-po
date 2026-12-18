#Requires -Version 7.4
param([string]$ParamsFile)

$ErrorActionPreference = 'Stop'
$settings = & (Join-Path $PSScriptRoot 'validate-params.ps1') -ParamsFile $ParamsFile -PassThru
if ($settings.phase -ne 'foundation') { return }

$subscription = $settings.subscriptionId
if ($env:AZURE_SUBSCRIPTION_ID -ne $subscription) {
    throw 'Set AZURE_SUBSCRIPTION_ID in the selected azd environment to match params.local.json before registering providers.'
}

# These namespaces serve the resources in infra/modules/foundation.bicep and its modules.
$pending = @(
    'Microsoft.App'
    'Microsoft.ContainerRegistry'
    'Microsoft.DBforPostgreSQL'
    'Microsoft.KeyVault'
    'Microsoft.ManagedIdentity'
    'Microsoft.Network'
    'Microsoft.OperationalInsights'
)
$requested = @()
$timer = [Diagnostics.Stopwatch]::StartNew()
while ($pending.Count) {
    $waiting = @()
    foreach ($namespace in $pending) {
        $state = az provider show --namespace $namespace --subscription $subscription --query registrationState --output tsv --only-show-errors
        if ($LASTEXITCODE -ne 0) {
            throw "Could not read registration for $namespace. Check Azure CLI sign-in and access to the selected subscription."
        }
        if ($state -eq 'Registered') { continue }
        if ($state -notin 'Registering', 'Unregistering', 'NotRegistered', 'Unregistered') {
            throw "Unexpected registration state for ${namespace}: '$state'."
        }
        if ($state -in 'NotRegistered', 'Unregistered' -and $namespace -notin $requested) {
            Write-Host "Registering $namespace."
            az provider register --namespace $namespace --subscription $subscription --output none --only-show-errors
            if ($LASTEXITCODE -ne 0) {
                throw "Could not register $namespace. Check the $namespace/register/action permission on the selected subscription."
            }
            $requested += $namespace
        }
        $waiting += $namespace
    }
    $pending = $waiting
    if ($pending.Count) {
        if ($timer.Elapsed.TotalMinutes -ge 30) {
            throw "Registration is still pending for $($pending -join ', '). Retry provisioning after checking the provider state."
        }
        Write-Host "Waiting for provider registration: $($pending -join ', ')."
        Start-Sleep -Seconds 10
    }
}
Write-Host 'Foundation resource providers are registered.'
