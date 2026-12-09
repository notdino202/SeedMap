# SeedMap

A React + TypeScript Minecraft seed map workspace with an interactive 2D biome canvas and Three.js terrain viewer.

## Run locally

```bash
npm install
npm run dev
```

Open the URL shown by Vite. Create a production bundle with:

```bash
npm run build
```

## Features

- Java and Bedrock edition controls, version and dimension selectors
- Deterministic 2D biome preview with pan, zoom, coordinates, structure markers, and PNG export
- Interactive Three.js terrain with orbit controls and selectable structure markers
- 2D, 3D, and split-screen modes
- Coordinate search, seed sharing, random seeds, and local saved seeds
- Dimension, biome, structure, and 3D visual-mode controls
- Responsive dark workspace layout

## Generation accuracy

The included engine is a self-contained deterministic preview. It is useful for visualization and interaction testing, but it does not claim exact parity with Minecraft's Java or Bedrock biome, terrain, or structure-placement algorithms. The status bar identifies preview-generated data clearly.

For exact generation, the engine boundary is isolated in `src/engine/worldGeneration.ts` so a verified Minecraft world-generation library or WebAssembly engine can replace the preview implementation without changing the rendering components.
