// Puts the hand-tracking files where the app serves them (public/mediapipe/), so camera gestures never contact
// another site while they run (PLAN phase 11, proposal §7). Runs before `npm run dev` and `npm run build`.
//
// - The WebAssembly program comes from the installed npm package @mediapipe/tasks-vision (Apache-2.0).
// - The gesture model (gesture_recognizer.task, Apache-2.0, about 8 MB) is downloaded ONCE from Google's public
//   model storage, the address MediaPipe documents, and kept. Later runs find it and do nothing.
// Both are git-ignored (public/mediapipe/), so the repository stays small.
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public', 'mediapipe')
const wasmOut = join(out, 'wasm')
const pkg = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm')
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task'
const model = join(out, 'gesture_recognizer.task')

mkdirSync(wasmOut, { recursive: true })
const wasmFiles = existsSync(pkg) ? readdirSync(pkg).filter((f) => /^vision_wasm.*\.(js|wasm)$/.test(f)) : []
if (!wasmFiles.length) console.warn('[mediapipe] No vision WASM files found; run npm ci.')
for (const f of wasmFiles) {
  const from = join(pkg, f)
  const to = join(wasmOut, f)
  if (!existsSync(from)) {
    console.warn(`[mediapipe] ${f} is missing: run npm install. Camera gestures will say they cannot start.`)
    continue
  }
  copyFileSync(from, to)
}

if (existsSync(model) && statSync(model).size > 1_000_000) {
  process.exit(0)
}
try {
  const res = await fetch(MODEL_URL, { headers: { 'User-Agent': 'PSX-Briefing-Student-Project/0.1 (university coursework)' } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.length < 1_000_000) throw new Error(`only ${bytes.length} bytes`)
  writeFileSync(model, bytes)
  console.log(`[mediapipe] gesture model saved (${(bytes.length / 1e6).toFixed(1)} MB)`)
} catch (err) {
  // Never block the app: without the model, switching gestures on explains that the model could not be loaded.
  console.warn(`[mediapipe] could not download the gesture model (${err.message}). Camera gestures will be unavailable until it is.`)
}
