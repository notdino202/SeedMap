import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useWorldStore } from '../../store/worldStore'
import { generateStructures, getBiome, getBiomeElevation } from '../../engine/worldGeneration'
import { getJavaStructures, javaConfig } from '../../engine/javaGeneration'
import { getJavaStrongholdRings, parseJavaSeedSigned } from '../../engine/minecraftFeatures'
import { drawStructureIcon, getStructureIconSvg } from '../../engine/structureIcons'
import type { Dimension, Edition, Structure } from '../../types/world'
import { createBlockAtlasTexture } from './blockPalette'
import { buildVoxelChunk, type Chunk3DData, type ChunkLod } from './chunkMesher'

interface Map3DProps {
  javaReady: boolean
  onGenerationError: (message: string) => void
}

const INNER_LOD1_MACRO_RADIUS = 3 // 3 * 32 = 96 blocks
const MID_LOD2_MACRO_RADIUS = 6 // 6 * 32 = 192 blocks
const OUTER_LOD4_MACRO_RADIUS = 12 // 12 * 32 = 384 blocks (24 chunks)
const MAX_CONCURRENT_CHUNKS = 8

function getDimensionAtmosphere(dimension: Dimension) {
  if (dimension === 'Nether') {
    return { sky: '#2a0f0e', fog: '#2a0f0e', water: '#d44c1c', waterOpacity: 0.92 }
  }
  if (dimension === 'End') {
    return { sky: '#120e1c', fog: '#120e1c', water: '#3b2d54', waterOpacity: 0.5 }
  }
  return { sky: '#9fd2f0', fog: '#b5dff5', water: '#2f82d8', waterOpacity: 0.72 }
}

function disposeChunkGroup(group: THREE.Group) {
  for (const child of group.children) {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose()
    }
  }
}

export function Map3D({ javaReady, onGenerationError }: Map3DProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const chipRef = useRef<HTMLDivElement>(null)
  const [copiedTp, setCopiedTp] = useState(false)
  const [renderDistanceChunks, setRenderDistanceChunks] = useState(80)
  const [hoveredStructure, setHoveredStructure] = useState<{ structure: Structure; x: number; y: number } | null>(null)

  const state = useWorldStore()
  const latestRef = useRef({
    seed: state.seed,
    edition: state.edition as Edition,
    version: state.version,
    dimension: state.dimension as Dimension,
    position: state.position,
    terrainMode: state.terrainMode,
    biomeY: state.biomeY,
    enabledStructures: state.enabledStructures,
    javaReady,
    renderDistanceChunks,
  })
  latestRef.current = {
    seed: state.seed,
    edition: state.edition,
    version: state.version,
    dimension: state.dimension,
    position: state.position,
    terrainMode: state.terrainMode,
    biomeY: state.biomeY,
    enabledStructures: state.enabledStructures,
    javaReady,
    renderDistanceChunks,
  }

  const sceneApiRef = useRef<{
    syncWorld: () => void
    syncCameraToPosition: (x: number, z: number) => void
    resetView: () => void
  } | null>(null)

  useEffect(() => {
    setCopiedTp(false)
  }, [state.selectedStructure?.id])

  // Persistent Three.js scene lifecycle
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const scene = new THREE.Scene()
    const initialAtmos = getDimensionAtmosphere(latestRef.current.dimension)
    scene.background = new THREE.Color(initialAtmos.sky)

    const camera = new THREE.PerspectiveCamera(54, Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight), 0.5, 3200)
    const startElev = getBiomeElevation(latestRef.current.seed, latestRef.current.dimension, latestRef.current.position.x, latestRef.current.position.z)
    camera.position.set(latestRef.current.position.x, Math.max(115, startElev + 95), latestRef.current.position.z + 75)

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    renderer.setSize(host.clientWidth, host.clientHeight)
    renderer.shadowMap.enabled = false
    host.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(latestRef.current.position.x, startElev, latestRef.current.position.z)
    controls.enableDamping = true
    controls.dampingFactor = 0.09
    controls.enableRotate = true
    controls.maxPolarAngle = Math.PI * 0.49
    controls.enablePan = true
    controls.screenSpacePanning = false
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    }
    controls.panSpeed = 1.15
    controls.minDistance = 40
    controls.maxDistance = 380

    const hemiLight = new THREE.HemisphereLight('#f2fbff', '#6a8278', 1.35)
    scene.add(hemiLight)

    const sun = new THREE.DirectionalLight('#fffbe8', 1.85)
    scene.add(sun)
    scene.add(sun.target)

    const atlasTexture = createBlockAtlasTexture()
    const terrainMaterial = new THREE.MeshStandardMaterial({
      map: atlasTexture,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
    })
    const approxMaterial = new THREE.MeshStandardMaterial({
      map: null,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
    })
    const waterMaterial = new THREE.MeshLambertMaterial({
      color: initialAtmos.water,
      transparent: true,
      opacity: initialAtmos.waterOpacity,
    })
    const waterGeo = new THREE.PlaneGeometry(8192, 8192)
    waterGeo.rotateX(-Math.PI / 2)
    const waterPlane = new THREE.Mesh(waterGeo, waterMaterial)
    waterPlane.position.y = latestRef.current.dimension === 'Nether' ? 30.88 : 62.88
    waterPlane.visible = latestRef.current.dimension !== 'End'
    scene.add(waterPlane)

    const chunkRoot = new THREE.Group()
    scene.add(chunkRoot)
    const structureRoot = new THREE.Group()
    scene.add(structureRoot)

    const chunkCache = new Map<string, Chunk3DData>()
    const pendingKeys = new Set<string>()
    const activeSet = new Set<string>()
    const desiredSet = new Set<string>()
    let queuedJobs: Array<{ key: string; configKey: string; cx: number; cz: number; lod: ChunkLod; distSq: number }> = []
    let activeWorkers = 0
    let cacheTick = 0
    let lastStructureKey = ''
    let cachedStructures: Structure[] = []
    const structureTextures = new Map<string, THREE.CanvasTexture>()

    const getChunkConfigKey = (s: typeof latestRef.current) =>
      `${s.seed}|${s.edition}|${s.version}|${s.dimension}|${s.terrainMode}|${s.biomeY}`

    const getStructureTexture = (type: string) => {
      const existing = structureTextures.get(type)
      if (existing) return existing
      const canvas = document.createElement('canvas')
      canvas.width = 64
      canvas.height = 64
      const ctx = canvas.getContext('2d')!
      drawStructureIcon(ctx, type, 0, 0, 64)
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.magFilter = THREE.NearestFilter
      structureTextures.set(type, tex)
      return tex
    }

    const rebuildStructureMarkers = () => {
      while (structureRoot.children.length > 0) {
        const child = structureRoot.children[0]
        structureRoot.remove(child)
        if (child instanceof THREE.Sprite) child.material.dispose()
        if (child instanceof THREE.Mesh) child.geometry.dispose()
      }
      const snap = latestRef.current
      const beamMat = new THREE.MeshBasicMaterial({ color: '#86f2e2', transparent: true, opacity: 0.35 })
      const beamGeo = new THREE.CylinderGeometry(0.45, 0.45, 26, 6)

      for (const s of cachedStructures) {
        if (snap.enabledStructures.size && !snap.enabledStructures.has(s.type)) continue
        if (Math.abs(s.x - snap.position.x) > 220 || Math.abs(s.z - snap.position.z) > 220) continue
        const surfaceY = Math.round(getBiomeElevation(snap.seed, snap.dimension, s.x, s.z))
        const marker = new THREE.Sprite(new THREE.SpriteMaterial({
          map: getStructureTexture(s.type),
          transparent: true,
          depthWrite: false,
        }))
        marker.scale.set(11, 11, 1)
        marker.position.set(s.x, surfaceY + 22, s.z)
        marker.userData.structure = s
        structureRoot.add(marker)

        const beam = new THREE.Mesh(beamGeo, beamMat)
        beam.position.set(s.x, surfaceY + 9, s.z)
        structureRoot.add(beam)
      }
    }

    const syncStructures = async () => {
      const snap = latestRef.current
      if (snap.edition === 'Java' && !snap.javaReady) return
      const sKey = `${snap.seed}|${snap.edition}|${snap.version}|${snap.dimension}|${Math.round(snap.position.x / 64)}|${Math.round(snap.position.z / 64)}`
      if (sKey === lastStructureKey) {
        rebuildStructureMarkers()
        return
      }
      lastStructureKey = sKey

      let list: Structure[]
      if (snap.edition === 'Java') {
        const regional = await getJavaStructures(javaConfig(snap.seed, snap.version, snap.dimension), snap.position.x, snap.position.z, 260)
        list = [...regional]
        if (snap.dimension === 'Overworld') {
          const rings = getJavaStrongholdRings(parseJavaSeedSigned(snap.seed))
          for (const pos of rings) {
            if (Math.abs(pos.x - snap.position.x) <= 260 && Math.abs(pos.z - snap.position.z) <= 260) {
              list.push({ id: `Overworld-Stronghold-${pos.x}-${pos.z}`, name: 'Stronghold', type: 'Stronghold', x: pos.x, z: pos.z, dimension: 'Overworld' })
            }
          }
        }
      } else {
        list = generateStructures(snap.seed, snap.dimension, 280)
      }
      cachedStructures = list
      rebuildStructureMarkers()
    }

    const evictIfNeeded = () => {
      const outerSuperRadius = Math.max(4, Math.ceil(latestRef.current.renderDistanceChunks / 4))
      const maxCachedChunks = Math.max(2800, Math.ceil(Math.PI * outerSuperRadius * outerSuperRadius) + 800)
      if (chunkCache.size <= maxCachedChunks) return
      for (const [k, v] of chunkCache) {
        if (!activeSet.has(k) && chunkCache.size > maxCachedChunks) {
          chunkRoot.remove(v.group)
          disposeChunkGroup(v.group)
          chunkCache.delete(k)
        }
      }
    }

    let syncRafId: number | null = null
    const scheduleChunkSwap = () => {
      if (syncRafId !== null) return
      syncRafId = requestAnimationFrame(() => {
        syncRafId = null
        syncWorld(true)
      })
    }

    const pumpChunkQueue = () => {
      while (activeWorkers < MAX_CONCURRENT_CHUNKS && queuedJobs.length > 0) {
        const job = queuedJobs.shift()!
        const snap = latestRef.current
        if (getChunkConfigKey(snap) !== job.configKey) continue
        if (!desiredSet.has(job.key) || chunkCache.has(job.key) || pendingKeys.has(job.key)) continue

        pendingKeys.add(job.key)
        activeWorkers++
        void buildVoxelChunk({
          cx: job.cx,
          cz: job.cz,
          lod: job.lod,
          seed: snap.seed,
          edition: snap.edition,
          version: snap.version,
          dimension: snap.dimension,
          biomeY: snap.biomeY,
          terrainMode: snap.terrainMode,
          terrainMaterial,
          approxMaterial,
        })
          .then(built => {
            if (getChunkConfigKey(latestRef.current) !== job.configKey) {
              disposeChunkGroup(built.group)
              return
            }
            const entry: Chunk3DData = {
              key: job.key,
              configKey: job.configKey,
              cx: job.cx,
              cz: job.cz,
              lod: job.lod,
              chunkWorldSize: built.chunkWorldSize,
              group: built.group,
              heights: built.heights,
              biomeNames: built.biomeNames,
              blockLabels: built.blockLabels,
              lastUsed: ++cacheTick,
            }
            chunkCache.set(job.key, entry)
            if (desiredSet.has(job.key)) {
              scheduleChunkSwap()
            }
            evictIfNeeded()
            onGenerationError('')
          })
          .catch(error => {
            onGenerationError(error instanceof Error ? error.message : String(error))
          })
          .finally(() => {
            pendingKeys.delete(job.key)
            activeWorkers = Math.max(0, activeWorkers - 1)
            pumpChunkQueue()
          })
      }
    }

    const syncWorld = (skipStructures = false) => {
      const snap = latestRef.current
      const atmos = getDimensionAtmosphere(snap.dimension)
      ;(scene.background as THREE.Color).set(atmos.sky)
      waterMaterial.color.set(atmos.water)
      waterMaterial.opacity = atmos.waterOpacity
      waterPlane.visible = snap.dimension !== 'End'
      waterPlane.position.y = snap.dimension === 'Nether' ? 30.88 : 62.88

      terrainMaterial.map = snap.terrainMode === 'realistic' ? atlasTexture : null
      terrainMaterial.wireframe = snap.terrainMode === 'wireframe'
      terrainMaterial.flatShading = snap.terrainMode === 'voxel'
      terrainMaterial.needsUpdate = true
      approxMaterial.wireframe = snap.terrainMode === 'wireframe'
      approxMaterial.needsUpdate = true

      if (snap.edition === 'Java' && !snap.javaReady) return

      const outerSuperRadius = Math.max(4, Math.ceil(snap.renderDistanceChunks / 4))
      const outerMacroRadius = Math.max(4, Math.min(OUTER_LOD4_MACRO_RADIUS, Math.ceil(snap.renderDistanceChunks / 2)))
      const desiredFar = Math.max(3200, snap.renderDistanceChunks * 16 * 2.5)
      if (camera.far !== desiredFar) {
        camera.far = desiredFar
        camera.updateProjectionMatrix()
      }

      const configKey = getChunkConfigKey(snap)
      const centerMcx = Math.floor(snap.position.x / 32)
      const centerMcz = Math.floor(snap.position.z / 32)

      activeSet.clear()
      desiredSet.clear()
      const nextJobs: typeof queuedJobs = []

      // Unified 32x32 macro-grid LOD rings with hysteresis & zero overlapping Z-fighting
      for (let mdz = -outerMacroRadius; mdz <= outerMacroRadius; mdz++) {
        for (let mdx = -outerMacroRadius; mdx <= outerMacroRadius; mdx++) {
          const mDistSq = mdx * mdx + mdz * mdz
          if (mDistSq > outerMacroRadius * outerMacroRadius) continue
          const mcx = centerMcx + mdx
          const mcz = centerMcz + mdz
          const baseCx = mcx * 2
          const baseCz = mcz * 2
          const subCoords: Array<[number, number]> = [
            [baseCx, baseCz],
            [baseCx + 1, baseCz],
            [baseCx, baseCz + 1],
            [baseCx + 1, baseCz + 1],
          ]

          const allCachedForLod = (lod: 1 | 2) =>
            subCoords.every(([cx, cz]) => chunkCache.has(`${configKey}|${lod}|${cx}|${cz}`))

          const hysteresisRadiusSq = (MID_LOD2_MACRO_RADIUS + 2) * (MID_LOD2_MACRO_RADIUS + 2)
          const wantLod1 = mDistSq <= INNER_LOD1_MACRO_RADIUS * INNER_LOD1_MACRO_RADIUS ||
            (mDistSq <= hysteresisRadiusSq && allCachedForLod(1))
          const wantLod2 = !wantLod1 && (
            mDistSq <= MID_LOD2_MACRO_RADIUS * MID_LOD2_MACRO_RADIUS ||
            (mDistSq <= hysteresisRadiusSq && allCachedForLod(2))
          )

          if (wantLod1 || wantLod2) {
            const targetLod: 1 | 2 = wantLod1 ? 1 : 2
            if (allCachedForLod(targetLod)) {
              for (const [cx, cz] of subCoords) {
                const key = `${configKey}|${targetLod}|${cx}|${cz}`
                const chunk = chunkCache.get(key)!
                chunk.lastUsed = ++cacheTick
                activeSet.add(key)
                if (chunk.group.parent !== chunkRoot) chunkRoot.add(chunk.group)
              }
              continue
            }

            // Show LOD 2 or LOD 4 fallback cleanly for the whole 2x2 macro-cell while targetLod builds
            if (targetLod === 1 && allCachedForLod(2)) {
              for (const [cx, cz] of subCoords) {
                const key = `${configKey}|2|${cx}|${cz}`
                const chunk = chunkCache.get(key)!
                chunk.lastUsed = ++cacheTick
                activeSet.add(key)
                if (chunk.group.parent !== chunkRoot) chunkRoot.add(chunk.group)
              }
            } else {
              const macroKey = `${configKey}|4|${mcx}|${mcz}`
              const macroChunk = chunkCache.get(macroKey)
              if (macroChunk) {
                macroChunk.lastUsed = ++cacheTick
                activeSet.add(macroKey)
                if (macroChunk.group.parent !== chunkRoot) chunkRoot.add(macroChunk.group)
              }
            }

            for (const [cx, cz] of subCoords) {
              const key = `${configKey}|${targetLod}|${cx}|${cz}`
              desiredSet.add(key)
              if (!chunkCache.has(key) && !pendingKeys.has(key)) {
                nextJobs.push({
                  key,
                  configKey,
                  cx,
                  cz,
                  lod: targetLod,
                  distSq: targetLod === 2 ? mDistSq + 16 : mDistSq * 4 + 80,
                })
              }
            }
            continue
          }

          const macroKey = `${configKey}|4|${mcx}|${mcz}`
          activeSet.add(macroKey)
          desiredSet.add(macroKey)
          const existing = chunkCache.get(macroKey)
          if (existing) {
            existing.lastUsed = ++cacheTick
            if (existing.group.parent !== chunkRoot) chunkRoot.add(existing.group)
          } else if (!pendingKeys.has(macroKey)) {
            nextJobs.push({ key: macroKey, configKey, cx: mcx, cz: mcz, lod: 4, distSq: mDistSq })
          }
        }
      }

      // Outer 64x64m super-chunk ring at LOD 8
      const centerScx = Math.floor(snap.position.x / 64)
      const centerScz = Math.floor(snap.position.z / 64)
      for (let sdz = -outerSuperRadius; sdz <= outerSuperRadius; sdz++) {
        for (let sdx = -outerSuperRadius; sdx <= outerSuperRadius; sdx++) {
          const sDistSq = sdx * sdx + sdz * sdz
          if (sDistSq > outerSuperRadius * outerSuperRadius) continue
          const scx = centerScx + sdx
          const scz = centerScz + sdz
          // Skip super-chunks whose 2x2 32m macro-cells are all covered by LOD 4/2/1
          let allCovered = true
          for (let mz = 0; mz < 2 && allCovered; mz++) {
            for (let mx = 0; mx < 2; mx++) {
              const mdx = scx * 2 + mx - centerMcx
              const mdz = scz * 2 + mz - centerMcz
              if (mdx * mdx + mdz * mdz > outerMacroRadius * outerMacroRadius) {
                allCovered = false
                break
              }
            }
          }
          if (allCovered) continue

          const superKey = `${configKey}|8|${scx}|${scz}`
          activeSet.add(superKey)
          desiredSet.add(superKey)
          const existing = chunkCache.get(superKey)
          if (existing) {
            existing.lastUsed = ++cacheTick
            if (existing.group.parent !== chunkRoot) chunkRoot.add(existing.group)
          } else if (!pendingKeys.has(superKey)) {
            nextJobs.push({ key: superKey, configKey, cx: scx, cz: scz, lod: 8, distSq: sDistSq + 16 })
          }
        }
      }

      // Detach inactive chunks from scene
      for (const [k, chunk] of chunkCache) {
        if (!activeSet.has(k) && chunk.group.parent === chunkRoot) {
          chunkRoot.remove(chunk.group)
        }
      }

      nextJobs.sort((a, b) => a.distSq - b.distSq)
      queuedJobs = nextJobs
      pumpChunkQueue()
      if (!skipStructures) {
        void syncStructures()
      }
    }

    const syncCameraToPosition = (x: number, z: number) => {
      const dx = x - controls.target.x
      const dz = z - controls.target.z
      if (Math.hypot(dx, dz) < 1) return
      controls.target.x = x
      controls.target.z = z
      camera.position.x += dx
      camera.position.z += dz
    }

    const resetView = () => {
      const elev = getBiomeElevation(latestRef.current.seed, latestRef.current.dimension, 0, 0)
      controls.target.set(0, elev, 0)
      camera.position.set(0, Math.max(115, elev + 95), 75)
      useWorldStore.getState().setPosition({ x: 0, z: 0 })
    }

    sceneApiRef.current = { syncWorld, syncCameraToPosition, resetView }

    const raycaster = new THREE.Raycaster()
    const mouse = new THREE.Vector2()
    let pendingRaycast: { x: number; y: number } | null = null
    let raycastRafId: number | null = null

    const runRaycast = () => {
      raycastRafId = null
      const pt = pendingRaycast
      if (!pt) return
      pendingRaycast = null
      const rect = renderer.domElement.getBoundingClientRect()
      const localX = pt.x - rect.left
      const localY = pt.y - rect.top
      mouse.set((localX / rect.width) * 2 - 1, -(localY / rect.height) * 2 + 1)
      raycaster.setFromCamera(mouse, camera)

      const structHits = raycaster.intersectObjects(structureRoot.children)
      const structHit = structHits.find(item => item.object.userData.structure)
      if (structHit) {
        renderer.domElement.style.cursor = 'pointer'
        setHoveredStructure({ structure: structHit.object.userData.structure as Structure, x: localX, y: localY })
      } else {
        renderer.domElement.style.cursor = ''
        setHoveredStructure(prev => (prev ? null : prev))
      }

      const hits = raycaster.intersectObjects(chunkRoot.children, true)
      const hit = hits.find(h => h.object.userData.chunkData)
      if (hit && chipRef.current) {
        const wx = Math.floor(hit.point.x)
        const wy = Math.round(hit.point.y)
        const wz = Math.floor(hit.point.z)
        const meta = hit.object.userData.chunkData as { cx: number; cz: number; lod: ChunkLod; chunkWorldSize: number; originX: number; originZ: number }
        const configKey = getChunkConfigKey(latestRef.current)
        const chunk = chunkCache.get(`${configKey}|${meta.lod}|${meta.cx}|${meta.cz}`)
        let biomeName = ''
        let blockLabel = ''
        if (chunk) {
          const cells = meta.chunkWorldSize / meta.lod
          const col = Math.max(0, Math.min(cells - 1, Math.floor((hit.point.x - meta.originX) / meta.lod)))
          const row = Math.max(0, Math.min(cells - 1, Math.floor((hit.point.z - meta.originZ) / meta.lod)))
          const idx = row * cells + col
          biomeName = chunk.biomeNames[idx] ?? ''
          blockLabel = chunk.blockLabels[idx] ?? ''
        } else {
          biomeName = getBiome(latestRef.current.seed, latestRef.current.edition, latestRef.current.dimension, wx, wz).name
        }
        chipRef.current.textContent = `X ${wx} · Y ${wy} · Z ${wz} · ${biomeName}${blockLabel ? ` (${blockLabel})` : ''}`
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      if (e.buttons !== 0) {
        setHoveredStructure(prev => (prev ? null : prev))
        return
      }
      pendingRaycast = { x: e.clientX, y: e.clientY }
      if (raycastRafId === null) {
        raycastRafId = requestAnimationFrame(runRaycast)
      }
    }

    const onPointerLeave = () => {
      setHoveredStructure(null)
      renderer.domElement.style.cursor = ''
    }

    const onClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      mouse.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
      raycaster.setFromCamera(mouse, camera)
      const hits = raycaster.intersectObjects(structureRoot.children)
      const hit = hits.find(item => item.object.userData.structure)
      if (hit) useWorldStore.getState().setSelectedStructure(hit.object.userData.structure)
    }

    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerleave', onPointerLeave)
    renderer.domElement.addEventListener('click', onClick)

    const resizeObserver = new ResizeObserver(() => {
      if (!host.clientWidth || !host.clientHeight) return
      camera.aspect = host.clientWidth / host.clientHeight
      camera.updateProjectionMatrix()
      renderer.setSize(host.clientWidth, host.clientHeight)
    })
    resizeObserver.observe(host)

    let frame = 0
    let lastPosSync = 0

    const animate = (now: number) => {
      frame = requestAnimationFrame(animate)
      controls.update()

      if (now - lastPosSync > 120) {
        lastPosSync = now
        const cur = useWorldStore.getState().position
        const tx = Math.round(controls.target.x)
        const tz = Math.round(controls.target.z)
        if (Math.abs(tx - cur.x) >= 2 || Math.abs(tz - cur.z) >= 2) {
          useWorldStore.getState().setPosition({ x: tx, z: tz })
        }
      }

      // Keep sun shadow frustum & water plane centered near camera
      sun.position.set(controls.target.x - 90, 210, controls.target.z + 70)
      sun.target.position.copy(controls.target)
      waterPlane.position.x = controls.target.x
      waterPlane.position.z = controls.target.z

      renderer.render(scene, camera)
    }
    frame = requestAnimationFrame(animate)

    syncWorld()

    return () => {
      cancelAnimationFrame(frame)
      if (raycastRafId !== null) cancelAnimationFrame(raycastRafId)
      if (syncRafId !== null) cancelAnimationFrame(syncRafId)
      resizeObserver.disconnect()
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave)
      renderer.domElement.removeEventListener('click', onClick)
      controls.dispose()
      for (const chunk of chunkCache.values()) disposeChunkGroup(chunk.group)
      chunkCache.clear()
      atlasTexture.dispose()
      terrainMaterial.dispose()
      approxMaterial.dispose()
      waterGeo.dispose()
      waterMaterial.dispose()
      structureTextures.forEach(t => t.dispose())
      renderer.dispose()
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement)
    }
  }, [])

  // Incremental world & camera sync when store state changes
  useEffect(() => {
    const api = sceneApiRef.current
    if (!api) return
    api.syncCameraToPosition(state.position.x, state.position.z)
    api.syncWorld()
  }, [
    state.seed,
    state.edition,
    state.version,
    state.dimension,
    state.position.x,
    state.position.z,
    state.terrainMode,
    state.biomeY,
    state.enabledStructures,
    javaReady,
    renderDistanceChunks,
  ])

  const selected = state.selectedStructure

  return (
    <div className="map3d" ref={hostRef}>
      <div className="map-toolbar vertical">
        <button
          className={state.terrainMode === 'approx' ? 'active-tool' : ''}
          onClick={() => state.setTerrainMode(state.terrainMode === 'approx' ? 'realistic' : 'approx')}
          title={state.terrainMode === 'approx' ? 'Switch to Voxel Surface mode' : 'Switch to Smooth Mesh mode'}
        >
          {state.terrainMode === 'approx' ? '▦' : '◇'}
        </button>
        <button onClick={() => sceneApiRef.current?.resetView()} title="Reset view to 0, 0">⌾</button>
      </div>
      <div className="mode-chip">
        {state.terrainMode === 'approx'
          ? 'MESH · LEFT DRAG PAN · RIGHT DRAG ROTATE · SCROLL ZOOM'
          : state.edition === 'Java'
            ? '1:1 VOXEL · LEFT DRAG PAN · RIGHT DRAG ROTATE · SCROLL ZOOM'
            : 'PREVIEW · LEFT DRAG PAN · RIGHT DRAG ROTATE · SCROLL ZOOM'}
      </div>
      <div className="render-distance-chip">
        <label htmlFor="render-distance-slider">RENDER</label>
        <input
          id="render-distance-slider"
          type="range"
          min={16}
          max={128}
          step={8}
          value={renderDistanceChunks}
          onChange={e => setRenderDistanceChunks(Number(e.target.value))}
          aria-label="Render distance in chunks"
        />
        <span>{renderDistanceChunks}ch ({(renderDistanceChunks * 16).toLocaleString()}m)</span>
      </div>
      {hoveredStructure && (
        <div
          className="structure-hover-tooltip"
          style={{ left: `${Math.min(hoveredStructure.x + 14, (hostRef.current?.clientWidth ?? 400) - 195)}px`, top: `${Math.max(8, hoveredStructure.y - 12)}px` }}
        >
          <img src={getStructureIconSvg(hoveredStructure.structure.type)} alt="" />
          <div>
            <strong>{hoveredStructure.structure.name}</strong>
            <span>
              {hoveredStructure.structure.x}, {hoveredStructure.structure.z} · Chunk {Math.floor(hoveredStructure.structure.x / 16)}, {Math.floor(hoveredStructure.structure.z / 16)}
            </span>
          </div>
        </div>
      )}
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
      <div ref={chipRef} className="coordinate-chip">
        X {Math.round(state.position.x)} · Z {Math.round(state.position.z)}
      </div>
      <div className="compass">N</div>
    </div>
  )
}
