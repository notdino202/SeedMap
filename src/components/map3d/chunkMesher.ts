import * as THREE from 'three'
import type { Dimension, Edition } from '../../types/world'
import {
  createElevationSampler,
  getBiome,
  getBiomeElevationCategory,
} from '../../engine/worldGeneration'
import { getJavaBiomeGrid, getJavaTerrainHeights, javaConfig } from '../../engine/javaGeneration'
import { ATLAS_COLS, ATLAS_ROWS, resolveSurfaceBlock } from './blockPalette'

export const CHUNK_SIZE = 16

export type ChunkLod = 1 | 2 | 4

export interface Chunk3DData {
  key: string
  configKey: string
  cx: number
  cz: number
  lod: ChunkLod
  chunkWorldSize: number
  group: THREE.Group
  heights: Float32Array
  biomeNames: string[]
  blockLabels: string[]
  lastUsed: number
}

function pushQuad(
  positions: number[],
  normals: number[],
  uvs: number[],
  colors: number[],
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  normal: [number, number, number],
  tileIndex: number,
  tint: [number, number, number],
  shade: number,
) {
  positions.push(
    p0[0], p0[1], p0[2],
    p1[0], p1[1], p1[2],
    p2[0], p2[1], p2[2],
    p0[0], p0[1], p0[2],
    p2[0], p2[1], p2[2],
    p3[0], p3[1], p3[2],
  )
  for (let i = 0; i < 6; i++) {
    normals.push(normal[0], normal[1], normal[2])
    colors.push(tint[0] * shade, tint[1] * shade, tint[2] * shade)
  }
  const col = tileIndex % ATLAS_COLS
  const row = Math.floor(tileIndex / ATLAS_COLS)
  const eps = 0.002
  const u0 = col / ATLAS_COLS + eps
  const u1 = (col + 1) / ATLAS_COLS - eps
  const v1 = 1 - row / ATLAS_ROWS - eps
  const v0 = 1 - (row + 1) / ATLAS_ROWS + eps
  uvs.push(
    u0, v0,
    u1, v0,
    u1, v1,
    u0, v0,
    u1, v1,
    u0, v1,
  )
}

/** Smooths raw biome elevations across a padded grid so biome transitions form natural slopes. */
function smoothHeightGrid(raw: Float32Array, size: number, radius: number): Float32Array {
  if (radius <= 0) return raw
  const temp = new Float32Array(size * size)
  const out = new Float32Array(size * size)

  // Horizontal pass
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let sum = 0
      let weightSum = 0
      for (let k = -radius; k <= radius; k++) {
        const sc = Math.max(0, Math.min(size - 1, c + k))
        const w = radius + 1 - Math.abs(k)
        sum += raw[r * size + sc] * w
        weightSum += w
      }
      temp[r * size + c] = sum / weightSum
    }
  }

  // Vertical pass
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let sum = 0
      let weightSum = 0
      for (let k = -radius; k <= radius; k++) {
        const sr = Math.max(0, Math.min(size - 1, r + k))
        const w = radius + 1 - Math.abs(k)
        sum += temp[sr * size + c] * w
        weightSum += w
      }
      out[r * size + c] = Math.round(sum / weightSum)
    }
  }

  return out
}

export async function buildVoxelChunk(params: {
  cx: number
  cz: number
  lod: ChunkLod
  seed: string
  edition: Edition
  version: string
  dimension: Dimension
  biomeY: number
  terrainMode: 'realistic' | 'voxel' | 'biome' | 'height' | 'wireframe'
  terrainMaterial: THREE.Material
  waterMaterial: THREE.Material | null
}): Promise<{
  group: THREE.Group
  chunkWorldSize: number
  heights: Float32Array
  biomeNames: string[]
  blockLabels: string[]
}> {
  const { cx, cz, lod, seed, edition, version, dimension, biomeY, terrainMode, terrainMaterial, waterMaterial } = params
  const chunkWorldSize = lod === 4 ? 32 : CHUNK_SIZE
  const cells = chunkWorldSize / lod
  const originX = cx * chunkWorldSize
  const originZ = cz * chunkWorldSize
  const sampler = createElevationSampler(seed, dimension)

  const blurRadius = lod === 1 ? 3 : lod === 2 ? 2 : 1
  const pad = edition === 'Java' ? 1 : blurRadius + 1
  const sampleSize = cells + pad * 2
  let heights: Float32Array | Int16Array
  const biomeNames = new Array<string>(cells * cells)
  const biomeColors = new Array<string>(cells * cells)
  const blockLabels = new Array<string>(cells * cells)

  if (edition === 'Java') {
    const config = javaConfig(seed, version, dimension)
    const [grid, terrainHeights] = await Promise.all([
      getJavaBiomeGrid(config, {
        originX: originX - pad * lod,
        originZ: originZ - pad * lod,
        columns: sampleSize,
        rows: sampleSize,
        stepX: lod,
        stepZ: lod,
        y: biomeY,
        scale: lod >= 4 ? 4 : 1,
        supersample: 1,
      }),
      getJavaTerrainHeights(config, { cx, cz, lod }),
    ])
    const byId = new Map(grid.biomes.map(b => [b.id, b]))
    heights = terrainHeights.heights

    for (let r = 0; r < cells; r++) {
      for (let c = 0; c < cells; c++) {
        const id = grid.ids[(r + pad) * sampleSize + (c + pad)]
        const biome = byId.get(id)
        const innerIdx = r * cells + c
        biomeNames[innerIdx] = biome?.name ?? 'Plains'
        biomeColors[innerIdx] = biome?.color ?? '#79a85b'
      }
    }
  } else {
    const rawHeights = new Float32Array(sampleSize * sampleSize)
    const catCache = new Map<string, number>()
    for (let r = 0; r < sampleSize; r++) {
      const wz = originZ + (r - pad) * lod
      for (let c = 0; c < sampleSize; c++) {
        const wx = originX + (c - pad) * lod
        const biome = getBiome(seed, edition, dimension, wx, wz)
        let cat = catCache.get(biome.name)
        if (cat === undefined) {
          cat = getBiomeElevationCategory(biome.name)
          catCache.set(biome.name, cat)
        }
        rawHeights[r * sampleSize + c] = sampler(wx, wz, cat)
        if (r >= pad && r < pad + cells && c >= pad && c < pad + cells) {
          const innerIdx = (r - pad) * cells + (c - pad)
          biomeNames[innerIdx] = biome.name
          biomeColors[innerIdx] = biome.color
        }
      }
    }
    heights = smoothHeightGrid(rawHeights, sampleSize, blurRadius)
  }

  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const waterPositions: number[] = []
  const waterLevel = dimension === 'Overworld' ? 63 : dimension === 'Nether' ? 31 : -999
  const tmpColor = new THREE.Color()

  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const hr = r + pad
      const hc = c + pad
      const h = heights[hr * sampleSize + hc]
      const hLeft = heights[hr * sampleSize + (hc - 1)]
      const hRight = heights[hr * sampleSize + (hc + 1)]
      const hNorth = heights[(hr - 1) * sampleSize + hc]
      const hSouth = heights[(hr + 1) * sampleSize + hc]
      const maxDrop = Math.max(h - hLeft, h - hRight, h - hNorth, h - hSouth, 0) / lod

      const innerIdx = r * cells + c
      const biomeName = biomeNames[innerIdx]
      const biomeHex = biomeColors[innerIdx]
      const block = resolveSurfaceBlock(dimension, biomeName, h, maxDrop, biomeHex)
      blockLabels[innerIdx] = block.label

      let topTint = block.topTint
      let sideTint = block.sideTint
      if (terrainMode === 'biome' || terrainMode === 'voxel') {
        tmpColor.set(biomeHex)
        topTint = [tmpColor.r, tmpColor.g, tmpColor.b]
        sideTint = [tmpColor.r * 0.85, tmpColor.g * 0.85, tmpColor.b * 0.85]
      } else if (terrainMode === 'height') {
        tmpColor.setHSL(0.55 - Math.min(Math.max((h - 30) / 170, 0), 1) * 0.55, 0.72, 0.48)
        topTint = [tmpColor.r, tmpColor.g, tmpColor.b]
        sideTint = [tmpColor.r * 0.82, tmpColor.g * 0.82, tmpColor.b * 0.82]
      } else if (terrainMode === 'wireframe') {
        topTint = [0.53, 0.72, 0.63]
        sideTint = [0.42, 0.60, 0.52]
      }

      const x0 = originX + c * lod
      const x1 = x0 + lod
      const z0 = originZ + r * lod
      const z1 = z0 + lod

      pushQuad(
        positions, normals, uvs, colors,
        [x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0],
        [0, 1, 0],
        block.topTile,
        topTint,
        1.0,
      )

      if (h > hLeft) {
        pushQuad(
          positions, normals, uvs, colors,
          [x0, hLeft, z0], [x0, hLeft, z1], [x0, h, z1], [x0, h, z0],
          [-1, 0, 0],
          block.sideTile,
          sideTint,
          0.84,
        )
      }
      if (h > hRight) {
        pushQuad(
          positions, normals, uvs, colors,
          [x1, hRight, z1], [x1, hRight, z0], [x1, h, z0], [x1, h, z1],
          [1, 0, 0],
          block.sideTile,
          sideTint,
          0.84,
        )
      }
      if (h > hNorth) {
        pushQuad(
          positions, normals, uvs, colors,
          [x1, hNorth, z0], [x0, hNorth, z0], [x0, h, z0], [x1, h, z0],
          [0, 0, -1],
          block.sideTile,
          sideTint,
          0.90,
        )
      }
      if (h > hSouth) {
        pushQuad(
          positions, normals, uvs, colors,
          [x0, hSouth, z1], [x1, hSouth, z1], [x1, h, z1], [x0, h, z1],
          [0, 0, 1],
          block.sideTile,
          sideTint,
          0.78,
        )
      }

      if (waterMaterial && h < waterLevel) {
        waterPositions.push(
          x0, waterLevel - 0.12, z1,
          x1, waterLevel - 0.12, z1,
          x1, waterLevel - 0.12, z0,
          x0, waterLevel - 0.12, z1,
          x1, waterLevel - 0.12, z0,
          x0, waterLevel - 0.12, z0,
        )
      }
    }
  }

  const group = new THREE.Group()
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))

  const mesh = new THREE.Mesh(geometry, terrainMaterial)
  mesh.castShadow = lod === 1
  mesh.receiveShadow = true
  mesh.userData.chunkData = { cx, cz, lod, chunkWorldSize, originX, originZ }
  group.add(mesh)

  if (waterMaterial && waterPositions.length > 0) {
    const waterGeo = new THREE.BufferGeometry()
    waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(waterPositions, 3))
    waterGeo.computeVertexNormals()
    const waterMesh = new THREE.Mesh(waterGeo, waterMaterial)
    waterMesh.receiveShadow = true
    group.add(waterMesh)
  }

  return { group, chunkWorldSize, heights: new Float32Array(heights), biomeNames, blockLabels }
}
