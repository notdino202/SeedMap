export type Edition = 'Java' | 'Bedrock'
export type Dimension = 'Overworld' | 'Nether' | 'End'
export type ViewMode = '2D' | '3D' | 'Split'

export interface WorldConfig {
  seed: string
  edition: Edition
  version: string
  dimension: Dimension
}

export interface Structure {
  id: string
  name: string
  type: string
  x: number
  z: number
  dimension: Dimension
}

export interface MapPosition {
  x: number
  z: number
  zoom: number
}
