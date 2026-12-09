import * as THREE from 'three'
import type { Dimension } from '../../types/world'

export const ATLAS_COLS = 4
export const ATLAS_ROWS = 4
export const TILE_RES = 16

export const BlockTile = {
  GrassTop: 0,
  GrassSide: 1,
  Dirt: 2,
  Stone: 3,
  Sand: 4,
  Sandstone: 5,
  Terracotta: 6,
  Snow: 7,
  Ice: 8,
  Gravel: 9,
  Netherrack: 10,
  CrimsonNylium: 11,
  WarpedNylium: 12,
  EndStone: 13,
  Mud: 14,
  Podzol: 15,
} as const

export type BlockTile = (typeof BlockTile)[keyof typeof BlockTile]

function tileHash(seed: number, x: number, y: number): number {
  let n = (seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263)) >>> 0
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

function paintTile(
  ctx: CanvasRenderingContext2D,
  tileIndex: number,
  baseRgb: [number, number, number],
  variance: number,
  accent?: (x: number, y: number, r: number) => [number, number, number] | null,
) {
  const col = tileIndex % ATLAS_COLS
  const row = Math.floor(tileIndex / ATLAS_COLS)
  const ox = col * TILE_RES
  const oy = row * TILE_RES

  for (let y = 0; y < TILE_RES; y++) {
    for (let x = 0; x < TILE_RES; x++) {
      const r = tileHash(tileIndex * 97 + 13, x, y)
      const custom = accent?.(x, y, r)
      const rgb = custom ?? baseRgb
      const delta = (r - 0.5) * variance
      const red = Math.max(0, Math.min(255, Math.round(rgb[0] + delta)))
      const green = Math.max(0, Math.min(255, Math.round(rgb[1] + delta)))
      const blue = Math.max(0, Math.min(255, Math.round(rgb[2] + delta)))
      ctx.fillStyle = `rgb(${red},${green},${blue})`
      ctx.fillRect(ox + x, oy + y, 1, 1)
    }
  }
}

/** Creates a crisp 64x64 (4x4 grid of 16x16) procedural Minecraft-style block texture atlas. */
export function createBlockAtlasTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = ATLAS_COLS * TILE_RES
  canvas.height = ATLAS_ROWS * TILE_RES
  const ctx = canvas.getContext('2d')!

  // GrassTop is grayscale so vertex biome color tints it cleanly!
  paintTile(ctx, BlockTile.GrassTop, [215, 222, 212], 32)
  paintTile(ctx, BlockTile.GrassSide, [134, 96, 67], 28, (x, y, r) => {
    if (y < 3 || (y < 5 && tileHash(71, x, y) > 0.45)) {
      return [112 + r * 20, 174 + r * 22, 78 + r * 14]
    }
    return null
  })
  paintTile(ctx, BlockTile.Dirt, [134, 96, 67], 28)
  paintTile(ctx, BlockTile.Stone, [126, 128, 130], 26, (_x, y, r) => (y % 4 === 0 && r > 0.65 ? [108, 110, 112] : null))
  paintTile(ctx, BlockTile.Sand, [224, 212, 162], 18)
  paintTile(ctx, BlockTile.Sandstone, [214, 198, 146], 18, (_x, y) => (y % 5 === 0 ? [196, 178, 126] : null))
  paintTile(ctx, BlockTile.Terracotta, [182, 104, 72], 20, (_x, y) => (y % 4 === 0 ? [158, 84, 58] : y % 4 === 2 ? [208, 142, 98] : null))
  paintTile(ctx, BlockTile.Snow, [240, 246, 250], 12)
  paintTile(ctx, BlockTile.Ice, [154, 196, 242], 20, (x, y) => ((x + y) % 7 === 0 ? [202, 228, 252] : null))
  paintTile(ctx, BlockTile.Gravel, [132, 128, 126], 36)
  paintTile(ctx, BlockTile.Netherrack, [112, 52, 50], 30)
  paintTile(ctx, BlockTile.CrimsonNylium, [138, 42, 52], 26, (_x, y) => (y > 5 ? [110, 50, 48] : null))
  paintTile(ctx, BlockTile.WarpedNylium, [44, 132, 122], 26, (_x, y) => (y > 5 ? [110, 50, 48] : null))
  paintTile(ctx, BlockTile.EndStone, [220, 216, 152], 24)
  paintTile(ctx, BlockTile.Mud, [68, 62, 60], 18)
  paintTile(ctx, BlockTile.Podzol, [118, 82, 46], 24)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.magFilter = THREE.NearestFilter
  texture.minFilter = THREE.NearestFilter
  texture.generateMipmaps = false
  return texture
}

export interface BlockAppearance {
  topTile: BlockTile
  sideTile: BlockTile
  topTint: [number, number, number]
  sideTint: [number, number, number]
  label: string
}

const WHITE: [number, number, number] = [1, 1, 1]

export function resolveSurfaceBlock(
  dimension: Dimension,
  biomeName: string,
  height: number,
  slope: number,
  biomeHexColor: string,
): BlockAppearance {
  const lower = biomeName.toLowerCase()

  if (dimension === 'Nether') {
    if (lower.includes('crimson')) {
      return { topTile: BlockTile.CrimsonNylium, sideTile: BlockTile.Netherrack, topTint: WHITE, sideTint: WHITE, label: 'Crimson Nylium' }
    }
    if (lower.includes('warped')) {
      return { topTile: BlockTile.WarpedNylium, sideTile: BlockTile.Netherrack, topTint: WHITE, sideTint: WHITE, label: 'Warped Nylium' }
    }
    return { topTile: BlockTile.Netherrack, sideTile: BlockTile.Netherrack, topTint: WHITE, sideTint: WHITE, label: 'Netherrack' }
  }

  if (dimension === 'End') {
    return { topTile: BlockTile.EndStone, sideTile: BlockTile.EndStone, topTint: WHITE, sideTint: WHITE, label: 'End Stone' }
  }

  // Underwater / shore
  if (height < 61) {
    return {
      topTile: lower.includes('deep') ? BlockTile.Gravel : BlockTile.Sand,
      sideTile: BlockTile.Gravel,
      topTint: WHITE,
      sideTint: WHITE,
      label: lower.includes('deep') ? 'Gravel' : 'Sand',
    }
  }
  if (height <= 65 && (lower.includes('beach') || lower.includes('river') || lower.includes('ocean'))) {
    if (lower.includes('snowy') || lower.includes('frozen')) {
      return { topTile: BlockTile.Snow, sideTile: BlockTile.Sand, topTint: WHITE, sideTint: WHITE, label: 'Snow' }
    }
    return { topTile: BlockTile.Sand, sideTile: BlockTile.Sandstone, topTint: WHITE, sideTint: WHITE, label: 'Sand' }
  }

  // High peaks / steep cliffs
  if (height >= 132 || lower.includes('frozen peaks') || lower.includes('snowy slopes') || lower.includes('ice spikes')) {
    const isIce = lower.includes('ice') || lower.includes('frozen')
    return {
      topTile: isIce ? BlockTile.Ice : BlockTile.Snow,
      sideTile: slope > 3 ? BlockTile.Stone : BlockTile.Snow,
      topTint: WHITE,
      sideTint: WHITE,
      label: isIce ? 'Packed Ice' : 'Snow Block',
    }
  }
  if (slope >= 4.5 || lower.includes('stony') || lower.includes('jagged peaks')) {
    return { topTile: BlockTile.Stone, sideTile: BlockTile.Stone, topTint: WHITE, sideTint: WHITE, label: 'Stone' }
  }

  // Biome-specific surface blocks
  if (lower.includes('desert')) {
    return { topTile: BlockTile.Sand, sideTile: BlockTile.Sandstone, topTint: WHITE, sideTint: WHITE, label: 'Sand' }
  }
  if (lower.includes('badlands')) {
    return { topTile: BlockTile.Terracotta, sideTile: BlockTile.Terracotta, topTint: WHITE, sideTint: WHITE, label: 'Terracotta' }
  }
  if (lower.includes('snowy') || lower.includes('frozen') || lower.includes('grove')) {
    return { topTile: BlockTile.Snow, sideTile: BlockTile.Dirt, topTint: WHITE, sideTint: WHITE, label: 'Snow' }
  }
  if (lower.includes('mangrove')) {
    return { topTile: BlockTile.Mud, sideTile: BlockTile.Mud, topTint: WHITE, sideTint: WHITE, label: 'Mud' }
  }
  if (lower.includes('old growth') && lower.includes('taiga')) {
    return { topTile: BlockTile.Podzol, sideTile: BlockTile.Dirt, topTint: WHITE, sideTint: WHITE, label: 'Podzol' }
  }

  // Grass block tinted by biome color
  const c = new THREE.Color(biomeHexColor)
  return {
    topTile: BlockTile.GrassTop,
    sideTile: slope > 2 ? BlockTile.Dirt : BlockTile.GrassSide,
    topTint: [c.r, c.g, c.b],
    sideTint: WHITE,
    label: 'Grass Block',
  }
}
