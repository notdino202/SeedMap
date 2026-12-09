import { useEffect, useRef, useState } from 'react'
import { useWorldStore } from '../../store/worldStore'
import {
  createElevationSampler,
  generateStructures,
  getBiome,
  getBiomeElevation,
  getBiomeElevationCategory,
} from '../../engine/worldGeneration'
import { getJavaBiomeGrid, getJavaStructures, javaConfig } from '../../engine/javaGeneration'
import {
  getJavaStrongholdRings,
  isJavaSlimeChunk,
  isStructureVisibleAtScale,
  parseJavaSeedSigned,
} from '../../engine/minecraftFeatures'
import type { Dimension, Edition, Structure } from '../../types/world'
import { drawStructureIcon, getStructureIconSvg } from '../../engine/structureIcons'
import {
  getTileGridSize,
  getTileWorldSize,
  getZoomTier,
  makeTileKey,
  TILE_PX,
  TileCache,
} from './tileCache'

interface Map2DProps {
  showGrid: boolean
  javaReady: boolean
  onGenerationError: (message: string) => void
}

const WORLD_BORDER = 30_000_000
const MAX_JAVA_STRUCTURE_RADIUS = 10_000
const MAX_CONCURRENT_TILES = 4

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex
  const value = Number.parseInt(clean, 16)
  if (Number.isNaN(value)) return [56, 86, 107]
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function elevationToRgb(height: number): [number, number, number] {
  if (height < 48) return [28, 72, 138]
  if (height < 63) return [58, 134, 178]
  if (height < 76) return [104, 168, 92]
  if (height < 96) return [188, 174, 96]
  if (height < 130) return [156, 114, 78]
  if (height < 170) return [168, 162, 158]
  return [238, 244, 248]
}

function formatScaleBar(zoom: number): { blocks: number; label: string; widthPx: number; pxLabel: string } {
  const pixelsPerBlock = 1.5 * zoom
  const targetPx = 72
  const rawBlocks = targetPx / pixelsPerBlock
  const magnitude = Math.pow(10, Math.floor(Math.log10(Math.max(1, rawBlocks))))
  const normalized = rawBlocks / magnitude
  const niceFactor = normalized >= 5 ? 5 : normalized >= 2 ? 2 : 1
  const blocks = Math.max(1, Math.round(niceFactor * magnitude))
  const metersPerPx = 1 / pixelsPerBlock
  const pxLabel = metersPerPx >= 10
    ? `1px = ${Math.round(metersPerPx).toLocaleString()}m`
    : metersPerPx >= 1
      ? `1px = ${metersPerPx.toFixed(1)}m`
      : `${pixelsPerBlock.toFixed(1)}px = 1m`
  return {
    blocks,
    label: `${blocks.toLocaleString()} block${blocks === 1 ? '' : 's'}`,
    widthPx: Math.max(24, Math.min(140, Math.round(blocks * pixelsPerBlock))),
    pxLabel,
  }
}

function pickRulerStep(pixelsPerBlock: number): number {
  const targetPx = 110
  const raw = targetPx / pixelsPerBlock
  return Math.pow(2, Math.max(4, Math.ceil(Math.log2(Math.max(16, raw)))))
}

export function Map2D({ showGrid, javaReady, onGenerationError }: Map2DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const chipRef = useRef<HTMLDivElement>(null)
  const tileCacheRef = useRef(new TileCache())
  const pendingTilesRef = useRef(new Set<string>())
  const queuedTilesRef = useRef<Array<{
    key: string
    configKey: string
    tier: number
    tx: number
    tz: number
    originX: number
    originZ: number
    tileWorldSize: number
    distSq: number
  }>>([])
  const activeTileWorkersRef = useRef(0)
  const structureCacheRef = useRef<{
    configKey: string
    centerX: number
    centerZ: number
    radius: number
    structures: Structure[]
  } | null>(null)
  const structureFetchKeyRef = useRef('')
  const structuresRef = useRef<Structure[]>([])
  const dragRef = useRef<{ x: number; y: number } | null>(null)
  const dragMovedRef = useRef(false)
  const pendingPanRef = useRef<{ dx: number; dy: number; rafId: number | null }>({ dx: 0, dy: 0, rafId: null })
  const repaintRef = useRef<() => void>(() => {})
  const mountedRef = useRef(true)
  const [copiedTp, setCopiedTp] = useState(false)

  const state = useWorldStore()
  const latestRef = useRef({
    seed: state.seed,
    edition: state.edition as Edition,
    version: state.version,
    dimension: state.dimension as Dimension,
    position: state.position,
    enabledStructures: state.enabledStructures,
    enabledBiomes: state.enabledBiomes,
    map2dMode: state.map2dMode,
    biomeY: state.biomeY,
    showSlimeChunks: state.showSlimeChunks,
    selectedStructure: state.selectedStructure,
    showGrid,
    javaReady,
  })
  latestRef.current = {
    seed: state.seed,
    edition: state.edition,
    version: state.version,
    dimension: state.dimension,
    position: state.position,
    enabledStructures: state.enabledStructures,
    enabledBiomes: state.enabledBiomes,
    map2dMode: state.map2dMode,
    biomeY: state.biomeY,
    showSlimeChunks: state.showSlimeChunks,
    selectedStructure: state.selectedStructure,
    showGrid,
    javaReady,
  }

  useEffect(() => {
    mountedRef.current = true
    const pan = pendingPanRef.current
    return () => {
      mountedRef.current = false
      if (pan.rafId !== null) cancelAnimationFrame(pan.rafId)
    }
  }, [])

  useEffect(() => {
    setCopiedTp(false)
  }, [state.selectedStructure?.id])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const rect = canvas.getBoundingClientRect()
    const width = rect.width
    const height = rect.height
    if (width <= 0 || height <= 0) return

    const dpr = window.devicePixelRatio || 1
    const targetWidth = Math.round(width * dpr)
    const targetHeight = Math.round(height * dpr)
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth
      canvas.height = targetHeight
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const getTileConfigKey = (s: typeof latestRef.current) =>
      `${s.seed}|${s.edition}|${s.version}|${s.dimension}|${s.biomeY}|${s.map2dMode}|${Array.from(s.enabledBiomes).sort().join(',')}`

    const getWorldConfigKey = (s: typeof latestRef.current) =>
      `${s.seed}|${s.edition}|${s.version}|${s.dimension}`

    const renderFrame = () => {
      const snap = latestRef.current
      const configKey = getTileConfigKey(snap)
      const zoom = snap.position.zoom
      const pixelsPerBlock = 1.5 * zoom
      const tier = getZoomTier(pixelsPerBlock)
      const tileWorldSize = getTileWorldSize(tier)
      const startX = snap.position.x - width / 2 / pixelsPerBlock
      const startZ = snap.position.z - height / 2 / pixelsPerBlock
      const endX = startX + width / pixelsPerBlock
      const endZ = startZ + height / pixelsPerBlock

      ctx.fillStyle = '#0d151c'
      ctx.fillRect(0, 0, width, height)
      ctx.imageSmoothingEnabled = false

      const minTx = Math.floor(startX / tileWorldSize)
      const maxTx = Math.floor(endX / tileWorldSize)
      const minTz = Math.floor(startZ / tileWorldSize)
      const maxTz = Math.floor(endZ / tileWorldSize)
      const centerTx = snap.position.x / tileWorldSize
      const centerTz = snap.position.z / tileWorldSize

      const cache = tileCacheRef.current
      const missingTiles: typeof queuedTilesRef.current = []

      for (let tz = minTz; tz <= maxTz; tz++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          const originX = tx * tileWorldSize
          const originZ = tz * tileWorldSize
          if (
            originX + tileWorldSize <= -WORLD_BORDER ||
            originX >= WORLD_BORDER ||
            originZ + tileWorldSize <= -WORLD_BORDER ||
            originZ >= WORLD_BORDER
          ) {
            continue
          }

          const screenX = (originX - startX) * pixelsPerBlock
          const screenY = (originZ - startZ) * pixelsPerBlock
          const screenSize = tileWorldSize * pixelsPerBlock
          const key = makeTileKey(configKey, tier, tx, tz)
          const cached = cache.get(key)

          if (cached) {
            ctx.drawImage(
              cached.canvas,
              Math.floor(screenX),
              Math.floor(screenY),
              Math.ceil(screenX + screenSize) - Math.floor(screenX),
              Math.ceil(screenY + screenSize) - Math.floor(screenY),
            )
          } else {
            const ancestor = cache.findAncestor(configKey, tier, tx, tz)
            if (ancestor) {
              ctx.drawImage(
                ancestor.tile.canvas,
                ancestor.sx,
                ancestor.sy,
                ancestor.sw,
                ancestor.sh,
                Math.floor(screenX),
                Math.floor(screenY),
                Math.ceil(screenX + screenSize) - Math.floor(screenX),
                Math.ceil(screenY + screenSize) - Math.floor(screenY),
              )
            }
            if ((snap.edition === 'Bedrock' || snap.javaReady) && !pendingTilesRef.current.has(key)) {
              const distSq = (tx + 0.5 - centerTx) ** 2 + (tz + 0.5 - centerTz) ** 2
              missingTiles.push({ key, configKey, tier, tx, tz, originX, originZ, tileWorldSize, distSq })
            }
          }
        }
      }

      if (missingTiles.length > 0) {
        missingTiles.sort((a, b) => a.distSq - b.distSq)
        queuedTilesRef.current = [
          ...missingTiles,
          ...queuedTilesRef.current.filter(item => item.configKey === configKey && !missingTiles.some(m => m.key === item.key)),
        ]
        pumpTileQueue()
      }

      // Slime chunks overlay (Java Overworld when zoomed in)
      if (snap.showSlimeChunks && snap.edition === 'Java' && snap.dimension === 'Overworld' && pixelsPerBlock >= 1.2) {
        const seedSigned = parseJavaSeedSigned(snap.seed)
        const minCx = Math.floor(startX / 16)
        const maxCx = Math.floor(endX / 16)
        const minCz = Math.floor(startZ / 16)
        const maxCz = Math.floor(endZ / 16)
        const chunkPx = 16 * pixelsPerBlock
        ctx.fillStyle = 'rgba(46, 204, 64, 0.28)'
        ctx.strokeStyle = 'rgba(132, 255, 146, 0.52)'
        ctx.lineWidth = 1
        for (let cz = minCz; cz <= maxCz; cz++) {
          for (let cx = minCx; cx <= maxCx; cx++) {
            if (!isJavaSlimeChunk(seedSigned, cx, cz)) continue
            const sx = (cx * 16 - startX) * pixelsPerBlock
            const sz = (cz * 16 - startZ) * pixelsPerBlock
            ctx.fillRect(sx, sz, chunkPx, chunkPx)
            if (chunkPx >= 12) ctx.strokeRect(sx + 0.5, sz + 0.5, chunkPx - 1, chunkPx - 1)
          }
        }
      }

      // Chunk / Region grid lines
      const gridStepBlocks = pickRulerStep(pixelsPerBlock)
      if (snap.showGrid) {
        ctx.strokeStyle = 'rgba(255,255,255,0.10)'
        ctx.lineWidth = 1
        const firstGridX = Math.floor(startX / gridStepBlocks) * gridStepBlocks
        const firstGridZ = Math.floor(startZ / gridStepBlocks) * gridStepBlocks
        for (let wx = firstGridX; wx <= endX; wx += gridStepBlocks) {
          const sx = Math.round((wx - startX) * pixelsPerBlock) + 0.5
          ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, height); ctx.stroke()
        }
        for (let wz = firstGridZ; wz <= endZ; wz += gridStepBlocks) {
          const sz = Math.round((wz - startZ) * pixelsPerBlock) + 0.5
          ctx.beginPath(); ctx.moveTo(0, sz); ctx.lineTo(width, sz); ctx.stroke()
        }
        if (startX <= 0 && endX >= 0) {
          const ox = Math.round((0 - startX) * pixelsPerBlock) + 0.5
          ctx.strokeStyle = 'rgba(255,255,255,0.28)'
          ctx.beginPath(); ctx.moveTo(ox, 0); ctx.lineTo(ox, height); ctx.stroke()
        }
        if (startZ <= 0 && endZ >= 0) {
          const oz = Math.round((0 - startZ) * pixelsPerBlock) + 0.5
          ctx.strokeStyle = 'rgba(255,255,255,0.28)'
          ctx.beginPath(); ctx.moveTo(0, oz); ctx.lineTo(width, oz); ctx.stroke()
        }
      }

      // Structure icons with per-structure rarity zoom thresholds
      const scaleInfo = formatScaleBar(zoom)
      for (const structure of structuresRef.current) {
        if (snap.enabledStructures.size && !snap.enabledStructures.has(structure.type)) continue
        if (!isStructureVisibleAtScale(structure.type, scaleInfo.blocks)) continue
        const sx = width / 2 + (structure.x - snap.position.x) * pixelsPerBlock
        const sz = height / 2 + (structure.z - snap.position.z) * pixelsPerBlock
        if (sx < -16 || sz < -16 || sx > width + 16 || sz > height + 16) continue
        if (snap.selectedStructure?.id === structure.id) {
          ctx.save()
          ctx.strokeStyle = '#ffffff'
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.arc(sx, sz, 13, 0, Math.PI * 2)
          ctx.stroke()
          ctx.restore()
        }
        drawStructureIcon(ctx, structure.type, sx - 9, sz - 9, 18)
      }

      // Top & Left Coordinate Rulers
      const rulerStep = gridStepBlocks
      const topBarH = 20
      const leftBarW = 46
      ctx.fillStyle = 'rgba(13, 21, 28, 0.78)'
      ctx.fillRect(0, 0, width, topBarH)
      ctx.fillRect(0, topBarH, leftBarW, height - topBarH)

      ctx.font = '600 10px "DM Mono", monospace'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#d7ecf2'

      const firstRx = Math.ceil(startX / rulerStep) * rulerStep
      ctx.textAlign = 'center'
      for (let wx = firstRx; wx <= endX; wx += rulerStep) {
        const sx = (wx - startX) * pixelsPerBlock
        if (sx < leftBarW + 16 || sx > width - 16) continue
        ctx.fillText(wx.toLocaleString(), sx, topBarH / 2)
      }

      const firstRz = Math.ceil(startZ / rulerStep) * rulerStep
      ctx.textAlign = 'right'
      for (let wz = firstRz; wz <= endZ; wz += rulerStep) {
        const sz = (wz - startZ) * pixelsPerBlock
        if (sz < topBarH + 12 || sz > height - 12) continue
        ctx.fillText(wz.toLocaleString(), leftBarW - 6, sz)
      }

      ctx.fillStyle = '#72cdbf'
      ctx.textAlign = 'center'
      ctx.fillText('X,Z', leftBarW / 2, topBarH / 2)
    }

    const buildTile = async (job: typeof queuedTilesRef.current[number]) => {
      const snap = latestRef.current
      if (getTileConfigKey(snap) !== job.configKey) return

      const cols = getTileGridSize(job.tileWorldSize)
      const rows = cols
      const worldStep = job.tileWorldSize / cols
      const clampedLeft = Math.max(-WORLD_BORDER, Math.floor(job.originX))
      const clampedRight = Math.min(WORLD_BORDER, Math.ceil(job.originX + job.tileWorldSize))
      const clampedTop = Math.max(-WORLD_BORDER, Math.floor(job.originZ))
      const clampedBottom = Math.min(WORLD_BORDER, Math.ceil(job.originZ + job.tileWorldSize))
      if (clampedLeft >= clampedRight || clampedTop >= clampedBottom) return

      const supersample = worldStep >= 64 ? 2 : 1
      const scale: 1 | 4 = worldStep >= 4 ? 4 : 1

      let ids: Uint8Array | null = null
      let biomeById: Map<number, { id: number; name: string; color: string }> | null = null
      const tileCanvas = document.createElement('canvas')
      tileCanvas.width = TILE_PX
      tileCanvas.height = TILE_PX
      const tileCtx = tileCanvas.getContext('2d')
      if (!tileCtx) return

      const gridCanvas = document.createElement('canvas')
      gridCanvas.width = cols
      gridCanvas.height = rows
      const gridCtx = gridCanvas.getContext('2d')
      if (!gridCtx) return
      const imageData = gridCtx.createImageData(cols, rows)
      const data = imageData.data

      const elevationSampler = snap.map2dMode !== 'biomes'
        ? createElevationSampler(snap.seed, snap.dimension)
        : null
      const hasBiomeFilter = snap.enabledBiomes.size > 0

      if (snap.edition === 'Java') {
        const config = javaConfig(snap.seed, snap.version, snap.dimension)
        const biomeGrid = await getJavaBiomeGrid(config, {
          originX: clampedLeft,
          originZ: clampedTop,
          columns: cols,
          rows,
          stepX: Math.max(1e-6, (clampedRight - clampedLeft) / cols),
          stepZ: Math.max(1e-6, (clampedBottom - clampedTop) / rows),
          y: snap.biomeY,
          scale,
          supersample,
        })
        if (!mountedRef.current || getTileConfigKey(latestRef.current) !== job.configKey) return
        ids = biomeGrid.ids
        biomeById = new Map(biomeGrid.biomes.map(b => [b.id, b]))

        const rgbTable = new Uint8Array(256 * 3)
        rgbTable.fill(56)
        const catTable = new Uint8Array(256)
        catTable.fill(8)
        const dimTable = new Uint8Array(256)
        if (hasBiomeFilter) dimTable.fill(1)

        for (const biome of biomeGrid.biomes) {
          const [r, g, b] = hexToRgb(biome.color)
          const off = biome.id * 3
          rgbTable[off] = r
          rgbTable[off + 1] = g
          rgbTable[off + 2] = b
          catTable[biome.id] = getBiomeElevationCategory(biome.name)
          if (hasBiomeFilter && snap.enabledBiomes.has(biome.name)) dimTable[biome.id] = 0
        }

        const stepX = (clampedRight - clampedLeft) / cols
        const stepZ = (clampedBottom - clampedTop) / rows
        const heights = elevationSampler ? new Float32Array((cols + 2) * (rows + 2)) : null
        if (heights && elevationSampler) {
          for (let r = -1; r <= rows; r++) {
            const wz = Math.floor(clampedTop + (r + 0.5) * stepZ)
            const clampedR = Math.max(0, Math.min(rows - 1, r))
            for (let c = -1; c <= cols; c++) {
              const wx = Math.floor(clampedLeft + (c + 0.5) * stepX)
              const clampedC = Math.max(0, Math.min(cols - 1, c))
              const id = ids[clampedR * cols + clampedC]
              heights[(r + 1) * (cols + 2) + (c + 1)] = elevationSampler(wx, wz, catTable[id])
            }
          }
        }

        const shadeScale = Math.max(1, stepX)
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const idx = r * cols + c
            const id = ids[idx]
            const rgbOff = id * 3
            let red = rgbTable[rgbOff]
            let green = rgbTable[rgbOff + 1]
            let blue = rgbTable[rgbOff + 2]

            if (heights) {
              const hr = r + 1
              const hc = c + 1
              const h = heights[hr * (cols + 2) + hc]
              if (snap.map2dMode === 'heightmap') {
                ;[red, green, blue] = elevationToRgb(h)
              }
              const left = heights[hr * (cols + 2) + (hc - 1)]
              const right = heights[hr * (cols + 2) + (hc + 1)]
              const up = heights[(hr - 1) * (cols + 2) + hc]
              const down = heights[(hr + 1) * (cols + 2) + hc]
              const slope = ((left - right) + (up - down)) / (shadeScale * 1.4)
              const shade = Math.max(0.74, Math.min(1.22, 1 + slope * 0.28))
              red = Math.min(255, Math.max(0, Math.round(red * shade)))
              green = Math.min(255, Math.max(0, Math.round(green * shade)))
              blue = Math.min(255, Math.max(0, Math.round(blue * shade)))
            }

            if (hasBiomeFilter && dimTable[id]) {
              red = Math.round(red * 0.25 + 12)
              green = Math.round(green * 0.25 + 16)
              blue = Math.round(blue * 0.25 + 22)
            }

            const out = idx * 4
            data[out] = red
            data[out + 1] = green
            data[out + 2] = blue
            data[out + 3] = 255
          }
        }
      } else {
        const rgbCache = new Map<string, [number, number, number]>()
        const catCache = new Map<string, number>()
        const heights = elevationSampler ? new Float32Array((cols + 2) * (rows + 2)) : null
        const cats = new Uint8Array(cols * rows)

        for (let r = 0; r < rows; r++) {
          const wz = Math.floor(job.originZ + (r + 0.5) * worldStep)
          for (let c = 0; c < cols; c++) {
            const idx = r * cols + c
            const wx = Math.floor(job.originX + (c + 0.5) * worldStep)
            const biome = getBiome(snap.seed, snap.edition, snap.dimension, wx, wz)
            let rgb = rgbCache.get(biome.color)
            if (!rgb) {
              rgb = hexToRgb(biome.color)
              rgbCache.set(biome.color, rgb)
            }
            const out = idx * 4
            data[out] = rgb[0]
            data[out + 1] = rgb[1]
            data[out + 2] = rgb[2]
            data[out + 3] = 255

            let cat = catCache.get(biome.name)
            if (cat === undefined) {
              cat = getBiomeElevationCategory(biome.name)
              catCache.set(biome.name, cat)
            }
            cats[idx] = cat
            if (hasBiomeFilter && !snap.enabledBiomes.has(biome.name)) {
              data[out] = Math.round(rgb[0] * 0.25 + 12)
              data[out + 1] = Math.round(rgb[1] * 0.25 + 16)
              data[out + 2] = Math.round(rgb[2] * 0.25 + 22)
            }
          }
        }

        if (heights && elevationSampler) {
          for (let r = -1; r <= rows; r++) {
            const wz = Math.floor(job.originZ + (r + 0.5) * worldStep)
            const cr = Math.max(0, Math.min(rows - 1, r))
            for (let c = -1; c <= cols; c++) {
              const wx = Math.floor(job.originX + (c + 0.5) * worldStep)
              const cc = Math.max(0, Math.min(cols - 1, c))
              heights[(r + 1) * (cols + 2) + (c + 1)] = elevationSampler(wx, wz, cats[cr * cols + cc])
            }
          }
          const shadeScale = Math.max(1, worldStep)
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const idx = r * cols + c
              const out = idx * 4
              const hr = r + 1
              const hc = c + 1
              let red = data[out]
              let green = data[out + 1]
              let blue = data[out + 2]
              if (snap.map2dMode === 'heightmap') {
                ;[red, green, blue] = elevationToRgb(heights[hr * (cols + 2) + hc])
              }
              const left = heights[hr * (cols + 2) + (hc - 1)]
              const right = heights[hr * (cols + 2) + (hc + 1)]
              const up = heights[(hr - 1) * (cols + 2) + hc]
              const down = heights[(hr + 1) * (cols + 2) + hc]
              const slope = ((left - right) + (up - down)) / (shadeScale * 1.4)
              const shade = Math.max(0.74, Math.min(1.22, 1 + slope * 0.28))
              data[out] = Math.min(255, Math.max(0, Math.round(red * shade)))
              data[out + 1] = Math.min(255, Math.max(0, Math.round(green * shade)))
              data[out + 2] = Math.min(255, Math.max(0, Math.round(blue * shade)))
            }
          }
        }
      }

      gridCtx.putImageData(imageData, 0, 0)
      tileCtx.fillStyle = '#0d151c'
      tileCtx.fillRect(0, 0, TILE_PX, TILE_PX)
      tileCtx.imageSmoothingEnabled = false
      const dx = ((clampedLeft - job.originX) / job.tileWorldSize) * TILE_PX
      const dy = ((clampedTop - job.originZ) / job.tileWorldSize) * TILE_PX
      const dw = ((clampedRight - clampedLeft) / job.tileWorldSize) * TILE_PX
      const dh = ((clampedBottom - clampedTop) / job.tileWorldSize) * TILE_PX
      tileCtx.drawImage(gridCanvas, dx, dy, dw, dh)

      tileCacheRef.current.set({
        key: job.key,
        configKey: job.configKey,
        tier: job.tier,
        tx: job.tx,
        tz: job.tz,
        originX: job.originX,
        originZ: job.originZ,
        tileWorldSize: job.tileWorldSize,
        cols,
        rows,
        canvas: tileCanvas,
        ids,
        biomeById,
        lastUsed: 0,
      })

      onGenerationError('')
      if (mountedRef.current && getTileConfigKey(latestRef.current) === job.configKey) {
        repaintRef.current()
      }
    }

    function pumpTileQueue() {
      while (activeTileWorkersRef.current < MAX_CONCURRENT_TILES && queuedTilesRef.current.length > 0) {
        const job = queuedTilesRef.current.shift()!
        const snap = latestRef.current
        if (getTileConfigKey(snap) !== job.configKey) continue
        if (tileCacheRef.current.has(job.key) || pendingTilesRef.current.has(job.key)) continue

        const ppb = 1.5 * snap.position.zoom
        if (getZoomTier(ppb) !== job.tier) continue
        const sX = snap.position.x - width / 2 / ppb
        const sZ = snap.position.z - height / 2 / ppb
        const eX = sX + width / ppb
        const eZ = sZ + height / ppb
        if (
          job.originX + job.tileWorldSize < sX ||
          job.originX > eX ||
          job.originZ + job.tileWorldSize < sZ ||
          job.originZ > eZ
        ) {
          continue
        }

        pendingTilesRef.current.add(job.key)
        activeTileWorkersRef.current++
        void buildTile(job)
          .catch(error => {
            if (mountedRef.current) onGenerationError(error instanceof Error ? error.message : String(error))
          })
          .finally(() => {
            pendingTilesRef.current.delete(job.key)
            activeTileWorkersRef.current = Math.max(0, activeTileWorkersRef.current - 1)
            if (mountedRef.current) pumpTileQueue()
          })
      }
    }

    const syncStructures = async () => {
      const snap = latestRef.current
      const worldKey = getWorldConfigKey(snap)
      const pixelsPerBlock = 1.5 * snap.position.zoom
      const visibleRadius = Math.max(width, height) / (2 * pixelsPerBlock) + 64
      const clampedCenterX = Math.max(-WORLD_BORDER, Math.min(WORLD_BORDER, Math.round(snap.position.x)))
      const clampedCenterZ = Math.max(-WORLD_BORDER, Math.min(WORLD_BORDER, Math.round(snap.position.z)))

      const cached = structureCacheRef.current
      if (
        cached &&
        cached.configKey === worldKey &&
        Math.abs(clampedCenterX - cached.centerX) + Math.min(visibleRadius, MAX_JAVA_STRUCTURE_RADIUS) <= cached.radius &&
        Math.abs(clampedCenterZ - cached.centerZ) + Math.min(visibleRadius, MAX_JAVA_STRUCTURE_RADIUS) <= cached.radius
      ) {
        structuresRef.current = cached.structures
        return
      }

      if (snap.edition === 'Java') {
        if (!snap.javaReady) return
        const fetchKey = `${worldKey}|${Math.round(clampedCenterX / 512)}|${Math.round(clampedCenterZ / 512)}|${Math.round(Math.min(visibleRadius, MAX_JAVA_STRUCTURE_RADIUS))}`
        if (structureFetchKeyRef.current === fetchKey) return
        structureFetchKeyRef.current = fetchKey

        const fetchRadius = Math.min(MAX_JAVA_STRUCTURE_RADIUS, Math.max(visibleRadius * 1.5, 1600))
        const config = javaConfig(snap.seed, snap.version, snap.dimension)
        const regional = await getJavaStructures(config, clampedCenterX, clampedCenterZ, fetchRadius)
        if (!mountedRef.current || getWorldConfigKey(latestRef.current) !== worldKey) return

        let merged = regional
        if (snap.dimension === 'Overworld') {
          const seen = new Set(regional.map(s => s.id))
          const rings = getJavaStrongholdRings(parseJavaSeedSigned(snap.seed))
          merged = [...regional]
          for (const pos of rings) {
            const id = `Overworld-Stronghold-${pos.x}-${pos.z}`
            if (!seen.has(id)) {
              merged.push({
                id,
                name: 'Stronghold',
                type: 'Stronghold',
                x: pos.x,
                z: pos.z,
                dimension: 'Overworld',
              })
            }
          }
        }

        structureCacheRef.current = {
          configKey: worldKey,
          centerX: clampedCenterX,
          centerZ: clampedCenterZ,
          radius: fetchRadius,
          structures: merged,
        }
        structuresRef.current = merged
        repaintRef.current()
      } else {
        const list = generateStructures(snap.seed, snap.dimension, Math.max(2600, Math.min(visibleRadius, MAX_JAVA_STRUCTURE_RADIUS)))
        structureCacheRef.current = {
          configKey: worldKey,
          centerX: clampedCenterX,
          centerZ: clampedCenterZ,
          radius: Math.max(2600, visibleRadius),
          structures: list,
        }
        structuresRef.current = list
        repaintRef.current()
      }
    }

    repaintRef.current = renderFrame
    renderFrame()
    void syncStructures().catch(error => {
      if (mountedRef.current) onGenerationError(error instanceof Error ? error.message : String(error))
    })
  }, [
    state.seed,
    state.edition,
    state.version,
    state.dimension,
    state.position,
    state.enabledStructures,
    state.enabledBiomes,
    state.map2dMode,
    state.biomeY,
    state.showSlimeChunks,
    state.selectedStructure,
    showGrid,
    javaReady,
    onGenerationError,
  ])

  const toWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    const pos = useWorldStore.getState().position
    const pixelsPerBlock = 1.5 * pos.zoom
    return {
      x: Math.round(pos.x + (clientX - rect.left - rect.width / 2) / pixelsPerBlock),
      z: Math.round(pos.z + (clientY - rect.top - rect.height / 2) / pixelsPerBlock),
    }
  }

  const lookupCachedBiome = (wx: number, wz: number): string | null => {
    const snap = latestRef.current
    const configKey = `${snap.seed}|${snap.edition}|${snap.version}|${snap.dimension}|${snap.biomeY}|${snap.map2dMode}|${Array.from(snap.enabledBiomes).sort().join(',')}`
    const pixelsPerBlock = 1.5 * snap.position.zoom
    const tier = getZoomTier(pixelsPerBlock)
    const tileWorldSize = getTileWorldSize(tier)
    const tx = Math.floor(wx / tileWorldSize)
    const tz = Math.floor(wz / tileWorldSize)
    const tile = tileCacheRef.current.get(makeTileKey(configKey, tier, tx, tz))
    if (!tile || !tile.ids || !tile.biomeById) return null
    const col = Math.max(0, Math.min(tile.cols - 1, Math.floor(((wx - tile.originX) / tile.tileWorldSize) * tile.cols)))
    const row = Math.max(0, Math.min(tile.rows - 1, Math.floor(((wz - tile.originZ) / tile.tileWorldSize) * tile.rows)))
    const id = tile.ids[row * tile.cols + col]
    return tile.biomeById.get(id)?.name ?? 'Unknown'
  }

  const onMouseMove = (event: React.MouseEvent) => {
    const world = toWorld(event.clientX, event.clientY)
    const activeDrag = dragRef.current
    if (activeDrag) {
      const dx = event.clientX - activeDrag.x
      const dy = event.clientY - activeDrag.y
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        dragMovedRef.current = true
      }
      dragRef.current = { x: event.clientX, y: event.clientY }
      const pan = pendingPanRef.current
      pan.dx += dx
      pan.dy += dy
      if (pan.rafId === null) {
        pan.rafId = requestAnimationFrame(() => {
          pan.rafId = null
          const cur = useWorldStore.getState().position
          const pixelsPerBlock = 1.5 * cur.zoom
          const moveX = pan.dx
          const moveY = pan.dy
          pan.dx = 0
          pan.dy = 0
          if (moveX !== 0 || moveY !== 0) {
            useWorldStore.getState().setPosition({
              x: cur.x - moveX / pixelsPerBlock,
              z: cur.z - moveY / pixelsPerBlock,
            })
          }
        })
      }
    }

    const biomeName = state.edition === 'Java'
      ? (Math.abs(world.x) > WORLD_BORDER || Math.abs(world.z) > WORLD_BORDER
        ? 'Outside world border'
        : lookupCachedBiome(world.x, world.z) ?? 'Loading…')
      : getBiome(state.seed, state.edition, state.dimension, world.x, world.z).name

    if (chipRef.current) {
      const y = Math.round(getBiomeElevation(state.seed, state.dimension, world.x, world.z, biomeName))
      chipRef.current.textContent = `X ${world.x} · Z ${world.z} · Y ${y} · ${biomeName}`
    }
  }

  const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
    const cur = useWorldStore.getState().position
    const nextZoom = Math.max(1e-6, Math.min(12, cur.zoom * factor))
    if (clientX !== undefined && clientY !== undefined && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect()
      const offsetX = clientX - rect.left - rect.width / 2
      const offsetY = clientY - rect.top - rect.height / 2
      const oldPpb = 1.5 * cur.zoom
      const newPpb = 1.5 * nextZoom
      const worldX = cur.x + offsetX / oldPpb
      const worldZ = cur.z + offsetY / oldPpb
      useWorldStore.getState().setPosition({
        zoom: nextZoom,
        x: worldX - offsetX / newPpb,
        z: worldZ - offsetY / newPpb,
      })
      return
    }
    useWorldStore.getState().setPosition({ zoom: nextZoom })
  }

  const exportMap = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const link = document.createElement('a')
    link.download = `seedmap-${state.seed}.png`
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  const scale = formatScaleBar(state.position.zoom)
  const selected = state.selectedStructure

  return (
    <div className="map2d">
      <canvas
        ref={canvasRef}
        onMouseMove={onMouseMove}
        onMouseLeave={() => { dragRef.current = null }}
        onMouseDown={(event) => {
          dragMovedRef.current = false
          dragRef.current = { x: event.clientX, y: event.clientY }
        }}
        onMouseUp={() => { dragRef.current = null }}
        onWheel={(event) => {
          event.preventDefault()
          zoomAt(event.deltaY > 0 ? 0.85 : 1.18, event.clientX, event.clientY)
        }}
        onClick={(event) => {
          if (dragMovedRef.current) return
          const world = toWorld(event.clientX, event.clientY)
          const visibleStructures = structuresRef.current.filter(
            s => (!state.enabledStructures.size || state.enabledStructures.has(s.type)) &&
              isStructureVisibleAtScale(s.type, scale.blocks),
          )
          const nearest = visibleStructures
            .sort((a, b) => Math.hypot(a.x - world.x, a.z - world.z) - Math.hypot(b.x - world.x, b.z - world.z))[0]
          if (nearest && Math.hypot(nearest.x - world.x, nearest.z - world.z) < 14 / state.position.zoom) {
            state.setSelectedStructure(nearest)
          } else {
            state.setSelectedStructure(null)
          }
        }}
      />
      <div className="map-toolbar vertical">
        <button onClick={() => zoomAt(1.25)} title="Zoom in">+</button>
        <button onClick={() => zoomAt(0.8)} title="Zoom out">−</button>
        <button onClick={() => state.setPosition({ x: 0, z: 0, zoom: 1 })} title="Center origin">⌾</button>
        <button onClick={exportMap} title="Export PNG">⇩</button>
      </div>
      {selected && (
        <div className="structure-popover" role="dialog" aria-label={selected.name}>
          <div className="structure-popover-head">
            <img src={getStructureIconSvg(selected.type)} alt="" />
            <div>
              <strong>{selected.name}</strong>
              <span>{selected.dimension}</span>
            </div>
            <button onClick={() => state.setSelectedStructure(null)} aria-label="Close structure details">×</button>
          </div>
          <div className="structure-popover-meta">
            <div><span>Block</span><b>{selected.x}, {selected.z}</b></div>
            <div><span>Chunk</span><b>{Math.floor(selected.x / 16)}, {Math.floor(selected.z / 16)}</b></div>
            <div><span>From 0,0</span><b>{Math.round(Math.hypot(selected.x, selected.z)).toLocaleString()}m</b></div>
          </div>
          <button
            className="structure-tp-button"
            onClick={async () => {
              await navigator.clipboard?.writeText(`/tp @p ${selected.x} ~ ${selected.z}`)
              setCopiedTp(true)
            }}
          >
            {copiedTp ? 'Copied /tp command!' : `Copy /tp @p ${selected.x} ~ ${selected.z}`}
          </button>
        </div>
      )}
      <div ref={chipRef} className="coordinate-chip">X 0 · Z 0 · Y 63 · Plains</div>
      <div className="scale-indicator">
        <span style={{ width: `${scale.widthPx}px` }} /> {scale.label} · {scale.pxLabel}
      </div>
      <div className="compass">N</div>
    </div>
  )
}
