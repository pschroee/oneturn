export const parseNumber = (text: string) => parseFloat(text.replace(',', '.'))
/** Understands both "190" and "1.90" */
export const parseHeight = (text: string) => {
  const n = parseNumber(text)
  return n < 3 ? Math.round(n * 1000) / 10 : n
}
/** Deviation from vertical in degrees from the motion sensor, positive = screen facing up */
export function tiltOf(beta: number, gamma: number) {
  const s = Math.cos((beta * Math.PI) / 180) * Math.cos((gamma * Math.PI) / 180)
  return (Math.asin(Math.max(-1, Math.min(1, s))) * 180) / Math.PI
}
