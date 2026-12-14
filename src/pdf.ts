import { asRows } from './exports'
import { formatDate, type Text } from './i18n'
import type { Measurement } from './measurements'

/** One A4 page, created on the device. Every PDF reader contains Helvetica, so this works without a library. */
export function asPdf(m: Measurement, t: Text): Blob {
  const out: string[] = []
  // WinAnsi equals Latin-1 for umlauts and ±, dashes and quotes sit elsewhere
  const encode = (s: string) => s.replace(/–/g, '\x96').replace(/’/g, '\x92').replace(/[^\x20-\xff]/g, '?').replace(/[\\()]/g, '\\$&')
  const text = (x: number, y: number, s: string, { size = 10, bold = false, grey = 0 } = {}) =>
    out.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${grey} g ${x} ${y} Td (${encode(s)}) Tj ET`)
  const soft = { grey: 0.35 }
  let y = 780
  text(50, y, t.exportTitle, { size: 22, bold: true })
  text(50, y -= 20, t.exportIntro(formatDate(t, m.date), t.worn[m.clothing]), soft)
  y -= 30
  for (const { title, rows } of asRows(m, t)) {
    text(50, y, title, { size: 12, bold: true })
    y -= 8
    for (const r of rows) {
      out.push(`0.8 G 0.5 w 50 ${y} m 545 ${y} l S`)
      y -= 15
      text(50, y, r.name); text(250, y, r.value, { bold: true }); text(330, y, r.error, soft); text(410, y, r.source, soft)
      y -= 6
    }
    y -= 24
  }
  t.pdfNotes.forEach((line, i) => text(50, y - 13 * i, line, { size: 9, grey: 0.35 }))

  const content = out.join('\n'), font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, font('Helvetica'), font('Helvetica-Bold'),
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((o, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return at })
  const start = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return new Blob([Uint8Array.from(pdf, c => c.charCodeAt(0))], { type: 'application/pdf' })
}
