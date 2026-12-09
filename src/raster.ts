import { deflateSync } from "node:zlib"

export type Point = [number, number]

// Just enough of a 2D canvas for the train drawings: filled rectangles and polygons, with antialiasing,
// drawn into layers that can be clipped to a polygon. Coordinates are in points; `scale` pixels per point.
export class Raster {
  // Premultiplied RGBA, 0–1.
  readonly pixels: Float32Array
  readonly pixelWidth: number
  readonly pixelHeight: number

  constructor(
    readonly width: number,
    readonly height: number,
    readonly scale: number,
  ) {
    this.pixelWidth = Math.ceil(width * scale)
    this.pixelHeight = Math.ceil(height * scale)
    this.pixels = new Float32Array(this.pixelWidth * this.pixelHeight * 4)
  }

  layer(): Raster {
    return new Raster(this.width, this.height, this.scale)
  }

  rect(x: number, y: number, width: number, height: number, color: string, opacity = 1) {
    this.fill(this.rectCoverage(x, y, width, height), color, opacity)
  }

  polygon(points: Point[], color: string) {
    this.fill(this.polygonCoverage(points), color, 1)
  }

  // Draws `layer` onto this raster, keeping only what falls inside `clip`.
  composite(layer: Raster, clip: Point[]) {
    const mask = this.polygonCoverage(clip)
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] === 0) continue
      for (let c = 0; c < 4; c++) {
        this.pixels[i * 4 + c] = layer.pixels[i * 4 + c] * mask[i] + this.pixels[i * 4 + c] * (1 - layer.pixels[i * 4 + 3] * mask[i])
      }
    }
  }

  png(): Buffer {
    const rowLength = this.pixelWidth * 4 + 1
    const raw = Buffer.alloc(rowLength * this.pixelHeight)
    for (let y = 0; y < this.pixelHeight; y++) {
      for (let x = 0; x < this.pixelWidth; x++) {
        const i = (y * this.pixelWidth + x) * 4
        const alpha = this.pixels[i + 3]
        const offset = y * rowLength + 1 + x * 4
        for (let c = 0; c < 3; c++) raw[offset + c] = alpha > 0 ? Math.round((this.pixels[i + c] / alpha) * 255) : 0
        raw[offset + 3] = Math.round(alpha * 255)
      }
    }
    const header = Buffer.alloc(13)
    header.writeUInt32BE(this.pixelWidth, 0)
    header.writeUInt32BE(this.pixelHeight, 4)
    header.set([8, 6, 0, 0, 0], 8)
    // The pixel density, so the image shows at its size in points rather than twice as large.
    const density = Buffer.alloc(9)
    const pixelsPerMetre = Math.round((this.scale * 72) / 0.0254)
    density.writeUInt32BE(pixelsPerMetre, 0)
    density.writeUInt32BE(pixelsPerMetre, 4)
    density[8] = 1
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", header),
      chunk("pHYs", density),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", Buffer.alloc(0)),
    ])
  }

  private fill(coverage: Float32Array, color: string, opacity: number) {
    const [r, g, b] = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16) / 255)
    for (let i = 0; i < coverage.length; i++) {
      const alpha = coverage[i] * opacity
      if (alpha === 0) continue
      const p = i * 4
      this.pixels[p] = r * alpha + this.pixels[p] * (1 - alpha)
      this.pixels[p + 1] = g * alpha + this.pixels[p + 1] * (1 - alpha)
      this.pixels[p + 2] = b * alpha + this.pixels[p + 2] * (1 - alpha)
      this.pixels[p + 3] = alpha + this.pixels[p + 3] * (1 - alpha)
    }
  }

  // Exact area coverage per pixel.
  private rectCoverage(x: number, y: number, width: number, height: number): Float32Array {
    const coverage = new Float32Array(this.pixelWidth * this.pixelHeight)
    const [left, top, right, bottom] = [x, y, x + width, y + height].map((value) => value * this.scale)
    for (let py = Math.max(0, Math.floor(top)); py < Math.min(this.pixelHeight, Math.ceil(bottom)); py++) {
      const dy = Math.min(bottom, py + 1) - Math.max(top, py)
      for (let px = Math.max(0, Math.floor(left)); px < Math.min(this.pixelWidth, Math.ceil(right)); px++) {
        coverage[py * this.pixelWidth + px] = dy * (Math.min(right, px + 1) - Math.max(left, px))
      }
    }
    return coverage
  }

  // Coverage sampled on a 4×4 grid inside each pixel.
  private polygonCoverage(points: Point[]): Float32Array {
    const SAMPLES = 4
    const coverage = new Float32Array(this.pixelWidth * this.pixelHeight)
    const scaled = points.map(([x, y]) => [x * this.scale, y * this.scale])
    const xs = scaled.map(([x]) => x)
    const ys = scaled.map(([, y]) => y)
    for (let py = Math.max(0, Math.floor(Math.min(...ys))); py < Math.min(this.pixelHeight, Math.ceil(Math.max(...ys))); py++) {
      for (let px = Math.max(0, Math.floor(Math.min(...xs))); px < Math.min(this.pixelWidth, Math.ceil(Math.max(...xs))); px++) {
        let inside = 0
        for (let sy = 0; sy < SAMPLES; sy++) {
          for (let sx = 0; sx < SAMPLES; sx++) {
            if (contains(scaled, px + (sx + 0.5) / SAMPLES, py + (sy + 0.5) / SAMPLES)) inside++
          }
        }
        coverage[py * this.pixelWidth + px] = inside / (SAMPLES * SAMPLES)
      }
    }
    return coverage
  }
}

// A quadratic Bézier curve from `from` to `to`, as points after `from`.
export function curve(from: Point, control: Point, to: Point, segments = 8): Point[] {
  return Array.from({ length: segments }, (_, index) => {
    const t = (index + 1) / segments
    const u = 1 - t
    return [u * u * from[0] + 2 * u * t * control[0] + t * t * to[0], u * u * from[1] + 2 * u * t * control[1] + t * t * to[1]]
  })
}

function contains(points: number[][], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]
    const [xj, yj] = points[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data])
  let crc = 0xffffffff
  for (const byte of body) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0)
  return Buffer.concat([length, body, checksum])
}
