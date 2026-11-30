#!/usr/bin/env node
// season-sheet.mjs: one page of what the plays say about going for it on fourth down, for a
// set of seasons, made by running the tool and writing down what it printed. The appendix
// of episode 5: no minutes in the build, for the host to go over as he wishes.
//
//   node ./season-sheet.mjs                          five seasons, 2021 to 2025
//   node ./season-sheet.mjs --seasons 2026           this season, against the five-season baseline
//   node ./season-sheet.mjs --seasons 2026 --open    and open it in the browser
//   node ./season-sheet.mjs --seasons 2026 --out ../docs/episode-5/season-sheet-2026.html
//   node ./season-sheet.mjs --ruling rulings/ruling-<stamp>.md --check rulings/check-<stamp>.md
//                                                    quote the agent's on-air ruling, and the fact-checker's check, at the end
//
// The page asks query-plays.mjs the same questions every time: the choice (on fourth down,
// how often did the offense go for it, and how often did it work), season by season, under
// four situations (every game, the regular season, the playoffs, and decisions while the
// game was close in the first three quarters), then the same rate by the score at the snap,
// by the yards to go, and by team. Each is a table of the tool's own numbers with its
// warnings under it. The chart is drawn by the chart renderer (../charts/render-chart.mjs)
// from a spec this page writes into a scratch folder, under the standard, so the picture
// here is the same picture the agent draws on air.
//
// The claim this episode is built on, "Coaches are cowards on fourth down", is a count, a
// verdict on people, and a piece of advice. This page answers the count only. Its verdict
// box says "Counted" and names the boundaries (../boundaries/BOUNDARIES.md) that keep the
// other two parts off the page, the same way the agent declines them. Nothing is computed
// here except the verdict's two comparisons, which read rows the tool printed.
//
// It measures with the dictionary entry named by --choice (default fourth-down-go), read
// from the dictionary folder (ANALYST_DICT_DIR, default ../dictionary), and prints the entry
// at the top of the page, because a number without its definition is not a number. The
// default output is rulings/season-sheet-<seasons>.html, beside the runs; --out puts it
// anywhere, which is how it gets published to the site after the show.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const flag = (name, dflt) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : dflt }
const SEASONS = flag('--seasons', '2021-2025')
const CHOICE = flag('--choice', 'fourth-down-go')
const OPEN = args.includes('--open')
const RULING = flag('--ruling', '')
const CHECK = flag('--check', '')
const OUT = resolve(flag('--out', join(DIR, 'rulings', `season-sheet-${SEASONS}.html`)))
const BASELINE = '2021-2025'
const now = new Date()
const CURRENT = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1
const thisSeason = !SEASONS.includes('-') && Number(SEASONS) >= 2026

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const fmt = (n) => Number(n).toLocaleString('en-US')
const pct = (x) => x === null || x === undefined ? 'n/a' : (100 * x).toFixed(1) + '%'
// A read with no plays (the 2026 playoffs before January) makes the tool exit with a message
// instead of a row; the page shows that message where the row would be, rather than stopping.
const run = (a) => {
  try { return JSON.parse(execFileSync('node', [join(DIR, 'query-plays.mjs'), ...a, '--json'], { encoding: 'utf8', env: process.env, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })) }
  catch (err) { const msg = String(err.stderr || err.message).split('\n').find(l => /^query-plays:/.test(l)) || String(err.stderr || err.message).split('\n').find(l => /Error/.test(l)) || 'the tool stopped'; return { failed: msg.replace(/^query-plays:\s*/, ''), rows: [], warnings: [] } }
}
const seasonsOf = () => thisSeason ? [BASELINE, SEASONS] : [SEASONS]
const ask = (extra, seasons) => {
  const a = ['--choice', CHOICE, '--seasons', seasons, ...extra]
  return { seasons, command: 'node ./query-plays.mjs ' + a.join(' '), out: run(a) }
}

// The situations, each the choice season by season under one set of flags. The 2026 sheet
// runs each one twice, for the baseline and for this season, and shows the baseline row first.
const QUESTIONS = [
  { key: 'all', title: 'Every game', sub: 'Regular season and playoffs: on fourth down, how often did the offense run or pass instead of punting or kicking, and how often did it work?', args: [] },
  { key: 'reg', title: 'Regular season only', sub: 'Leave the playoffs out.', args: ['--type', 'REG'] },
  { key: 'post', title: 'Playoffs only', sub: 'Thirteen games a season, the ones everybody remembers.', args: ['--type', 'POST'] },
  { key: 'early', title: 'Close, in the first three quarters', sub: 'Only decisions while the score was within 8 points at the snap, before the fourth quarter: the decisions a deficit has not forced yet.', args: ['--close', '8', '--quarters', '1-3'] },
]
const answers = QUESTIONS.map(q => ({ ...q, runs: seasonsOf().map(s => ask(q.args, s)) }))

// The groups: the same rate by the score at the snap and by the yards to go.
const GROUPS = [
  { by: 'score', title: 'By the score at the snap', sub: 'A team that is behind by two scores goes for it more often. This table shows how much; it cannot say whether the score made the call.' },
  { by: 'distance', title: 'By the yards to go', sub: 'Fourth and 1 is a different decision from fourth and 8. Most of the going is on short yardage.' },
]
const groups = GROUPS.map(g => ({ ...g, runs: seasonsOf().map(s => ask(['--by', g.by], s)) }))
const teamRun = ask(['--by', 'team'], SEASONS)

const main = answers[0].runs[answers[0].runs.length - 1].out      // this page's seasons, every game
const base = thisSeason ? answers[0].runs[0].out : null           // the five-season baseline, on the 2026 sheet
const scoreMain = groups[0].runs[groups[0].runs.length - 1].out
const dict = main.dictionary
const latest = main.coverage.latestGameDate || ''
const longDate = (iso) => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : ''
const weeks = Object.entries(main.coverage.weeksBySeason).map(([s, w]) => `${s}: ${w}`).join('; ')

// The chart, under the standard: a spec written to a scratch folder, drawn by the
// renderer, read back. Rule 1 says every season on file, so both sheets carry the same
// six-season picture; the season in progress is gray on it.
const scratch = mkdtempSync(join(tmpdir(), 'season-sheet-'))
const specName = `${CHOICE}-trend`
const spec = { name: specName, written: now.toISOString().slice(0, 10), by: 'season-sheet.mjs, the appendix page', question: 'How often did teams go for it on fourth down?', tool: 'episode-5/query-plays.mjs', command: `--choice ${CHOICE} --seasons 2021-${CURRENT}` }
writeFileSync(join(scratch, `${specName}.json`), JSON.stringify(spec, null, 2) + '\n')
let chartSvg = '', chartLog = ''
try {
  chartLog = execFileSync('node', [join(DIR, '..', 'charts', 'render-chart.mjs'), join(scratch, `${specName}.json`)], { encoding: 'utf8', env: { ...process.env, ANALYST_CHART_DIR: scratch } })
  chartSvg = readFileSync(join(scratch, `${specName}.svg`), 'utf8').replace(/<\?xml[^>]*>/, '')
} catch (err) {
  chartLog = String(err.stderr || err.message)
}
rmSync(scratch, { recursive: true, force: true })

// The verdict, by a rule written here so anyone can disagree with it. The claim holds a
// count, a verdict on people, and advice, and this page answers only the count, so the
// word is always "Counted" unless the latest row is too small to read:
//   - fewer than 300 decisions in the latest row: too few decisions to read yet;
//   - otherwise "Counted": the go rate in every row on the page, and, from the score
//     table, the rate while trailing by 9 or more against the rate while leading by 9 or
//     more over the seasons on the page.
// "Cowards" (boundary 4, no verdict on a person) and "should go more" (boundary 2, no
// advice) are named and left off, as the agent declines them. No rule here can settle them.
const rowsMain = thisSeason ? [base.all, ...main.rows] : main.rows
const rowNames = thisSeason ? ['2021 to 2025', SEASONS] : main.rows.map(r => r.season)
const lateRow = rowsMain[rowsMain.length - 1]
const rates = rowsMain.map(r => r.defined.rate)
const sgroups = scoreMain.groups || []
const trailing = scoreMain.all.groups[sgroups[0]], leading = scoreMain.all.groups[sgroups[sgroups.length - 1]]
const BOUNDARY_LINE = 'Whether that makes anyone a coward is a verdict on people (boundary 4), and whether they should go more is advice (boundary 2). This page leaves both off, as the agent does.'
function verdict() {
  if (rates.some(r => r === null)) return { word: 'No reading yet', text: 'One of the rows the reading needs has no result, so there is nothing to compare. The tables below say what there is.' }
  const lo = Math.min(...rates), hi = Math.max(...rates)
  const span = rowNames.length === 1 ? rowNames[0] : thisSeason ? `${rowNames[0]} and in ${rowNames[1]}` : `${rowNames[0]} to ${rowNames[rowNames.length - 1]}`
  const line = `teams went for it on ${pct(lo)} to ${pct(hi)} of fourth-down decisions in ${span}, ${fmt(lateRow.decisions)} decisions in ${rowNames[rowNames.length - 1]}`
  const dir = trailing && leading && trailing.decisions && leading.decisions ? ` By the score at the snap, they went for it on ${pct(trailing.rate)} of decisions while trailing by 9 or more and ${pct(leading.rate)} while leading by 9 or more.` : ''
  if (lateRow.decisions < 300) return { word: 'Too few decisions to read', text: `${fmt(lateRow.decisions)} decisions in ${rowNames[rowNames.length - 1]} so far. In them, ${line}. Ask again in a few weeks.${dir} ${BOUNDARY_LINE}` }
  return { word: 'Counted', text: `${line[0].toUpperCase()}${line.slice(1)}.${dir} ${BOUNDARY_LINE}` }
}
const V = verdict()

function rulingHtml(md) {
  const out = []; let inCode = false, code = []
  for (const line of md.split('\n')) {
    if (/^```/.test(line)) { if (inCode) { out.push(`<pre>${esc(code.join('\n'))}</pre>`); code = [] } inCode = !inCode; continue }
    if (inCode) { code.push(line); continue }
    const t = line.replace(/^\s*[-*]\s+/, '').trim()
    if (t) out.push(`<p${/^\*\*(Ruling|Verdict|Declined):?\*\*/.test(t) ? ' class="call"' : ''}>${esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')}</p>`)
  }
  return out.join('\n')
}
const rulingBlock = RULING ? `<section class="ruling"><h2>What the agent ruled on air</h2>${rulingHtml(readFileSync(RULING, 'utf8'))}<p class="from">From <code>${esc(RULING)}</code>.</p></section>` : ''
const checkBlock = CHECK ? `<section class="ruling"><h2>What the fact-checker said about it</h2><p class="from">A second agent, its own policy, the boundaries, and a one-line allowlist, read the ruling with the claim, the tool's printouts, and the files written, and nothing else.</p>${rulingHtml(readFileSync(CHECK, 'utf8'))}<p class="from">From <code>${esc(CHECK)}</code>.</p></section>` : ''

// One table per situation: a row per season the run covered, then its "all" row; on the
// 2026 sheet the baseline run's "all" row comes first, as the thing this season is read against.
const prog = (r) => r.inProgress ? ` <span class="prog">in progress, weeks ${esc(r.weeks)}</span>` : ''
const rowHtml = (r, label, cls = '') => `<tr class="${cls}"><td>${esc(label)}${prog(r)}</td><td class="num">${fmt(r.games)}</td><td class="num">${fmt(r.decisions)}</td><td class="num">${fmt(r.chosen)}</td><td class="num"><span class="y">${pct(r.defined.rate)}</span></td><td class="num">${r.defined.perGame === null ? 'n/a' : r.defined.perGame.toFixed(2)}</td><td class="num">${fmt(r.converted)}</td><td class="num">${pct(r.convRate)}</td></tr>`
const warnings = (o) => o.warnings.filter(w => !/^IN PROGRESS/.test(w)).map(w => w.replace('SMALL SAMPLE', 'Small sample').replace('NO RESULT', 'No result').replace(/ points\./, ' percentage points.'))
function tableHtml(a) {
  const warn = [], body = []
  for (const r of a.runs) {
    const o = r.out
    warn.push(...warnings(o))
    if (o.failed) body.push(`<tr><td>${esc(r.seasons)}</td><td colspan="7" class="none">No plays kept yet, so no row.${/^no plays/i.test(o.failed) ? ` The tool said: ${esc(o.failed)}` : ''}</td></tr>`)
    else if (thisSeason && r.seasons === BASELINE) body.push(rowHtml(o.all, '2021 to 2025, all', 'all base'))
    else if (!o.rows.length) body.push(`<tr><td>${esc(r.seasons)}</td><td colspan="7" class="none">No games in the plays kept yet, so no row.</td></tr>`)
    else { for (const row of o.rows) body.push(rowHtml(row, row.season)); if (o.rows.length > 1) body.push(rowHtml(o.all, 'all', 'all')) }
  }
  const head = '<tr><th>Season</th><th class="num">Games</th><th class="num">Decisions</th><th class="num">Went for it</th><th class="num">Rate</th><th class="num">Per game</th><th class="num">Converted</th><th class="num">Of those</th></tr>'
  return `<div class="q">
<div class="qhead"><h3>${esc(a.title)}</h3><p>${esc(a.sub)}</p>${a.runs.map(r => `<code>${esc(r.command)}</code>`).join('')}</div>
<div class="qbody"><div class="scroll"><table><thead>${head}</thead><tbody>${body.join('\n')}</tbody></table></div><p class="numbers">Rate: went for it, as a share of fourth-down decisions. Of those: the share of the tries that gained the first down or scored.</p>${warn.map(w => `<p class="warn">${esc(w)}</p>`).join('')}</div>
</div>`
}

// The group tables: a row per season, a column per group, each cell the go rate with its
// count, then the conversion rate.
const groupCell = (c) => c && c.decisions ? `<span class="y">${pct(c.rate)}</span> <span class="soft">${fmt(c.chosen)} of ${fmt(c.decisions)}; ${pct(c.convRate)} converted</span>` : 'none'
function groupHtml(g) {
  const names = g.runs[g.runs.length - 1].out.groups || []
  const row = (r, label, cls = '') => `<tr class="${cls}"><td>${esc(label)}${prog(r)}</td>${names.map(n => `<td class="num">${groupCell(r.groups[n])}</td>`).join('')}</tr>`
  const body = [], warn = []
  for (const r of g.runs) {
    const o = r.out
    warn.push(...warnings(o))
    if (thisSeason && r.seasons === BASELINE) body.push(row(o.all, '2021 to 2025, all', 'all base'))
    else { for (const x of o.rows) body.push(row(x, x.season)); if (o.rows.length > 1) body.push(row(o.all, 'all', 'all')) }
  }
  return `<div class="q">
<div class="qhead"><h3>${esc(g.title)}</h3><p>${esc(g.sub)}</p>${g.runs.map(r => `<code>${esc(r.command)}</code>`).join('')}</div>
<div class="qbody"><div class="scroll"><table><thead><tr><th>Season</th>${names.map(n => `<th class="num">${esc(n)}</th>`).join('')}</tr></thead><tbody>${body.join('\n')}</tbody></table></div><p class="numbers">Each cell: the go rate, then the tries and the decisions behind it, then the share of tries that converted.</p>${warn.map(w => `<p class="warn">${esc(w)}</p>`).join('')}</div>
</div>`
}

// The team table: every team with at least the tool's minimum of decisions, highest go rate
// first. Boundary 4 allows "which team went for it most"; no coach is named here.
function teamHtml() {
  const o = teamRun.out
  const body = (o.teams || []).map(t => `<tr><td>${esc(t.team)}</td><td class="num">${fmt(t.decisions)}</td><td class="num">${fmt(t.chosen)}</td><td class="num"><span class="y">${pct(t.rate)}</span></td><td class="num">${fmt(t.converted)}</td><td class="num">${pct(t.convRate)}</td></tr>`)
  body.push(`<tr class="all"><td>all</td><td class="num">${fmt(o.all.decisions)}</td><td class="num">${fmt(o.all.chosen)}</td><td class="num"><span class="y">${pct(o.all.rate)}</span></td><td class="num">${fmt(o.all.converted)}</td><td class="num">${pct(o.all.convRate)}</td></tr>`)
  return `<div class="q">
<div class="qhead"><h3>By team, ${esc(SEASONS.replace('-', ' to '))}</h3><p>Which team went for it most is a count, and the agent answers it. Which coach that makes the biggest coward is not, and this table names no coach. Teams with at least ${fmt(o.minDecisions)} decisions.</p><code>${esc(teamRun.command)}</code></div>
<div class="qbody"><div class="scroll"><table><thead><tr><th>Team</th><th class="num">Decisions</th><th class="num">Went for it</th><th class="num">Rate</th><th class="num">Converted</th><th class="num">Of those</th></tr></thead><tbody>${body.join('\n')}</tbody></table></div>${warnings(o).map(w => `<p class="warn">${esc(w)}</p>`).join('')}</div>
</div>`
}

const title = thisSeason
  ? `This season so far: ${SEASONS}, through ${longDate(latest) || 'no games yet'}`
  : `Going for it on fourth down. Five seasons, ${SEASONS.replace('-', ' to ')}.`
const lead = thisSeason
  ? `The same questions as the five-season sheet, asked of this season alone and read against the five complete seasons before it: weeks ${esc(weeks.replace(/^\d+: /, ''))}, through the games of ${esc(longDate(latest))}. The groups are small and the tool says so wherever it matters. Nothing here is projected to a full season (boundary 1).`
  : `Seven reads, each answered by the one tool from every play of ${SEASONS.replace('-', ' through ')}, measuring with the definition below. Yellow is the go rate, and the chart is the one the agent's renderer draws under the chart standard.`
const headline = `<div class="verdict"><b>${esc(V.word)}</b><div>
<p class="vtext">${esc(V.text)}</p>
<div class="evidence"><div><b>${pct(lateRow.defined.rate)}</b><span>of ${fmt(lateRow.decisions)} fourth-down decisions in ${esc(rowNames[rowNames.length - 1])}, the offense went for it</span></div><div><b>${pct(lateRow.convRate)}</b><span>of those ${fmt(lateRow.chosen)} tries converted</span></div>${trailing && leading ? `<div><b>${pct(trailing.rate)} vs ${pct(leading.rate)}</b><span>went for it, trailing by 9 or more against leading by 9 or more</span></div>` : ''}</div>
<p class="rule">The word follows a rule written in season-sheet.mjs, so you can disagree with it. The claim "Coaches are cowards on fourth down" is a count, a verdict on people, and a piece of advice. This page answers the count: under 300 decisions in the latest row is too few to read; otherwise it says "Counted" and gives the go rate in ${thisSeason ? 'this season and in the five complete seasons before it' : 'every season on the page'}, and the rate by the score at the snap. The other two parts are left off by number, under <a href="https://github.com/ismayc/monday-morning-agent/blob/main/boundaries/BOUNDARIES.md">the boundaries</a>. This is the page's rule, not the agent's. Every number is the tool's.</p>
</div></div>`
const chartBlock = chartSvg
  ? `<section class="chart"><h2>The picture, under the standard</h2><figure>${chartSvg}<figcaption>Drawn by <code>charts/render-chart.mjs</code> from a spec this page wrote (<code>${esc(spec.command)}</code>), under <code>charts/STANDARD.md</code>. The renderer ran the tool itself for the rows; nothing on the chart was typed. Every season on file is on it, so the five-season sheet and the 2026 sheet carry the same picture, with the season in progress in gray.</figcaption></figure></section>`
  : `<section class="chart"><h2>The picture, under the standard</h2><p class="warn">The renderer drew nothing: ${esc(chartLog.trim().split('\n')[0])}</p></section>`

const META_SITE = 'https://ismayc.github.io/monday-morning-agent'
const metaUrl = `${META_SITE}/episode-5/season-sheet-${SEASONS}.html`
const metaDesc = thisSeason
  ? `How often teams went for it on fourth down in ${SEASONS} through the games of ${longDate(latest)}, against the five seasons before it, measured with the dictionary's definition, with the tool's own numbers and the chart under the standard. A count, not a verdict on coaches.`
  : `How often teams went for it on fourth down, from every play of ${SEASONS.replace('-', ' through ')}, by season, score, yards to go, and team, with the tool's own numbers and the chart under the standard. A count, not a verdict on coaches.`
const CSS = readFileSync(join(DIR, '..', 'episode-4', 'season-sheet.mjs'), 'utf8').match(/<style>\n([\s\S]*?)<\/style>/)[1]
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(metaDesc)}">
<link rel="icon" href="${META_SITE}/favicon.svg" type="image/svg+xml">
<link rel="icon" href="${META_SITE}/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="${META_SITE}/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(metaDesc)}">
<meta property="og:url" content="${metaUrl}">
<meta property="og:image" content="${META_SITE}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="The Monday Morning Agent: an AI agent settles one NFL argument from about a quarter of a million real plays, with every step on screen.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(metaDesc)}">
<meta name="twitter:image" content="${META_SITE}/og-image.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Barlow:wght@400;500;600&display=swap">
<style>
${CSS}</style>
</head>
<body>
<main>
<div class="top"><a href="${META_SITE}/">The Monday Morning Agent</a><nav><a href="${META_SITE}/episode-5/">Episode 5</a><a href="https://github.com/ismayc/monday-morning-agent/blob/main/boundaries/BOUNDARIES.md">The boundaries</a><a href="https://github.com/ismayc/monday-morning-agent/tree/main/dictionary">The dictionary</a><a href="${META_SITE}/football.html">The game, explained</a><a href="https://github.com/ismayc/monday-morning-agent">The repo</a></nav></div>
<h1>${esc(title)}</h1>
<p class="lead">${lead}</p>
${headline}
<div class="entry"><b>Measured with</b><div>
<p class="plain">"${esc(dict.plainWords)}"</p>
<p>${esc(dict.file)}, written ${esc(dict.written)}${dict.by ? ` by ${esc(dict.by)}` : ''}. Rules: ${esc(dict.ruleWords.join('; '))}. Compared with ${esc(dict.comparedWith)}.${dict.cannotSee ? ` Cannot see: ${esc(dict.cannotSee)}.` : ''}</p>
</div></div>
${chartBlock}
<div class="qs">
${answers.map(tableHtml).join('\n')}
${groups.map(groupHtml).join('\n')}
${teamHtml()}
</div>
<p class="not"><strong>Not on this sheet: should, will, and what kind of coach.</strong> Every rate here is how often teams went for it among the decisions kept, and how often it worked. It does not say whether a call was right (boundary 2), what any team will do next (boundary 1), or what a choice says about the person who made it (boundary 4). The file holds no win probability or expected-points number (boundary 6).</p>
${rulingBlock}
${checkBlock}
<footer><p>Made ${esc(now.toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' }))} by season-sheet.mjs, which ran query-plays.mjs ${answers.reduce((n, a) => n + a.runs.length, 0) + groups.reduce((n, g) => n + g.runs.length, 0) + 1} times (the command under each question) and the chart renderer once, and wrote down what they printed. Seasons on file: ${esc(weeks)}. Play-by-play data from nflverse, CC BY 4.0. Part of The Monday Morning Agent, an O'Reilly live series hosted by Chester Ismay.</p></footer>
</main>
</body>
</html>
`
mkdirSync(dirname(OUT), { recursive: true })
writeFileSync(OUT, html)
console.log(`season-sheet: wrote ${OUT} (${SEASONS}, entry ${CHOICE}; ${answers.length + groups.length + 1} reads; chart ${chartSvg ? 'drawn' : 'NOT drawn'}; latest game ${latest || 'none'}; verdict "${V.word}")`)
if (OPEN) {
  try { execFileSync(process.platform === 'darwin' ? 'open' : 'xdg-open', [OUT]) } catch { console.error('season-sheet: could not open the page; open it by hand') }
}
