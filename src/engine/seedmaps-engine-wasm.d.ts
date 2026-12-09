declare module 'seedmaps-engine-wasm' {
  export interface SeedMapsWasmModule {
    HEAPU8: Uint8Array
    HEAP32: Int32Array
    UTF8ToString(pointer: number, length?: number): string
    _malloc(size: number): number
    _free(pointer: number): void
    _wasm_init(version: number, dimension: number, seedLow: number, seedHigh: number): number
    _wasm_get_biome(scale: number, x: number, y: number, z: number): number
    _wasm_biome_name_length(version: number, biomeId: number): number
    _wasm_biome_name_ptr(version: number, biomeId: number): number
    _wasm_structure_name_length(structureId: number): number
    _wasm_structure_name_ptr(structureId: number): number
    _wasm_structure_type_count(): number
    _wasm_structure_region_size(structureId: number, version: number): number
    _wasm_structure_pos(
      structureId: number,
      version: number,
      seedLow: number,
      seedHigh: number,
      regionX: number,
      regionZ: number,
      outputPointer: number,
    ): number
    _wasm_structure_viable(structureId: number, x: number, z: number): number
    _wasm_biome_colors(outputPointer: number): void
  }

  export default function createModule(options?: {
    locateFile?: (path: string, scriptDirectory: string) => string
  }): Promise<SeedMapsWasmModule>
}

declare module '*.wasm?url' {
  const url: string
  export default url
}
