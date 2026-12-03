#!/usr/bin/env node
// season-scoreboard.mjs: the season's on-air record, and its table on the series page.
//
//   node tools/season-scoreboard.mjs --record   add the runs made on air to docs/season-record.json,
//                                               from the run pages in episode-N/rulings/ (local:
//                                               the rulings folders are not committed)
//   node tools/season-scoreboard.mjs            rewrite the table in docs/index.html from the record
//   node tools/season-scoreboard.mjs --check    exit 1 if the table is out of date
//   node tools/season-scoreboard.mjs --json     print the counts, one object per episode
//
// The record is the committed source. It keeps one entry per run made on air: the
// episode, the run's stamp, the claim from the run page's title, and the count sentence
// the run page prints under it, word for word, as render-run.mjs writes it: "7 tool
// calls. 1 dictionary entry written. 1 refused or failed. checked by the fact-checker.
// 48 seconds." Every number in the table is read from those sentences; nothing is
// estimated. --record replaces an episode's entries only when it finds that episode's
// on-air runs on this machine, and never removes an episode.
//
// A run counts as on air when its stamp falls in the show's window on the episode's air
// date: 8:00 to 8:45 a.m. Pacific. The stamp in a run's file name is the presenter's local
// time, in Arizona (UTC-7 all year), so in October it equals Pacific and in November it is
// one hour ahead. The air dates come from the README's episode table, the same rows
// episodes-menu.mjs reads. Run --record, then the plain command, after each episode.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PAGE = join(ROOT, 'docs', 'index.html')
const RECORD = join(ROOT, 'docs', 'season-record.json')
const START = '<!-- season-scoreboard: written by tools/season-scoreboard.mjs; do not edit by hand -->'
const END = '<!-- /season-scoreboard -->'
const SHOW = { from: 8 * 60, to: 8 * 60 + 45 } // minutes after midnight, Pacific
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December']

// The README's episode table: "| 3 | "Kickers..." | November 9, 2026 (aired; ...) | ..."
const episodes = []
for (const line of readFileSync(join(ROOT, 'README.md'), 'utf8').split('\n')) {
  const m = line.match(/^\|\s*(\d+)\s*\|[^|]*\|\s*([A-Z][a-z]+) (\d{1,2}), (\d{4})/)
  if (m) {
    const iso = `${m[4]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, '0')}-${m[3].padStart(2, '0')}`
    episodes.push({ n: +m[1], date: `${m[2]} ${m[3]}, ${m[4]}`, iso })
  }
}
if (episodes.length < 8) { console.error('season-scoreboard: the README table has fewer than eight episode rows'); process.exit(64) }

// A file stamp (Arizona) as Pacific date and minutes after midnight.
function pacific(stamp) {
  const m = stamp.match(/^(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)(\d\d)$/)
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}-07:00`)
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map(x => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, mins: +p.hour * 60 + +p.minute }
}

const plain = s => s.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

// The numbers in one count sentence.
function counts(s) {
  const num = re => { const x = s.match(re); return x ? +x[1] : 0 }
  return {
    tools: num(/(\d+) tool calls?\./),
    entries: num(/(\d+) dictionary entr(?:y|ies) written/),
    charts: num(/(\d+) charts? drawn/),
    refused: num(/(\d+) refused or failed/),
    checked: /checked by the fact-checker/.test(s) ? 1 : 0,
  }
}

let record = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : { runs: [] }

if (process.argv.includes('--record')) {
  for (const ep of episodes) {
    const dir = join(ROOT, `episode-${ep.n}`, 'rulings')
    if (!existsSync(dir)) continue
    const found = []
    for (const f of readdirSync(dir).sort()) {
      const m = f.match(/^run-(\d{4}-\d\d-\d\d-\d{6})\.html$/)
      if (!m) continue
      const t = pacific(m[1])
      if (t.day !== ep.iso || t.mins < SHOW.from || t.mins >= SHOW.to) continue
      const html = readFileSync(join(dir, f), 'utf8')
      const sentence = html.match(/\d+ tool calls?\.[^<]*/)
      if (!sentence) { console.error(`season-scoreboard: no count sentence in ${f}`); process.exit(65) }
      const h1 = html.match(/<h1[^>]*>([\s\S]*?)(?:<span class="restated"|<\/h1>)/)
      found.push({ episode: ep.n, stamp: m[1], claim: h1 ? plain(h1[1]) : '', counts: sentence[0].trim() })
    }
    if (found.length) record.runs = record.runs.filter(r => r.episode !== ep.n).concat(found)
  }
  record.runs.sort((x, y) => x.episode - y.episode || x.stamp.localeCompare(y.stamp))
  record = { about: 'Every run the agent made during a show (8:00 to 8:45 a.m. Pacific on the air date; stamps are Arizona time), from its run page: the claim and the count sentence under the title, word for word. Written by tools/season-scoreboard.mjs --record.', runs: record.runs }
  writeFileSync(RECORD, JSON.stringify(record, null, 2) + '\n')
  console.log(`season-scoreboard: ${record.runs.length} runs on air in docs/season-record.json`)
}

const rows = episodes.map(ep => {
  const runs = record.runs.filter(r => r.episode === ep.n).map(r => ({ ...r, ...counts(r.counts) }))
  const sum = k => runs.reduce((a, r) => a + r[k], 0)
  return { ...ep, aired: runs.length > 0, runs: runs.length, stamps: runs.map(r => r.stamp),
    tools: sum('tools'), refused: sum('refused'), entries: sum('entries'), charts: sum('charts'), checked: sum('checked') }
})

if (process.argv.includes('--json')) { console.log(JSON.stringify(rows, null, 2)); process.exit(0) }

const COLS = [['runs', 'Runs on air'], ['tools', 'Tool calls'], ['refused', 'Refused or failed'],
  ['entries', 'Dictionary entries written'], ['charts', 'Charts drawn'], ['checked', 'Checked by a second agent']]
const aired = rows.filter(r => r.aired)
const total = k => aired.reduce((a, r) => a + r[k], 0)
const short = d => d.replace(/, \d{4}$/, '')
const body = rows.map(r => r.aired
  ? `      <tr><th scope="row"><a href="episode-${r.n}/">${r.n}</a></th><td class="when">${short(r.date)}</td>` +
    COLS.map(([k]) => `<td>${r[k]}</td>`).join('') + '</tr>'
  : `      <tr class="ahead"><th scope="row">${r.n}</th><td class="when">${short(r.date)}</td><td colspan="${COLS.length}">Not aired yet</td></tr>`)
const table = [START,
  '  <figure class="score">',
  '    <table>',
  '      <thead><tr><th scope="col">Episode</th><th scope="col">Aired</th>' + COLS.map(([, h]) => `<th scope="col">${h}</th>`).join('') + '</tr></thead>',
  '      <tbody>',
  ...body,
  '      </tbody>',
  `      <tfoot><tr><th scope="row">Season</th><td class="when">${aired.length} of ${rows.length}</td>` + COLS.map(([k]) => `<td>${total(k)}</td>`).join('') + '</tr></tfoot>',
  '    </table>',
  `    <figcaption>Every run the agent made during a show, 8:00 to 8:45 a.m. Pacific on the air date, including runs on the audience's claims in the Q&amp;A. Each number is read from the line under the title of that run's page, kept word for word with the claim in <a href="season-record.json"><code>season-record.json</code></a>; a refused call is one the allowlist turned away, or a command that failed. Dictionary entries start in episode 2, charts in episode 3, and the second agent in episode 4. Written by <code>tools/season-scoreboard.mjs</code> after each episode.</figcaption>`,
  '  </figure>',
  END].join('\n')

const page = readFileSync(PAGE, 'utf8')
const a = page.indexOf(START), b = page.indexOf(END)
if (a < 0 || b < a) { console.error('season-scoreboard: docs/index.html has no scoreboard markers'); process.exit(64) }
const next = page.slice(0, a) + table + page.slice(b + END.length)
if (process.argv.includes('--check')) {
  if (next !== page) { console.error('season-scoreboard: the table in docs/index.html is out of date; run node tools/season-scoreboard.mjs'); process.exit(1) }
  console.log('season-scoreboard: up to date')
} else {
  writeFileSync(PAGE, next)
  console.log(`season-scoreboard: ${aired.length} episodes aired, ${total('runs')} runs on air, ${total('tools')} tool calls`)
}
