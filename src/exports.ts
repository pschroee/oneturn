/** Text exports: plain text, message for AI agents, measurement file for OpenSloper */
import { buildAvatar, targets, type Avatar } from './avatar'
import { ARM_OUTSIDE } from './estimate'
import { formatDate, formatNumber, type Text } from './i18n'
import { GROUPS, KEYS, type Group, type Key, type Measurement } from './measurements'

const round = (n: number) => Math.round(n * 10) / 10
const present = (m: Measurement) => KEYS.filter(k => m.values[k])

/** All measurements, grouped as on the result page */
export const asRows = (m: Measurement, t: Text) => (Object.keys(GROUPS) as Group[]).map(group => ({
  title: t.groups[group],
  rows: (GROUPS[group] as readonly Key[]).filter(k => m.values[k]).map(k => {
    const v = m.values[k]!
    return { name: t.measures[k][0], value: `${formatNumber(t, v.cm)} cm`, error: v.error ? `±${formatNumber(t, v.error)}` : '', source: t.sources[v.source] }
  }),
}))

export const asText = (m: Measurement, t: Text) => [
  t.exportTitle, t.exportIntro(formatDate(t, m.date), t.worn[m.clothing]),
  ...asRows(m, t).flatMap(g => ['', g.title, ...g.rows.map(r => `${r.name}: ${r.value}${r.error && ` ${r.error}`} (${r.source})`)]),
].join('\n') + '\n'

/** Measurement file for OpenSloper, values in mm */
export const asSlm = (m: Measurement, t: Text) => JSON.stringify({
  format: 'measurements', version: 1, units: 'mm', name: 'Person', notes: t.exportIntro(formatDate(t, m.date), t.worn[m.clothing]),
  measurements: present(m).map(k => {
    const v = m.values[k]!
    return { key: k, value: Math.round(v.cm * 10), description: `${t.measures[k][0]} (${t.sources[v.source]}${v.error ? ` ±${formatNumber(t, v.error)} cm` : ''})` }
  }),
}, null, 2)

/** Avatar at the measured values, plus one at each end of the tolerance */
export function avatars(m: Measurement): Record<'smaller' | 'measured' | 'larger', Avatar> | null {
  const { male } = m.person
  if (male === undefined) return null
  const build = (shift: number) => buildAvatar(targets(m, shift), male)
  return { smaller: build(-1), measured: build(0), larger: build(1) }
}

const json = (value: unknown) => '```json\n' + (typeof value === 'string' ? value : JSON.stringify(value)) + '\n```'
const table = (head: string[], rows: string[][]) => [head, head.map(() => '---'), ...rows].map(r => `| ${r.join(' | ')} |`).join('\n')

function avatarSection(m: Measurement, t: Text) {
  const all = avatars(m), v = m.values, n = (x: number) => formatNumber(t, round(x))
  if (!all) {
    const measurements_cm = { height: v.height?.cm, bust: v.bust?.cm, waist: v.waist?.cm, hip: v.hip?.cm, arm: v.arm_length && v.arm_length.cm - ARM_OUTSIDE, inseam: v.inseam?.cm }
    return `${t.ai.askSex}\n\n${json({ measurements_cm })}`
  }
  const H = v.height!.cm, { effect, reached } = all.measured
  const goal = (shift: number) => (['bust', 'belly', 'hip'] as const).map(k => `${t.measures[k][0]} ${n(v[k]!.cm + shift * (v[k]!.error ?? 1))} cm`).join(', ')
  const row = (k: Key, where: string, slider: keyof Avatar['effect']) => [t.measures[k][0], where, n(v[k]!.cm), `\`${slider}\``, `${formatNumber(t, effect[slider])} cm`]
  return `${t.ai.build}

1. ${t.ai.buildThis}

${json(all.measured.command)}

2. ${t.ai.adjust}

${table(t.ai.adjustTable, [
    row('bust', t.ai.adjustBust(n(0.72 * H)), 'bust-circ'),
    row('belly', n(0.602 * H), 'waist-circ'),
    row('hip', t.ai.adjustHip(n(reached.hip_height)), 'hips-circ'),
  ])}

3. ${t.ai.safety}

${t.ai.smaller} ${goal(-1)}:

${json(all.smaller.command)}

${t.ai.larger} ${goal(1)}:

${json(all.larger.command)}`
}

/** Everything another program or an AI agent needs to work with the measurements */
export const asAiMessage = (m: Measurement, t: Text) => `# ${t.exportTitle}

${[t.exportIntro(formatDate(t, m.date), t.worn[m.clothing]), t.ai.head, ...(m.clothing === 'tight' ? [] : [t.ai.clothed]), ...(m.uncertain ? [t.ai.unclear] : [])].join(' ')}

${table(t.ai.table, present(m).map(k => {
  const v = m.values[k]!, [name, how] = t.measures[k]
  return [name, `\`${k}\``, formatNumber(t, v.cm), v.error ? formatNumber(t, v.error) : '–', t.sources[v.source], v.check === undefined ? how : `${how} **${t.check(formatNumber(t, v.check))}**`]
}))}

## ${t.ai.useTitle}

${t.ai.use.map((line, i) => `${i + 1}. ${line}`).join('\n')}

${t.ai.optional}

## ${t.ai.avatar}

${avatarSection(m, t)}

## ${t.ai.sloper}

${t.ai.sloperText}

${json(asSlm(m, t))}
`
