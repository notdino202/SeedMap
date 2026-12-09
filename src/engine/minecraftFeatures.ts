const LCG_MULTIPLIER = 0x5deece66dn
const LCG_ADDEND = 0xbn
const LCG_MASK = (1n << 48n) - 1n

/** Exact 64-bit Minecraft Java seed parser (numeric 64-bit or Java String.hashCode). */
export function parseJavaSeedSigned(seed: string): bigint {
  if (/^[+-]?\d+$/.test(seed)) {
    const value = BigInt(seed)
    if (value >= -(1n << 63n) && value <= (1n << 63n) - 1n) {
      return BigInt.asIntN(64, value)
    }
  }
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = (Math.imul(hash, 31) + seed.charCodeAt(i)) | 0
  }
  return BigInt(hash)
}

/** Exact 48-bit java.util.Random LCG implementation using BigInt. */
export class JavaRandom {
  private seed: bigint

  constructor(seed: bigint) {
    this.seed = (seed ^ LCG_MULTIPLIER) & LCG_MASK
  }

  private next(bits: number): number {
    this.seed = (this.seed * LCG_MULTIPLIER + LCG_ADDEND) & LCG_MASK
    return Number(this.seed >> BigInt(48 - bits))
  }

  nextInt(bound: number): number {
    if ((bound & -bound) === bound) {
      return Number((BigInt(bound) * BigInt(this.next(31))) >> 31n)
    }
    let bits: number
    let val: number
    do {
      bits = this.next(31)
      val = bits % bound
    } while (bits - val + (bound - 1) < 0)
    return val
  }

  nextDouble(): number {
    const high = BigInt(this.next(26)) << 27n
    const low = BigInt(this.next(27))
    return Number(high + low) / 9007199254740992 // 2^53
  }
}

/**
 * Exact Java Edition slime chunk check matching net.minecraft.world.level.levelgen.WorldgenRandom.seedSlimeChunk.
 */
export function isJavaSlimeChunk(worldSeed: bigint, chunkX: number, chunkZ: number): boolean {
  const cx = BigInt.asIntN(32, BigInt(chunkX))
  const cz = BigInt.asIntN(32, BigInt(chunkZ))
  const term1 = BigInt.asIntN(32, cx * cx * 0x4c1906n)
  const term2 = BigInt.asIntN(32, cx * 0x5ac0dbn)
  const term3 = BigInt.asIntN(64, cz * cz) * 0x4307a7n
  const term4 = BigInt.asIntN(32, cz * 0x5f24fn)
  const slimeSeed = BigInt.asIntN(64, worldSeed + term1 + term2 + term3 + term4) ^ 0x3ad8025fn
  const rng = new JavaRandom(slimeSeed)
  return rng.nextInt(10) === 0
}

const STRONGHOLD_RING_COUNTS = [3, 6, 10, 15, 21, 28, 36, 9]

/**
 * Generates Java Edition's 128 stronghold ring coordinates across 8 concentric rings.
 */
export function getJavaStrongholdRings(worldSeed: bigint): Array<{ x: number; z: number }> {
  const rng = new JavaRandom(worldSeed)
  const distance = 32
  let angle = rng.nextDouble() * Math.PI * 2
  const positions: Array<{ x: number; z: number }> = []

  for (let ring = 0; ring < STRONGHOLD_RING_COUNTS.length; ring++) {
    const countInRing = STRONGHOLD_RING_COUNTS[ring]
    for (let i = 0; i < countInRing; i++) {
      const dist = 4 * distance + distance * ring * 6 + (rng.nextDouble() - 0.5) * distance * 2.5
      const chunkX = Math.round(Math.cos(angle) * dist)
      const chunkZ = Math.round(Math.sin(angle) * dist)
      positions.push({ x: chunkX * 16 + 4, z: chunkZ * 16 + 4 })
      angle += (Math.PI * 2) / countInRing
      if (i === countInRing - 1 && ring < STRONGHOLD_RING_COUNTS.length - 1) {
        angle += rng.nextDouble() * Math.PI * 2
      }
    }
  }

  return positions
}

/** Per-structure scale-bar cutoffs (in blocks per ~72px scale bar) to prevent zoomed-out clutter. */
export const STRUCTURE_MAX_SCALE_BLOCKS: Record<string, number> = {
  'Stronghold': 25_000,
  'Woodland Mansion': 25_000,
  'Ocean Monument': 2_500,
  'Ancient City': 2_500,
  'End City': 2_500,
  'Nether Fortress': 2_500,
  'Bastion': 2_500,
  'Village': 1_000,
  'Desert Temple': 1_000,
  'Jungle Temple': 1_000,
  'Pillager Outpost': 1_000,
  'Trial Chamber': 500,
  'Ruined Portal': 500,
  'Shipwreck': 200,
  'Buried Treasure': 200,
  'Mineshaft': 200,
  'End Gateway': 500,
}

export function isStructureVisibleAtScale(type: string, scaleBlocks: number): boolean {
  const limit = STRUCTURE_MAX_SCALE_BLOCKS[type] ?? 200
  return scaleBlocks <= limit
}
