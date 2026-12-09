import { useEffect, useRef, useState } from 'react'
import { useWorldStore } from '../../store/worldStore'
import { generateStructures, getBiome } from '../../engine/worldGeneration'

const structureColors: Record<string, string> = {
  Village: '#e5c07b', 'Desert Temple': '#d3b88c', 'Jungle Temple': '#50a078',
  'Ancient City': '#7d91a8', Stronghold: '#c5c5c5', 'Woodland Mansion': '#9a8170',
  'Ocean Monument': '#65bfc1', 'Trial Chamber': '#a6b5a2', 'Pillager Outpost': '#9b9b78',
  Shipwreck: '#7c5a42', 'Buried Treasure': '#c9a45c', 'Ruined Portal': '#81758f',
  Mineshaft: '#8a704d', 'Nether Fortress': '#d86a51', Bastion: '#b75d45',
  'End City': '#9e83b4', 'End Gateway': '#4fc3ce',
}

export function Map2D() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [hover, setHover] = useState({ x: 0, z: 0, biome: 'Plains' })
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const state = useWorldStore()

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const rect = canvas.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    canvas.width = rect.width * dpr
    canvas.height = rect.height * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const draw = () => {
      const width = rect.width
      const height = rect.height
      const zoom = state.position.zoom
      const pixelsPerBlock = 1.5 * zoom
      ctx.clearRect(0, 0, width, height)

      const startX = state.position.x - width / 2 / pixelsPerBlock
      const startZ = state.position.z - height / 2 / pixelsPerBlock
      const step = zoom > 2 ? 4 : zoom > 0.7 ? 8 : 16

      for (let sx = 0; sx < width; sx += step) {
        for (let sz = 0; sz < height; sz += step) {
          const wx = Math.floor(startX + sx / pixelsPerBlock)
          const wz = Math.floor(startZ + sz / pixelsPerBlock)
          const biome = getBiome(state.seed, state.edition, state.dimension, wx, wz)
          ctx.fillStyle = biome.color
          ctx.fillRect(sx, sz, step + 1, step + 1)
        }
      }

      ctx.strokeStyle = 'rgba(255,255,255,.09)'
      ctx.lineWidth = 1
      const grid = 100 * pixelsPerBlock
      if (grid > 18) {
        for (let sx = (width / 2 - state.position.x * pixelsPerBlock) % grid; sx < width; sx += grid) {
          ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, height); ctx.stroke()
        }
        for (let sz = (height / 2 - state.position.z * pixelsPerBlock) % grid; sz < height; sz += grid) {
          ctx.beginPath(); ctx.moveTo(0, sz); ctx.lineTo(width, sz); ctx.stroke()
        }
      }

      const structures = generateStructures(state.seed, state.dimension, 2600)
      for (const structure of structures) {
        if (state.enabledStructures.size && !state.enabledStructures.has(structure.type)) continue
        const sx = width / 2 + (structure.x - state.position.x) * pixelsPerBlock
        const sz = height / 2 + (structure.z - state.position.z) * pixelsPerBlock
        if (sx < -12 || sz < -12 || sx > width + 12 || sz > height + 12) continue
        ctx.fillStyle = structureColors[structure.type] || '#ffffff'
        ctx.beginPath()
        ctx.moveTo(sx, sz - 7)
        ctx.lineTo(sx + 7, sz + 5)
        ctx.lineTo(sx - 7, sz + 5)
        ctx.closePath()
        ctx.fill()
        ctx.strokeStyle = '#141718'
        ctx.stroke()
      }
    }
    draw()
  }, [state.seed, state.edition, state.dimension, state.position, state.enabledStructures])

  const toWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    const pixelsPerBlock = 1.5 * state.position.zoom
    return {
      x: Math.round(state.position.x + (clientX - rect.left - rect.width / 2) / pixelsPerBlock),
      z: Math.round(state.position.z + (clientY - rect.top - rect.height / 2) / pixelsPerBlock),
    }
  }

  const onMouseMove = (event: React.MouseEvent) => {
    const world = toWorld(event.clientX, event.clientY)
    if (drag) {
      const pixelsPerBlock = 1.5 * state.position.zoom
      state.setPosition({
        x: state.position.x - (event.clientX - drag.x) / pixelsPerBlock,
        z: state.position.z - (event.clientY - drag.y) / pixelsPerBlock,
      })
      setDrag({ x: event.clientX, y: event.clientY })
    }
    setHover({ ...world, biome: getBiome(state.seed, state.edition, state.dimension, world.x, world.z).name })
  }

  const zoomAt = (factor: number) => {
    state.setPosition({ zoom: Math.max(0.25, Math.min(12, state.position.zoom * factor)) })
  }

  const exportMap = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const link = document.createElement('a')
    link.download = `seedmap-${state.seed}.png`
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  return (
    <div className="map2d">
      <canvas
        ref={canvasRef}
        onMouseMove={onMouseMove}
        onMouseLeave={() => setDrag(null)}
        onMouseDown={(event) => setDrag({ x: event.clientX, y: event.clientY })}
        onMouseUp={() => setDrag(null)}
        onWheel={(event) => { event.preventDefault(); zoomAt(event.deltaY > 0 ? 0.85 : 1.18) }}
        onClick={(event) => {
          const world = toWorld(event.clientX, event.clientY)
          const nearest = generateStructures(state.seed, state.dimension, 2600)
            .filter(s => !state.enabledStructures.size || state.enabledStructures.has(s.type))
            .sort((a, b) => Math.hypot(a.x - world.x, a.z - world.z) - Math.hypot(b.x - world.x, b.z - world.z))[0]
          if (nearest && Math.hypot(nearest.x - world.x, nearest.z - world.z) < 12 / state.position.zoom) state.setSelectedStructure(nearest)
        }}
      />
      <div className="map-toolbar vertical">
        <button onClick={() => zoomAt(1.25)} title="Zoom in">+</button>
        <button onClick={() => zoomAt(0.8)} title="Zoom out">−</button>
        <button onClick={() => state.setPosition({ x: 0, z: 0, zoom: 1 })} title="Center origin">⌾</button>
        <button onClick={exportMap} title="Export PNG">⇩</button>
      </div>
      <div className="coordinate-chip">X {hover.x} · Z {hover.z} · {hover.biome}</div>
      <div className="scale-indicator"><span /> 500 blocks</div>
      <div className="compass">N</div>
    </div>
  )
}
