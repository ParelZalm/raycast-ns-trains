import { TrainStock } from "./api/ns"
import { curve, Point, Raster } from "./raster"

// Not to scale: traced after NS's own unit drawings, but every carriage is the same length and coupled
// units get a gap, so a single or double train is obvious at a glance.
const CARRIAGE = 26
const HEIGHT = 18
const NOSE = 8
const COUPLING = 4
// Markdown images are centred, so the train sits at the left of a canvas about as wide as the detail pane.
const CANVAS = 420
// Pixels per point, for Retina screens.
const SCALE = 2

interface Livery {
  body: string
  bands: { color: string; y: number; height: number }[]
  windows: { y: number; height: number }[]
  cap?: string
  nose?: string
  cab: string
}

const YELLOW = "#FFC917"
const WINDOW = "#AEB4BE"
const UNDERFRAME = "#4A4F57"
const NS_BLUE = "#003082"
const INTERCITY: Livery = {
  body: YELLOW,
  bands: [{ color: NS_BLUE, y: 5, height: 7 }],
  windows: [{ y: 6, height: 4 }],
  cab: "#1B1F2B",
}
// VIRM and DDZ: an upper deck framed in blue above the lower deck's band.
const DOUBLE_DECKER: Livery = {
  body: YELLOW,
  bands: [
    { color: NS_BLUE, y: 3, height: 4 },
    { color: NS_BLUE, y: 9.5, height: 4 },
  ],
  windows: [
    { y: 3.5, height: 3 },
    { y: 10, height: 3 },
  ],
  cab: "#1B1F2B",
}
const SPRINTER: Livery = {
  body: "#EEF0F3",
  bands: [{ color: "#3367C8", y: 3, height: 7 }],
  windows: [{ y: 6, height: 4 }],
  cap: YELLOW,
  nose: "#2E323A",
  cab: "#1B1F2B",
}
const SPRINTER_TYPES = /^(flirt|sng|slt|sgm)/i
const DOUBLE_DECKER_TYPES = /^(virm|ddz|dd)/i

function livery(type: string): Livery {
  if (SPRINTER_TYPES.test(type)) return SPRINTER
  if (DOUBLE_DECKER_TYPES.test(type)) return DOUBLE_DECKER
  return INTERCITY
}

// Tinycast only shows markdown images inlined as PNG data (Raycast handles those too), so the drawing is rasterised here.
// Each composition is drawn once and kept for the session.
const drawings = new Map<string, string>()

export function trainImageMarkdown(stock: TrainStock): string | undefined {
  const units = stock.units
    .filter((unit) => unit.carriages > 0)
    .map((unit) => ({ carriages: unit.carriages, livery: livery(unit.type) }))
  if (units.length === 0) return undefined
  const key = JSON.stringify(units)
  let drawing = drawings.get(key)
  if (!drawing) {
    const train = drawTrain(units)
    // Raycast sizes the image from the query (base64 never contains ? or &); Tinycast from the PNG's pixel density.
    drawing = `![](data:image/png;base64,${train.png().toString("base64")}?raycast-width=${train.width}&raycast-height=${train.height})`
    drawings.set(key, drawing)
  }
  return drawing
}

function drawTrain(units: { carriages: number; livery: Livery }[]): Raster {
  const width = Math.max(CANVAS, units.reduce((sum, unit) => sum + unit.carriages * CARRIAGE + COUPLING, 0))
  const canvas = new Raster(width, HEIGHT, SCALE)
  let x = 0
  for (const { carriages, livery } of units) {
    drawUnit(canvas, x, carriages * CARRIAGE, livery)
    x += carriages * CARRIAGE + COUPLING
  }
  return canvas
}

// One unit with a cab at both ends; everything is clipped to the body outline so the band and caps follow the noses.
function drawUnit(canvas: Raster, x: number, width: number, livery: Livery) {
  const right = x + width
  const body: Point[] = [
    [x + NOSE, 1],
    [right - NOSE, 1],
    ...curve([right - NOSE, 1], [right - 1, 2], [right, HEIGHT - 5]),
    [right, HEIGHT - 1],
    [x, HEIGHT - 1],
    [x, HEIGHT - 5],
    ...curve([x, HEIGHT - 5], [x + 1, 2], [x + NOSE, 1]),
  ]
  const unit = canvas.layer()
  unit.rect(x, 0, width, HEIGHT, livery.body)
  for (const band of livery.bands) unit.rect(x, band.y, width, band.height, band.color)
  for (let left = x; left < right; left += CARRIAGE) {
    const first = left === x
    const last = left + CARRIAGE >= right
    const windowsFrom = left + (first ? NOSE + 3 : 3)
    const windowsTo = left + CARRIAGE - (last ? NOSE + 3 : 8)
    for (const row of livery.windows) {
      for (let window = windowsFrom; window + 4 <= windowsTo; window += 6) unit.rect(window, row.y, 4, row.height, WINDOW)
    }
    if (!last) {
      // The door, with a thin outline, and the joint to the next carriage.
      unit.rect(left + CARRIAGE - 6.2, 3.8, 4.4, HEIGHT - 6.6, UNDERFRAME)
      unit.rect(left + CARRIAGE - 5.8, 4.2, 3.6, HEIGHT - 7.4, YELLOW)
      unit.rect(left + CARRIAGE - 0.5, 1, 1, HEIGHT - 2, UNDERFRAME, 0.5)
    }
  }
  if (livery.cap) {
    unit.rect(x, 0, NOSE + 4, 3, livery.cap)
    unit.rect(right - NOSE - 4, 0, NOSE + 4, 3, livery.cap)
  }
  if (livery.nose) {
    unit.rect(x, 7, 4, HEIGHT, livery.nose)
    unit.rect(right - 4, 7, 4, HEIGHT, livery.nose)
  }
  unit.polygon([[x + 2.5, 7.5], [x + NOSE - 1, 2.5], [x + NOSE + 1.5, 2.5], [x + NOSE + 1.5, 7.5]], livery.cab)
  unit.polygon([[right - 2.5, 7.5], [right - NOSE + 1, 2.5], [right - NOSE - 1.5, 2.5], [right - NOSE - 1.5, 7.5]], livery.cab)
  unit.rect(x, HEIGHT - 3, width, 3, UNDERFRAME)
  canvas.composite(unit, body)
}
