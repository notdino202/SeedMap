import { useEffect, useMemo, useState } from 'react'
import { Copy, Dices, Eye, EyeOff, Menu, Search, Settings, Share2, Save, Map, Box, Layers3, Bookmark } from 'lucide-react'
import { Map2D } from './components/map2d/Map2D'
import { Map3D } from './components/map3d/Map3D'
import { useWorldStore } from './store/worldStore'
import { BIOMES, generateStructures, getBiome } from './engine/worldGeneration'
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
  const [sidebarTab, setSidebarTab] = useState<'filters' | 'locations'>('filters')
  const [savedSeeds, setSavedSeeds] = useState<string[]>(() => JSON.parse(localStorage.getItem('seedmap-seeds') || '[]'))
  const structures = useMemo(() => generateStructures(state.seed, state.dimension, 3000), [state.seed, state.dimension])
  const selectedBiome = getBiome(state.seed, state.edition, state.dimension, Math.round(state.position.x), Math.round(state.position.z)).name

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const seed = params.get('seed')
    if (seed) { state.setSeed(seed); setSeedDraft(seed) }
  }, [])

  const generate = () => {
    const normalized = seedDraft.trim().replace(/[^\-0-9]/g, '') || '0'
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

  const jumpNearest = () => {
    if (!structures.length) return
    const nearest = [...structures].sort((a, b) =>
      Math.hypot(a.x - state.position.x, a.z - state.position.z) -
      Math.hypot(b.x - state.position.x, b.z - state.position.z))[0]
    state.setSelectedStructure(nearest)
    state.setPosition({ x: nearest.x, z: nearest.z })
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="icon-button menu-button" onClick={() => state.setSidebarOpen(!state.sidebarOpen)}><Menu size={18} /></button>
        <div className="brand"><div className="brand-mark"><Layers3 size={19} /></div><span>SEED<span>MAP</span></span></div>
        <div className="seed-controls">
          <label className="seed-field"><span>WORLD SEED</span><input value={seedDraft} onChange={e => setSeedDraft(e.target.value)} onKeyDown={e => e.key === 'Enter' && generate()} /></label>
          <select value={state.edition} onChange={e => state.setEdition(e.target.value as typeof state.edition)} aria-label="Edition">
            <option>Java</option><option>Bedrock</option>
          </select>
          <select value={state.version} onChange={e => state.setVersion(e.target.value)} aria-label="Version">
            {versions.map(version => <option key={version}>{version}</option>)}
          </select>
          <select value={state.dimension} onChange={e => state.setDimension(e.target.value as Dimension)} aria-label="Dimension">
            <option>Overworld</option><option>Nether</option><option>End</option>
          </select>
          <button className="generate-button" onClick={generate}>Generate Map</button>
        </div>
        <div className="top-actions">
          <button className="icon-button" title="Random seed" onClick={randomSeed}><Dices size={17} /></button>
          <button className="icon-button" title="Copy seed" onClick={copySeed}><Copy size={17} /></button>
          <button className="icon-button" title="Save seed" onClick={saveSeed}><Save size={17} /></button>
          <button className="icon-button" title="Share" onClick={share}><Share2 size={17} /></button>
        </div>
      </header>

      <aside className={`sidebar ${state.sidebarOpen ? '' : 'closed'}`}>
        <div className="sidebar-tabs">
          <button className={sidebarTab === 'filters' ? 'active' : ''} onClick={() => setSidebarTab('filters')}><Layers3 size={16} /> Filters</button>
          <button className={sidebarTab === 'locations' ? 'active' : ''} onClick={() => setSidebarTab('locations')}><Bookmark size={16} /> Locations</button>
        </div>
        {sidebarTab === 'filters' ? (
          <div className="sidebar-scroll">
            <section>
              <h3>DIMENSION</h3>
              {(['Overworld', 'Nether', 'End'] as Dimension[]).map(dimension => (
                <button className={`dimension-row ${state.dimension === dimension ? 'active' : ''}`} key={dimension} onClick={() => state.setDimension(dimension)}>
                  <span className={`dimension-dot ${dimension.toLowerCase()}`} />{dimension}<span className="row-value">{state.dimension === dimension ? 'ON' : ''}</span>
                </button>
              ))}
            </section>
            <section>
              <h3>BIOMES <span>{BIOMES.length}</span></h3>
              <div className="filter-list">
                {BIOMES.slice(0, state.dimension === 'Overworld' ? 19 : 4).map(biome => (
                  <label className="filter-row" key={biome.name}>
                    <span className="biome-swatch" style={{ background: biome.color }} />
                    <span>{biome.name}</span>
                    <button type="button" className="eye-button" onClick={() => state.toggleBiome(biome.name)}>
                      {state.enabledBiomes.has(biome.name) ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </label>
                ))}
              </div>
            </section>
            <section>
              <h3>STRUCTURES <span>{allStructures[state.dimension].length}</span></h3>
              <div className="filter-list">
                {allStructures[state.dimension].map(name => (
                  <label className="filter-row" key={name}>
                    <span className="structure-swatch" />
                    <span>{name}</span>
                    <button type="button" className="eye-button" onClick={() => state.toggleStructure(name)}>
                      {state.enabledStructures.has(name) ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                  </label>
                ))}
              </div>
            </section>
          </div>
        ) : (
          <div className="sidebar-scroll">
            <section>
              <h3>SAVED SEEDS</h3>
              {savedSeeds.length ? savedSeeds.map(seed => (
                <button key={seed} className="saved-row" onClick={() => { state.setSeed(seed); setSeedDraft(seed) }}>{seed}<span>Load</span></button>
              )) : <p className="empty-text">No saved seeds yet.</p>}
            </section>
          </div>
        )}
      </aside>

      <main className={`main-view view-${state.viewMode.toLowerCase()}`}>
        {(state.viewMode === '2D' || state.viewMode === 'Split') && <div className="view-pane"><Map2D /></div>}
        {(state.viewMode === '3D' || state.viewMode === 'Split') && <div className="view-pane"><Map3D /></div>}
        {state.viewMode === 'Split' && <div className="split-divider" />}
      </main>

      <div className="view-switcher">
        <button className={state.viewMode === '2D' ? 'active' : ''} onClick={() => state.setViewMode('2D')}><Map size={15} /> 2D</button>
        <button className={state.viewMode === '3D' ? 'active' : ''} onClick={() => state.setViewMode('3D')}><Box size={15} /> 3D</button>
        <button className={state.viewMode === 'Split' ? 'active' : ''} onClick={() => state.setViewMode('Split')}><Layers3 size={15} /> Split</button>
      </div>

      <div className="coordinate-panel">
        <div className="coordinate-inputs">
          <label>X <input value={searchX} onChange={e => setSearchX(e.target.value)} placeholder="0" /></label>
          <label>Z <input value={searchZ} onChange={e => setSearchZ(e.target.value)} placeholder="0" /></label>
          <button onClick={searchCoordinates} title="Go to coordinates"><Search size={15} /></button>
        </div>
        <button className="nearest-button" onClick={jumpNearest}>Nearest structure</button>
      </div>

      <footer className="statusbar">
        <div><span className="status-dot" /> <b>{selectedBiome}</b></div>
        <div>Position <b>X {Math.round(state.position.x)} · Z {Math.round(state.position.z)}</b></div>
        {state.selectedStructure ? (
          <div className="selected-info"><span>{state.selectedStructure.name}</span><b>{state.selectedStructure.x}, {state.selectedStructure.z}</b></div>
        ) : <div className="selected-info muted">Select a structure marker</div>}
        <div className="accuracy-badge" title="Deterministic preview engine; not a replacement for exact Minecraft generation">Preview generation</div>
        <button className="icon-button"><Settings size={15} /></button>
      </footer>
    </div>
  )
}

export default App
