import { readFileSync } from 'node:fs'
import { Network } from '../src/network'

export function loadNetwork() {
  const { buffer, byteOffset, length } = readFileSync('public/network/edges.bin')
  return new Network(JSON.parse(readFileSync('public/network/edges.json', 'utf8')), new Int16Array(buffer.slice(byteOffset, byteOffset + length)))
}
