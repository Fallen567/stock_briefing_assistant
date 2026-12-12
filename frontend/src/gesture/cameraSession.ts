import type { HandLandmarker } from '@mediapipe/tasks-vision'
import { GestureEngine } from './kit/engine'
import { fromMediaPipe } from './kit/mediapipe'
import type { RawHand } from './kit/tracker'
import type { GestureFrame } from './kit/types'

/** Browser-only, explicitly started session. A stopped session never retains a late camera/model. */
export function createCameraSession(
  video: HTMLVideoElement,
  onFrame: (frame: GestureFrame) => void,
  onError: (error: unknown) => void,
) {
  const engine = new GestureEngine({ pose: { experimental: false } })
  // Other detectors can reset movement history; only enable the detector we currently need.
  engine.motions = engine.motions.filter((motion) => motion.id === 'swipe')
  let stream: MediaStream | null = null
  let model: HandLandmarker | null = null
  let stopped = false
  let raf = 0
  let lastVideoTime = -1
  let lastDetection = -Infinity

  function stop() {
    stopped = true
    cancelAnimationFrame(raf)
    const ownedStream = stream
    stream = null
    ownedStream?.getTracks().forEach((track) => track.stop())
    if (ownedStream && video.srcObject === ownedStream) {
      video.pause()
      video.srcObject = null
    }
    const ownedModel = model
    model = null
    ownedModel?.close()
  }

  function fail(error: unknown) {
    if (stopped) return
    stop()
    onError(error)
  }

  function loop(now: number) {
    if (stopped || !model) return
    try {
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight &&
          video.currentTime !== lastVideoTime && now - lastDetection >= 30) {
        lastVideoTime = video.currentTime
        lastDetection = now
        const detection = model.detectForVideo(video, now)
        const raw: RawHand[] = detection.landmarks.map((landmarks, i) => {
          const category = detection.handedness[i]?.[0]
          return {
            landmarks,
            world: detection.worldLandmarks?.[i],
            label: category?.categoryName === 'Left' ? 'Left' : 'Right',
            score: category?.score ?? 0,
          }
        })
        onFrame(engine.update(fromMediaPipe(raw, video.videoWidth / video.videoHeight), now))
      }
      if (!stopped) raf = requestAnimationFrame(loop)
    } catch (error) {
      fail(error)
    }
  }

  async function start() {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera is unavailable. Open the app on localhost or HTTPS.')
      const acquired = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      })
      if (stopped) {
        acquired.getTracks().forEach((track) => track.stop())
        return
      }
      stream = acquired
      stream.getVideoTracks().forEach((track) => track.addEventListener('ended', () => fail(new Error('The camera was disconnected or permission was revoked.'))))
      video.muted = true
      video.playsInline = true
      video.srcObject = stream
      await video.play()
      if (stopped) return
      const { FilesetResolver, HandLandmarker: Landmarker } = await import('@mediapipe/tasks-vision')
      if (stopped) return
      const base = new URL(import.meta.env.BASE_URL, window.location.origin)
      const fileset = await FilesetResolver.forVisionTasks(new URL('gesture-assets/wasm', base).href)
      if (stopped) return
      const create = (delegate: 'GPU' | 'CPU') => Landmarker.createFromOptions(fileset, {
        baseOptions: { delegate, modelAssetPath: new URL('gesture-assets/models/hand_landmarker.task', base).href },
        runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
      })
      let loaded: HandLandmarker
      try {
        loaded = await create('GPU')
      } catch {
        if (stopped) return
        loaded = await create('CPU')
      }
      if (stopped) {
        loaded.close()
        return
      }
      model = loaded
      raf = requestAnimationFrame(loop)
    } catch (error) {
      fail(error)
    }
  }
  return { start, stop }
}
