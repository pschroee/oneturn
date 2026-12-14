/** Runs the trained edge network (training/train.py). A few convolutions on 2 × 4 × 120 values, fast enough without a library. */
import type { Person } from './measurements'
import binUrl from './network-data/edges.bin?url'
import jsonUrl from './network-data/edges.json?url'
import { ROWS } from './outline'

type Target = 'bust' | 'waist' | 'belly' | 'hip' | 'thigh' | 'knee' | 'calf' | 'ankle' | 'upper_arm' | 'wrist' | 'underbust' | 'neck' | 'shoulder_width' | 'inseam' | 'waist_height'
export type Estimate = Record<Target, { cm: number; error: number }>

interface Part { at: number; shape: number[]; scale: number }
export interface Spec {
  targets: string[]
  nets: Record<string, Part[]>[]
  base: number[]                              // linear model on height, weight and sex
  spread: number[]
  mean: number[]; std: number[]               // of the person features
  edgeMean: number[]; edgeStd: number[]       // per edge channel
  tape: number[][]                            // fixed offset from body scan to tape measure, [women, men]
  error: Record<'silhouette' | 'stature', Record<string, number>>
}
interface Layer { w: Float32Array; b: Float32Array; shape: number[] }

/** x: channels one after the other, n values each */
function convolve(x: Float32Array, n: number, { w, b, shape: [outputs, inputs, size] }: Layer, stride: number) {
  const m = Math.ceil(n / stride), y = new Float32Array(outputs * m), pad = size >> 1
  for (let o = 0; o < outputs; o++) for (let i = 0; i < m; i++) {
    let s = b[o]
    for (let j = 0; j < size; j++) {
      const t = i * stride + j - pad
      if (t >= 0 && t < n) for (let c = 0; c < inputs; c++) s += w[(o * inputs + c) * size + j] * x[c * n + t]
    }
    y[o * m + i] = s
  }
  return y
}
const relu = (x: Float32Array) => x.map(v => Math.max(0, v))
const dense = (x: Float32Array, { w, b, shape: [outputs, inputs] }: Layer) => Float32Array.from({ length: outputs }, (_, o) => {
  let s = b[o]
  for (let i = 0; i < inputs; i++) s += w[o * inputs + i] * x[i]
  return s
})
const join = (a: Float32Array, b: number[]) => Float32Array.from([...a, ...b])

/** The same six features everywhere: height, sex, √(weight/height), weight and both multiplied by sex */
export const stature = ({ height: H, weight: W, male }: Person) => {
  const m = male === undefined ? 0.5 : +male
  return [H, m, Math.sqrt(W / H), W, H * m, W * m]
}

export class Network {
  private nets: Record<string, Layer>[]
  constructor(private spec: Spec, data: Int16Array) {
    const read = (p: Part) => Float32Array.from(data.subarray(p.at, p.at + p.shape.reduce((a, b) => a * b, 1)), v => v * p.scale)
    this.nets = spec.nets.map(net => Object.fromEntries(Object.entries(net).map(([name, [w, b]]) => [name, { w: read(w), b: read(b), shape: w.shape }])))
  }
  static async load() {
    // The build puts a hash into both names, so a browser never mixes files of different versions
    const [spec, data] = await Promise.all([jsonUrl, binUrl].map(async url => {
      const r = await fetch(new URL(url, document.baseURI))
      if (!r.ok) throw new Error(`${url}: ${r.status}`)
      return r
    }))
    return new Network(await spec.json(), new Int16Array(await data.arrayBuffer()))
  }
  private result(values: number[], kind: 'silhouette' | 'stature') {
    return Object.fromEntries(this.spec.targets.map((t, i) => [t, { cm: values[i], error: this.spec.error[kind][t] }])) as Estimate
  }

  /** Height, weight and sex only, for when the outline says nothing about the body */
  fromStature(person: Person) {
    const features = [1, ...stature(person)], n = this.spec.targets.length
    return this.result(this.spec.targets.map((_, t) => {
      const [women, men] = this.spec.tape[t], tape = person.male === undefined ? (women + men) / 2 : person.male ? men : women
      return features.reduce((s, v, i) => s + v * this.spec.base[i * n + t], tape)
    }), 'stature')
  }

  /** front, side: 4 × 120 values each from edges() in outline.ts */
  fromSilhouette(front: number[], side: number[], person: Person) {
    const { mean, std, edgeMean, edgeStd, spread, targets } = this.spec
    const meta = stature(person).map((v, i) => (v - mean[i]) / std[i]), base = this.fromStature(person), sum = targets.map(() => 0)
    const x = Float32Array.from([...front, ...side], (v, i) => { const c = Math.floor(i / ROWS); return (v - edgeMean[c]) / edgeStd[c] })
    for (const net of this.nets) {
      let h = relu(convolve(x, ROWS, net.a, 1)), n = ROWS
      for (let i = 0; i < 3; i++) {
        h = relu(convolve(h, n, net[`b${i}`], 2))
        n = Math.ceil(n / 2)
        const residual = convolve(h, n, net[`c${i}`], 1)
        h = relu(h.map((v, j) => v + residual[j]))
      }
      dense(join(relu(dense(join(h, meta), net.f)), meta), net.h).forEach((v, t) => { sum[t] += v / this.nets.length })
    }
    return this.result(targets.map((t, i) => base[t as Target].cm + sum[i] * spread[i]), 'silhouette')
  }
}
