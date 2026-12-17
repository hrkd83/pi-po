@export()
type SizingEnvironment = 'dev' | 'stg' | 'prod'

var selectedProfiles = {
  dev: loadJsonContent('../config/dev.json').capacityProfile
  stg: loadJsonContent('../config/stg.json').capacityProfile
  prod: loadJsonContent('../config/prod.json').capacityProfile
}

var containerApps = loadJsonContent('../config/capacity/container-apps.json')
var postgres = loadJsonContent('../config/capacity/postgresql.json')
var registry = loadJsonContent('../config/capacity/container-registry.json')

// Apply each service's shared defaults first, then the selected environment's sizing.
@export()
var sizingProfiles = toObject(items(selectedProfiles), selection => selection.key, selection => union(
  containerApps.common, containerApps.profiles[selection.value],
  postgres.common, postgres.profiles[selection.value],
  registry.common, registry.profiles[selection.value]
))
