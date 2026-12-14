import { readFileSync } from 'node:fs'
import { Network } from '../src/network'

export function loadNetwork() {
  const { buffer, byteOffset, length } = readFileSync('src/network-data/edges.bin')
  return new Network(JSON.parse(readFileSync('src/network-data/edges.json', 'utf8')), new Int16Array(buffer.slice(byteOffset, byteOffset + length)))
}
