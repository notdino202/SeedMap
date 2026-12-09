import * as THREE from 'three'
import type { Dimension, Edition } from '../../types/world'
import {
  createElevationSampler,
  getBiome,
  getBiomeElevationCategory,
} from '../../engine/worldGeneration'
import { getJavaTerrainHeights, javaConfig } from '../../engine/javaGeneration'
import { ATLAS_COLS, ATLAS_ROWS, resolveSurfaceBlock } from './blockPalette'

export const CHUNK_SIZE = 16

export type ChunkLod = 1 | 2 | 4 | 8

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
  terrainMode: 'realistic' | 'voxel' | 'biome' | 'height' | 'wireframe' | 'approx'
  terrainMaterial: THREE.Material
  approxMaterial?: THREE.Material
}): Promise<{
  group: THREE.Group
  chunkWorldSize: number
  heights: Float32Array
  biomeNames: string[]
  blockLabels: string[]
}> {
  if (params.terrainMode === 'approx' || params.lod >= 4) {
    return buildApproxMeshChunk({
      ...params,
      terrainMaterial: params.terrainMode === 'approx' ? params.terrainMaterial : (params.approxMaterial ?? params.terrainMaterial),
    })
  }
  const { cx, cz, lod, seed, edition, version, dimension, biomeY, terrainMode, terrainMaterial } = params
  const chunkWorldSize = lod === 8 ? 64 : lod === 4 ? 32 : CHUNK_SIZE
  const cells = chunkWorldSize / lod
  const originX = cx * chunkWorldSize
  const originZ = cz * chunkWorldSize
  const sampler = createElevationSampler(seed, dimension)

  const blurRadius = lod === 1 ? 3 : lod === 2 ? 2 : 1
  const pad = edition === 'Java' ? 1 : blurRadius + 1
  const sampleSize = cells + pad * 2
  let stride = sampleSize
  let heights: Float32Array | Int16Array
  const biomeNames = new Array<string>(cells * cells)
  const biomeColors = new Array<string>(cells * cells)
  const blockLabels = new Array<string>(cells * cells)

  if (edition === 'Java') {
    const config = javaConfig(seed, version, dimension)
    const terrainHeights = await getJavaTerrainHeights(config, { cx, cz, lod, y: biomeY })
    const byId = new Map(terrainHeights.biomes.map(b => [b.id, b]))
    heights = terrainHeights.heights
    stride = terrainHeights.stride

    for (let r = 0; r < cells; r++) {
      for (let c = 0; c < cells; c++) {
        const id = terrainHeights.ids[(r + pad) * stride + (c + pad)]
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
  const tmpColor = new THREE.Color()

  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const hr = r + pad
      const hc = c + pad
      const h = heights[hr * stride + hc]
      const hLeft = heights[hr * stride + (hc - 1)]
      const hRight = heights[hr * stride + (hc + 1)]
      const hNorth = heights[(hr - 1) * stride + hc]
      const hSouth = heights[(hr + 1) * stride + hc]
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

      const skirtDrop = lod > 1 ? 32 : 16
      const hLeftBound = c === 0 ? Math.min(hLeft, h - skirtDrop) : hLeft
      const hRightBound = c === cells - 1 ? Math.min(hRight, h - skirtDrop) : hRight
      const hNorthBound = r === 0 ? Math.min(hNorth, h - skirtDrop) : hNorth
      const hSouthBound = r === cells - 1 ? Math.min(hSouth, h - skirtDrop) : hSouth

      if (h > hLeftBound) {
        pushQuad(
          positions, normals, uvs, colors,
          [x0, hLeftBound, z0], [x0, hLeftBound, z1], [x0, h, z1], [x0, h, z0],
          [-1, 0, 0],
          block.sideTile,
          sideTint,
          0.84,
        )
      }
      if (h > hRightBound) {
        pushQuad(
          positions, normals, uvs, colors,
          [x1, hRightBound, z1], [x1, hRightBound, z0], [x1, h, z0], [x1, h, z1],
          [1, 0, 0],
          block.sideTile,
          sideTint,
          0.84,
        )
      }
      if (h > hNorthBound) {
        pushQuad(
          positions, normals, uvs, colors,
          [x1, hNorthBound, z0], [x0, hNorthBound, z0], [x0, h, z0], [x1, h, z0],
          [0, 0, -1],
          block.sideTile,
          sideTint,
          0.90,
        )
      }
      if (h > hSouthBound) {
        pushQuad(
          positions, normals, uvs, colors,
          [x0, hSouthBound, z1], [x1, hSouthBound, z1], [x1, h, z1], [x0, h, z1],
          [0, 0, 1],
          block.sideTile,
          sideTint,
          0.78,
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
  mesh.receiveShadow = true
  mesh.userData.chunkData = { cx, cz, lod, chunkWorldSize, originX, originZ }
  group.add(mesh)

  return { group, chunkWorldSize, heights: new Float32Array(heights), biomeNames, blockLabels }
}

async function buildApproxMeshChunk(params: {
  cx: number
  cz: number
  lod: ChunkLod
  seed: string
  edition: Edition
  version: string
  dimension: Dimension
  biomeY: number
  terrainMaterial: THREE.Material
}): Promise<{
  group: THREE.Group
  chunkWorldSize: number
  heights: Float32Array
  biomeNames: string[]
  blockLabels: string[]
}> {
  const { cx, cz, lod, seed, edition, version, dimension, biomeY, terrainMaterial } = params
  const chunkWorldSize = lod === 8 ? 64 : lod === 4 ? 32 : CHUNK_SIZE
  const cells = chunkWorldSize / lod
  const verts = cells + 1
  const originX = cx * chunkWorldSize
  const originZ = cz * chunkWorldSize
  const sampler = createElevationSampler(seed, dimension)

  const blurRadius = lod === 1 ? 3 : lod === 2 ? 2 : 1
  const pad = edition === 'Java' ? 1 : blurRadius + 1
  const sampleSize = cells + pad * 2
  let heights: Float32Array | Int16Array
  let stride = sampleSize
  const biomeNames = new Array<string>(cells * cells)
  const blockLabels = new Array<string>(cells * cells)
  const vertColors = new Array<string>(verts * verts)

  if (edition === 'Java') {
    const config = javaConfig(seed, version, dimension)
    const terrainHeights = await getJavaTerrainHeights(config, { cx, cz, lod, y: biomeY })
    const byId = new Map(terrainHeights.biomes.map(b => [b.id, b]))
    heights = terrainHeights.heights
    stride = terrainHeights.stride

    for (let vr = 0; vr < verts; vr++) {
      for (let vc = 0; vc < verts; vc++) {
        const id = terrainHeights.ids[(vr + 1) * stride + (vc + 1)]
        const biome = byId.get(id)
        const name = biome?.name ?? 'Plains'
        vertColors[vr * verts + vc] = biome?.color ?? '#79a85b'
        if (vr < cells && vc < cells) {
          biomeNames[vr * cells + vc] = name
          blockLabels[vr * cells + vc] = 'Mesh'
        }
      }
    }
  } else {
    const rawSize = verts + pad * 2
    const rawHeights = new Float32Array(rawSize * rawSize)
    const catCache = new Map<string, number>()
    for (let r = 0; r < rawSize; r++) {
      const wz = originZ + (r - pad) * lod
      for (let c = 0; c < rawSize; c++) {
        const wx = originX + (c - pad) * lod
        const biome = getBiome(seed, edition, dimension, wx, wz)
        let cat = catCache.get(biome.name)
        if (cat === undefined) {
          cat = getBiomeElevationCategory(biome.name)
          catCache.set(biome.name, cat)
        }
        rawHeights[r * rawSize + c] = sampler(wx, wz, cat)
        if (r >= pad && r < pad + verts && c >= pad && c < pad + verts) {
          const vr = r - pad
          const vc = c - pad
          vertColors[vr * verts + vc] = biome.color
          if (vr < cells && vc < cells) {
            biomeNames[vr * cells + vc] = biome.name
            blockLabels[vr * cells + vc] = 'Mesh'
          }
        }
      }
    }
    heights = smoothHeightGrid(rawHeights, rawSize, blurRadius)
    stride = rawSize
  }

  const skirtVerts = verts * 4
  const positions = new Float32Array((verts * verts + skirtVerts) * 3)
  const normals = new Float32Array((verts * verts + skirtVerts) * 3)
  const colors = new Float32Array((verts * verts + skirtVerts) * 3)
  const tmpColor = new THREE.Color()
  const rockColor = new THREE.Color('#787d82')
  const snowColor = new THREE.Color('#eef4f8')
  const sandColor = new THREE.Color('#d7ca8e')
  const deepColor = new THREE.Color('#28465e')

  for (let r = 0; r < verts; r++) {
    for (let c = 0; c < verts; c++) {
      const vIdx = r * verts + c
      const hr = r + (edition === 'Java' ? 1 : pad)
      const hc = c + (edition === 'Java' ? 1 : pad)
      const h = heights[hr * stride + hc]
      const hL = heights[hr * stride + Math.max(0, hc - 1)]
      const hR = heights[hr * stride + Math.min(stride - 1, hc + 1)]
      const hU = heights[Math.max(0, hr - 1) * stride + hc]
      const hD = heights[Math.min(stride - 1, hr + 1) * stride + hc]
      const slope = Math.max(Math.abs(hL - hR), Math.abs(hU - hD)) / (lod * 2)

      positions[vIdx * 3] = originX + c * lod
      positions[vIdx * 3 + 1] = h
      positions[vIdx * 3 + 2] = originZ + r * lod

      const nx = hL - hR
      const ny = lod * 2
      const nz = hU - hD
      const invLen = 1 / Math.hypot(nx, ny, nz)
      normals[vIdx * 3] = nx * invLen
      normals[vIdx * 3 + 1] = ny * invLen
      normals[vIdx * 3 + 2] = nz * invLen

      tmpColor.set(vertColors[vIdx] ?? '#79a85b')
      if (dimension === 'Overworld') {
        if (h < 62) {
          const depthT = Math.min(1, (62 - h) / 26)
          tmpColor.lerp(sandColor, 0.35).lerp(deepColor, depthT * 0.75)
        } else if (h >= 134) {
          tmpColor.lerp(snowColor, Math.min(1, (h - 134) / 24))
        } else if (slope >= 1.6) {
          tmpColor.lerp(rockColor, Math.min(0.9, (slope - 1.6) / 2.2))
        } else {
          const elevBoost = 0.92 + Math.min(0.18, Math.max(-0.08, (h - 63) / 240))
          tmpColor.multiplyScalar(elevBoost)
        }
      }

      colors[vIdx * 3] = tmpColor.r
      colors[vIdx * 3 + 1] = tmpColor.g
      colors[vIdx * 3 + 2] = tmpColor.b
    }
  }

  const indices: number[] = []
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const a = r * verts + c
      const b = a + 1
      const d = (r + 1) * verts + c
      const e = d + 1
      indices.push(a, d, b, b, d, e)
    }
  }

  // Add perimeter skirt vertices to seal T-junctions between LOD 1 / LOD 2 / LOD 4 meshes
  const skirtDepth = 24
  let nextSkirt = verts * verts
  const addSkirtEdge = (edgeIndices: number[], flip: boolean) => {
    const base = nextSkirt
    for (let i = 0; i < edgeIndices.length; i++) {
      const src = edgeIndices[i]
      positions[nextSkirt * 3] = positions[src * 3]
      positions[nextSkirt * 3 + 1] = positions[src * 3 + 1] - skirtDepth
      positions[nextSkirt * 3 + 2] = positions[src * 3 + 2]
      normals[nextSkirt * 3] = normals[src * 3]
      normals[nextSkirt * 3 + 1] = normals[src * 3 + 1]
      normals[nextSkirt * 3 + 2] = normals[src * 3 + 2]
      colors[nextSkirt * 3] = colors[src * 3] * 0.85
      colors[nextSkirt * 3 + 1] = colors[src * 3 + 1] * 0.85
      colors[nextSkirt * 3 + 2] = colors[src * 3 + 2] * 0.85
      nextSkirt++
    }
    for (let i = 0; i < edgeIndices.length - 1; i++) {
      const topA = edgeIndices[i]
      const topB = edgeIndices[i + 1]
      const botA = base + i
      const botB = base + i + 1
      if (flip) indices.push(topA, botA, topB, topB, botA, botB)
      else indices.push(topA, topB, botA, topB, botB, botA)
    }
  }

  const northEdge = Array.from({ length: verts }, (_, c) => c)
  const southEdge = Array.from({ length: verts }, (_, c) => (verts - 1) * verts + c)
  const westEdge = Array.from({ length: verts }, (_, r) => r * verts)
  const eastEdge = Array.from({ length: verts }, (_, r) => r * verts + (verts - 1))
  addSkirtEdge(northEdge, false)
  addSkirtEdge(southEdge, true)
  addSkirtEdge(westEdge, true)
  addSkirtEdge(eastEdge, false)

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.setIndex(indices)

  const mesh = new THREE.Mesh(geometry, terrainMaterial)
  mesh.receiveShadow = true
  mesh.userData.chunkData = { cx, cz, lod, chunkWorldSize, originX, originZ }

  const group = new THREE.Group()
  group.add(mesh)
  return { group, chunkWorldSize, heights: new Float32Array(heights), biomeNames, blockLabels }
}
