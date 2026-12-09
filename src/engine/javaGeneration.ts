import type { Dimension, Structure } from '../types/world'
import type {
  JavaBiome,
  JavaBiomeGrid,
  JavaBiomeGridRequest,
  JavaGenerationInfo,
  JavaRequestPayloads,
  JavaRequestResults,
  JavaRequestType,
  JavaTerrainHeights,
  JavaTerrainHeightsRequest,
  JavaWorldConfig,
  JavaWorkerResponse,
} from './javaGenerationTypes'

const POOL_SIZE = typeof navigator !== 'undefined'
  ? Math.min(4, Math.max(2, navigator.hardwareConcurrency || 2))
  : 2

interface WorkerSlot {
  worker: Worker
  pending: Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>
  inFlight: number
}

const slots: WorkerSlot[] = Array.from({ length: POOL_SIZE }, () => {
  const worker = new Worker(new URL('./javaGeneration.worker.ts', import.meta.url), { type: 'module' })
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  const slot: WorkerSlot = { worker, pending, inFlight: 0 }

  worker.addEventListener('message', (event: MessageEvent<JavaWorkerResponse>) => {
    const request = pending.get(event.data.id)
    if (!request) return
    pending.delete(event.data.id)
    slot.inFlight = Math.max(0, slot.inFlight - 1)
    if (event.data.success) request.resolve(event.data.result)
    else request.reject(new Error(event.data.error))
  })

  worker.addEventListener('error', (event) => {
    const error = new Error(event.message || 'The Java generation worker failed.')
    for (const request of pending.values()) request.reject(error)
    pending.clear()
    slot.inFlight = 0
  })

  return slot
})

let nextRequestId = 0

function pickSlot(): WorkerSlot {
  let best = slots[0]
  for (let i = 1; i < slots.length; i++) {
    if (slots[i].inFlight < best.inFlight) best = slots[i]
  }
  return best
}

function requestOnSlot<K extends JavaRequestType>(
  slot: WorkerSlot,
  type: K,
  payload: JavaRequestPayloads[K],
): Promise<JavaRequestResults[K]> {
  const id = nextRequestId++
  slot.inFlight++
  return new Promise((resolve, reject) => {
    slot.pending.set(id, {
      resolve: value => resolve(value as JavaRequestResults[K]),
      reject,
    })
    slot.worker.postMessage({ id, type, payload })
  })
}

function request<K extends JavaRequestType>(
  type: K,
  payload: JavaRequestPayloads[K],
): Promise<JavaRequestResults[K]> {
  return requestOnSlot(pickSlot(), type, payload)
}

export async function initializeJavaGeneration(config: JavaWorldConfig): Promise<JavaGenerationInfo> {
  const results = await Promise.all(slots.map(slot => requestOnSlot(slot, 'initialize', { config })))
  return results[0]
}

export function getJavaBiomeAt(
  config: JavaWorldConfig,
  x: number,
  y: number,
  z: number,
): Promise<JavaBiome> {
  return request('biome', { config, x, y, z })
}

export function getJavaBiomeGrid(
  config: JavaWorldConfig,
  grid: JavaBiomeGridRequest,
): Promise<JavaBiomeGrid> {
  return request('grid', { config, grid })
}

export function getJavaStructures(
  config: JavaWorldConfig,
  centerX: number,
  centerZ: number,
  radius: number,
): Promise<Structure[]> {
  return request('structures', { config, search: { centerX, centerZ, radius } })
}

export function getJavaTerrainHeights(
  config: JavaWorldConfig,
  terrain: JavaTerrainHeightsRequest,
): Promise<JavaTerrainHeights> {
  return request('heights', { config, terrain })
}

export function javaConfig(seed: string, version: string, dimension: Dimension): JavaWorldConfig {
  return { seed, version, dimension }
}
