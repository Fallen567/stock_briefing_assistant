/** The shape of an ascii-magic-art piece module (the package ships plain JavaScript without types). */
export interface PieceMeta {
  slug: string
  name: string
  cols: number
  rows: number
  fps: number
  palette: Record<string, string>
  /** 'square' for halftone photo scenes (cells as tall as they are wide). */
  cell?: string
  still?: boolean
}
export interface PieceModule {
  meta: PieceMeta
  default: (...args: unknown[]) => (t: number) => unknown
}
export interface PlayOptions {
  speed?: number
  /** true: draw one frame and stop (reduced motion, or paused). */
  still?: boolean
  look?: { look?: string; all?: boolean }
  maxFps?: number
  /** Start at this time in seconds (resuming after a pause). */
  t0?: number
  onFrame?: (frame: unknown, t: number) => void
}
