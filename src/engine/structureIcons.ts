const PALETTE: Record<string, string> = {
  '.': '',
  K: '#121820', // dark outline
  W: '#8b5a2b', // oak wood
  w: '#b8864f', // light wood / planks
  S: '#8a9199', // stone / cobble
  s: '#5c636b', // dark stone
  D: '#38414a', // deepslate
  d: '#232930', // deep blackstone / bedrock
  T: '#e6c98a', // sandstone / endstone
  t: '#c29b59', // dark sand / ochre
  O: '#d97736', // orange terracotta / copper
  B: '#3b82c4', // blue terracotta / water
  C: '#4fd1c5', // cyan prismarine / sculk
  c: '#28827a', // dark prismarine
  G: '#f4c430', // gold
  E: '#4ade80', // emerald / eye of ender
  e: '#15803d', // dark green / moss
  P: '#a855f7', // purpur / portal
  p: '#6b21a8', // dark purpur / obsidian
  R: '#e0483c', // red nether / X
  r: '#7f2424', // dark nether brick
  H: '#f8fafc', // white sail / snow / lantern
}

const structureIcons: Record<string, string[]> = {
  // Pitched-roof villager house with tan walls & oak door
  Village: [
    '....KKKK....',
    '...KWWWWK...',
    '..KWWWWWWK..',
    '.KWWWWWWWWK.',
    'KTTTTTTTTTTK',
    'KTTBBTTBBTTK',
    'KTTTTTTTTTTK',
    'KTTWWTTWWTTK',
    'KTTWWTTTTTTK',
    'KSSSSSSSSSSK',
    'KKKKKKKKKKKK',
  ],
  // Sandstone pyramid with twin towers & orange/blue terracotta center
  'Desert Temple': [
    '....KKKK....',
    '...KTTTTK...',
    '..KTTOTTTK..',
    '.KTTTOTTTTK.',
    'KKTTTOBTTTKK',
    'KTKTTOTTTKTK',
    'KTKTTTTTTKTK',
    'KTKTTddTTKTK',
    'KTKTTddTTKTK',
    'KTTTTTTTTTTK',
    'KKKKKKKKKKKK',
  ],
  // Mossy cobblestone jungle shrine
  'Jungle Temple': [
    '...KKKKKK...',
    '..KSeSSeSK..',
    '.KSSeeSSeeK.',
    'KSSSeSSSSSeK',
    'KSeSSddSSSeK',
    'KSSSSddSSSSK',
    'KeSSSddSSSeK',
    'KSSSSSSSSSSK',
    'KSSeeSSeeSSK',
    'KSSSSSSSSSSK',
    'KKKKKKKKKKKK',
  ],
  // Deepslate archway with glowing cyan sculk sensor core
  'Ancient City': [
    '...KKKKKK...',
    '..KDDDDDDK..',
    '.KDDCCCCDDK.',
    'KDDCCCHCCDDK',
    'KDDCCCHCCDDK',
    'KDDCddddCDDK',
    'KDDddddddDDK',
    'KDDCddddCDDK',
    'KDDDDDDDDDDK',
    'KDDDDDDDDDDK',
    'KKKKKKKKKKKK',
  ],
  // Eye of Ender framed in stone bricks
  Stronghold: [
    '..KKKKKKKK..',
    '.KSSSSSSSSK.',
    'KSSeeeeeeSSK',
    'KSeEEEEEEeSK',
    'KSeEEKKKEeSK',
    'KSeEEKKKEeSK',
    'KSeEEEEEEeSK',
    'KSSeeeeeeSSK',
    'KSSSSSSSSSSK',
    '.KSSSSSSSSK.',
    '..KKKKKKKK..',
  ],
  // Dark oak roofed Woodland Mansion with pale walls & pillars
  'Woodland Mansion': [
    '..KKKKKKKK..',
    '.KWWWWWWWWK.',
    'KWWWWWWWWWWK',
    'KTTTTTTTTTTK',
    'KTWBBTTBBWTK',
    'KTWTTTTTTWTK',
    'KSSSSSSSSSSK',
    'KSWSSddSSWSK',
    'KSWSSddSSWSK',
    'KSSSSSSSSSSK',
    'KKKKKKKKKKKK',
  ],
  // Prismarine pyramid with glowing sea-lantern eye
  'Ocean Monument': [
    '....KKKK....',
    '...KCCCCK...',
    '..KCcCCcCK..',
    '.KCcCHHCcCK.',
    'KCcCCCCCCcCK',
    'KcCCCCCCCCcK',
    'KcCCcCCcCCcK',
    'KccCCCCCCccK',
    'KCCCCCCCCCCK',
    'KccccccccccK',
    'KKKKKKKKKKKK',
  ],
  // Copper & oxidized-tuff Trial Chamber with glowing key core
  'Trial Chamber': [
    '..KKKKKKKK..',
    '.KOOOOOOOOK.',
    'KOOCCCCCCCOK',
    'KOCCddddCCOK',
    'KOCddGGddCOK',
    'KOCddGGddCOK',
    'KOCCddddCCOK',
    'KOOCCCCCCCOK',
    'KOOOOOOOOOOK',
    '.KCCCCCCCCK.',
    '..KKKKKKKK..',
  ],
  // Tall dark-oak Pillager Outpost watchtower
  'Pillager Outpost': [
    '....KKKK....',
    '...KWWWWK...',
    '..KWWWWWWK..',
    '..KTTddTTK..',
    '...KWWWWK...',
    '...KWWWWK...',
    '...KSSSSK...',
    '..KSSddSSK..',
    '..KSSddSSK..',
    '..KSSSSSSK..',
    '..KKKKKKKK..',
  ],
  // Wooden Shipwreck hull with white sail
  Shipwreck: [
    '.....KK.....',
    '....KHHK....',
    '...KHHHHK...',
    '..KHHHHHHK..',
    '..KHHHHHHK..',
    '.....KK.....',
    'KWWWWWWWWWWK',
    '.KwwwwwwwwK.',
    '..KWWWWWWK..',
    '...KKKKKK...',
    '............',
  ],
  // Classic red X treasure mark
  'Buried Treasure': [
    '.KKK....KKK.',
    'KRRRK..KRRRK',
    'KRRRRKKRRRRK',
    '.KRRRRRRRRK.',
    '..KRRRRRRK..',
    '..KRRRRRRK..',
    '.KRRRRRRRRK.',
    'KRRRRKKRRRRK',
    'KRRRK..KRRRK',
    '.KKK....KKK.',
    '............',
  ],
  // Obsidian frame with glowing purple portal & gold block
  'Ruined Portal': [
    '..KKKKKKKK..',
    '.KddddddddK.',
    'KddPPPPPPddK',
    'KdPPpPPpPPdK',
    'KdPPPPPPPPdK',
    'KdPPpPPpPPdK',
    'KdPPPPPPPPdK',
    'KddddGGddddK',
    'KrrddddddrrK',
    '.KKKKKKKKKK.',
    '............',
  ],
  // Wooden mineshaft support arch with iron rail
  Mineshaft: [
    'KKKKKKKKKKKK',
    'KWWWWWWWWWWK',
    'KWWKKKKKKWWK',
    'KWK......KWK',
    'KWK......KWK',
    'KWK.KSSK.KWK',
    'KWK.KWWK.KWK',
    'KWK.KSSK.KWK',
    'KWKKSSSSKKWK',
    'KKKKKKKKKKKK',
    '............',
  ],
  // Swamp witch hut on stilts with potion cauldron
  'Witch Hut': [
    '..KKKKKKKK..',
    '.KDDDDDDDDK.',
    'KDDWWWWWWDDK',
    'KDWPPWWPPWDK',
    'KDWWWWWWWWKD',
    '.KKWWWWWWKK.',
    '..KW.KK.WK..',
    '..KW.KP.WK..',
    '..KW....WK..',
    '..KK....KK..',
    '............',
  ],
  // Snow dome igloo with ice doorway
  Igloo: [
    '...KKKKKK...',
    '..KWWWWWWK..',
    '.KWWwwwwWWK.',
    'KWWwwwwwwWWK',
    'KWWwKKKKwWWK',
    'KWWwKBBKwWWK',
    'KWWwKBBKwWWK',
    'KWWWWWWWWWWK',
    '.KKKKKKKKKK.',
    '............',
  ],
  // Underwater stone & prismarine ocean ruin
  'Ocean Ruin': [
    '.KK.KKKK.KK.',
    'KBBKSSSSKBBK',
    'KSSSCCCSSSSK',
    'KSSCBBBBCSBK',
    'KSSCBCCBCSSK',
    'KSSCBBBBCSBK',
    'KSSCSSSSCSSK',
    'KSSSSSSSSSSK',
    '.KKKKKKKKKK.',
    '............',
  ],
  // Terracotta & mud brick trail ruins arch
  'Trail Ruins': [
    '..KKKKKKKK..',
    '.KTTTTTTTTK.',
    'KTtCCCCCCtTK',
    'KTCKKKKKKCTK',
    'KTCK....KCTK',
    'KTtK.GG.KtTK',
    'KTTK....KTTK',
    'KTTKKKKKKTTK',
    'KTTTTTTTTTTK',
    '.KKKKKKKKKK.',
    '............',
  ],
  // Dark red Nether Brick fortress with lava glow
  'Nether Fortress': [
    'KK.KK..KK.KK',
    'KrKKrKKrKKrK',
    'KrrrrrrrrrrK',
    'KrrOrrrrOrrK',
    'KrrrrrrrrrrK',
    'KrrrddddrrrK',
    'KrrrddddrrrK',
    'KrrrddddrrrK',
    'KrrrrrrrrrrK',
    'KKKKKKKKKKKK',
    '............',
  ],
  // Blackstone Bastion Remnant with gold trim
  Bastion: [
    'KKK..KK..KKK',
    'KdKKKKKKKdKK',
    'KddddddddddK',
    'KdGGGGGGGGdK',
    'Kddddddddddd',
    'KdddGGGGdddK',
    'KdddGddGdddK',
    'KdddGddGdddK',
    'KddddddddddK',
    'KKKKKKKKKKKK',
    '............',
  ],
  // Purpur tower with End Stone base & magenta spire
  'End City': [
    '....KKKK....',
    '...KPPPPK...',
    '..KPPppPPK..',
    '..KPPPPPPK..',
    '...KPPPPK...',
    '..KPPHHPPK..',
    '..KPPPPPPK..',
    '..KTTTTTTK..',
    '..KTTTTTTK..',
    '..KKKKKKKK..',
    '............',
  ],
  // Bedrock-capped starry End Gateway
  'End Gateway': [
    '..KKKKKKKK..',
    '.KddddddddK.',
    '..KKKKKKKK..',
    '..KppCCppK..',
    '.KppCHHCppK.',
    '.KppCCCCppK.',
    '..KppCCppK..',
    '..KKKKKKKK..',
    '.KddddddddK.',
    '..KKKKKKKK..',
    '............',
  ],
}

const fallbackIcon = [
  '..KKKKKKKK..',
  '.KCCCCCCCCK.',
  'KCCCHHHHCCCK',
  'KCCHHHHHHCCK',
  'KCCCHHHHCCCK',
  '.KCCCCCCCCK.',
  '..KKKKKKKK..',
]

export function drawStructureIcon(
  context: CanvasRenderingContext2D,
  type: string,
  x: number,
  y: number,
  size: number,
) {
  const rows = structureIcons[type] || fallbackIcon
  const cols = rows[0].length
  const total = cols + 2
  const cellSize = size / total

  context.fillStyle = 'rgba(13, 21, 28, 0.85)'
  context.fillRect(x, y, size, size)
  context.strokeStyle = 'rgba(226, 238, 244, 0.35)'
  context.lineWidth = Math.max(1, size * 0.06)
  context.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1)

  rows.forEach((row, rowIndex) => {
    for (let column = 0; column < row.length; column++) {
      const color = PALETTE[row[column]]
      if (!color) continue
      context.fillStyle = color
      context.fillRect(x + (column + 1) * cellSize, y + (rowIndex + 1) * cellSize, cellSize + 0.2, cellSize + 0.2)
    }
  })
}

export function getStructureIconSvg(type: string) {
  const rows = structureIcons[type] || fallbackIcon
  const cols = rows[0].length
  const total = cols + 2
  const pixels = rows.flatMap((row, rowIndex) =>
    [...row].flatMap((key, column) => {
      const color = PALETTE[key]
      return color
        ? [`<rect x="${column + 1}" y="${rowIndex + 1}" width="1" height="1" fill="${color}"/>`]
        : []
    }),
  )
  const bg = `<rect x="0" y="0" width="${total}" height="${total}" rx="2" fill="rgba(13,21,28,0.88)" stroke="rgba(226,238,244,0.32)" stroke-width="0.6"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">${bg}${pixels.join('')}</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
