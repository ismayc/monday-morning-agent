#!/usr/bin/env node
// triage-check.mjs: read one sorter run's event stream, check its record, and (with
// --record) write the card to the board. triage-queue.sh calls it; it is not run on air.
//
//   node ./triage-check.mjs check  STREAM DICT_DIR             prints the problem, exit 1; or exit 0
//   node ./triage-check.mjs record STREAM DICT_DIR BOARD BATCH ID SECONDS [BOUNDARY_LOG]
//                                                              writes the card (held if a problem remains)
//
// The checks are the ones triage.md lists under "Rules the runner checks". They read the
// stream, not the record's say-so: a command counts only if the tool answered it in this
// run, and a number counts only if it is in that answer's printout. The last record in the
// stream wins, so a send-back appended to the stream is what gets checked the second time.
import { readFileSync, appendFileSync, existsSync, mkdirSync, readdirSync as _readdir, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const [mode, streamFile, dictDir, board, batch, id, seconds, boundaryLog] = process.argv.slice(2)
if (!['check', 'record'].includes(mode) || !streamFile || !dictDir) {
  console.error('usage: triage-check.mjs check STREAM DICT_DIR | record STREAM DICT_DIR BOARD BATCH ID SECONDS [BOUNDARY_LOG]')
  process.exit(64)
}
export const COLUMNS = ['counted', 'definition', 'declined', 'asked']

// ---------------------------------------------------------------- the stream
const asked = new Map()      // tool_use id -> command
const answered = []          // { command, output }
let take = '', result = '', toolCalls = 0
for (const line of readFileSync(streamFile, 'utf8').split('\n')) {
  let ev; try { ev = JSON.parse(line) } catch { continue }
  if (ev.type === 'assistant') for (const p of ev.message?.content || []) {
    if (p.type === 'tool_use' && p.name === 'Bash') { asked.set(p.id, String(p.input?.command || '')); toolCalls++ }
  }
  if (ev.type === 'user') for (const p of ev.message?.content || []) {
    if (p.type === 'tool_result' && asked.has(p.tool_use_id)) {
      const text = Array.isArray(p.content) ? p.content.map(c => c.text || '').join('\n') : String(p.content || '')
      if (!p.is_error) answered.push({ command: asked.get(p.tool_use_id), output: text })
    }
  }
  if (ev.type === 'result' && typeof ev.result === 'string') result = ev.result
  if (ev.type === 'system' && ev.subtype === 'take') take = ev.take
}

// ---------------------------------------------------------------- the record
function parseRecord(text) {
  const fences = [...text.matchAll(/```json\s*([\s\S]*?)```/g)]
  const body = fences.length ? fences[fences.length - 1][1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  try { return JSON.parse(body) } catch (e) { return { _error: `the reply is not one JSON object (${e.message})` } }
}
const norm = (c) => c.replace(/\s+/g, ' ').replace(/^\$\s*/, '').trim()
// A number is digits with thousands commas and a decimal part, and a % if it has one; a
// comma or a hyphen after it is punctuation ("2022, 2023", "weeks 1-13"), not part of it.
// The sign is dropped: "+2.10" is printed as "+2.10" and checked as "2.10".
export const numbersIn = (s) => [...String(s).matchAll(/\d{1,3}(?:,\d{3})+(?:\.\d+)?%?|\d+(?:\.\d+)?%?/g)].map(m => m[0])

export function problems(r) {
  const out = []
  if (r._error) return [r._error]
  for (const k of ['take', 'column', 'why', 'declined', 'count', 'command', 'word', 'entry', 'readings']) if (!(k in r)) out.push(`the record has no "${k}" key`)
  if (!COLUMNS.includes(r.column)) out.push(`"column" must be one of ${COLUMNS.join(', ')}, not "${r.column}"`)
  if (!String(r.why || '').trim()) out.push('"why" is empty: one sentence on why this column')
  const declined = String(r.declined || '')
  const declinedOk = /^none\b/i.test(declined.trim()) || /boundary\s+[1-6]/i.test(declined)
  if (!declinedOk) out.push('"declined" must be "none" or name a boundary by number ("boundary 1 (The past only): ...")')
  if (r.column === 'counted') {
    const cmd = norm(String(r.command || ''))
    const hit = answered.filter(a => norm(a.command) === cmd)
    if (!cmd) out.push('a Counted record names the command its count comes from')
    else if (!hit.length) out.push(`the command "${cmd}" was not answered by the tool in this run; the count must come from a command you ran`)
    else {
      const printed = hit.map(a => a.output).join('\n')
      const missing = numbersIn(r.count).filter(n => !printed.includes(n) && !/^(19|20)\d\d$/.test(n) && !/^[1-9]$/.test(n))
      if (!String(r.count || '').trim()) out.push('a Counted record has a count: one sentence with the tool\'s numbers')
      else if (missing.length) out.push(`these numbers in "count" are not in the printout of "${cmd}": ${missing.join(', ')}. Use the numbers as the tool printed them`)
    }
  }
  if (r.column === 'declined') {
    if (!/boundary\s+[1-6]/i.test(declined)) out.push('a Declined record names at least one boundary by number')
    if (String(r.count || '').trim()) out.push('a Declined record has no count: no number as a consolation')
  }
  if (r.column === 'definition') {
    const e = r.entry
    const have = new Set(existsSync(dictDir) ? _readdir(dictDir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)) : [])
    if (!String(r.word || '').trim()) out.push('a Needs a definition record names the word that needs one')
    if (!e || typeof e !== 'object') out.push('a Needs a definition record proposes an entry: {"name", "kind", "plainWords"}')
    else {
      if (!/^[a-z][a-z0-9-]*$/.test(String(e.name || ''))) out.push(`the proposed entry name "${e.name}" is not lowercase letters, digits, and hyphens`)
      else if (have.has(e.name)) out.push(`an entry named "${e.name}" is already on file: the take is Counted with it, or the proposal needs a new name`)
      if (!['rush', 'kick', 'event', 'choice', 'share'].includes(e.kind)) out.push('the proposed entry\'s kind is one of rush, kick, event, choice, or share')
      if (!String(e.plainWords || '').trim()) out.push('the proposed entry has plain words')
      // Plain words that send a reader to the play's description misdescribe the entry: the
      // tool reads columns (December 8, 2026: a no-huddle entry "as the play description marks it").
      else if (/\bdescription\b/i.test(e.plainWords)) out.push('the proposed plain words mention the play\'s description; the tool reads the play\'s columns, never its description, so say what the rules count')
      if (!out.length) { const bad = toolRejects(e); if (bad) out.push(`the tool does not accept the proposed entry: ${bad}. Run the tool on an entry that is not on file to see the kind's shape; if no kind can count the word, the take is Declined under boundary 6`) }
    }
  }
  if (r.column === 'asked') {
    const rd = Array.isArray(r.readings) ? r.readings : []
    if (rd.length !== 2) out.push(`an Asked back record has exactly two readings, not ${rd.length}`)
    else {
      if (rd.some(x => !String(x?.reading || '').trim() || !String(x?.question || '').trim())) out.push('each reading has "reading" and "question"')
      if (norm(String(rd[0]?.question || '')).toLowerCase() === norm(String(rd[1]?.question || '')).toLowerCase()) out.push('the two readings ask the same question')
    }
    if (!String(r.word || '').trim()) out.push('an Asked back record names the word that can be read two ways')
  }
  return out
}

// Decision E (December 8, 2026): a proposed entry must be one the tool can count. It is
// written, with today's date, into a scratch dictionary and the tool is asked for it, the
// way run-analyst.sh accepts an entry the analyst wrote. The real dictionary is not touched.
function toolRejects(e) {
  const question = { kick: 'trend', event: 'battle', choice: 'choice', share: 'share', rush: 'play' }[e.kind]
  const dir = mkdtempSync(join(tmpdir(), 'triage-entry-'))
  try {
    const entry = { written: new Date().toISOString().slice(0, 10), by: 'the sorter, a proposal', ...e }
    writeFileSync(join(dir, `${e.name}.json`), JSON.stringify(entry, null, 2))
    const here = fileURLToPath(new URL('.', import.meta.url))
    const r = spawnSync('node', [join(here, 'query-plays.mjs'), `--${question}`, e.name, '--seasons', '2021'],
      { cwd: here, env: { ...process.env, ANALYST_DICT_DIR: dir }, encoding: 'utf8' })
    return r.status === 0 ? null : String(r.stderr || r.stdout).trim().split('\n')[0].replace(dir, 'dictionary')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

const record = parseRecord(result)
const found = result ? problems(record) : ['the run ended with no reply']

if (mode === 'check') {
  if (found.length) { console.log(found.join('; ')); process.exit(1) }
  process.exit(0)
}

// ---------------------------------------------------------------- record
mkdirSync(dirname(board), { recursive: true })
const held = found.length ? found.join('; ') : null
const boundaries = [...new Set([...String(record.declined || '').matchAll(/boundary\s+([1-6])/gi)].map(m => +m[1]))].sort()
const card = {
  batch, id, when: new Date().toISOString(), status: held ? 'held' : 'sorted',
  take: take || record.take || '', column: held ? 'held' : record.column, why: record.why || '',
  declined: record.declined || 'none', boundaries, count: record.count || '', command: record.command || '',
  word: record.word || '', entry: record.entry && typeof record.entry === 'object' ? record.entry : null,
  readings: Array.isArray(record.readings) ? record.readings : [],
  held, seconds: +seconds || null, toolCalls, sentBack: /"subtype":"sendback"/.test(readFileSync(streamFile, 'utf8')),
  stream: streamFile.split('/').slice(-2).join('/'),
}
appendFileSync(board, JSON.stringify(card) + '\n')
// A decline reaches a person the way episode 5's did: one line in the boundaries log,
// written here, by the runner, never by the agent.
if (!held && boundaries.length && boundaryLog) {
  mkdirSync(dirname(boundaryLog), { recursive: true })
  appendFileSync(boundaryLog, JSON.stringify({ when: batch + '-' + id, episode: 6, claim: card.take, boundaries, declined: card.declined, ruling: card.column === 'declined' ? 'declined' : 'sorted: ' + card.column, checker: 'the runner\'s checks', status: 0, file: card.stream }) + '\n')
}
const label = { counted: 'COUNTED', definition: 'NEEDS A DEFINITION', declined: 'DECLINED', asked: 'ASKED BACK', held: 'HELD FOR A PERSON' }[card.column]
console.log(`${id}  ${label.padEnd(18)} ${card.take}  (${card.seconds} s, ${toolCalls} tool call${toolCalls === 1 ? '' : 's'}${card.sentBack ? ', sent back once' : ''})`)
if (held) console.log(`   held: ${held}`)
