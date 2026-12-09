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
import { buildVoxelChunk, CHUNK_SIZE, type Chunk3DData, type ChunkLod } from './chunkMesher'

interface Map3DProps {
  javaReady: boolean
  onGenerationError: (message: string) => void
}

const INNER_LOD1_RADIUS = 5
const MID_LOD2_RADIUS = 9
const OUTER_LOD4_MACRO_RADIUS = 10 // 10 * 32 = 320 blocks
const MAX_CACHED_CHUNKS = 750
const MAX_CONCURRENT_CHUNKS = 4

function getDimensionAtmosphere(dimension: Dimension) {
  if (dimension === 'Nether') {
    return { sky: '#2a0f0e', fog: '#2a0f0e', water: '#d44c1c', waterOpacity: 0.92, showClouds: false }
  }
  if (dimension === 'End') {
    return { sky: '#120e1c', fog: '#120e1c', water: '#3b2d54', waterOpacity: 0.5, showClouds: false }
  }
  return { sky: '#9fd2f0', fog: '#b5dff5', water: '#2f82d8', waterOpacity: 0.72, showClouds: true }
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
    scene.fog = new THREE.Fog(initialAtmos.fog, 155, 275)

    const camera = new THREE.PerspectiveCamera(54, Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight), 0.5, 520)
    const startElev = getBiomeElevation(latestRef.current.seed, latestRef.current.dimension, latestRef.current.position.x, latestRef.current.position.z)
    camera.position.set(latestRef.current.position.x, Math.max(115, startElev + 95), latestRef.current.position.z + 75)

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    renderer.setSize(host.clientWidth, host.clientHeight)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    host.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(latestRef.current.position.x, startElev, latestRef.current.position.z)
    controls.enableDamping = true
    controls.dampingFactor = 0.09
    controls.enableRotate = false
    controls.enablePan = true
    controls.screenSpacePanning = false
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    }
    controls.panSpeed = 1.15
    controls.minDistance = 40
    controls.maxDistance = 220

    const hemiLight = new THREE.HemisphereLight('#f2fbff', '#6a8278', 1.35)
    scene.add(hemiLight)

    const sun = new THREE.DirectionalLight('#fffbe8', 1.9)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.camera.near = 20
    sun.shadow.camera.far = 360
    const shadowBound = 130
    sun.shadow.camera.left = -shadowBound
    sun.shadow.camera.right = shadowBound
    sun.shadow.camera.top = shadowBound
    sun.shadow.camera.bottom = -shadowBound
    sun.shadow.bias = -0.001
    scene.add(sun)
    scene.add(sun.target)

    // Minecraft-style cloud layer
    const cloudGroup = new THREE.Group()
    const cloudGeo = new THREE.BoxGeometry(28, 3, 28)
    const cloudMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.72 })
    for (let i = 0; i < 32; i++) {
      const mesh = new THREE.Mesh(cloudGeo, cloudMat)
      const angle = (i / 32) * Math.PI * 2
      const dist = 60 + ((i * 73) % 180)
      mesh.position.set(Math.cos(angle) * dist, 196, Math.sin(angle) * dist)
      mesh.scale.set(0.8 + (i % 3) * 0.6, 1, 0.7 + ((i + 1) % 3) * 0.5)
      cloudGroup.add(mesh)
    }
    scene.add(cloudGroup)

    const atlasTexture = createBlockAtlasTexture()
    const terrainMaterial = new THREE.MeshStandardMaterial({
      map: atlasTexture,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
    })
    const waterMaterial = new THREE.MeshLambertMaterial({
      color: initialAtmos.water,
      transparent: true,
      opacity: initialAtmos.waterOpacity,
    })
    const waterGeo = new THREE.PlaneGeometry(760, 760)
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
      if (chunkCache.size <= MAX_CACHED_CHUNKS) return
      for (const [k, v] of chunkCache) {
        if (!activeSet.has(k) && chunkCache.size > MAX_CACHED_CHUNKS) {
          chunkRoot.remove(v.group)
          disposeChunkGroup(v.group)
          chunkCache.delete(k)
        }
      }
    }

    const pumpChunkQueue = () => {
      while (activeWorkers < MAX_CONCURRENT_CHUNKS && queuedJobs.length > 0) {
        const job = queuedJobs.shift()!
        const snap = latestRef.current
        if (getChunkConfigKey(snap) !== job.configKey) continue
        if (!activeSet.has(job.key) || chunkCache.has(job.key) || pendingKeys.has(job.key)) continue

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
            if (activeSet.has(job.key)) {
              chunkRoot.add(built.group)
              // If a finer LOD chunk just arrived, re-evaluate activeSet so redundant LOD4 parents detach cleanly
              if (job.lod < 4) syncWorld()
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

    const syncWorld = () => {
      const snap = latestRef.current
      const atmos = getDimensionAtmosphere(snap.dimension)
      ;(scene.background as THREE.Color).set(atmos.sky)
      if (scene.fog instanceof THREE.Fog) scene.fog.color.set(atmos.fog)
      waterMaterial.color.set(atmos.water)
      waterMaterial.opacity = atmos.waterOpacity
      waterPlane.visible = snap.dimension !== 'End'
      waterPlane.position.y = snap.dimension === 'Nether' ? 30.88 : 62.88
      cloudGroup.visible = atmos.showClouds

      terrainMaterial.map = snap.terrainMode === 'realistic' ? atlasTexture : null
      terrainMaterial.wireframe = snap.terrainMode === 'wireframe'
      terrainMaterial.flatShading = snap.terrainMode === 'voxel'
      terrainMaterial.needsUpdate = true

      if (snap.edition === 'Java' && !snap.javaReady) return

      const configKey = getChunkConfigKey(snap)
      const centerCx = Math.floor(snap.position.x / CHUNK_SIZE)
      const centerCz = Math.floor(snap.position.z / CHUNK_SIZE)
      const centerMcx = Math.floor(snap.position.x / 32)
      const centerMcz = Math.floor(snap.position.z / 32)

      activeSet.clear()
      const nextJobs: typeof queuedJobs = []
      const coveredByFine = new Set<string>()

      // 1. Inner & Middle rings (16x16 chunks at LOD 1 and LOD 2 with hysteresis)
      for (let dz = -MID_LOD2_RADIUS; dz <= MID_LOD2_RADIUS; dz++) {
        for (let dx = -MID_LOD2_RADIUS; dx <= MID_LOD2_RADIUS; dx++) {
          const distSq = dx * dx + dz * dz
          if (distSq > MID_LOD2_RADIUS * MID_LOD2_RADIUS) continue
          const cx = centerCx + dx
          const cz = centerCz + dz
          const targetLod: ChunkLod = distSq <= INNER_LOD1_RADIUS * INNER_LOD1_RADIUS ? 1 : 2
          const lod1Key = `${configKey}|1|${cx}|${cz}`
          const lod1Existing = chunkCache.get(lod1Key)

          // Hysteresis: keep already-built LOD 1 chunks in the middle ring instead of downgrading them
          if (lod1Existing) {
            lod1Existing.lastUsed = ++cacheTick
            activeSet.add(lod1Key)
            if (lod1Existing.group.parent !== chunkRoot) chunkRoot.add(lod1Existing.group)
            coveredByFine.add(`${cx}|${cz}`)
            continue
          }

          const key = `${configKey}|${targetLod}|${cx}|${cz}`
          activeSet.add(key)

          const existing = chunkCache.get(key)
          if (existing) {
            existing.lastUsed = ++cacheTick
            if (existing.group.parent !== chunkRoot) chunkRoot.add(existing.group)
            coveredByFine.add(`${cx}|${cz}`)
          } else {
            // Keep LOD 2 cached chunk visible as fallback while LOD 1 builds
            if (targetLod === 1) {
              const altKey = `${configKey}|2|${cx}|${cz}`
              const altExisting = chunkCache.get(altKey)
              if (altExisting) {
                activeSet.add(altKey)
                if (altExisting.group.parent !== chunkRoot) chunkRoot.add(altExisting.group)
                coveredByFine.add(`${cx}|${cz}`)
              }
            }
            if (!pendingKeys.has(key)) {
              nextJobs.push({ key, configKey, cx, cz, lod: targetLod, distSq })
            }
          }
        }
      }

      // 2. Outer horizon ring (32x32 macro-chunks at LOD 4 out to 320 blocks)
      for (let mdz = -OUTER_LOD4_MACRO_RADIUS; mdz <= OUTER_LOD4_MACRO_RADIUS; mdz++) {
        for (let mdx = -OUTER_LOD4_MACRO_RADIUS; mdx <= OUTER_LOD4_MACRO_RADIUS; mdx++) {
          const mDistSq = mdx * mdx + mdz * mdz
          if (mDistSq > OUTER_LOD4_MACRO_RADIUS * OUTER_LOD4_MACRO_RADIUS) continue
          const mcx = centerMcx + mdx
          const mcz = centerMcz + mdz
          const baseCx = mcx * 2
          const baseCz = mcz * 2
          const allFourCovered =
            coveredByFine.has(`${baseCx}|${baseCz}`) &&
            coveredByFine.has(`${baseCx + 1}|${baseCz}`) &&
            coveredByFine.has(`${baseCx}|${baseCz + 1}`) &&
            coveredByFine.has(`${baseCx + 1}|${baseCz + 1}`)
          if (allFourCovered) continue

          const key = `${configKey}|4|${mcx}|${mcz}`
          activeSet.add(key)
          const existing = chunkCache.get(key)
          if (existing) {
            existing.lastUsed = ++cacheTick
            if (existing.group.parent !== chunkRoot) chunkRoot.add(existing.group)
          } else if (!pendingKeys.has(key)) {
            nextJobs.push({ key, configKey, cx: mcx, cz: mcz, lod: 4, distSq: mDistSq * 4 + 100 })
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
      void syncStructures()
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
      mouse.set(((pt.x - rect.left) / rect.width) * 2 - 1, -((pt.y - rect.top) / rect.height) * 2 + 1)
      raycaster.setFromCamera(mouse, camera)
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
      if (e.buttons !== 0) return
      pendingRaycast = { x: e.clientX, y: e.clientY }
      if (raycastRafId === null) {
        raycastRafId = requestAnimationFrame(runRaycast)
      }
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

      // Keep sun shadow frustum, water plane & clouds centered near camera
      sun.position.set(controls.target.x - 90, 210, controls.target.z + 70)
      sun.target.position.copy(controls.target)
      waterPlane.position.x = controls.target.x
      waterPlane.position.z = controls.target.z
      cloudGroup.position.set(controls.target.x, 0, controls.target.z)

      renderer.render(scene, camera)
    }
    frame = requestAnimationFrame(animate)

    syncWorld()

    return () => {
      cancelAnimationFrame(frame)
      if (raycastRafId !== null) cancelAnimationFrame(raycastRafId)
      resizeObserver.disconnect()
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('click', onClick)
      controls.dispose()
      for (const chunk of chunkCache.values()) disposeChunkGroup(chunk.group)
      chunkCache.clear()
      atlasTexture.dispose()
      terrainMaterial.dispose()
      waterGeo.dispose()
      waterMaterial.dispose()
      cloudGeo.dispose()
      cloudMat.dispose()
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
  ])

  const selected = state.selectedStructure

  return (
    <div className="map3d" ref={hostRef}>
      <div className="map-toolbar vertical">
        <button onClick={() => sceneApiRef.current?.resetView()} title="Reset view to 0, 0">⌾</button>
      </div>
      <div className="mode-chip">
        {state.edition === 'Java'
          ? "BIRD'S EYE · 1:1 MINECRAFT · DRAG TO PAN · SCROLL TO ZOOM"
          : "BIRD'S EYE · PREVIEW · DRAG TO PAN · SCROLL TO ZOOM"}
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
      <div ref={chipRef} className="coordinate-chip">
        X {Math.round(state.position.x)} · Z {Math.round(state.position.z)}
      </div>
      <div className="compass">N</div>
    </div>
  )
}
