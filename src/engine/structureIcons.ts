const structureIcons: Record<string, string[]> = {
  Village: ['0200020', '2220222', '1310131', '1110111', '1310131', '3330333', '0000000'],
  'Desert Temple': ['0002000', '0022200', '0222220', '2222222', '2311132', '2333332', '2222222'],
  'Jungle Temple': ['0002000', '0022200', '0222220', '0211120', '0213120', '0333330', '0030300'],
  'Ancient City': ['0003000', '0032300', '0322230', '3221223', '3222223', '0333330', '0000000'],
  Stronghold: ['0333330', '3211123', '3111113', '3112113', '3112113', '3333333', '0000000'],
  'Woodland Mansion': ['0232320', '2222222', '3111113', '3121213', '3111113', '3333333', '0000000'],
  'Ocean Monument': ['0302030', '0203020', '0022200', '0222220', '2212122', '2222222', '0000000'],
  'Trial Chamber': ['0000000', '0222220', '0211120', '0233320', '0233320', '0222220', '0000000'],
  'Pillager Outpost': ['0002000', '0022200', '0021200', '0022200', '0021200', '0333330', '0000000'],
  Shipwreck: ['0000012', '0000121', '0001211', '0012111', '0121111', '1233333', '0000000'],
  'Buried Treasure': ['0000000', '0222220', '2311132', '2312132', '2333332', '0222220', '0000000'],
  'Ruined Portal': ['0233320', '0322230', '3211132', '3211132', '3211132', '0322230', '0033300'],
  Mineshaft: ['3300033', '3300033', '0133310', '0012100', '0012100', '3333333', '0000000'],
  'Nether Fortress': ['2323232', '2222222', '0311130', '0311130', '0311130', '3333333', '0000000'],
  Bastion: ['2323232', '2222222', '3211123', '3113113', '3113113', '3333333', '0000000'],
  'End City': ['0002000', '0022200', '0002000', '0323230', '0022200', '0021200', '0033300'],
  'End Gateway': ['0022200', '0233320', '2311132', '2310132', '2311132', '0233320', '0022200'],
}

const structureColors: Record<string, string> = {
  Village: '#e5c07b',
  'Desert Temple': '#d3b88c',
  'Jungle Temple': '#50a078',
  'Ancient City': '#7d91a8',
  Stronghold: '#c5c5c5',
  'Woodland Mansion': '#9a8170',
  'Ocean Monument': '#65bfc1',
  'Trial Chamber': '#a6b5a2',
  'Pillager Outpost': '#9b9b78',
  Shipwreck: '#7c5a42',
  'Buried Treasure': '#c9a45c',
  'Ruined Portal': '#81758f',
  Mineshaft: '#8a704d',
  'Nether Fortress': '#d86a51',
  Bastion: '#b75d45',
  'End City': '#9e83b4',
  'End Gateway': '#4fc3ce',
}

const fallbackIcon = ['0002000', '0022200', '0211120', '0213120', '0211120', '0022200', '0002000']

function getColorChannels(color: string) {
  const value = Number.parseInt(color.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function adjustColor(color: string, amount: number) {
  const channels = getColorChannels(color).map(channel =>
    Math.round(amount < 0 ? channel * (1 + amount) : channel + (255 - channel) * amount),
  )
  return `#${channels.map(channel => channel.toString(16).padStart(2, '0')).join('')}`
}

function getPalette(type: string) {
  const base = structureColors[type] || '#d4b56c'
  return { '1': base, '2': adjustColor(base, 0.4), '3': adjustColor(base, -0.4) }
}

export function drawStructureIcon(
  context: CanvasRenderingContext2D,
  type: string,
  x: number,
  y: number,
  size: number,
) {
  const rows = structureIcons[type] || fallbackIcon
  const palette = getPalette(type)
  const cellSize = size / 9

  rows.forEach((row, rowIndex) => {
    for (let column = 0; column < row.length; column++) {
      const shade = palette[row[column] as keyof typeof palette]
      if (!shade) continue
      context.fillStyle = shade
      context.fillRect(x + (column + 1) * cellSize, y + (rowIndex + 1) * cellSize, cellSize, cellSize)
    }
  })
}

export function getStructureIconSvg(type: string) {
  const rows = structureIcons[type] || fallbackIcon
  const palette = getPalette(type)
  const pixels = rows.flatMap((row, rowIndex) =>
    [...row].flatMap((shade, column) => {
      const color = palette[shade as keyof typeof palette]
      return color
        ? [`<rect x="${column + 1}" y="${rowIndex + 1}" width="1" height="1" fill="${color}"/>`]
        : []
    }),
  )
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" shape-rendering="crispEdges">${pixels.join('')}</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
