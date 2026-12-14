import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import type { Frame } from './geometry'

type Delegate = 'GPU' | 'CPU'
const MAX_HEIGHT = 640   // the model works with 256 px internally, more only costs time
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

/** Finds the person in a video frame: 33 joints and the silhouette */
export class Pose {
  private canvas = document.createElement('canvas')
  private time = 0
  private empty = 0
  private constructor(private model: PoseLandmarker, public delegate: Delegate) {}

  /** iOS uses the CPU because silhouettes cannot be read back reliably through WebGL there (MediaPipe #4757 among others). */
  static async load(delegate: Delegate = isIOS ? 'CPU' : 'GPU'): Promise<Pose> {
    const base = new URL('.', document.baseURI).href
    const wasm = await FilesetResolver.forVisionTasks(`${base}wasm`)
    const create = async (d: Delegate) => new Pose(await PoseLandmarker.createFromOptions(wasm, {
      baseOptions: { modelAssetPath: `${base}models/pose_landmarker_full.task`, delegate: d },
      runningMode: 'VIDEO', numPoses: 1, outputSegmentationMasks: true,
    }), d)
    try {
      return await create(delegate)
    } catch (e) {
      if (delegate === 'CPU') throw e
      return create('CPU')
    }
  }

  frame(video: HTMLVideoElement, tilt: number): Frame | null {
    // On the CPU, MediaPipe aborts when it returns a silhouette whose width is not a multiple of 8
    const s = Math.min(1, MAX_HEIGHT / video.videoHeight), w = Math.round((video.videoWidth * s) / 8) * 8
    const h = Math.round((w * video.videoHeight) / video.videoWidth)
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h }
    this.canvas.getContext('2d')!.drawImage(video, 0, 0, w, h)
    this.time = Math.max(this.time + 1, Math.round(performance.now()))
    const r = this.model.detectForVideo(this.canvas, this.time), mask = r.segmentationMasks?.[0]
    let frame: Frame | null = null
    if (mask && r.landmarks[0]) {
      const values = mask.getAsFloat32Array()
      if (values.some(v => v > 0.5)) {
        frame = { width: mask.width, height: mask.height, mask: values.slice(), points: r.landmarks[0], world: r.worldLandmarks[0], tilt }
        this.empty = 0
      } else this.empty++
    }
    r.segmentationMasks?.forEach(m => m.close())
    return frame
  }

  /** Person found but silhouette empty: a known GPU bug, switch to the CPU then */
  get broken() { return this.delegate === 'GPU' && this.empty > 8 }
  close() { this.model.close() }
}
