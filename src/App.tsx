import { useCallback, useEffect, useState } from 'react'
import {
  Bookmark,
  Box,
  ChevronDown,
  Copy,
  Dices,
  Eye,
  EyeOff,
  Layers3,
  Leaf,
  Map,
  Mountain,
  Search,
  Settings,
  Share2,
  Save,
} from 'lucide-react'
import { Map2D } from './components/map2d/Map2D'
import { Map3D } from './components/map3d/Map3D'
import { useWorldStore } from './store/worldStore'
import { BIOMES, generateStructures, getBiome } from './engine/worldGeneration'
import { getJavaBiomeAt, getJavaStructures, initializeJavaGeneration, javaConfig } from './engine/javaGeneration'
import type { JavaBiome } from './engine/javaGenerationTypes'
import { getStructureIconSvg } from './engine/structureIcons'
import type { Dimension } from './types/world'

const versions = ['1.21.4', '1.21.1', '1.20.6', '1.20.1', '1.19.4', '1.18.2', '1.16.5']
const allStructures: Record<Dimension, string[]> = {
  Overworld: ['Village', 'Desert Temple', 'Jungle Temple', 'Ancient City', 'Stronghold', 'Woodland Mansion', 'Ocean Monument', 'Trial Chamber', 'Pillager Outpost', 'Shipwreck', 'Buried Treasure', 'Ruined Portal', 'Mineshaft'],
  Nether: ['Nether Fortress', 'Bastion', 'Ruined Portal'],
  End: ['End City', 'End Gateway'],
}

function App() {
  const state = useWorldStore()
  const [seedDraft, setSeedDraft] = useState(state.seed)
  const [searchX, setSearchX] = useState('')
  const [searchZ, setSearchZ] = useState('')
  const [savedOpen, setSavedOpen] = useState(false)
  const [biomesOpen, setBiomesOpen] = useState(false)
  const [showGrid, setShowGrid] = useState(true)
  const [savedSeeds, setSavedSeeds] = useState<string[]>(() => JSON.parse(localStorage.getItem('seedmap-seeds') || '[]'))
  const [generationStatus, setGenerationStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [generationError, setGenerationError] = useState('')
  const [javaProfile, setJavaProfile] = useState('')
  const [javaBiomes, setJavaBiomes] = useState<JavaBiome[]>([])
  const [javaStructureTypes, setJavaStructureTypes] = useState<string[]>([])
  const [selectedJavaBiome, setSelectedJavaBiome] = useState<JavaBiome | null>(null)
  const [findingNearest, setFindingNearest] = useState(false)
  const [nearestMessage, setNearestMessage] = useState('')
  const visibleBiomes = state.edition === 'Java'
    ? javaBiomes
    : BIOMES.slice(0, state.dimension === 'Overworld' ? 19 : 4)
  const selectedBiome = state.edition === 'Java'
    ? selectedJavaBiome ?? {
      name: generationStatus === 'error' ? 'Java engine unavailable' : 'Loading Java biomes…',
      color: '#b8d5df',
    }
    : getBiome(state.seed, state.edition, state.dimension, Math.round(state.position.x), Math.round(state.position.z))
  const javaReady = state.edition === 'Java' && generationStatus === 'ready'

  const handleGenerationError = useCallback((message: string) => {
    setGenerationError(message)
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const seed = params.get('seed')
    if (seed) { state.setSeed(seed); setSeedDraft(seed) }
  }, [])

  useEffect(() => {
    let active = true
    setGenerationError('')
    setNearestMessage('')
    if (state.edition === 'Bedrock') {
      setGenerationStatus('ready')
      setJavaBiomes([])
      setJavaStructureTypes([])
      setJavaProfile('')
      setSelectedJavaBiome(null)
      return () => { active = false }
    }

    setGenerationStatus('loading')
    const config = javaConfig(state.seed, state.version, state.dimension)
    void initializeJavaGeneration(config).then(info => {
      if (!active) return
      setJavaBiomes(info.biomes)
      setJavaStructureTypes(info.structures)
      setJavaProfile(info.profileLabel)
      setGenerationStatus('ready')
    }).catch(error => {
      if (!active) return
      setGenerationError(error instanceof Error ? error.message : String(error))
      setGenerationStatus('error')
    })
    return () => { active = false }
  }, [state.seed, state.edition, state.version, state.dimension, handleGenerationError])

  useEffect(() => {
    if (state.edition !== 'Java' || generationStatus !== 'ready') {
      setSelectedJavaBiome(null)
      return
    }
    let active = true
    const timer = window.setTimeout(() => {
      void getJavaBiomeAt(
        javaConfig(state.seed, state.version, state.dimension),
        Math.round(state.position.x),
        state.biomeY,
        Math.round(state.position.z),
      ).then(biome => {
        if (active) {
          setSelectedJavaBiome(biome)
          setGenerationError('')
        }
      }).catch(error => {
        if (active) handleGenerationError(error instanceof Error ? error.message : String(error))
      })
    }, 120)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [state.seed, state.edition, state.version, state.dimension, state.position.x, state.position.z, state.biomeY, generationStatus, handleGenerationError])

  const generate = () => {
    const normalized = seedDraft.trim() || '0'
    state.setSeed(normalized)
    setSeedDraft(normalized)
  }

  const copySeed = async () => navigator.clipboard?.writeText(state.seed)

  const randomSeed = () => {
    const value = `${Math.floor(Math.random() * 18_000_000_000) - 9_000_000_000}`
    setSeedDraft(value)
    state.setSeed(value)
  }

  const saveSeed = () => {
    const next = [state.seed, ...savedSeeds.filter(seed => seed !== state.seed)].slice(0, 12)
    setSavedSeeds(next)
    localStorage.setItem('seedmap-seeds', JSON.stringify(next))
  }

  const share = async () => {
    const url = `${window.location.origin}${window.location.pathname}?seed=${encodeURIComponent(state.seed)}&edition=${state.edition}&version=${state.version}&dimension=${state.dimension}`
    await navigator.clipboard?.writeText(url)
  }

  const searchCoordinates = () => {
    const x = Number(searchX)
    const z = Number(searchZ)
    if (Number.isFinite(x) && Number.isFinite(z)) state.setPosition({ x, z })
  }

  const jumpNearest = async () => {
    if (findingNearest || (state.edition === 'Java' && generationStatus !== 'ready')) return
    setFindingNearest(true)
    setNearestMessage('')
    setGenerationError('')
    try {
      const structures = state.edition === 'Java'
        ? await getJavaStructures(javaConfig(state.seed, state.version, state.dimension), state.position.x, state.position.z, 1800)
        : generateStructures(state.seed, state.dimension, 3000)
      const candidates = structures
        .filter(structure => !state.enabledStructures.size || state.enabledStructures.has(structure.type))
        .sort((a, b) =>
          Math.hypot(a.x - state.position.x, a.z - state.position.z) -
          Math.hypot(b.x - state.position.x, b.z - state.position.z))
      const nearest = candidates[0]
      if (!nearest) {
        setNearestMessage('No enabled structure found nearby.')
        return
      }
      state.setSelectedStructure(nearest)
      state.setPosition({ x: nearest.x, z: nearest.z })
    } catch (error) {
      handleGenerationError(error instanceof Error ? error.message : String(error))
    } finally {
      setFindingNearest(false)
    }
  }

  const unsupportedInJava = (name: string) => state.edition === 'Java' && (
    (state.dimension === 'End' && name === 'End Gateway') ||
    (generationStatus === 'ready' && !javaStructureTypes.includes(name))
  )
  const profileDisplay = state.version === '1.21.4'
    ? 'Winter Drop'
    : javaProfile.replace(' profile', '')

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><Layers3 size={19} /></div>
          <span>SEED<span>MAP</span></span>
        </div>
        <div className="seed-controls">
          <label className="seed-field">
            <span>SEED</span>
            <input value={seedDraft} onChange={event => setSeedDraft(event.target.value)} onKeyDown={event => event.key === 'Enter' && generate()} />
          </label>
          <label className="select-field">
            <span>EDITION</span>
            <select value={state.edition} onChange={event => state.setEdition(event.target.value as typeof state.edition)}>
              <option>Java</option><option>Bedrock</option>
            </select>
          </label>
          <label className="select-field version-field">
            <span>VERSION</span>
            <select value={state.version} onChange={event => state.setVersion(event.target.value)}>
              {versions.map(version => <option key={version}>{version}</option>)}
            </select>
          </label>
          <label className="select-field">
            <span>DIMENSION</span>
            <select value={state.dimension} onChange={event => state.setDimension(event.target.value as Dimension)}>
              <option>Overworld</option><option>Nether</option><option>End</option>
            </select>
          </label>
          <button className="generate-button" onClick={generate}>Generate map</button>
        </div>
        <div className="top-actions">
          <div className="saved-seeds-menu">
            <button className="soft-button" onClick={() => setSavedOpen(!savedOpen)} aria-expanded={savedOpen}>
              <Bookmark size={15} /> <span>Load from saved</span> <ChevronDown size={13} />
            </button>
            {savedOpen && (
              <div className="saved-seeds-popover">
                {savedSeeds.length ? savedSeeds.map(seed => (
                  <button key={seed} onClick={() => { state.setSeed(seed); setSeedDraft(seed); setSavedOpen(false) }}>
                    {seed}<span>Load</span>
                  </button>
                )) : <p>No saved seeds yet.</p>}
              </div>
            )}
          </div>
          <button className="soft-button compact-button" title="Random seed" aria-label="Random seed" onClick={randomSeed}><Dices size={16} /></button>
          <button className="soft-button compact-button" title="Save seed" aria-label="Save seed" onClick={saveSeed}><Save size={16} /></button>
          <button className="soft-button compact-button" title="Copy seed" aria-label="Copy seed" onClick={copySeed}><Copy size={16} /></button>
        </div>
      </header>

      <section className="featurebar">
        <div className="feature-heading">
          <Layers3 size={16} />
          <span>Features</span>
          <small title="Unavailable structures are disabled for the selected Java generation profile">
            {state.edition === 'Java' && generationStatus === 'ready'
              ? javaStructureTypes.length
              : allStructures[state.dimension].length}
          </small>
        </div>
        <div className="feature-icons">
          {allStructures[state.dimension].map(name => {
            const enabled = !state.enabledStructures.size || state.enabledStructures.has(name)
            const unsupported = unsupportedInJava(name)
            return (
              <button
                key={name}
                className="feature-icon"
                title={unsupported ? `${name} placement is unavailable in this Java generation profile` : name}
                aria-label={`${enabled ? 'Hide' : 'Show'} ${name}`}
                aria-pressed={enabled}
                disabled={unsupported}
                onClick={() => state.toggleStructure(name)}
              >
                <img src={getStructureIconSvg(name)} alt="" />
              </button>
            )
          })}
          <button className={`biome-trigger ${biomesOpen ? 'active' : ''}`} onClick={() => setBiomesOpen(!biomesOpen)} aria-expanded={biomesOpen}>
            <Leaf size={15} /> Biomes <ChevronDown size={13} />
          </button>
        </div>
        {biomesOpen && (
          <div className="biome-popover">
            <div className="popover-heading">
              <div><Leaf size={15} /><strong>Highlight biomes</strong></div>
              <button onClick={() => setBiomesOpen(false)} aria-label="Close biome list">×</button>
            </div>
            <div className="biome-options">
              {visibleBiomes.map(biome => (
                <button key={biome.name} className={state.enabledBiomes.has(biome.name) ? 'selected' : ''} onClick={() => state.toggleBiome(biome.name)}>
                  <span className="biome-swatch" style={{ background: biome.color }} />
                  <span>{biome.name}</span>
                  {state.enabledBiomes.has(biome.name) ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <main className={`main-view view-${state.viewMode.toLowerCase()}`}>
        {(state.viewMode === '2D' || state.viewMode === 'Split') && <div className="view-pane"><Map2D showGrid={showGrid} javaReady={javaReady} onGenerationError={handleGenerationError} /></div>}
        {(state.viewMode === '3D' || state.viewMode === 'Split') && <div className="view-pane"><Map3D javaReady={javaReady} onGenerationError={handleGenerationError} /></div>}
        {state.viewMode === 'Split' && <div className="split-divider" />}
        {state.edition === 'Java' && generationStatus !== 'ready' && (
          <div className={`generation-overlay ${generationStatus}`} role={generationStatus === 'error' ? 'alert' : 'status'}>
            {generationStatus === 'error'
              ? `Java engine error: ${generationError}`
              : 'Loading Java generation engine…'}
          </div>
        )}
      </main>

      <footer className="map-controls">
        <div className="map-control-group">
          <div className="biome-readout">
            <span className="biome-swatch" style={{ background: selectedBiome.color }} />
            <span>{selectedBiome.name}</span>
          </div>
          <div className="coordinate-inputs">
            <label>X <input value={searchX} onChange={event => setSearchX(event.target.value)} placeholder="0" /></label>
            <label>Z <input value={searchZ} onChange={event => setSearchZ(event.target.value)} placeholder="0" /></label>
            <button className="go-button" onClick={searchCoordinates} title="Go to coordinates"><Search size={14} /> Go</button>
          </div>
          <button className="nearest-button" onClick={() => void jumpNearest()} disabled={findingNearest || (state.edition === 'Java' && generationStatus !== 'ready')}>
            {findingNearest ? 'Searching…' : 'Nearest structure'}
          </button>
          {nearestMessage && <span className="nearest-message">{nearestMessage}</span>}
        </div>
        <div className="map-control-group map-control-actions">
          {state.selectedStructure && (
            <div className="selected-info">
              <img src={getStructureIconSvg(state.selectedStructure.type)} alt="" />
              <span>{state.selectedStructure.name}</span>
              <b>{state.selectedStructure.x}, {state.selectedStructure.z}</b>
            </div>
          )}
          <div className="view-switcher" aria-label="Map view">
            <button className={state.viewMode === '2D' ? 'active' : ''} onClick={() => state.setViewMode('2D')}><Map size={14} /> 2D</button>
            <button className={state.viewMode === '3D' ? 'active' : ''} onClick={() => state.setViewMode('3D')}><Box size={14} /> 3D</button>
            <button className={state.viewMode === 'Split' ? 'active' : ''} onClick={() => state.setViewMode('Split')}><Layers3 size={14} /> Split</button>
          </div>
          <label className="terrain-control">
            <Mountain size={15} />
            <span>{state.viewMode === '3D' ? 'Terrain' : '2D Layer'}</span>
            {state.viewMode === '3D' ? (
              <select value={state.terrainMode} onChange={event => state.setTerrainMode(event.target.value as typeof state.terrainMode)} aria-label="Terrain style">
                <option value="realistic">Surface</option>
                <option value="biome">Biomes</option>
                <option value="height">Height</option>
                <option value="voxel">Voxel</option>
                <option value="wireframe">Wireframe</option>
              </select>
            ) : (
              <select value={state.map2dMode} onChange={event => state.setMap2dMode(event.target.value as typeof state.map2dMode)} aria-label="2D layer style">
                <option value="relief">Biome + Relief</option>
                <option value="biomes">Biomes Flat</option>
                <option value="heightmap">Heightmap</option>
              </select>
            )}
          </label>
          {state.edition === 'Java' && (
            <label className="terrain-control" title="Biome sampling Y-level">
              <span>Y</span>
              <select value={state.biomeY} onChange={event => state.setBiomeY(Number(event.target.value))} aria-label="Biome Y level">
                <option value={63}>63 (Surface)</option>
                <option value={128}>128 (Peaks)</option>
                <option value={0}>0 (Caves)</option>
                <option value={-54}>-54 (Deep Dark)</option>
              </select>
            </label>
          )}
          <label className="grid-control"><input type="checkbox" checked={showGrid} onChange={event => setShowGrid(event.target.checked)} /> Grid lines</label>
          {state.viewMode !== '3D' && state.edition === 'Java' && state.dimension === 'Overworld' && (
            <label className="grid-control"><input type="checkbox" checked={state.showSlimeChunks} onChange={event => state.setShowSlimeChunks(event.target.checked)} /> Slime chunks</label>
          )}
          <button className="soft-button share-button" title="Share map" onClick={share}><Share2 size={14} /> Share</button>
          <button className="soft-button compact-button settings-button" title="Settings"><Settings size={15} /></button>
        </div>
        <div className="map-status">
          <span className={`status-dot ${generationStatus === 'ready' && generationError ? 'error' : generationStatus}`} />
          <span>Seed {state.seed} · {state.edition} {state.version}</span>
          <span className="status-separator">|</span>
          <span>X {Math.round(state.position.x)} · Z {Math.round(state.position.z)}</span>
          <span
            className={`accuracy-badge ${generationStatus === 'ready' && generationError ? 'error' : generationStatus}`}
            title={state.edition === 'Java'
              ? `${generationError ? `Generation error: ${generationError}. ` : ''}Cubiomes Java generation profile: ${javaProfile || state.version}. Biomes are sampled at Y=${state.biomeY}; surface height is approximate; structure viability can have terrain-dependent false positives. Minecraft 1.20.1 uses the 1.20.6 profile, and the 1.21 Winter Drop patch match for 1.21.4 is not guaranteed.`
              : 'Bedrock generation is a deterministic preview, not exact Minecraft generation.'}
          >
            {state.edition === 'Bedrock'
              ? 'Bedrock preview'
              : generationStatus === 'loading'
                ? 'Loading Java engine'
                : generationStatus === 'error'
                  ? 'Java engine error'
                  : generationError
                    ? 'Java generation error'
                  : `Java ${profileDisplay} · height preview`}
          </span>
        </div>
      </footer>
    </div>
  )
}

export default App
