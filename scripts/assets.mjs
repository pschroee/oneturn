// Puts the pose model and the WASM files into public/, so that phones load nothing from third-party servers.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'

const MODEL = 'pose_landmarker_full.task', TARGET = `public/models/${MODEL}`
const SOURCE = `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/${MODEL}`

mkdirSync('public/models', { recursive: true })
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/wasm', { recursive: true })
if (!existsSync(TARGET)) {
  console.log('Downloading the pose model (once) …')
  const response = await fetch(SOURCE)
  if (!response.ok) throw new Error(`Could not download the model: ${response.status}`)
  writeFileSync(TARGET, Buffer.from(await response.arrayBuffer()))
}
console.log('Pose model and WASM files are in public/.')
