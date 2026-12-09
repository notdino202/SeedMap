import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useWorldStore } from '../../store/worldStore'
import { generateStructures, getBiome, getTerrainHeight } from '../../engine/worldGeneration'

export function Map3D() {
  const hostRef = useRef<HTMLDivElement>(null)
  const state = useWorldStore()

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#11191b')
    scene.fog = new THREE.Fog('#11191b', 180, 560)
    const camera = new THREE.PerspectiveCamera(55, host.clientWidth / host.clientHeight, 0.1, 1000)
    camera.position.set(160, 150, 160)
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(host.clientWidth, host.clientHeight)
    host.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(state.position.x, 20, state.position.z)
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.maxPolarAngle = Math.PI * 0.48

    scene.add(new THREE.HemisphereLight('#c8dfff', '#26301f', 1.8))
    const sun = new THREE.DirectionalLight('#fff1bd', 2.2)
    sun.position.set(-100, 180, 80)
    scene.add(sun)

    const size = 72
    const step = 8
    const geometry = new THREE.PlaneGeometry(size * step, size * step, size - 1, size - 1)
    geometry.rotateX(-Math.PI / 2)
    const colors: number[] = []
    const positions = geometry.attributes.position
    for (let i = 0; i < positions.count; i++) {
      const gx = positions.getX(i) + state.position.x
      const gz = positions.getZ(i) + state.position.z
      const height = getTerrainHeight(state.seed, state.dimension, gx, gz)
      positions.setY(i, height)
      const biome = getBiome(state.seed, state.edition, state.dimension, gx, gz)
      const color = new THREE.Color(biome.color)
      if (state.terrainMode === 'height') color.setHSL(0.55 - Math.min(height / 100, 0.5) * 0.55, 0.7, 0.45)
      if (state.terrainMode === 'wireframe') color.set('#86b8a1')
      colors.push(color.r, color.g, color.b)
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.computeVertexNormals()
    const terrainMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      flatShading: state.terrainMode === 'voxel',
      wireframe: state.terrainMode === 'wireframe',
    })
    const terrain = new THREE.Mesh(geometry, terrainMaterial)
    scene.add(terrain)

    const waterHeight = state.dimension === 'Overworld' ? 7 : 18
    if (state.dimension !== 'End') {
      const water = new THREE.Mesh(
        new THREE.PlaneGeometry(size * step, size * step),
        new THREE.MeshPhysicalMaterial({ color: state.dimension === 'Nether' ? '#9d342f' : '#397fb2', transparent: true, opacity: 0.65, roughness: 0.2 }),
      )
      water.rotation.x = -Math.PI / 2
      water.position.y = waterHeight
      scene.add(water)
    }

    const structures = generateStructures(state.seed, state.dimension, 300)
    structures.forEach((structure) => {
      if (state.enabledStructures.size && !state.enabledStructures.has(structure.type)) return
      if (Math.abs(structure.x - state.position.x) > 300 || Math.abs(structure.z - state.position.z) > 300) return
      const marker = new THREE.Mesh(
        new THREE.ConeGeometry(5, 12, 4),
        new THREE.MeshStandardMaterial({ color: '#f3c969', emissive: '#8a5c18', emissiveIntensity: 0.25 }),
      )
      marker.position.set(structure.x - state.position.x, getTerrainHeight(state.seed, state.dimension, structure.x, structure.z) + 8, structure.z - state.position.z)
      marker.userData.structure = structure
      scene.add(marker)
    })

    const raycaster = new THREE.Raycaster()
    const mouse = new THREE.Vector2()
    const onClick = (event: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      mouse.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
      raycaster.setFromCamera(mouse, camera)
      const hits = raycaster.intersectObjects(scene.children)
      const hit = hits.find(item => item.object.userData.structure)
      if (hit) state.setSelectedStructure(hit.object.userData.structure)
    }
    renderer.domElement.addEventListener('click', onClick)

    let frame = 0
    const animate = () => {
      frame = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    const resize = () => {
      camera.aspect = host.clientWidth / host.clientHeight
      camera.updateProjectionMatrix()
      renderer.setSize(host.clientWidth, host.clientHeight)
    }
    window.addEventListener('resize', resize)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
      renderer.domElement.removeEventListener('click', onClick)
      controls.dispose()
      renderer.dispose()
      host.removeChild(renderer.domElement)
    }
  }, [state.seed, state.edition, state.dimension, state.position.x, state.position.z, state.position.zoom, state.terrainMode, state.enabledStructures])

  return (
    <div className="map3d" ref={hostRef}>
      <div className="map-toolbar vertical">
        <button onClick={() => state.setPosition({ x: 0, z: 0 })} title="Reset view">⌾</button>
      </div>
      <div className="mode-chip">ORBIT · LEFT DRAG</div>
      <div className="coordinate-chip">X {Math.round(state.position.x)} · Z {Math.round(state.position.z)}</div>
      <div className="compass">N</div>
    </div>
  )
}
