import type { Dimension, Structure } from '../types/world'

export interface JavaWorldConfig {
  seed: string
  version: string
  dimension: Dimension
}

export interface JavaBiome {
  id: number
  name: string
  color: string
}

export interface JavaGenerationInfo {
  profileLabel: string
  biomes: JavaBiome[]
  structures: string[]
}

export interface JavaBiomeGridRequest {
  originX: number
  originZ: number
  columns: number
  rows: number
  stepX: number
  stepZ: number
  y: number
  scale?: 1 | 4
  supersample?: number
}

export interface JavaBiomeGrid {
  ids: Uint8Array
  columns: number
  rows: number
  biomes: JavaBiome[]
}

export interface JavaStructureRequest {
  centerX: number
  centerZ: number
  radius: number
}

export interface JavaTerrainHeightsRequest {
  cx: number
  cz: number
  lod: 1 | 2 | 4 | 8
  y: number
}

export interface JavaTerrainHeights {
  heights: Int16Array
  stride: number
  ids: Uint8Array
  biomes: JavaBiome[]
}

export interface JavaRequestPayloads {
  initialize: { config: JavaWorldConfig }
  biome: { config: JavaWorldConfig; x: number; y: number; z: number }
  grid: { config: JavaWorldConfig; grid: JavaBiomeGridRequest }
  structures: { config: JavaWorldConfig; search: JavaStructureRequest }
  heights: { config: JavaWorldConfig; terrain: JavaTerrainHeightsRequest }
}

export interface JavaRequestResults {
  initialize: JavaGenerationInfo
  biome: JavaBiome
  grid: JavaBiomeGrid
  structures: Structure[]
  heights: JavaTerrainHeights
}

export type JavaRequestType = keyof JavaRequestPayloads

export type JavaWorkerRequest = {
  [K in JavaRequestType]: {
    id: number
    type: K
    payload: JavaRequestPayloads[K]
  }
}[JavaRequestType]

export type JavaWorkerResponse =
  | { id: number; success: true; result: JavaRequestResults[JavaRequestType] }
  | { id: number; success: false; error: string }
