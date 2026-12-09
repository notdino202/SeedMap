import type { JavaBiomeGrid } from '../../engine/javaGenerationTypes'

export const TILE_PX = 256
export const MAX_CACHED_TILES = 360

export interface CachedTile {
  key: string
  configKey: string
  tier: number
  tx: number
  tz: number
  originX: number
  originZ: number
  tileWorldSize: number
  cols: number
  rows: number
  canvas: HTMLCanvasElement
  ids: Uint8Array | null
  biomeById: Map<number, JavaBiomeGrid['biomes'][number]> | null
  lastUsed: number
}

export function getZoomTier(pixelsPerBlock: number): number {
  const raw = Math.log2(Math.max(1e-6, pixelsPerBlock))
  return Math.max(-16, Math.min(4, Math.round(raw)))
}

export function getTileWorldSize(tier: number): number {
  return TILE_PX / Math.pow(2, tier)
}

export function getTileGridSize(tileWorldSize: number): number {
  // Never sample finer than 1 block per grid cell; cap at 128x128 for fast tile builds.
  return Math.max(16, Math.min(128, Math.round(tileWorldSize)))
}

export function makeTileKey(configKey: string, tier: number, tx: number, tz: number): string {
  return `${configKey}|${tier}|${tx}|${tz}`
}

export class TileCache {
  private map = new Map<string, CachedTile>()
  private tick = 0

  get(key: string): CachedTile | undefined {
    const entry = this.map.get(key)
    if (entry) entry.lastUsed = ++this.tick
    return entry
  }

  has(key: string): boolean {
    return this.map.has(key)
  }

  set(tile: CachedTile): void {
    tile.lastUsed = ++this.tick
    this.map.set(tile.key, tile)
    if (this.map.size > MAX_CACHED_TILES) {
      let oldestKey: string | null = null
      let oldestTick = Infinity
      for (const [k, v] of this.map) {
        if (v.lastUsed < oldestTick) {
          oldestTick = v.lastUsed
          oldestKey = k
        }
      }
      if (oldestKey) this.map.delete(oldestKey)
    }
  }

  /** Finds the closest cached ancestor (zoomed-out) tile covering (tier, tx, tz). */
  findAncestor(configKey: string, tier: number, tx: number, tz: number): {
    tile: CachedTile
    sx: number
    sy: number
    sw: number
    sh: number
  } | null {
    for (let delta = 1; delta <= 6; delta++) {
      const parentTier = tier - delta
      if (parentTier < -16) break
      const scale = 1 << delta
      const ptx = Math.floor(tx / scale)
      const ptz = Math.floor(tz / scale)
      const parent = this.get(makeTileKey(configKey, parentTier, ptx, ptz))
      if (parent) {
        const subX = tx - ptx * scale
        const subZ = tz - ptz * scale
        const size = TILE_PX / scale
        return {
          tile: parent,
          sx: subX * size,
          sy: subZ * size,
          sw: size,
          sh: size,
        }
      }
    }
    return null
  }

  /** Clears entries that do not match the active configKey (optional). */
  pruneOtherConfigs(activeConfigKey: string): void {
    for (const [k, v] of this.map) {
      if (v.configKey !== activeConfigKey) {
        this.map.delete(k)
      }
    }
  }

  clear(): void {
    this.map.clear()
  }
}
