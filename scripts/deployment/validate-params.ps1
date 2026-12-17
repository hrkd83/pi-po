#Requires -Version 7.4
param([string]$ParamsFile)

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

Assert-Schema $ParamsFile (Join-Path $repo 'params/params.schema.json') 'deployment parameters'
$settings = Get-Content -LiteralPath $ParamsFile -Raw | ConvertFrom-Json
$configDir = Join-Path $repo 'infra/config'
# params.schema.json restricts configFile to the three published profiles.
$options = Join-Path $configDir ([IO.Path]::GetFileName($settings.configFile))
Assert-Schema $options (Join-Path $configDir 'options.schema.json') 'environment options'
$capacityDir = Join-Path $configDir 'capacity'
foreach ($service in 'container-apps', 'postgresql', 'container-registry') {
    Assert-Schema (Join-Path $capacityDir "$service.json") (Join-Path $capacityDir 'capacity.schema.json') $service
}
Write-Output 'Deployment parameters and capacity settings passed schema validation.'
