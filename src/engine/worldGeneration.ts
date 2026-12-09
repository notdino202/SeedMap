import type { Dimension, Structure } from '../types/world'

export const BIOMES = [
  { name: 'Ocean', color: '#2c65a8', moisture: 0.9, temp: 0.5 },
  { name: 'Deep Ocean', color: '#1f4f91', moisture: 1, temp: 0.5 },
  { name: 'Plains', color: '#79a85b', moisture: 0.45, temp: 0.6 },
  { name: 'Forest', color: '#4f7f43', moisture: 0.7, temp: 0.55 },
  { name: 'Birch Forest', color: '#88a978', moisture: 0.65, temp: 0.65 },
  { name: 'Dark Forest', color: '#315b35', moisture: 0.8, temp: 0.55 },
  { name: 'Taiga', color: '#6e8f73', moisture: 0.65, temp: 0.25 },
  { name: 'Snowy Taiga', color: '#bdcdbd', moisture: 0.7, temp: 0.1 },
  { name: 'Jungle', color: '#2f8f45', moisture: 0.95, temp: 0.9 },
  { name: 'Bamboo Jungle', color: '#4cae50', moisture: 1, temp: 0.9 },
  { name: 'Desert', color: '#d8c07a', moisture: 0.05, temp: 0.95 },
  { name: 'Savanna', color: '#b6a45b', moisture: 0.25, temp: 0.85 },
  { name: 'Badlands', color: '#b66f49', moisture: 0.15, temp: 0.95 },
  { name: 'Swamp', color: '#667a49', moisture: 0.9, temp: 0.65 },
  { name: 'Mangrove Swamp', color: '#5c7c54', moisture: 1, temp: 0.8 },
  { name: 'River', color: '#397fb2', moisture: 1, temp: 0.5 },
  { name: 'Mountain', color: '#8b8d87', moisture: 0.35, temp: 0.35 },
  { name: 'Cherry Grove', color: '#dba6b8', moisture: 0.7, temp: 0.65 },
  { name: 'Mushroom Fields', color: '#b58fa6', moisture: 0.8, temp: 0.65 },
  { name: 'Nether Wastes', color: '#9c4d3d', moisture: 0.2, temp: 1 },
  { name: 'Crimson Forest', color: '#8f2d35', moisture: 0.4, temp: 1 },
  { name: 'Warped Forest', color: '#28766d', moisture: 0.6, temp: 0.9 },
  { name: 'The End', color: '#c8bf76', moisture: 0.5, temp: 0.5 },
]

const seedIntCache = new Map<string, number>()

export function seedToInt(seed: string) {
  const cached = seedIntCache.get(seed)
  if (cached !== undefined) return cached
  let hash = 2166136261
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  const result = hash >>> 0
  if (seedIntCache.size > 64) seedIntCache.clear()
  seedIntCache.set(seed, result)
  return result
}

function hashInt(base: number, x: number, z: number) {
  let n = (base ^ Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263)) >>> 0
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

export function hashAt(seed: string, x: number, z: number) {
  return hashInt(seedToInt(seed), x, z)
}

function smooth(v: number) { return v * v * (3 - 2 * v) }
function noiseInt(base: number, x: number, z: number, scale: number) {
  const scaledX = x / scale
  const scaledZ = z / scale
  const sx = Math.floor(scaledX)
  const sz = Math.floor(scaledZ)
  const fx = smooth(scaledX - sx)
  const fz = smooth(scaledZ - sz)
  const a = hashInt(base, sx, sz)
  const b = hashInt(base, sx + 1, sz)
  const c = hashInt(base, sx, sz + 1)
  const d = hashInt(base, sx + 1, sz + 1)
  return a * (1 - fx) * (1 - fz) + b * fx * (1 - fz) + c * (1 - fx) * fz + d * fx * fz
}

function noise(seed: string, x: number, z: number, scale: number) {
  return noiseInt(seedToInt(seed), x, z, scale)
}

export function getBiome(seed: string, edition: string, dimension: Dimension, x: number, z: number) {
  if (dimension === 'Nether') {
    const r = noise(seed + edition, x, z, 220)
    return r < 0.45 ? BIOMES.find(b => b.name === 'Nether Wastes')! :
      r < 0.72 ? BIOMES.find(b => b.name === 'Crimson Forest')! :
        BIOMES.find(b => b.name === 'Warped Forest')!
  }
  if (dimension === 'End') return BIOMES.find(b => b.name === 'The End')!

  const continental = noise(seed, x, z, 600)
  const detail = noise(seed + 'detail', x, z, 110)
  const temp = noise(seed + 'temp', x, z, 420)
  const moisture = noise(seed + edition, x, z, 260)

  if (continental < 0.31) return moisture > 0.72 ? BIOMES.find(b => b.name === 'Deep Ocean')! : BIOMES[0]
  if (continental < 0.38) return BIOMES.find(b => b.name === 'River')!
  if (temp > 0.82) {
    if (moisture > 0.72) return BIOMES.find(b => b.name === 'Jungle')!
    if (moisture > 0.45) return BIOMES.find(b => b.name === 'Savanna')!
    if (moisture < 0.2) return BIOMES.find(b => b.name === 'Desert')!
    return BIOMES.find(b => b.name === 'Badlands')!
  }
  if (temp < 0.22) return BIOMES.find(b => b.name === 'Snowy Taiga')!
  if (moisture > 0.82) return BIOMES.find(b => b.name === 'Mangrove Swamp')!
  if (moisture > 0.72) return BIOMES.find(b => b.name === 'Dark Forest')!
  if (moisture > 0.58) return detail > 0.65 ? BIOMES.find(b => b.name === 'Birch Forest')! : BIOMES.find(b => b.name === 'Forest')!
  if (detail > 0.82) return BIOMES.find(b => b.name === 'Mountain')!
  if (detail > 0.76) return BIOMES.find(b => b.name === 'Cherry Grove')!
  return BIOMES.find(b => b.name === 'Plains')!
}

export function getBiomeElevationCategory(biomeName: string): number {
  const name = biomeName.toLowerCase()
  if (name.includes('deep') && name.includes('ocean')) return 0
  if (name.includes('ocean')) return 1
  if (name.includes('river')) return 2
  if (name.includes('swamp') || name.includes('mangrove')) return 3
  if (name.includes('beach') || name.includes('shore')) return 4
  if (name.includes('peaks') || name.includes('slopes')) return 5
  if (name.includes('windswept') || name.includes('mountain') || name.includes('meadow') || name.includes('grove') || name.includes('cherry') || name.includes('hills')) {
    return 6
  }
  if (name.includes('badlands') || name.includes('plateau')) return 7
  return 8
}

export function createElevationSampler(seed: string, dimension: Dimension) {
  const broadBase = seedToInt(seed)
  const hillsBase = seedToInt(`${seed}hills`)
  const detailBase = seedToInt(`${seed}detail`)
  const endBase = seedToInt(`${seed}end`)

  return (x: number, z: number, category: number): number => {
    const broad = noiseInt(broadBase, x, z, 280)
    if (dimension === 'Nether') {
      const hills = noiseInt(hillsBase, x, z, 90)
      const detail = noiseInt(detailBase, x, z, 24)
      return 31 + broad * 34 + hills * 14 + detail * 4
    }
    if (dimension === 'End') {
      return 48 + Math.max(0, noiseInt(endBase, x, z, 170) - 0.35) * 32
    }
    const detail = noiseInt(detailBase, x, z, 24)
    switch (category) {
      case 0: return 34 + broad * 12 + detail * 4
      case 1: return 46 + broad * 10 + detail * 3
      case 2: return 56 + broad * 4 + detail * 2
      case 3: return 62 + broad * 3 + detail * 2
      case 4: return 63 + broad * 5 + detail * 2
      case 5: {
        const hills = noiseInt(hillsBase, x, z, 90)
        return 115 + broad * 55 + hills * 35 + detail * 10
      }
      case 6: {
        const hills = noiseInt(hillsBase, x, z, 90)
        return 82 + broad * 32 + hills * 18 + detail * 6
      }
      case 7: {
        const hills = noiseInt(hillsBase, x, z, 90)
        return 74 + broad * 22 + hills * 14 + detail * 4
      }
      default: {
        const hills = noiseInt(hillsBase, x, z, 90)
        return 64 + broad * 14 + hills * 10 + detail * 3
      }
    }
  }
}

export function getBiomeElevation(
  seed: string,
  dimension: Dimension,
  x: number,
  z: number,
  biomeName?: string,
): number {
  const sampler = createElevationSampler(seed, dimension)
  const name = biomeName ?? getBiome(seed, 'Java', dimension, x, z).name
  return sampler(x, z, getBiomeElevationCategory(name))
}

export function getTerrainHeight(seed: string, dimension: Dimension, x: number, z: number) {
  if (dimension === 'Nether') return 38 + noise(seed, x, z, 90) * 18
  if (dimension === 'End') return 24 + Math.max(0, noise(seed + 'end', x, z, 170) - 0.45) * 38
  const broad = noise(seed, x, z, 280)
  const hills = noise(seed + 'hills', x, z, 90)
  const detail = noise(seed + 'detail', x, z, 24)
  const biome = getBiome(seed, 'Java', dimension, x, z)
  const ocean = biome.name.includes('Ocean') || biome.name === 'River'
  return ocean ? 4 + broad * 4 : 12 + broad * 18 + hills * 12 + detail * 3
}

const STRUCTURE_TYPES: Record<Dimension, string[]> = {
  Overworld: ['Village', 'Desert Temple', 'Jungle Temple', 'Ancient City', 'Stronghold', 'Woodland Mansion', 'Ocean Monument', 'Trial Chamber', 'Pillager Outpost', 'Shipwreck', 'Buried Treasure', 'Ruined Portal', 'Mineshaft'],
  Nether: ['Nether Fortress', 'Bastion', 'Ruined Portal'],
  End: ['End City', 'End Gateway'],
}

export function generateStructures(seed: string, dimension: Dimension, radius = 3000): Structure[] {
  const types = STRUCTURE_TYPES[dimension]
  const structures: Structure[] = []
  const spacing = 320
  for (let gx = -radius; gx <= radius; gx += spacing) {
    for (let gz = -radius; gz <= radius; gz += spacing) {
      const r = hashAt(seed + dimension, gx, gz)
      if (r < 0.22) {
        const type = types[Math.floor(hashAt(seed + 'type', gx, gz) * types.length)]
        const x = gx + Math.floor(hashAt(seed + 'x', gx, gz) * spacing)
        const z = gz + Math.floor(hashAt(seed + 'z', gx, gz) * spacing)
        structures.push({ id: `${dimension}-${type}-${x}-${z}`, name: type, type, x, z, dimension })
      }
    }
  }
  return structures
}
