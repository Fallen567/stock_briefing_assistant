/**
 * Camera gestures, the camera part (PLAN phase 11). Turns webcam frames into GestureFrames for engine.ts.
 *
 * Privacy (proposal §7):
 * - Nothing starts until the user switches gestures on, and the camera is released on stop, on error and when
 *   the page goes away.
 * - Hand tracking runs in this browser tab (MediaPipe, WebAssembly). The model and its program files are served
 *   by this app (/mediapipe/...), so no frame and no request leaves the device. Frames are never stored.
 * - About 20 frames a second are looked at: enough to follow a quick swipe, and it keeps the laptop cool.
 *
 * Tests never use a real camera: the `FrameSource` interface lets them feed recorded or synthetic frames.
 */
import { fromMediaPipe, type GestureFrame } from './engine'

export type CameraStatus = 'off' | 'starting' | 'on' | 'denied' | 'unavailable' | 'error'

export interface FrameSource {
  /** Start producing frames; resolves once the first frame can be produced. */
  start(onFrame: (f: GestureFrame) => void, onError?: (error: CameraError) => void): Promise<void>
  stop(): void
  /** The live camera stream, for the small mirrored preview (null for test sources). */
  readonly stream: MediaStream | null
}

export class CameraError extends Error {
  readonly status: Extract<CameraStatus, 'denied' | 'unavailable' | 'error'>
  constructor(message: string, status: Extract<CameraStatus, 'denied' | 'unavailable' | 'error'>) {
    super(message)
    this.status = status
  }
}

const FRAME_MS = 1000 / 25 // screens refresh every 16.7 ms, so in practice every third refresh: 20 a second

/** Where the self-hosted MediaPipe files live (copied there by scripts/copy-mediapipe.mjs). */
function assetBase(): string {
  return `${import.meta.env.BASE_URL}mediapipe/`
}

/** The real thing: webcam + MediaPipe GestureRecognizer, loaded only when first needed. */
export class MediaPipeSource implements FrameSource {
  stream: MediaStream | null = null
  private video: HTMLVideoElement | null = null
  private raf = 0
  private stopped = false
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private recognizer: any = null

  async start(onFrame: (f: GestureFrame) => void, onError?: (error: CameraError) => void): Promise<void> {
    this.stopped = false
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('This browser cannot use a camera.', 'unavailable')
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false })
    } catch (err) {
      const name = err instanceof DOMException ? err.name : ''
      if (name === 'NotAllowedError' || name === 'SecurityError') throw new CameraError('Camera permission was not given.', 'denied')
      if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new CameraError('No camera was found.', 'unavailable')
      throw new CameraError('The camera could not be started.', 'error')
    }
    if (this.stopped) return this.release()
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = this.stream
    this.video = video
    try {
      await video.play()
    } catch {
      this.release()
      throw new CameraError('The camera preview could not be started.', 'error')
    }
    if (this.stopped) return this.release()

    try {
      const { FilesetResolver, GestureRecognizer } = await import('@mediapipe/tasks-vision')
      const files = await FilesetResolver.forVisionTasks(`${assetBase()}wasm`)
      const options = (delegate: 'GPU' | 'CPU') => ({
        baseOptions: { modelAssetPath: `${assetBase()}gesture_recognizer.task`, delegate },
        runningMode: 'VIDEO' as const,
        numHands: 1,
      })
      try {
        this.recognizer = await GestureRecognizer.createFromOptions(files, options('GPU'))
      } catch {
        this.recognizer = await GestureRecognizer.createFromOptions(files, options('CPU')) // no usable GPU
      }
    } catch {
      this.release()
      throw new CameraError('The hand-tracking model could not be loaded.', 'error')
    }
    if (this.stopped) return this.release()

    let last = 0
    // A webcam slower than this loop would hand over the same picture twice; counted twice, one misread frame would
    // look like a pose "seen two frames in a row" (see findFlip in engine.ts). Only new pictures are looked at.
    let lastVideoTime = -1
    const loop = (now: number) => {
      if (this.stopped) return
      this.raf = requestAnimationFrame(loop)
      if (now - last < FRAME_MS || video.readyState < 2 || video.currentTime === lastVideoTime) return
      lastVideoTime = video.currentTime
      last = now
      try {
        const result = this.recognizer.recognizeForVideo(video, now)
        const top = result.gestures?.[0]?.[0]
        const wrist = result.landmarks?.[0]?.[0]
        const tip = result.landmarks?.[0]?.[8]
        // Middle of the palm: the wrist and the four knuckles.
        const palm = wrist ? [0, 5, 9, 13, 17].map((i) => result.landmarks[0][i]) : null
        const mean = (axis: 'x' | 'y') => palm!.reduce((sum, p) => sum + p[axis], 0) / palm!.length
        onFrame({
          t: now,
          hand: Boolean(wrist),
          gesture: fromMediaPipe(top?.categoryName),
          score: top?.score ?? 0,
          wrist: wrist ? { x: wrist.x, y: wrist.y } : undefined,
          palm: palm ? { x: mean('x'), y: mean('y') } : undefined,
          tip: tip ? { x: tip.x, y: tip.y } : undefined,
        })
      } catch {
        this.stop()
        onError?.(new CameraError('Hand tracking stopped unexpectedly. Start the camera again.', 'error'))
      }
    }
    this.raf = requestAnimationFrame(loop)
  }

  stop(): void {
    this.stopped = true
    this.release()
  }

  private release(): void {
    cancelAnimationFrame(this.raf)
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    if (this.video) this.video.srcObject = null
    this.video = null
    this.recognizer?.close?.()
    this.recognizer = null
  }
}

/**
 * For the end-to-end tests (Playwright): frames come from `window.__psxGestureFeed(frame)` instead of a camera.
 * Only used when the test page sets `window.__psxFakeGestures = true` before the app loads.
 */
export class TestSource implements FrameSource {
  readonly stream = null
  async start(onFrame: (f: GestureFrame) => void): Promise<void> {
    ;(window as unknown as { __psxGestureFeed?: (f: GestureFrame) => void }).__psxGestureFeed = onFrame
  }
  stop(): void {
    delete (window as unknown as { __psxGestureFeed?: unknown }).__psxGestureFeed
  }
}

export function defaultSource(): FrameSource {
  return (window as unknown as { __psxFakeGestures?: boolean }).__psxFakeGestures ? new TestSource() : new MediaPipeSource()
}
