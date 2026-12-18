#Requires -Version 7.4
param([string]$ParamsFile, [switch]$PassThru)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
if (!$ParamsFile) {
    $selected = $env:AZURE_ENV_NAME
    if (!$selected -or $selected -in '.', '..' -or $selected -match '[/\\]') {
        throw 'Select an azd environment before provisioning.'
    }
    $ParamsFile = Join-Path $repo ".local/$selected/params.local.json"
}

function Assert-Schema([string]$File, [string]$Schema, [string]$Kind) {
    if (!(Test-Path -LiteralPath $File -PathType Leaf)) {
        throw "Missing $Kind file. See docs/setup/01-prerequisites.md."
    }
    # Validation diagnostics may quote deployment inputs. Only log the schema name.
    if (!(Test-Json -LiteralPath $File -SchemaFile $Schema -ErrorAction SilentlyContinue)) {
        throw "Invalid $Kind. Check the fields against $([IO.Path]::GetFileName($Schema))."
    }
}

function Read-IPv4Cidr([string]$Value, [string]$Field) {
    try {
        $cidr = [System.Net.IPNetwork]::Parse($Value)
    } catch {
        throw "Invalid IPv4 CIDR in $Field."
    }
    # The parser may normalize host bits or abbreviated addresses. Azure requires network prefixes.
    if ($cidr.BaseAddress.AddressFamily -ne 'InterNetwork' -or $cidr.ToString() -cne $Value) {
        throw "Use a canonical IPv4 network prefix in $Field."
    }
    return $cidr
}

function Assert-Network([string[]]$AddressSpaces, [string]$Containers, [string]$Postgres) {
    $spaces = @(foreach ($prefix in $AddressSpaces) { Read-IPv4Cidr $prefix 'VNet address spaces' })
    for ($i = 0; $i -lt $spaces.Count; $i++) {
        for ($j = 0; $j -lt $i; $j++) {
            if ($spaces[$i].Contains($spaces[$j].BaseAddress) -or $spaces[$j].Contains($spaces[$i].BaseAddress)) {
                throw 'VNet address spaces must not overlap.'
            }
        }
    }

    $containerSubnet = Read-IPv4Cidr $Containers 'containers subnet'
    $databaseSubnet = Read-IPv4Cidr $Postgres 'postgres subnet'
    if ($containerSubnet.PrefixLength -gt 27) { throw 'The Container Apps subnet must be /27 or larger.' }
    if ($databaseSubnet.PrefixLength -gt 28) { throw 'The PostgreSQL subnet must be /28 or larger.' }
    if ($containerSubnet.Contains($databaseSubnet.BaseAddress) -or $databaseSubnet.Contains($containerSubnet.BaseAddress)) {
        throw 'The containers and postgres subnets must not overlap.'
    }
    foreach ($subnet in $containerSubnet, $databaseSubnet) {
        $containingSpace = $spaces | Where-Object {
            $_.PrefixLength -le $subnet.PrefixLength -and $_.Contains($subnet.BaseAddress)
        }
        if (!$containingSpace) { throw 'Each subnet must fit within a single VNet address space.' }
    }
}

Assert-Schema $ParamsFile (Join-Path $repo 'params/params.schema.json') 'deployment parameters'
$settings = Get-Content -LiteralPath $ParamsFile -Raw | ConvertFrom-Json
if ($settings.network) {
    Assert-Network $settings.network.addressSpaces $settings.network.subnetPrefixes.containers $settings.network.subnetPrefixes.postgres
} elseif ($settings.phase -eq 'foundation') {
    Assert-Network @($settings.addressSpace) $settings.containerSubnetPrefix $settings.databaseSubnetPrefix
}
$configDir = Join-Path $repo 'infra/config'
# params.schema.json restricts configFile to the three published profiles.
$options = Join-Path $configDir ([IO.Path]::GetFileName($settings.configFile))
Assert-Schema $options (Join-Path $configDir 'options.schema.json') 'environment options'
$capacityDir = Join-Path $configDir 'capacity'
foreach ($service in 'container-apps', 'postgresql', 'container-registry') {
    Assert-Schema (Join-Path $capacityDir "$service.json") (Join-Path $capacityDir 'capacity.schema.json') $service
}
if ($PassThru) { return $settings }
Write-Output 'Deployment parameters and capacity settings passed schema validation.'
