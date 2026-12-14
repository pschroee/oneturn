/** Runs the trained edge network (training/train.py). A few convolutions on 2 × 4 × 120 values, fast enough without a library. */
import type { Person } from './measurements'
import binUrl from './network-data/edges.bin?url'
import jsonUrl from './network-data/edges.json?url'
import { ROWS } from './outline'

type Target = 'bust' | 'waist' | 'belly' | 'hip' | 'thigh' | 'knee' | 'calf' | 'ankle' | 'upper_arm' | 'wrist' | 'underbust' | 'neck' | 'shoulder_width' | 'inseam' | 'waist_height' | 'weight'
export type Estimate = Record<Target, { cm: number; error: number }>

interface Part { at: number; shape: number[]; scale: number }
interface Model {
  nets: Record<string, Part[]>[]
  base: number[]                              // linear model on the six features of stature()
  spread: number[]
  mean: number[]; std: number[]               // of those features
  error: Record<string, number>
}
export interface Spec {
  targets: string[]
  edgeMean: number[]; edgeStd: number[]       // per edge channel, four per view
  tape: number[][]                            // fixed offset from body scan to tape measure, [women, men]
  /** heightOnly: no weight given. weighed: weight given, but trained not to trust it blindly. */
  models: Record<'heightOnly' | 'weighed', Model>
  /** Height, weight and sex only, without any outline */
  stature: Pick<Model, 'base' | 'error'>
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

/** A body mass index of 24.5 stands in for an unknown weight */
const typicalWeight = (H: number) => 24.5 * (H / 100) ** 2
/** The same six features everywhere: height, sex, √(weight/height), weight and both multiplied by sex */
export const stature = ({ height: H, weight, male }: Person) => {
  const m = male === undefined ? 0.5 : +male, W = weight ?? typicalWeight(H)
  return [H, m, Math.sqrt(W / H), W, H * m, W * m]
}

export class Network {
  private nets: Record<'heightOnly' | 'weighed', Record<string, Layer>[]>
  constructor(private spec: Spec, data: Int16Array) {
    const read = (p: Part) => Float32Array.from(data.subarray(p.at, p.at + p.shape.reduce((a, b) => a * b, 1)), v => v * p.scale)
    const build = (m: Model) => m.nets.map(net => Object.fromEntries(Object.entries(net).map(([name, [w, b]]) => [name, { w: read(w), b: read(b), shape: w.shape }])))
    this.nets = { heightOnly: build(spec.models.heightOnly), weighed: build(spec.models.weighed) }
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
  private result(values: number[], error: Record<string, number>) {
    return Object.fromEntries(this.spec.targets.map((t, i) => [t, { cm: values[i], error: error[t] }])) as Estimate
  }
  private linear(person: Person, base: number[]) {
    const features = [1, ...stature(person)], n = this.spec.targets.length
    return this.spec.targets.map((_, t) => {
      const [women, men] = this.spec.tape[t], tape = person.male === undefined ? (women + men) / 2 : person.male ? men : women
      return features.reduce((s, v, i) => s + v * base[i * n + t], tape)
    })
  }

  /** Height, weight and sex only, for when the outline says nothing about the body */
  fromStature(person: Person) { return this.result(this.linear(person, this.spec.stature.base), this.spec.stature.error) }

  /** views: 4 × 120 values each from edges() in the order of VIEWS in outline.ts, null if a view is missing */
  fromSilhouette(views: (number[] | null)[], person: Person) {
    const { edgeMean, edgeStd, targets, models } = this.spec, kind = person.weight ? 'weighed' : 'heightOnly', { mean, std, spread, base, error } = models[kind]
    const meta = stature(person).map((v, i) => (v - mean[i]) / std[i]), start = this.linear(person, base), sum = targets.map(() => 0)
    const x = new Float32Array(views.length * 4 * ROWS)   // a missing view stays 0, the average
    views.forEach((view, v) => view?.forEach((value, i) => { const c = 4 * v + Math.floor(i / ROWS); x[4 * v * ROWS + i] = (value - edgeMean[c]) / edgeStd[c] }))
    for (const net of this.nets[kind]) {
      let h = relu(convolve(x, ROWS, net.a, 1)), n = ROWS
      for (let i = 0; i < 3; i++) {
        h = relu(convolve(h, n, net[`b${i}`], 2))
        n = Math.ceil(n / 2)
        const residual = convolve(h, n, net[`c${i}`], 1)
        h = relu(h.map((v, j) => v + residual[j]))
      }
      dense(join(relu(dense(join(h, meta), net.f)), meta), net.h).forEach((v, t) => { sum[t] += v / this.nets[kind].length })
    }
    return this.result(targets.map((_, i) => start[i] + sum[i] * spread[i]), error)
  }
}
