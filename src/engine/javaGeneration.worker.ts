/// <reference lib="webworker" />

import createModule from 'seedmaps-engine-wasm'
import wasmBinaryUrl from '../../node_modules/seedmaps-engine-wasm/dist/seed_engine.wasm?url'
import {
  DensityFunction,
  FixedBiomeSource,
  Identifier,
  NoiseChunkGenerator,
  NoiseGeneratorSettings,
  NoiseParameters,
  RandomState,
  WorldgenRegistries,
} from 'deepslate'
import noiseData from './worldgen/noise.min.json'
import densityFunctionData from './worldgen/density_function.min.json'
import noiseSettingsData from './worldgen/noise_settings.min.json'
import { BIOMES } from './worldGeneration'
import { getJavaStrongholdRings, parseJavaSeedSigned } from './minecraftFeatures'
import type { Dimension, Structure } from '../types/world'
import type {
  JavaBiome,
  JavaBiomeGrid,
  JavaGenerationInfo,
  JavaRequestPayloads,
  JavaRequestResults,
  JavaRequestType,
  JavaTerrainHeights,
  JavaTerrainHeightsRequest,
  JavaWorldConfig,
  JavaWorkerRequest,
  JavaWorkerResponse,
} from './javaGenerationTypes'
import type { SeedMapsWasmModule } from 'seedmaps-engine-wasm'

const VERSION_PROFILES: Record<string, { id: number; label: string }> = {
  '1.16.5': { id: 20, label: '1.16 profile' },
  '1.18.2': { id: 22, label: '1.18 profile' },
  '1.19.4': { id: 24, label: '1.19 profile' },
  '1.20.1': { id: 25, label: '1.20.6 profile' },
  '1.20.6': { id: 25, label: '1.20.6 profile' },
  '1.21.1': { id: 26, label: '1.21.1 profile' },
  '1.21.4': { id: 28, label: '1.21 Winter Drop profile (patch match not guaranteed)' },
  '1.21.5': { id: 28, label: '1.21 Winter Drop profile (Cubiomes max)' },
  '1.21.11': { id: 28, label: '1.21 Winter Drop profile (Cubiomes max)' },
  '26.3': { id: 28, label: '1.21 Winter Drop profile (Cubiomes max)' },
}

const DIMENSION_IDS: Record<Dimension, number> = {
  Overworld: 0,
  Nether: -1,
  End: 1,
}

const BIOME_DIMENSIONS: Record<Dimension, ReadonlySet<number>> = {
  Overworld: new Set([8, 9, 40, 41, 42, 43, 127, 170, 171, 172, 173]),
  Nether: new Set([8, 170, 171, 172, 173]),
  End: new Set([9, 40, 41, 42, 43, 127]),
}
const PREVIEW_COLORS = new Map(BIOMES.map(biome => [biome.name.toLowerCase(), biome.color]))

const ACCURATE_BIOME_COLORS: Record<string, string> = {
  ocean: '#265c9e',
  deep_ocean: '#1a4278',
  lukewarm_ocean: '#2977ab',
  deep_lukewarm_ocean: '#1f5b8a',
  warm_ocean: '#2d93b8',
  cold_ocean: '#225285',
  deep_cold_ocean: '#183c66',
  frozen_ocean: '#5c8cb8',
  deep_frozen_ocean: '#456f99',
  river: '#3a7cc4',
  frozen_river: '#7eb2d8',
  beach: '#e3d598',
  snowy_beach: '#d8e3e6',
  stony_shore: '#84898c',
  plains: '#7fae52',
  sunflower_plains: '#8eb854',
  snowy_plains: '#dce8eb',
  ice_spikes: '#9ecfe0',
  desert: '#e0c67e',
  swamp: '#526b42',
  mangrove_swamp: '#4d7049',
  forest: '#4d7f3d',
  flower_forest: '#5c914b',
  birch_forest: '#6f9c54',
  old_growth_birch_forest: '#64924b',
  dark_forest: '#35592b',
  pale_garden: '#6e756d',
  taiga: '#4c7356',
  snowy_taiga: '#9bb5a3',
  old_growth_pine_taiga: '#596b45',
  old_growth_spruce_taiga: '#45694e',
  savanna: '#9ea34f',
  savanna_plateau: '#a8ab58',
  windswept_savanna: '#8f9449',
  jungle: '#3a8f33',
  sparse_jungle: '#569c42',
  bamboo_jungle: '#4ba339',
  badlands: '#c96c3e',
  eroded_badlands: '#d97e4a',
  wooded_badlands: '#a67449',
  meadow: '#73a65d',
  cherry_grove: '#e39db9',
  grove: '#8eb099',
  snowy_slopes: '#dfe9ec',
  jagged_peaks: '#c5ced1',
  frozen_peaks: '#cbe0e8',
  stony_peaks: '#888f94',
  windswept_hills: '#6b8569',
  windswept_gravelly_hills: '#7c827d',
  windswept_forest: '#567854',
  mushroom_fields: '#94748a',
  dripstone_caves: '#8a7a6c',
  lush_caves: '#6fa649',
  deep_dark: '#192a33',
  nether_wastes: '#9c4d3d',
  soul_sand_valley: '#544139',
  crimson_forest: '#8f2d35',
  warped_forest: '#28766d',
  basalt_deltas: '#4b4e57',
  the_end: '#c8bf76',
  end_highlands: '#c8bf76',
  end_midlands: '#b5ad67',
  small_end_islands: '#8c8652',
  end_barrens: '#787348',
}

const STRUCTURE_LABELS: Record<Dimension, Record<string, string>> = {
  Overworld: {
    desert_pyramid: 'Desert Temple',
    jungle_pyramid: 'Jungle Temple',
    swamp_hut: 'Witch Hut',
    igloo: 'Igloo',
    village: 'Village',
    ocean_ruin: 'Ocean Ruin',
    monument: 'Ocean Monument',
    mansion: 'Woodland Mansion',
    pillager_outpost: 'Pillager Outpost',
    ruined_portal: 'Ruined Portal',
    ancient_city: 'Ancient City',
    buried_treasure: 'Buried Treasure',
    mineshaft: 'Mineshaft',
    shipwreck: 'Shipwreck',
    trail_ruins: 'Trail Ruins',
    trial_chambers: 'Trial Chamber',
  },
  Nether: {
    ruined_portal_nether: 'Ruined Portal',
    fortress: 'Nether Fortress',
    bastion_remnant: 'Bastion',
  },
  End: {
    end_city: 'End City',
  },
}

const workerScope = self as unknown as DedicatedWorkerGlobalScope
let modulePromise: Promise<SeedMapsWasmModule> | undefined
let requestQueue = Promise.resolve()
let activeConfigKey = ''
let activeProfileId = -1
let activeSeedLow = 0
let activeSeedHigh = 0
let biomeCatalog: JavaBiome[] = []
let biomesById = new Map<number, JavaBiome>()
let biomeColors: string[] = []
const biomeRgb = new Uint8Array(256 * 3)
let structuresByName = new Map<string, number>()

function getModule(): Promise<SeedMapsWasmModule> {
  if (!modulePromise) {
    modulePromise = createModule({ locateFile: () => wasmBinaryUrl })
  }
  return modulePromise
}

function parseJavaSeed(seed: string): bigint {
  if (/^[+-]?\d+$/.test(seed)) {
    const value = BigInt(seed)
    if (value >= -(1n << 63n) && value <= (1n << 63n) - 1n) {
      return BigInt.asUintN(64, value)
    }
  }

  let hash = 0
  for (let index = 0; index < seed.length; index++) {
    hash = (Math.imul(hash, 31) + seed.charCodeAt(index)) | 0
  }
  return BigInt.asUintN(64, BigInt(hash))
}

function toSeedHalves(seed: string): [number, number] {
  const value = parseJavaSeed(seed)
  return [Number(BigInt.asUintN(32, value)), Number(BigInt.asUintN(32, value >> 32n))]
}

function biomeNameToLabel(name: string): string {
  return name.split('_').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join(' ')
}

function rgbToHex(red: number, green: number, blue: number): string {
  return `#${[red, green, blue].map(value => value.toString(16).padStart(2, '0')).join('')}`
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex
  const value = Number.parseInt(clean, 16)
  if (Number.isNaN(value)) return [56, 86, 107]
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function readBiomeCatalog(module: SeedMapsWasmModule, profileId: number, dimension: Dimension): JavaBiome[] {
  const colorPointer = module._malloc(256 * 3)
  try {
    module._wasm_biome_colors(colorPointer)
    biomeColors = Array.from({ length: 256 }, (_, id) => {
      const offset = colorPointer + id * 3
      const r = module.HEAPU8[offset]
      const g = module.HEAPU8[offset + 1]
      const b = module.HEAPU8[offset + 2]
      biomeRgb[offset - colorPointer] = r
      biomeRgb[offset - colorPointer + 1] = g
      biomeRgb[offset - colorPointer + 2] = b
      return rgbToHex(r, g, b)
    })
  } finally {
    module._free(colorPointer)
  }

  const otherDimensionBiomes = BIOME_DIMENSIONS[dimension]
  const catalog: JavaBiome[] = []
  for (let id = 0; id < 256; id++) {
    const nameLength = module._wasm_biome_name_length(profileId, id)
    if (nameLength <= 0) continue
    const name = module.UTF8ToString(module._wasm_biome_name_ptr(profileId, id), nameLength)
    if (name === 'unknown') continue
    const isOtherDimension = dimension === 'Overworld'
      ? otherDimensionBiomes.has(id)
      : !otherDimensionBiomes.has(id)
    if (isOtherDimension) continue
    const label = biomeNameToLabel(name)
    const accurateColor = ACCURATE_BIOME_COLORS[name]
    const engineColor = biomeColors[id]
    const color = accurateColor
      ?? (engineColor === '#ff00ff'
        ? PREVIEW_COLORS.get(label.toLowerCase()) ?? '#8b7794'
        : engineColor)
    if (accurateColor || engineColor === '#ff00ff') {
      const [r, g, b] = hexToRgb(color)
      biomeRgb[id * 3] = r
      biomeRgb[id * 3 + 1] = g
      biomeRgb[id * 3 + 2] = b
    }
    catalog.push({ id, name: label, color })
  }
  return catalog
}

async function configureWorld(config: JavaWorldConfig): Promise<SeedMapsWasmModule> {
  const profile = VERSION_PROFILES[config.version]
  if (!profile) throw new Error(`Java generation does not support Minecraft ${config.version}.`)
  const module = await getModule()
  const key = `${config.version}\u0000${config.dimension}\u0000${config.seed}`
  if (key !== activeConfigKey) {
    const [seedLow, seedHigh] = toSeedHalves(config.seed)
    module._wasm_init(profile.id, DIMENSION_IDS[config.dimension], seedLow, seedHigh)
    activeConfigKey = key
    activeProfileId = profile.id
    activeSeedLow = seedLow
    activeSeedHigh = seedHigh
    biomeCatalog = readBiomeCatalog(module, profile.id, config.dimension)
    biomesById = new Map(biomeCatalog.map(biome => [biome.id, biome]))
    structuresByName = new Map()
    for (let id = 0; id < module._wasm_structure_type_count(); id++) {
      const nameLength = module._wasm_structure_name_length(id)
      if (nameLength <= 0) continue
      const name = module.UTF8ToString(module._wasm_structure_name_ptr(id), nameLength)
      structuresByName.set(name, id)
    }
  }
  return module
}

function getBiome(module: SeedMapsWasmModule, x: number, y: number, z: number): JavaBiome {
  const id = module._wasm_get_biome(1, x, y, z)
  const knownBiome = biomesById.get(id)
  if (knownBiome) return knownBiome
  return { id, name: 'Unknown', color: biomeColors[id] ?? '#38566b' }
}

function validateCoordinate(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || Math.abs(value) > 30_000_000) {
    throw new Error(`${label} must be a whole block coordinate within Minecraft's world border.`)
  }
}

async function generateGrid(
  config: JavaWorldConfig,
  grid: JavaRequestPayloads['grid']['grid'],
): Promise<JavaBiomeGrid> {
  const module = await configureWorld(config)
  if (!Number.isInteger(grid.columns) || !Number.isInteger(grid.rows) ||
      grid.columns < 1 || grid.rows < 1 || grid.columns * grid.rows > 250_000) {
    throw new Error('Java biome grid dimensions are invalid or too large.')
  }
  if (!Number.isFinite(grid.stepX) || !Number.isFinite(grid.stepZ) ||
      grid.stepX <= 0 || grid.stepZ <= 0) {
    throw new Error('Java biome grid spacing must be a positive number.')
  }
  validateCoordinate(Math.floor(grid.originX), 'Grid origin X')
  validateCoordinate(Math.floor(grid.originZ), 'Grid origin Z')
  validateCoordinate(Math.floor(grid.y), 'Biome Y')

  const scale = grid.scale === 4 ? 4 : 1
  const scaledY = scale === 4 ? Math.floor(grid.y / 4) : grid.y
  const supersample = Math.max(1, Math.min(3, Math.floor(grid.supersample ?? 1)))
  const ids = new Uint8Array(grid.columns * grid.rows)
  const sampleIds = supersample > 1 ? new Uint8Array(supersample * supersample) : null

  for (let row = 0; row < grid.rows; row++) {
    const centerZ = Math.max(-30_000_000, Math.min(30_000_000, Math.floor(grid.originZ + (row + 0.5) * grid.stepZ)))
    validateCoordinate(centerZ, 'Grid coordinate Z')
    const czScaled = scale === 4 ? Math.floor(centerZ / 4) : centerZ
    for (let column = 0; column < grid.columns; column++) {
      const idx = row * grid.columns + column
      const centerX = Math.max(-30_000_000, Math.min(30_000_000, Math.floor(grid.originX + (column + 0.5) * grid.stepX)))
      validateCoordinate(centerX, 'Grid coordinate X')
      const cxScaled = scale === 4 ? Math.floor(centerX / 4) : centerX
      const centerId = module._wasm_get_biome(scale, cxScaled, scaledY, czScaled)

      if (!sampleIds) {
        ids[idx] = centerId
        continue
      }

      let count = 0
      for (let sy = 0; sy < supersample; sy++) {
        const subZ = Math.max(-30_000_000, Math.min(30_000_000, Math.floor(grid.originZ + (row + (sy + 0.5) / supersample) * grid.stepZ)))
        const subZScaled = scale === 4 ? Math.floor(subZ / 4) : subZ
        for (let sx = 0; sx < supersample; sx++) {
          const subX = Math.max(-30_000_000, Math.min(30_000_000, Math.floor(grid.originX + (column + (sx + 0.5) / supersample) * grid.stepX)))
          const subXScaled = scale === 4 ? Math.floor(subX / 4) : subX
          sampleIds[count++] = module._wasm_get_biome(scale, subXScaled, scaledY, subZScaled)
        }
      }

      let bestId = centerId
      let bestFreq = 0
      for (let i = 0; i < count; i++) {
        const candidate = sampleIds[i]
        let freq = 0
        for (let j = 0; j < count; j++) {
          if (sampleIds[j] === candidate) freq++
        }
        if (freq > bestFreq) {
          bestFreq = freq
          bestId = candidate
        }
      }
      ids[idx] = bestFreq > 1 ? bestId : centerId
    }
  }
  return { ids, columns: grid.columns, rows: grid.rows, biomes: biomeCatalog }
}

async function generateStructures(
  config: JavaWorldConfig,
  search: JavaRequestPayloads['structures']['search'],
): Promise<Structure[]> {
  const module = await configureWorld(config)
  const { centerX, centerZ, radius } = search
  validateCoordinate(Math.floor(centerX), 'Search center X')
  validateCoordinate(Math.floor(centerZ), 'Search center Z')
  if (!Number.isFinite(radius) || radius <= 0 || radius > 10_000) {
    throw new Error('Structure search radius must be between 0 and 10,000 blocks.')
  }

  const structureLabels = STRUCTURE_LABELS[config.dimension]
  const outputPointer = module._malloc(8)
  const structures: Structure[] = []
  try {
    for (const [engineName, label] of Object.entries(structureLabels)) {
      const structureId = structuresByName.get(engineName)
      if (structureId === undefined) continue
      const regionSize = module._wasm_structure_region_size(structureId, activeProfileId)
      if (regionSize <= 0) continue

      const minRegionX = Math.floor(Math.floor((centerX - radius) / 16) / regionSize)
      const maxRegionX = Math.floor(Math.floor((centerX + radius) / 16) / regionSize)
      const minRegionZ = Math.floor(Math.floor((centerZ - radius) / 16) / regionSize)
      const maxRegionZ = Math.floor(Math.floor((centerZ + radius) / 16) / regionSize)
      for (let regionX = minRegionX; regionX <= maxRegionX; regionX++) {
        for (let regionZ = minRegionZ; regionZ <= maxRegionZ; regionZ++) {
          const found = module._wasm_structure_pos(
            structureId,
            activeProfileId,
            activeSeedLow,
            activeSeedHigh,
            regionX,
            regionZ,
            outputPointer,
          )
          if (!found) continue
          const x = module.HEAP32[outputPointer >> 2]
          const z = module.HEAP32[(outputPointer >> 2) + 1]
          if (module._wasm_structure_viable(structureId, x, z) !== 1) continue
          if (Math.abs(x - centerX) > radius || Math.abs(z - centerZ) > radius) continue
          structures.push({
            id: `${config.dimension}-${label}-${x}-${z}`,
            name: label,
            type: label,
            x,
            z,
            dimension: config.dimension,
          })
        }
      }
    }
    if (config.dimension === 'Overworld') {
      const rings = getJavaStrongholdRings(parseJavaSeedSigned(config.seed))
      for (const pos of rings) {
        if (Math.abs(pos.x - centerX) > radius || Math.abs(pos.z - centerZ) > radius) continue
        structures.push({
          id: `Overworld-Stronghold-${pos.x}-${pos.z}`,
          name: 'Stronghold',
          type: 'Stronghold',
          x: pos.x,
          z: pos.z,
          dimension: 'Overworld',
        })
      }
    }
  } finally {
    module._free(outputPointer)
  }
  return structures
}

let deepslateRegistered = false
let activeDeepslateKey = ''
let activeDeepslateState: {
  generator: NoiseChunkGenerator
  randomState: RandomState
  minY: number
  height: number
} | null = null

function ensureDeepslateRegistered() {
  if (deepslateRegistered) return
  deepslateRegistered = true
  for (const [key, value] of Object.entries(noiseData)) {
    WorldgenRegistries.NOISE.register(
      Identifier.create(key),
      NoiseParameters.fromJson(value),
    )
  }
  for (const [key, value] of Object.entries(densityFunctionData)) {
    WorldgenRegistries.DENSITY_FUNCTION.register(
      Identifier.create(key),
      DensityFunction.fromJson(value),
    )
  }
}

function getDeepslateTerrainState(config: JavaWorldConfig) {
  ensureDeepslateRegistered()
  const key = `${config.seed}\u0000${config.dimension}`
  if (activeDeepslateKey === key && activeDeepslateState) {
    return activeDeepslateState
  }

  const dimKey = config.dimension === 'Nether' ? 'nether' : config.dimension === 'End' ? 'end' : 'overworld'
  const rawSettings = (noiseSettingsData as Record<string, unknown>)[dimKey]
  const settings = NoiseGeneratorSettings.fromJson(rawSettings)
  const seedBig = parseJavaSeedSigned(config.seed)
  const randomState = new RandomState(settings, seedBig)
  const generator = new NoiseChunkGenerator(new FixedBiomeSource(Identifier.create('plains')), settings)
  const minY = config.dimension === 'Overworld' ? -64 : 0
  const height = config.dimension === 'Overworld' ? 384 : 128

  activeDeepslateKey = key
  activeDeepslateState = { generator, randomState, minY, height }
  return activeDeepslateState
}

function fastSurfaceHeight(
  randomState: RandomState,
  wx: number,
  wz: number,
  minY: number,
  maxY: number,
): number {
  let startY = Math.min(maxY, 128)
  for (let y = Math.min(maxY, 256); y >= minY + 16; y -= 16) {
    if (randomState.router.initialDensityWithoutJaggedness.compute(DensityFunction.context(wx, y, wz)) > -0.25) {
      startY = Math.min(maxY, y + 32)
      break
    }
  }
  for (let y = startY; y >= minY; y -= 4) {
    if (randomState.router.finalDensity.compute(DensityFunction.context(wx, y, wz)) > 0) {
      for (let fy = Math.min(maxY, y + 3); fy >= Math.max(minY, y); fy--) {
        if (randomState.router.finalDensity.compute(DensityFunction.context(wx, fy, wz)) > 0) return fy + 1
      }
      return y + 1
    }
  }
  return minY
}

async function generateTerrainHeights(
  config: JavaWorldConfig,
  terrain: JavaTerrainHeightsRequest,
): Promise<JavaTerrainHeights> {
  const [module, terrainState] = await Promise.all([
    configureWorld(config),
    Promise.resolve(getDeepslateTerrainState(config)),
  ])
  const { randomState, minY, height } = terrainState
  const { cx, cz, lod, y } = terrain
  const chunkWorldSize = lod === 8 ? 64 : lod === 4 ? 32 : 16
  const cells = chunkWorldSize / lod
  const stride = cells + 3
  const heights = new Int16Array(stride * stride)
  const ids = new Uint8Array(stride * stride)
  const originX = cx * chunkWorldSize
  const originZ = cz * chunkWorldSize
  const maxY = minY + height - 1

  const scale = lod >= 4 ? 4 : 1
  const scaledY = scale === 4 ? Math.floor(y / 4) : y
  for (let r = 0; r < stride; r++) {
    const wz = originZ + (r - 1) * lod
    const wzScaled = scale === 4 ? Math.floor(wz / 4) : wz
    for (let c = 0; c < stride; c++) {
      const wx = originX + (c - 1) * lod
      const wxScaled = scale === 4 ? Math.floor(wx / 4) : wx
      ids[r * stride + c] = module._wasm_get_biome(scale, wxScaled, scaledY, wzScaled)
    }
  }

  for (let r = 0; r < stride; r++) {
    const wz = originZ + (r - 1) * lod
    for (let c = 0; c < stride; c++) {
      const wx = originX + (c - 1) * lod
      heights[r * stride + c] = fastSurfaceHeight(randomState, wx, wz, minY, maxY)
    }
  }

  return { heights, stride, ids, biomes: biomeCatalog }
}

async function handleRequest<K extends JavaRequestType>(
  type: K,
  payload: JavaRequestPayloads[K],
): Promise<JavaRequestResults[K]> {
  if (type === 'initialize') {
    const config = (payload as JavaRequestPayloads['initialize']).config
    const module = await configureWorld(config)
    const profileLabel = VERSION_PROFILES[config.version]?.label
    if (!profileLabel) throw new Error(`Java generation does not support Minecraft ${config.version}.`)
    const structures = Object.entries(STRUCTURE_LABELS[config.dimension])
      .filter(([name]) => {
        const structureId = structuresByName.get(name)
        return structureId !== undefined && module._wasm_structure_region_size(structureId, activeProfileId) > 0
      })
      .map(([, label]) => label)
    if (config.dimension === 'Overworld') structures.push('Stronghold')
    return { profileLabel, biomes: biomeCatalog, structures } as JavaRequestResults[K]
  }
  if (type === 'biome') {
    const request = payload as JavaRequestPayloads['biome']
    const module = await configureWorld(request.config)
    validateCoordinate(request.x, 'Biome coordinate X')
    validateCoordinate(request.z, 'Biome coordinate Z')
    validateCoordinate(request.y, 'Biome Y')
    return getBiome(module, request.x, request.y, request.z) as JavaRequestResults[K]
  }
  if (type === 'grid') {
    const request = payload as JavaRequestPayloads['grid']
    return await generateGrid(request.config, request.grid) as JavaRequestResults[K]
  }
  if (type === 'heights') {
    const request = payload as JavaRequestPayloads['heights']
    return await generateTerrainHeights(request.config, request.terrain) as JavaRequestResults[K]
  }
  const request = payload as JavaRequestPayloads['structures']
  return await generateStructures(request.config, request.search) as JavaRequestResults[K]
}

workerScope.addEventListener('message', (event: MessageEvent<JavaWorkerRequest>) => {
  requestQueue = requestQueue.then(async () => {
    const { id, type, payload } = event.data
    let response: JavaWorkerResponse
    try {
      const result = await handleRequest(type, payload)
      response = { id, success: true, result: result as JavaGenerationInfo | JavaBiome | JavaBiomeGrid | Structure[] | JavaTerrainHeights }
    } catch (error) {
      response = {
        id,
        success: false,
        error: error instanceof Error ? error.message : String(error),
      }
    }
    workerScope.postMessage(response)
  })
})
