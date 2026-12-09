import { create } from 'zustand'
import type { Dimension, Edition, MapPosition, Structure, ViewMode } from '../types/world'

interface WorldState {
  seed: string
  edition: Edition
  version: string
  dimension: Dimension
  viewMode: ViewMode
  position: MapPosition
  selectedStructure: Structure | null
  enabledBiomes: Set<string>
  enabledStructures: Set<string>
  terrainMode: 'realistic' | 'voxel' | 'biome' | 'height' | 'wireframe'
  sidebarOpen: boolean
  setSeed: (seed: string) => void
  setEdition: (edition: Edition) => void
  setVersion: (version: string) => void
  setDimension: (dimension: Dimension) => void
  setViewMode: (mode: ViewMode) => void
  setPosition: (position: Partial<MapPosition>) => void
  setSelectedStructure: (structure: Structure | null) => void
  toggleBiome: (name: string) => void
  toggleStructure: (name: string) => void
  setTerrainMode: (mode: WorldState['terrainMode']) => void
  setSidebarOpen: (open: boolean) => void
}

export const useWorldStore = create<WorldState>((set) => ({
  seed: '-4838405',
  edition: 'Java',
  version: '1.21.4',
  dimension: 'Overworld',
  viewMode: '2D',
  position: { x: 0, z: 0, zoom: 1 },
  selectedStructure: null,
  enabledBiomes: new Set(),
  enabledStructures: new Set(),
  terrainMode: 'realistic',
  sidebarOpen: true,
  setSeed: (seed) => set({ seed }),
  setEdition: (edition) => set({ edition }),
  setVersion: (version) => set({ version }),
  setDimension: (dimension) => set({ dimension }),
  setViewMode: (viewMode) => set({ viewMode }),
  setPosition: (position) => set(state => ({ position: { ...state.position, ...position } })),
  setSelectedStructure: (selectedStructure) => set({ selectedStructure }),
  toggleBiome: (name) => set(state => {
    const next = new Set(state.enabledBiomes)
    next.has(name) ? next.delete(name) : next.add(name)
    return { enabledBiomes: next }
  }),
  toggleStructure: (name) => set(state => {
    const next = new Set(state.enabledStructures)
    next.has(name) ? next.delete(name) : next.add(name)
    return { enabledStructures: next }
  }),
  setTerrainMode: (terrainMode) => set({ terrainMode }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
}))
