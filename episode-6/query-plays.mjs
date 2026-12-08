#!/usr/bin/env node
// query-plays.mjs: the one read-only data tool for episode 6.
//
// It answers eight kinds of question, and prints every filter it applied, in order, with
// the number of plays left after each one. Nothing is filtered that is not printed.
//
//   1. A search: how many play descriptions contain some words?
//        node ./query-plays.mjs --search "field goal" --seasons 2021-2026
//
//   2. A defined play against the field: how often did a rush that matches a definition
//      from the dictionary convert (gain the first down, or score), against every other
//      rush with the same yards to go? Episode 2's question, unchanged.
//        node ./query-plays.mjs --play tush-push --seasons 2021-2025
//        node ./query-plays.mjs --play tush-push --seasons 2021-2025 --by season
//
//   3. A trend: season by season, how often was a kick that matches a definition from the
//      dictionary made, against every other field goal attempt, and how often was it
//      tried per game? Episode 3's question, unchanged.
//        node ./query-plays.mjs --trend long-field-goal --seasons 2021-2026
//        node ./query-plays.mjs --trend field-goal --seasons 2021-2026 --type REG --bands
//
//   4. A battle: season by season, in the games where one team was charged with fewer of
//      an event defined in the dictionary (a turnover), how often did that team win? New
//      in episode 4. --half 1 counts only first-half events; --close N only events while
//      the game was within N points at the snap. The winner is always the whole game's.
//        node ./query-plays.mjs --battle turnover --seasons 2021-2026
//        node ./query-plays.mjs --battle turnover --seasons 2021-2026 --half 1
//        node ./query-plays.mjs --battle turnover --seasons 2021-2026 --close 8
//
//   5. A split: season by season, how often did the defined event happen per 100 plays it
//      could happen on, by the score at the snap: trailing by 9 or more, within 8, leading
//      by 9 or more? New in episode 4; the read for "which way does it run?".
//        node ./query-plays.mjs --split turnover --seasons 2021-2026
//
//   6. A choice: season by season, on the decisions a dictionary entry defines (fourth
//      down: a rush, a pass, a punt, or a field goal attempt), how often did the team make
//      the defined choice (went for it), and how often did it work? New in episode 5.
//      --by score, --by distance, --by field, or --by team prints the same rate in groups;
//      --close N keeps only decisions while the game was within N points, and --quarters
//      only decisions in those quarters (5 is overtime).
//        node ./query-plays.mjs --choice fourth-down-go --seasons 2021-2026
//        node ./query-plays.mjs --choice fourth-down-go --seasons 2021-2026 --by score
//        node ./query-plays.mjs --choice fourth-down-go --seasons 2021-2026 --close 8 --quarters 1-3
//
//   7. Games: season by season, the games themselves: how often the home team won, by how
//      much on average, and how many points a team scored per game. New in episode 6. No
//      entry is needed: a game's final score and its site are on file as they are. A game
//      at a neutral site (abroad, or the title game) has no home team and is left out of
//      the home rows, and the output says how many.
//        node ./query-plays.mjs --games --seasons 2021-2026
//        node ./query-plays.mjs --games --seasons 2021-2026 --type REG --weeks 1-13
//
//   8. A share: season by season, how big a share of the plays a dictionary entry defines
//      (a shotgun snap, a no-huddle snap, a quarterback's run), and how those plays did
//      against the rest of the same plays: yards per play, and how often the play gained a
//      first down or scored. New in episode 6. --by score prints the share by the score at
//      the snap.
//        node ./query-plays.mjs --share no-huddle --seasons 2021-2026
//        node ./query-plays.mjs --share no-huddle --seasons 2021-2026 --by score
//
// The tool only describes the past. It reads the plays on file and nothing else: a season
// or a week that has not been played has no plays, and the file holds no betting line and
// no model's estimate (no win probability, no expected points), so there is no flag here
// that predicts, and no column to build one from.
//
// The tool only speaks the dictionary. `--play NAME`, `--trend NAME`, `--battle NAME`,
// `--split NAME`, `--choice NAME`, and `--share NAME` read ../dictionary/NAME.json and apply the rules written there; there is
// no flag for an ad hoc definition. With no entry of that name it stops and prints the
// entry's shape, so that a definition is always a written, named thing that can be cited.
// An entry is one of five kinds: a rush (episode 2's, for --play), a kick (episode 3's,
// for --trend), an event (episode 4's, for --battle and --split), a choice (episode 5's,
// for --choice), or a share (this episode's, for --share). The dictionary
// folder can be moved for a rehearsal with the ANALYST_DICT_DIR variable.
//
// Flags (all optional except --seasons, and one of --search, --play, --trend, --battle,
// --split, --choice, --games, or --share):
//   --search "WORDS"                          count descriptions containing these words
//                                             (case does not matter)
//   --play NAME                               the rush entry to apply (question 2)
//   --trend NAME                              the kick entry to apply (question 3)
//   --battle NAME                             the event entry to apply, game by game (question 4)
//   --split NAME                              the event entry to apply, by the score at the snap (question 5)
//   --choice NAME                             the choice entry to apply, season by season (question 6)
//   --games                                   the games: home wins, home margin, points per team (question 7)
//   --share NAME                              the share entry to apply, season by season (question 8)
//   --half 1 | 2                              with --battle: only events in that half (overtime out)
//   --close N                                 with --battle or --choice: only events or decisions while
//                                             the game was within N points at the snap, 0 or more
//   --quarters 1-3                            with --choice: only decisions in these quarters (5 is overtime)
//   --seasons 2021-2025 | 2026 | 2023,2025    which seasons
//   --type REG | POST | ALL                   regular season, playoffs, or both (default ALL)
//   --weeks 1-5                               week numbers within a season (default all)
//   --team PHI                                only plays by this offense (for a kick, the kicking team;
//                                             not with --battle or --split, which compare the two teams in a game)
//   --not-team PHI                            every offense but this one
//   --downs 3,4                               only these downs (default all; --play only)
//   --yards-to-go N                           only plays with N or fewer yards to go; N may
//                                             not exceed the definition's own distance (--play only)
//   --goal-to-go                              only plays where the yards to go were the yards to the goal line (--play only)
//   --by season | team                        the same result, one row per season or per team
//                                             (teams with 10 or more plays matching the definition; --play only)
//   --by score | distance | field | team      with --choice: the rate in groups, by the score at the snap
//                                             (trailing by 9 or more, within 8, leading by 9 or more), by the
//                                             yards to go (1, 2, 3 to 5, 6 or more), by where the ball was
//                                             (own side of midfield, midfield to the opponent 36, inside the
//                                             opponent 35), or one row per team (20 or more decisions)
//   --by score                                with --share: the share by the score at the snap
//   --bands                                   with --trend: the defined kicks also by distance, in the
//                                             chart standard's four bands (under 40, 40 to 49, 50 to 59, 60 and over)
//   --json                                    the same content as JSON
//
// It reads data/plays.csv and one dictionary entry, and nothing else. No network, no
// writes, no dependencies.
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = dirname(fileURLToPath(import.meta.url))
const FILE = join(DIR, 'data', 'plays.csv')
const META = join(DIR, 'data', 'plays.meta.json')
const DICT = resolve(process.env.ANALYST_DICT_DIR || join(DIR, '..', 'dictionary'))

const fail = (msg, code = 64) => { console.error(`query-plays: ${msg}`); process.exit(code) }

// ---------------------------------------------------------------- the dictionary's shapes
// An entry is one JSON file, dictionary/NAME.json, in one of three shapes. The tool checks
// every key, so an entry the agent writes is either usable or rejected with a reason.
export const ENTRY_SHAPE = `{
  "name": "tush-push",                      the file is dictionary/<name>.json; lowercase letters, digits, hyphens
  "written": "2026-10-26",                  the day it was written, YYYY-MM-DD
  "by": "the analyst, episode 2",           who wrote it (optional)
  "plainWords": "A quarterback run with two or fewer yards to go, not from shotgun.",
  "rules": {
    "rusher": "primary-passer",             who carried: "primary-passer" (the player with the most
                                            pass attempts for that team in that game) or "any"
    "yardsToGoMax": 2,                      a whole number, 1 to 10
    "formation": "under-center",            "under-center" (not shotgun), "shotgun", or "any"
    "downs": "any"                          "any", or a list such as [3, 4]
  },
  "comparedWith": "every other rush with the same yards to go",
  "cannotSee": "who pushed the runner, or any formation detail beyond shotgun or not"   (optional)
}`
export const KICK_SHAPE = `{
  "name": "long-field-goal",                the file is dictionary/<name>.json; lowercase letters, digits, hyphens
  "kind": "kick",                           this entry defines a kick (an entry with no "kind" defines a rush)
  "written": "2026-11-09",                  the day it was written, YYYY-MM-DD
  "by": "the analyst, episode 3",           who wrote it (optional)
  "plainWords": "A field goal attempt from 50 yards or more.",
  "rules": {
    "distanceMin": 50,                      the kick's distance in yards, from this one ...
    "distanceMax": 70                       ... to this one; whole numbers, 18 to 70
  },
  "comparedWith": "every other field goal attempt",
  "cannotSee": "the wind, the surface, or whether a timeout was called to ice the kicker"   (optional)
}`
export const EVENT_SHAPE = `{
  "name": "turnover",                       the file is dictionary/<name>.json; lowercase letters, digits, hyphens
  "kind": "event",                          this entry defines an event a team is charged with, counted game by game
  "written": "2026-11-09",                  the day it was written, YYYY-MM-DD
  "by": "Chester, before episode 4",        who wrote it (optional)
  "plainWords": "A turnover: an interception, or a fumble the other team recovered.",
  "rules": {
    "flags": ["interception", "fumble_lost"],   which play columns count as the event: one or both of these two
    "charge": "team-with-the-ball"              who is charged: "team-with-the-ball" (the offense on the play), or
                                                "fumbling-team" (the team that fumbled, which on a muffed punt is the return team)
  },
  "comparedWith": "the other team in the same game, by its own count of the same event",
  "cannotSee": "whether the fumble was forced or dropped, or a turnover on downs"   (optional)
}`
export const CHOICE_SHAPE = `{
  "name": "fourth-down-go",                 the file is dictionary/<name>.json; lowercase letters, digits, hyphens
  "kind": "choice",                         this entry defines a choice a team made on a down, counted season by season
  "written": "2026-12-07",                  the day it was written, YYYY-MM-DD
  "by": "Chester, before episode 5",        who wrote it (optional)
  "plainWords": "Going for it on fourth down: the offense ran or passed instead of punting or kicking.",
  "rules": {
    "down": 4,                              the down the decision is made on, 1 to 4
    "chose": ["run", "pass"],               what counts as making the choice: one or more of "run", "pass", "punt",
                                            "field_goal" (the play_type column), but not all four
    "yardsToGoMax": "any"                   "any", or a whole number from 1 to 20: only decisions with that many yards to go or fewer
  },
  "comparedWith": "every other fourth-down decision: a punt or a field goal attempt",
  "cannotSee": "whether going was the right call, or what a punt or a kick would have been worth instead"   (optional)
}`
export const SHARE_SHAPE = `{
  "name": "no-huddle",                      the file is dictionary/<name>.json; lowercase letters, digits, hyphens
  "kind": "share",                          this entry defines a share of the plays, counted season by season
  "written": "2027-01-11",                  the day it was written, YYYY-MM-DD
  "by": "the analyst, episode 6",           who wrote it (optional)
  "plainWords": "A snap with no huddle before it.",
  "rules": {
    "among": "all",                         the plays the share is out of: "all" (every rush and pass), "rush", or "pass"
    "playType": "any",                      "rush", "pass", or "any" (the play_type column)
    "formation": "any",                     "shotgun", "under-center", or "any" (the shotgun column)
    "tempo": "no-huddle",                   "no-huddle", "huddle", or "any" (the no_huddle column)
    "rusher": "any"                         "primary-passer" (the player with the most pass attempts for that
                                            team in that game; a rush only) or "any"
  },
  "comparedWith": "every other rush or pass",
  "cannotSee": "why a team went without a huddle, or the clock when it did"   (optional)
}`
const SHARE_RULES = ['among', 'playType', 'formation', 'tempo', 'rusher']
const ENTRY_KEYS = { name: 1, kind: 0, written: 1, by: 0, plainWords: 1, rules: 1, comparedWith: 1, cannotSee: 0 }
const RUSH_RULES = ['rusher', 'yardsToGoMax', 'formation', 'downs']
const KICK_RULES = ['distanceMin', 'distanceMax']
const EVENT_RULES = ['flags', 'charge']
const EVENT_FLAGS = ['interception', 'fumble_lost']
const EVENT_CHARGES = ['team-with-the-ball', 'fumbling-team']
const CHOICE_RULES = ['down', 'chose', 'yardsToGoMax']
const CHOICE_PLAYS = ['run', 'pass', 'punt', 'field_goal']
const KINDS = ['rush', 'kick', 'event', 'choice', 'share']
const FLAG_FOR = { rush: '--play', kick: '--trend', event: '--battle or --split', choice: '--choice', share: '--share' }
const shapeFor = (kind) => kind === 'kick' ? KICK_SHAPE : kind === 'event' ? EVENT_SHAPE : kind === 'choice' ? CHOICE_SHAPE : kind === 'share' ? SHARE_SHAPE : ENTRY_SHAPE

export function readEntry(name, dictDir = DICT, want = 'rush') {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) return { error: `a dictionary name is lowercase letters, digits, and hyphens, not "${name}"` }
  const file = join(dictDir, `${name}.json`)
  if (!existsSync(file)) {
    const have = existsSync(dictDir) ? readdirSync(dictDir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)) : []
    return { error: `no entry named "${name}" in ${dictDir}. The tool only speaks the dictionary: write ${file} first, in this shape:\n${shapeFor(want)}\nEntries on file: ${have.length ? have.join(', ') : 'none'}`, missing: true }
  }
  let e
  try { e = JSON.parse(readFileSync(file, 'utf8')) } catch (err) { return { error: `${file} is not valid JSON (${err.message})` } }
  const problems = []
  for (const k of Object.keys(e)) if (!(k in ENTRY_KEYS)) problems.push(`unknown key "${k}"`)
  for (const [k, req] of Object.entries(ENTRY_KEYS)) if (req && !(k in e)) problems.push(`missing "${k}"`)
  if (e.name !== name) problems.push(`"name" is "${e.name}" but the file is ${basename(file)}`)
  if ('kind' in e && !KINDS.includes(e.kind)) problems.push('"kind" must be "rush", "kick", "event", "choice", or "share" (or left out, which means a rush)')
  const kind = KINDS.includes(e.kind) ? e.kind : 'rush'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e.written))) problems.push('"written" must be a date, YYYY-MM-DD')
  if (typeof e.plainWords !== 'string' || !e.plainWords.trim()) problems.push('"plainWords" must be a sentence')
  if (typeof e.comparedWith !== 'string' || !e.comparedWith.trim()) problems.push('"comparedWith" must be a sentence')
  const r = e.rules
  if (!r || typeof r !== 'object') problems.push('"rules" must be an object')
  else if (kind === 'kick') {
    for (const k of Object.keys(r)) if (!KICK_RULES.includes(k)) problems.push(`unknown rule "${k}" for a kick`)
    for (const k of KICK_RULES) if (!(k in r)) problems.push(`missing rule "${k}"`)
    const ok = (v) => Number.isInteger(v) && v >= 18 && v <= 70
    if (!ok(r.distanceMin)) problems.push('rules.distanceMin must be a whole number from 18 to 70')
    if (!ok(r.distanceMax)) problems.push('rules.distanceMax must be a whole number from 18 to 70')
    if (ok(r.distanceMin) && ok(r.distanceMax) && r.distanceMin > r.distanceMax) problems.push('rules.distanceMin is more than rules.distanceMax')
  } else if (kind === 'event') {
    for (const k of Object.keys(r)) if (!EVENT_RULES.includes(k)) problems.push(`unknown rule "${k}" for an event`)
    for (const k of EVENT_RULES) if (!(k in r)) problems.push(`missing rule "${k}"`)
    const f = r.flags
    if (!(Array.isArray(f) && f.length && f.every(x => EVENT_FLAGS.includes(x)) && new Set(f).size === f.length)) problems.push(`rules.flags must be a list of one or both of ${EVENT_FLAGS.map(x => `"${x}"`).join(' and ')}, each once`)
    if (!EVENT_CHARGES.includes(r.charge)) problems.push(`rules.charge must be ${EVENT_CHARGES.map(x => `"${x}"`).join(' or ')}`)
  } else if (kind === 'choice') {
    for (const k of Object.keys(r)) if (!CHOICE_RULES.includes(k)) problems.push(`unknown rule "${k}" for a choice`)
    for (const k of CHOICE_RULES) if (!(k in r)) problems.push(`missing rule "${k}"`)
    if (![1, 2, 3, 4].includes(r.down)) problems.push('rules.down must be a whole number from 1 to 4')
    const c = r.chose
    if (!(Array.isArray(c) && c.length && c.length < CHOICE_PLAYS.length && c.every(x => CHOICE_PLAYS.includes(x)) && new Set(c).size === c.length)) problems.push(`rules.chose must be a list of one to three of ${CHOICE_PLAYS.map(x => `"${x}"`).join(', ')}, each once`)
    if (!(r.yardsToGoMax === 'any' || (Number.isInteger(r.yardsToGoMax) && r.yardsToGoMax >= 1 && r.yardsToGoMax <= 20))) problems.push('rules.yardsToGoMax must be "any" or a whole number from 1 to 20')
  } else if (kind === 'share') {
    for (const k of Object.keys(r)) if (!SHARE_RULES.includes(k)) problems.push(`unknown rule "${k}" for a share`)
    for (const k of SHARE_RULES) if (!(k in r)) problems.push(`missing rule "${k}"`)
    if (!['all', 'rush', 'pass'].includes(r.among)) problems.push('rules.among must be "all", "rush", or "pass"')
    if (!['rush', 'pass', 'any'].includes(r.playType)) problems.push('rules.playType must be "rush", "pass", or "any"')
    if (!['shotgun', 'under-center', 'any'].includes(r.formation)) problems.push('rules.formation must be "shotgun", "under-center", or "any"')
    if (!['no-huddle', 'huddle', 'any'].includes(r.tempo)) problems.push('rules.tempo must be "no-huddle", "huddle", or "any"')
    if (!['primary-passer', 'any'].includes(r.rusher)) problems.push('rules.rusher must be "primary-passer" or "any"')
    if (r.rusher === 'primary-passer' && r.playType !== 'rush' && r.among !== 'rush') problems.push('rules.rusher "primary-passer" is for a rush: set rules.playType or rules.among to "rush"')
    if (r.among !== 'all' && r.playType !== 'any' && r.playType !== r.among) problems.push(`rules.playType "${r.playType}" cannot be found among ${r.among === 'rush' ? 'rushes' : 'passes'}`)
    const narrows = (r.playType !== 'any' && r.playType !== r.among) || r.formation !== 'any' || r.tempo !== 'any' || r.rusher !== 'any'
    if (!narrows) problems.push('the rules keep every play they are out of, so the share is always 100%: narrow at least one of playType, formation, tempo, or rusher')
  } else {
    for (const k of Object.keys(r)) if (!RUSH_RULES.includes(k)) problems.push(`unknown rule "${k}" for a rush`)
    for (const k of RUSH_RULES) if (!(k in r)) problems.push(`missing rule "${k}"`)
    if (!['primary-passer', 'any'].includes(r.rusher)) problems.push('rules.rusher must be "primary-passer" or "any"')
    if (!(Number.isInteger(r.yardsToGoMax) && r.yardsToGoMax >= 1 && r.yardsToGoMax <= 10)) problems.push('rules.yardsToGoMax must be a whole number from 1 to 10')
    if (!['under-center', 'shotgun', 'any'].includes(r.formation)) problems.push('rules.formation must be "under-center", "shotgun", or "any"')
    if (!(r.downs === 'any' || (Array.isArray(r.downs) && r.downs.length && r.downs.every(d => [1, 2, 3, 4].includes(d))))) problems.push('rules.downs must be "any" or a list from 1 to 4')
  }
  if (problems.length) return { error: `${file} is not a usable entry: ${problems.join('; ')}. The shape is:\n${shapeFor(kind)}` }
  if (kind !== want) return { error: `"${name}" defines ${kind === 'event' ? 'an event' : 'a ' + kind}; measure it with ${FLAG_FOR[kind]} ${name}, not ${FLAG_FOR[want].split(' ')[0]}` }
  return { entry: e, file, kind }
}

// ---------------------------------------------------------------- arguments
const KNOWN = new Set(['search', 'play', 'trend', 'battle', 'split', 'choice', 'games', 'share', 'quarters', 'half', 'close', 'seasons', 'type', 'weeks', 'team', 'not-team', 'downs', 'yards-to-go', 'goal-to-go', 'by', 'bands', 'json'])
const args = {}
const argv = process.argv.slice(2)
if (argv.includes('--help') || argv.includes('-h')) {
  // The usage is the comment block at the top of this file, so the two cannot drift.
  const src = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n')
  console.log(src.slice(1, src.findIndex(l => l.startsWith('import '))).map(l => l.replace(/^\/\/ ?/, '')).join('\n').trimEnd())
  process.exit(0)
}
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) fail(`unexpected argument "${argv[i]}"`)
  const k = argv[i].slice(2)
  if (!KNOWN.has(k)) fail(`unknown flag --${k}. Known flags: ${[...KNOWN].map(x => '--' + x).join(' ')}. Run with --help for what each one does.`)
  if (k === 'json' || k === 'goal-to-go' || k === 'bands' || k === 'games') { args[k] = true; continue }
  if (argv[i + 1] === undefined) fail(`--${k} needs a value`)
  args[k] = argv[++i]
}
const numList = (s, what, lo, hi) => {
  const out = new Set()
  for (const part of String(s).split(',')) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/)
    if (!m) fail(`cannot read ${what} "${s}" (use 2021-2025, or 2023,2025, or 2026)`)
    const a = +m[1], b = m[2] === undefined ? a : +m[2]
    if (b < a) fail(`${what} range "${part}" runs backward`)
    for (let v = a; v <= b; v++) { if ((lo !== undefined && v < lo) || (hi !== undefined && v > hi)) fail(`${what} ${v} is out of range`); out.add(v) }
  }
  return out
}
if (!args.seasons) fail('--seasons is required, for example --seasons 2021-2025')
const asked = ['search', 'play', 'trend', 'battle', 'split', 'choice', 'games', 'share'].filter(k => args[k] !== undefined)
if (asked.length === 0) fail('say what to look for: --search "WORDS", --play NAME, --trend NAME, --battle NAME, --split NAME, --choice NAME, --games, or --share NAME')
if (asked.length > 1) fail(`use one of --search, --play, --trend, --battle, --split, --choice, --games, or --share, not ${asked.map(k => '--' + k).join(' and ')}`)
const seasons = numList(args.seasons, 'seasons')
const type = (args.type || 'ALL').toUpperCase()
if (!['REG', 'POST', 'ALL'].includes(type)) fail('--type must be REG, POST, or ALL')
const weeks = args.weeks ? numList(args.weeks, 'weeks') : null
const team = args.team ? args.team.toUpperCase() : null
const notTeam = args['not-team'] ? args['not-team'].toUpperCase() : null
if (team && notTeam) fail('use --team or --not-team, not both')
for (const t of [team, notTeam]) if (t && !/^[A-Z]{2,3}$/.test(t)) fail(`a team is its two- or three-letter code, not "${t}"`)
const downs = args.downs ? numList(args.downs, 'downs', 1, 4) : null
const yardsToGo = args['yards-to-go'] === undefined ? null : +args['yards-to-go']
if (yardsToGo !== null && !(Number.isInteger(yardsToGo) && yardsToGo >= 1)) fail('--yards-to-go must be a whole number, 1 or more')
const goalToGo = !!args['goal-to-go']
const by = args.by || null
if (by && args.share && by !== 'score') fail('with --share, --by must be score; a share is always read season by season first')
if (by && args.games) fail('--games takes only --seasons, --type, and --weeks')
if (by && !args.choice && !args.share && !args.games && !['season', 'team'].includes(by)) fail('--by must be season or team')
if (by && args.choice && !['score', 'distance', 'field', 'team'].includes(by)) fail('with --choice, --by must be score, distance, field, or team; a choice is always read season by season first')
const quarters = args.quarters ? numList(args.quarters, 'quarters', 1, 5) : null
if (quarters && !args.choice) fail('--quarters goes with --choice')
const bands = !!args.bands
const half = args.half === undefined ? null : +args.half
if (half !== null && ![1, 2].includes(half)) fail('--half must be 1 or 2')
const close = args.close === undefined ? null : +args.close
if (close !== null && !(Number.isInteger(close) && close >= 0)) fail('--close must be a whole number of points, 0 or more')
if (args.choice && (team || notTeam || downs || yardsToGo !== null || goalToGo || bands || half !== null)) fail('--choice takes --seasons, --type, --weeks, --close, --quarters, and --by score, distance, field, or team; the entry sets the down and the distance')
if ((args.games || args.share) && (team || notTeam || downs || yardsToGo !== null || goalToGo || bands || half !== null || close !== null || quarters)) fail(args.games ? '--games takes only --seasons, --type, and --weeks' : '--share takes --seasons, --type, --weeks, and --by score; the entry sets which plays count')
const rushOrKickOnly = !args.choice && !args.share && !args.games && (team || notTeam || downs || yardsToGo !== null || goalToGo || by || bands)
if (args.search !== undefined && !String(args.search).trim()) fail('--search needs some words')
if (args.search && (rushOrKickOnly || half !== null || close !== null || by || quarters)) fail('--search takes only --seasons, --type, and --weeks')
if (args.trend && (downs || yardsToGo !== null || goalToGo || by)) fail('--trend takes --seasons, --type, --weeks, --team or --not-team, and --bands; a trend is always one row per season')
if (args.play && bands) fail('--bands goes with --trend; for a rush, use --by season')
if ((args.play || args.trend) && (half !== null || close !== null)) fail('--half goes with --battle, and --close with --battle or --choice')
if (args.battle && rushOrKickOnly) fail('--battle takes --seasons, --type, --weeks, --half, and --close; it compares the two teams in each game, so --team is not a filter for it')
if (args.split && (rushOrKickOnly || half !== null || close !== null)) fail('--split takes only --seasons, --type, and --weeks; the split by the score at the snap is the question')
let entry = null, entryFile = null
if (args.play || args.trend || args.battle || args.split || args.choice || args.share) {
  const r = readEntry(args.play || args.trend || args.battle || args.split || args.choice || args.share, DICT, args.trend ? 'kick' : (args.battle || args.split) ? 'event' : args.choice ? 'choice' : args.share ? 'share' : 'rush')
  if (r.error) fail(r.error, r.missing ? 65 : 64)
  entry = r.entry; entryFile = r.file
  if (args.play && yardsToGo !== null && yardsToGo > entry.rules.yardsToGoMax) fail(`--yards-to-go ${yardsToGo} is more than the definition's ${entry.rules.yardsToGoMax}; the definition sets the distance, a flag can only narrow it`)
}

// ---------------------------------------------------------------- load
if (!existsSync(FILE)) fail(`missing ${FILE}. Run ./fetch-data.sh first.`, 66)
const text = readFileSync(FILE, 'utf8')
const nl = text.indexOf('\n')
const header = text.slice(0, nl).split(',')
const col = Object.fromEntries(header.map((h, i) => [h, i]))
const N = header.length
if (header[N - 1] !== 'desc') fail('data/plays.csv must end with the desc column (run ./slim-data.mjs)', 65)
for (const c of ['field_goal_attempt', 'field_goal_result', 'kick_distance', 'result', 'game_half', 'interception', 'fumble_lost', 'fumbled_1_team', 'fourth_down_converted', 'fourth_down_failed', 'location', 'home_score', 'away_score']) if (!(c in col)) fail(`data/plays.csv has no ${c} column; this is an older file (run ./slim-data.mjs)`, 65)
// Every column but the last is free of commas (slim-data.mjs checks that), so a row is
// split at its first N-1 commas and the rest of the line is the description.
const row = (line) => {
  const out = new Array(N)
  let from = 0
  for (let k = 0; k < N - 1; k++) {
    const j = line.indexOf(',', from)
    out[k] = line.slice(from, j)
    from = j + 1
  }
  let d = line.slice(from)
  if (d.charCodeAt(0) === 34) d = d.slice(1, -1).replace(/""/g, '"')
  out[N - 1] = d
  return out
}
let plays = []
let from = nl + 1
while (from < text.length) {
  let to = text.indexOf('\n', from)
  if (to < 0) to = text.length
  if (to > from) plays.push(row(text.slice(from, to)))
  from = to + 1
}
const meta = existsSync(META) ? JSON.parse(readFileSync(META, 'utf8')) : null
const blank = (v) => v === '' || v === 'NA'

// ---------------------------------------------------------------- the filters, in order
const steps = []
const fmt = (n) => n.toLocaleString('en-US')
const step = (label, keep) => {
  if (keep) plays = plays.filter(keep)
  steps.push({ filter: label, playsLeft: plays.length })
}
const compact = (set) => {
  const v = [...set].sort((a, b) => a - b), out = []
  for (let i = 0; i < v.length; i++) {
    let j = i
    while (j + 1 < v.length && v[j + 1] === v[j] + 1) j++
    out.push(j > i ? `${v[i]}-${v[j]}` : `${v[i]}`)
    i = j
  }
  return out.join(',')
}

step(`file: data/plays.csv, ${N} of ${meta ? meta.rawColumns : 372} columns kept, no betting columns`)
step(`seasons: ${compact(seasons)}`, p => seasons.has(+p[col.season]))
if (plays.length === 0) fail(`no plays for seasons ${compact(seasons)}. The file holds 2021 through 2026, as far as 2026 has been played. A season that has not been played has no plays, and this tool does not project one.`)
step(type === 'ALL' ? 'season type: regular season and playoffs' : `season type: ${type} only`,
  type === 'ALL' ? null : p => p[col.season_type] === type)
step(weeks ? `weeks: ${compact(weeks)}` : 'weeks: all', weeks ? p => weeks.has(+p[col.week]) : null)
if (plays.length === 0) fail(weeks
  ? `no plays for weeks ${compact(weeks)} in seasons ${compact(seasons)}${type === 'ALL' ? '' : `, ${type} only`}. A week that has not been played has no plays, and this tool does not project one.`
  : `no ${type === 'POST' ? 'playoff' : type === 'REG' ? 'regular-season' : ''} plays in seasons ${compact(seasons)}. Games that have not been played have no plays, and this tool does not project one.`)

const weeksSeen = {}
let lastDate = ''
for (const p of plays) {
  (weeksSeen[p[col.season]] ||= new Set()).add(+p[col.week])
  if (p[col.game_date] > lastDate) lastDate = p[col.game_date]
}
const games = new Set(plays.map(p => p[col.game_id])).size
const coverage = {
  games, weeksBySeason: Object.fromEntries(Object.entries(weeksSeen).map(([s, w]) => [s, compact(w)])), latestGameDate: lastDate || null,
}
const coverageLine = `${fmt(games)} games in the plays kept (latest game ${lastDate || 'none'}; weeks ${Object.entries(coverage.weeksBySeason).map(([s, w]) => `${s}: ${w}`).join('; ')})`
const pct = (x) => x === null ? 'n/a' : (100 * x).toFixed(1) + '%'
const printFilters = (L) => {
  L.push('FILTERS, IN ORDER (plays left after each)')
  steps.forEach((s, i) => L.push(`  ${String(i).padStart(2)}. ${s.filter.padEnd(86)} ${fmt(s.playsLeft).padStart(9)}`))
}

// ================================================================ 1. the search
if (args.search) {
  const words = String(args.search).trim()
  const needle = words.toLowerCase()
  const bySeason = {}
  const matches = []
  let hits = 0
  for (const p of plays) {
    const s = p[col.season]
    const b = (bySeason[s] ||= { searched: 0, matched: 0 })
    b.searched++
    if (p[col.desc].toLowerCase().includes(needle)) {
      b.matched++; hits++
      matches.push({ season: s, week: p[col.week], game: p[col.game_id], desc: p[col.desc] })
    }
  }
  // Five examples from across the matches, not the first five on file (which were all
  // week 1 of 2021). The sample is fixed, not random: each match is ranked by a hash of
  // the words searched plus its game and text, and the five lowest are shown, so the
  // same search prints the same five every time, and a new week of plays rarely moves
  // them. Printed in season and week order.
  const rank = (m) => {
    let h = 0x811c9dc5
    for (const ch of `${needle}|${m.game}|${m.desc}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0 }
    return h
  }
  const examples = matches.map((m) => [rank(m), m]).sort((a, b) => a[0] - b[0]).slice(0, 5).map((x) => x[1])
    .sort((a, b) => (a.season - b.season) || (a.week - b.week))
  const out = {
    question: `How many play descriptions contain the words "${words}"?`,
    definition: 'a description matches when it contains the words, in any case, anywhere in the text',
    filters: steps, coverage, words, searched: plays.length, matched: hits,
    bySeason: Object.fromEntries(Object.entries(bySeason).map(([s, b]) => [s, { searched: b.searched, matched: b.matched }])),
    examples,
    notInThisOutput: 'Anything the descriptions do not say. A play that happened but was written up in other words is not a match, and a description is one line of text, not a film clip.',
  }
  if (args.json) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }
  const L = []
  L.push('QUESTION', `  ${out.question}`, `  ${out.definition}`, '')
  printFilters(L)
  L.push('', 'THEN, EVERY DESCRIPTION READ', `  ${coverageLine}`, '')
  L.push('RESULT')
  L.push(`  season   plays searched   descriptions containing "${words}"`)
  for (const [s, b] of Object.entries(out.bySeason)) L.push(`  ${s}     ${fmt(b.searched).padStart(14)}   ${fmt(b.matched).padStart(10)}`)
  L.push(`  all      ${fmt(plays.length).padStart(14)}   ${fmt(hits).padStart(10)}`)
  if (examples.length) { L.push('', `  examples (${examples.length} of ${fmt(hits)}, a fixed sample from across the matches):`); for (const e of examples) L.push(`    ${e.season} week ${e.week}, ${e.game}: ${e.desc}`) }
  else L.push('', `  NO MATCH: not one of the ${fmt(plays.length)} descriptions contains "${words}".`)
  L.push('', 'NOT IN THIS OUTPUT', `  ${out.notInThisOutput}`)
  console.log(L.join('\n'))
  process.exit(0)
}

const R = entry ? entry.rules : null   // --games reads no entry
const dictionaryOut = (ruleWords) => ({ name: entry.name, kind: KINDS.includes(entry.kind) ? entry.kind : 'rush', file: `dictionary/${entry.name}.json`, written: entry.written, by: entry.by || null, plainWords: entry.plainWords, rules: R, ruleWords, comparedWith: entry.comparedWith, cannotSee: entry.cannotSee || null })
const printDictionary = (L, ruleLine) => {
  L.push('DEFINITION, FROM THE DICTIONARY')
  L.push(`  dictionary/${entry.name}.json, written ${entry.written}${entry.by ? ` by ${entry.by}` : ''}`)
  L.push(`  "${entry.plainWords}"`)
  L.push(`  rules: ${ruleLine}`)
  L.push(`  compared with: ${entry.comparedWith}`)
  if (entry.cannotSee) L.push(`  cannot see: ${entry.cannotSee}`)
  L.push('')
}

// The season still being played: the last one kept, when its latest game is recent.
// Shared by questions 3, 4, 5, and 6, which all print one row per season.
const inProgressSeason = (seasonKeys) => {
  const latestSeason = Math.max(...seasonKeys.map(Number))
  const latestGame = plays.filter(p => +p[col.season] === latestSeason).reduce((m, p) => p[col.game_date] > m ? p[col.game_date] : m, '')
  const daysSince = latestGame ? (Date.now() - new Date(latestGame + 'T12:00:00Z').getTime()) / 86400000 : Infinity
  return { inProgress: daysSince < 240 && latestSeason >= new Date().getFullYear() - 1 ? String(latestSeason) : null, latestGame }
}

// ================================================================ 7. the games (new in episode 6)
// No dictionary entry: a final score and a site are on file as they are. Every row of a game
// carries the game's final score, so a game is read once, from its first play kept.
if (args.games) {
  const seen = new Map()
  for (const p of plays) if (!seen.has(p[col.game_id])) seen.set(p[col.game_id], p)
  const all = [...seen.values()]
  const seasonKeys = [...new Set(all.map(p => p[col.season]))].sort()
  const { inProgress, latestGame } = inProgressSeason(seasonKeys)
  const tally = () => ({ games: 0, points: 0, neutral: 0, home: 0, homeWon: 0, homeTied: 0, homeMargin: 0 })
  const per = new Map(seasonKeys.map(s => [s, tally()]))
  const total = tally()
  for (const p of all) {
    const hs = +p[col.home_score], as = +p[col.away_score]
    for (const t of [per.get(p[col.season]), total]) {
      t.games++; t.points += hs + as
      if (p[col.location] !== 'Home') { t.neutral++; continue }
      t.home++; t.homeMargin += hs - as
      if (hs > as) t.homeWon++; else if (hs === as) t.homeTied++
    }
  }
  const mk = (s, t) => ({ season: s, weeks: s === 'all' ? null : (coverage.weeksBySeason[s] || null), inProgress: s === inProgress, games: t.games, neutral: t.neutral,
    homeGames: t.home, homeWon: t.homeWon, homeTied: t.homeTied, homeWinRate: t.home ? t.homeWon / t.home : null,
    homeMargin: t.home ? t.homeMargin / t.home : null, pointsPerTeamGame: t.games ? t.points / (2 * t.games) : null })
  const rows = [...per.entries()].map(([s, t]) => mk(s, t))
  const allRow = mk('all', total)
  const warnings = []
  if (inProgress && seasonKeys.includes(inProgress)) warnings.push(`IN PROGRESS: ${inProgress} is still being played (weeks ${coverage.weeksBySeason[inProgress]} on file, latest game ${latestGame}). Its row is a partial season, as far as it has been played; it is not a projection of the full season.`)
  for (const r of rows) if (r.homeGames > 0 && r.homeGames < 50) warnings.push(`SMALL SAMPLE in ${r.season}: ${r.homeGames} home games. One game moves the home win rate by ${(100 / r.homeGames).toFixed(1)} points.`)
  const out = {
    question: 'Season by season, how often did the home team win, by how much, and how many points did a team score per game?',
    definition: 'home won = home games the home team won, divided by home games (a tie is not a win); home margin = the home team\'s points minus the visitor\'s, averaged over home games; points per team = all points scored divided by two times the games. A game at a neutral site (the location column says Neutral) has no home team: it counts for points, not for the home rows.',
    filters: steps, coverage, rows, all: allRow, inProgress, warnings,
    notInThisOutput: 'Why a team won, or whether a home edge will last. The file has no crowd size, travel distance, rest days, or weather, and nothing before 2021, so it cannot say what home field was worth in earlier decades. A points total is a count, not a verdict on any defense or offense.',
  }
  if (args.json) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }
  const L = []
  L.push('QUESTION', `  ${out.question}`, `  ${out.definition}`, '')
  printFilters(L)
  L.push('', 'THEN, EVERY GAME COUNTED ONCE, BY ITS FINAL SCORE', `  ${coverageLine}`, `  ${fmt(total.games)} games; ${fmt(total.neutral)} at a neutral site, left out of the home rows`, '')
  L.push('RESULT')
  L.push('  season   games   neutral   home games   home won     rate   ties   home margin   points per team')
  const line = (r) => `  ${String(r.season).padEnd(6)} ${fmt(r.games).padStart(7)}   ${fmt(r.neutral).padStart(7)}   ${fmt(r.homeGames).padStart(10)}   ${fmt(r.homeWon).padStart(8)}   ${pct(r.homeWinRate).padStart(6)}   ${String(r.homeTied).padStart(4)}   ${(r.homeMargin === null ? 'n/a' : (r.homeMargin >= 0 ? '+' : '') + r.homeMargin.toFixed(2)).padStart(11)}   ${(r.pointsPerTeamGame === null ? 'n/a' : r.pointsPerTeamGame.toFixed(2)).padStart(15)}${r.inProgress ? '   (in progress, weeks ' + r.weeks + ')' : ''}`
  for (const r of rows) L.push(line(r))
  L.push(line(allRow))
  for (const w of warnings) L.push('', `  ${w}`)
  L.push('', 'NOT IN THIS OUTPUT', `  ${out.notInThisOutput}`)
  console.log(L.join('\n'))
  process.exit(0)
}

// ================================================================ 4 and 5. the event (a turnover), game by game and by the score
if (args.battle || args.split) {
  const flagWords = R.flags.map(f => f === 'interception' ? 'an interception' : 'a lost fumble').join(' or ')
  const chargeWords = R.charge === 'fumbling-team' ? 'the team that fumbled (the team with the ball for an interception)' : 'the team with the ball'
  const ruleLine = `the event is ${flagWords} (columns ${R.flags.join(', ')}), charged to ${chargeWords}`
  const isEvent = (p) => !blank(p[col.posteam]) && R.flags.some(f => p[col[f]] === '1')
  const chargedTo = (p) => (R.charge === 'fumbling-team' && p[col.fumble_lost] === '1' && p[col.interception] !== '1' && !blank(p[col.fumbled_1_team])) ? p[col.fumbled_1_team] : p[col.posteam]
  const STATES = [['trailing by 9 or more', d => d <= -9], ['within 8 points', d => d >= -8 && d <= 8], ['leading by 9 or more', d => d >= 9]]
  const stateOf = (d) => STATES.find(s => s[1](d))[0]

  if (args.battle) {
    // Games are read here, before the event filter, so "per game" and the winner come from
    // every game kept, not from the games with an event in them. A game with no final score
    // on file (still being played, or not yet published) is dropped and said so.
    const games = new Map()
    step('a game with a final score on file (the result column; a game not yet final is dropped)', p => !blank(p[col.result]))
    for (const p of plays) if (!games.has(p[col.game_id])) games.set(p[col.game_id], { season: p[col.season], home: p[col.home_team], away: p[col.away_team], result: +p[col.result], counts: {} })
    const gamesBySeason = {}
    for (const g of games.values()) (gamesBySeason[g.season] ||= []).push(g)
    step(`the event: ${ruleLine}`, isEvent)
    if (half !== null) step(half === 1 ? 'first half only (game_half is Half1)' : 'second half only (game_half is Half2; overtime is out)', p => p[col.game_half] === (half === 1 ? 'Half1' : 'Half2'))
    if (close !== null) step(`while the game was within ${close} points at the snap (the score_differential column, either way)`, p => !blank(p[col.score_differential]) && Math.abs(+p[col.score_differential]) <= close)
    const eventsTotal = plays.length
    for (const p of plays) { const g = games.get(p[col.game_id]); const t = chargedTo(p); g.counts[t] = (g.counts[t] || 0) + 1 }
    const perSeason = new Map()
    for (const s of [...seasons].filter(s => gamesBySeason[s]).sort()) {
      const t = { games: 0, decided: 0, fewerWon: 0, equal: 0, drawn: 0, events: 0 }
      for (const g of gamesBySeason[s]) {
        t.games++
        const h = g.counts[g.home] || 0, a = g.counts[g.away] || 0
        t.events += Object.values(g.counts).reduce((n, v) => n + v, 0)
        if (h === a) { t.equal++; continue }
        if (g.result === 0) { t.drawn++; continue }
        t.decided++
        if ((g.result > 0) === (h < a)) t.fewerWon++
      }
      perSeason.set(String(s), t)
    }
    const all = { games: 0, decided: 0, fewerWon: 0, equal: 0, drawn: 0, events: 0 }
    for (const t of perSeason.values()) for (const k of Object.keys(all)) all[k] += t[k]
    const rate = (t) => t.decided ? t.fewerWon / t.decided : null
    const perGame = (t) => t.games ? t.events / t.games : null
    const { inProgress, latestGame } = inProgressSeason([...perSeason.keys()])
    const warnings = []
    if (eventsTotal === 0) warnings.push('NO RESULT: no play in the plays kept is the defined event.')
    const rows = []
    for (const [s, t] of perSeason) {
      rows.push({ season: s, games: t.games, weeks: coverage.weeksBySeason[s] || null, inProgress: s === inProgress,
        defined: { attempts: t.decided, made: t.fewerWon, rate: rate(t), perGame: perGame(t), perGameCount: t.events },
        other: { attempts: 0, made: 0, rate: null }, gap: null,
        decided: t.decided, fewerWon: t.fewerWon, equal: t.equal, drawn: t.drawn, events: t.events })
      if (t.decided > 0 && t.decided < 50) warnings.push(`SMALL SAMPLE in ${s}: ${t.decided} decided games. One game moves that season's rate by ${(100 / t.decided).toFixed(1)} points.`)
    }
    const allRow = { season: 'all', games: all.games, weeks: null, inProgress: false,
      defined: { attempts: all.decided, made: all.fewerWon, rate: rate(all), perGame: perGame(all), perGameCount: all.events },
      other: { attempts: 0, made: 0, rate: null }, gap: null,
      decided: all.decided, fewerWon: all.fewerWon, equal: all.equal, drawn: all.drawn, events: all.events }
    if (inProgress) warnings.push(`IN PROGRESS: ${inProgress} is still being played (weeks ${coverage.weeksBySeason[inProgress]} on file, latest game ${latestGame}). Its row is a partial season.`)
    const cut = half !== null ? ` in the ${half === 1 ? 'first' : 'second'} half` : close !== null ? ` while within ${close} points` : ''
    const out = {
      question: `Season by season, in the games where one team was charged with fewer of the defined event${cut}, how often did that team win the game?`,
      definition: 'decided = the two teams\' counts differ and the game was not drawn; rate = games the team with fewer won divided by decided games; per game = events divided by games with a final score; the winner is always the whole game\'s',
      dictionary: dictionaryOut([ruleLine]),
      filters: steps, coverage,
      labels: { defined: `${entry.name}: the team charged with fewer${cut}`, rateTitle: 'Won by the team charged with fewer, as a share of decided games', perGameTitle: `${entry.name.replace(/-/g, ' ')}s per game, both teams${cut}` },
      rows, all: allRow, inProgress, warnings,
      notInThisOutput: 'Which way it runs. This table counts the events and the winner, not the order they happened in: a team that trails throws more passes, and some of those are intercepted. The --split question reads the event by the score at the snap. Nothing here says a turnover caused a win.',
    }
    if (args.json) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }
    const L = []
    L.push('QUESTION', `  ${out.question}`, `  ${out.definition}`, '')
    printDictionary(L, ruleLine)
    printFilters(L)
    L.push('', 'THEN, EVERY GAME SCORED, SEASON BY SEASON')
    L.push(`  ${coverageLine}`)
    L.push(`  ${fmt(all.games)} games with a final score; ${fmt(eventsTotal)} events charged`)
    L.push('')
    L.push('RESULT')
    L.push('  season   games   decided   fewer won     rate   equal   drawn   events   per game')
    const line = (r) => `  ${String(r.season).padEnd(6)} ${fmt(r.games).padStart(7)}   ${fmt(r.decided).padStart(7)}   ${fmt(r.fewerWon).padStart(9)}   ${pct(r.defined.rate).padStart(6)}   ${fmt(r.equal).padStart(5)}   ${fmt(r.drawn).padStart(5)}   ${fmt(r.events).padStart(6)}   ${(r.defined.perGame === null ? 'n/a' : r.defined.perGame.toFixed(2)).padStart(8)}${r.inProgress ? '   (in progress, weeks ' + r.weeks + ')' : ''}`
    for (const r of rows) L.push(line(r))
    L.push(line(allRow))
    L.push('  equal = both teams charged with the same count (no battle to win); drawn = the game ended tied')
    for (const w of warnings) L.push('', `  ${w}`)
    L.push('', 'NOT IN THIS OUTPUT', `  ${out.notInThisOutput}`)
    console.log(L.join('\n'))
    process.exit(0)
  }

  // ---- 5. the split: the event per 100 plays it could happen on, by the score at the snap
  const passesOnly = R.flags.length === 1 && R.flags[0] === 'interception'
  step('a play with a team with the ball and a score at the snap (the score_differential column)', p => !blank(p[col.posteam]) && !blank(p[col.score_differential]))
  step(passesOnly ? 'the plays the event can happen on: pass attempts' : 'the plays the event can happen on: a rush or a pass (the play_type column)',
    passesOnly ? p => p[col.pass_attempt] === '1' : p => p[col.play_type] === 'run' || p[col.play_type] === 'pass')
  const perSeason = new Map()
  const seasonKeys = [...new Set(plays.map(p => p[col.season]))].sort()
  for (const s of seasonKeys) perSeason.set(s, Object.fromEntries(STATES.map(st => [st[0], { plays: 0, events: 0 }])))
  for (const p of plays) {
    const t = perSeason.get(p[col.season])[stateOf(+p[col.score_differential])]
    t.plays++; if (isEvent(p)) t.events++
  }
  const all = Object.fromEntries(STATES.map(st => [st[0], { plays: 0, events: 0 }]))
  for (const t of perSeason.values()) for (const st of STATES) { all[st[0]].plays += t[st[0]].plays; all[st[0]].events += t[st[0]].events }
  const per100 = (t) => t.plays ? 100 * t.events / t.plays : null
  const { inProgress, latestGame } = inProgressSeason(seasonKeys)
  const warnings = []
  const rows = []
  for (const [s, t] of perSeason) {
    rows.push({ season: s, weeks: coverage.weeksBySeason[s] || null, inProgress: s === inProgress, states: Object.fromEntries(STATES.map(st => [st[0], { ...t[st[0]], per100: per100(t[st[0]]) }])) })
    for (const st of STATES) if (t[st[0]].plays > 0 && t[st[0]].plays < 500) warnings.push(`SMALL SAMPLE in ${s}, ${st[0]}: ${t[st[0]].plays} plays. One event moves that rate by ${(100 / t[st[0]].plays).toFixed(2)} per 100.`)
  }
  const allRow = { season: 'all', weeks: null, inProgress: false, states: Object.fromEntries(STATES.map(st => [st[0], { ...all[st[0]], per100: per100(all[st[0]]) }])) }
  if (inProgress) warnings.push(`IN PROGRESS: ${inProgress} is still being played (weeks ${coverage.weeksBySeason[inProgress]} on file, latest game ${latestGame}). Its row is a partial season.`)
  const out = {
    question: 'Season by season, how often did the defined event happen per 100 plays it could happen on, by the score at the snap?',
    definition: `per 100 = events divided by plays, times 100; the score at the snap is the team with the ball's points minus the other team's; the three states are ${STATES.map(s => s[0]).join(', ')}`,
    dictionary: dictionaryOut([ruleLine]),
    filters: steps, coverage,
    states: STATES.map(s => s[0]), rows, all: allRow, inProgress, warnings,
    notInThisOutput: 'Why. A higher rate while trailing fits a team taking more chances to catch up, and it fits a team that was already the worse team that day; these plays cannot separate the two. It also does not say what happened after the event.',
  }
  if (args.json) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }
  const L = []
  L.push('QUESTION', `  ${out.question}`, `  ${out.definition}`, '')
  printDictionary(L, ruleLine)
  printFilters(L)
  L.push('', 'THEN, EVERY PLAY SORTED BY THE SCORE AT THE SNAP, SEASON BY SEASON')
  L.push(`  ${coverageLine}`)
  L.push(`  ${fmt(plays.length)} plays the event could happen on; ${fmt(Object.values(all).reduce((n, t) => n + t.events, 0))} events`)
  L.push('')
  L.push('RESULT (events per 100 plays, with the events and plays behind each)')
  L.push(`  season   ${STATES.map(s => s[0].padStart(28)).join('   ')}`)
  const cell = (t) => t.plays ? `${per100(t).toFixed(2)} (${fmt(t.events)} of ${fmt(t.plays)})` : 'none'
  const line = (r) => `  ${String(r.season).padEnd(6)}   ${STATES.map(s => cell(r.states[s[0]]).padStart(28)).join('   ')}${r.inProgress ? '   (in progress, weeks ' + r.weeks + ')' : ''}`
  for (const r of rows) L.push(line(r))
  L.push(line(allRow))
  for (const w of warnings) L.push('', `  ${w}`)
  L.push('', 'NOT IN THIS OUTPUT', `  ${out.notInThisOutput}`)
  console.log(L.join('\n'))
  process.exit(0)
}

// ================================================================ 6. the choice (fourth down: go, punt, or kick)
if (args.choice) {
  const WORDS = { run: 'a rush', pass: 'a pass', punt: 'a punt', field_goal: 'a field goal attempt' }
  const list = (a) => a.length === 1 ? a[0] : a.slice(0, -1).join(', ') + (a.length > 2 ? ',' : '') + ' or ' + a[a.length - 1]
  const ordinal = ['', 'first', 'second', 'third', 'fourth'][R.down]
  const choseWords = list(R.chose.map(c => WORDS[c]))
  const ruleLine = `on ${ordinal} down${R.yardsToGoMax === 'any' ? '' : ` with ${R.yardsToGoMax} or fewer yards to go`}, the choice is ${choseWords}, out of every decision the team could make (a rush, a pass, a punt, or a field goal attempt, by the play_type column); a play wiped out by a penalty, a kneel-down, and a spike are not decisions`
  const canConvert = R.chose.every(c => c === 'run' || c === 'pass')
  // Games are counted here, before the decision filter, so "per game" means per game played
  // in the seasons and weeks kept, not per game with a decision in it.
  const gamesBySeason = {}
  for (const p of plays) (gamesBySeason[p[col.season]] ||= new Set()).add(p[col.game_id])
  step(`a ${ordinal}-down decision: a rush, a pass, a punt, or a field goal attempt`,
    p => !blank(p[col.posteam]) && p[col.down] === String(R.down) && CHOICE_PLAYS.includes(p[col.play_type]))
  step(R.yardsToGoMax === 'any' ? "yards to go: any (the definition's distance)" : `yards to go: ${R.yardsToGoMax} or fewer (the definition's distance)`,
    R.yardsToGoMax === 'any' ? null : p => !blank(p[col.ydstogo]) && +p[col.ydstogo] <= R.yardsToGoMax)
  step(close === null ? 'the score at the snap: any' : `while the game was within ${close} points at the snap (the score_differential column, either way)`,
    close === null ? null : p => !blank(p[col.score_differential]) && Math.abs(+p[col.score_differential]) <= close)
  step(quarters ? `quarters: ${compact(quarters)} only${quarters.has(5) ? ' (5 is overtime)' : ''}` : 'quarters: all, overtime included',
    quarters ? p => quarters.has(+p[col.qtr]) : null)
  const chose = (p) => R.chose.includes(p[col.play_type])
  const converted = (p) => R.down === 4 ? p[col.fourth_down_converted] === '1' : (p[col.first_down] === '1' || p[col.touchdown] === '1')
  const tally = () => ({ decisions: 0, chosen: 0, converted: 0 })
  const add = (t, p) => { t.decisions++; if (chose(p)) { t.chosen++; if (canConvert && converted(p)) t.converted++ } }
  const rate = (t) => t.decisions ? t.chosen / t.decisions : null
  const convRate = (t) => canConvert && t.chosen ? t.converted / t.chosen : null
  const seasonKeys = [...seasons].filter(s => gamesBySeason[s]).sort().map(String)
  const { inProgress, latestGame } = inProgressSeason(seasonKeys)
  const warnings = []
  const cuts = `${close === null ? '' : ` while within ${close} points`}${quarters ? ` in quarter${quarters.size > 1 ? 's' : ''} ${compact(quarters)}` : ''}`
  const notIn = `Whether a team should have made the choice. This table counts what teams chose${canConvert ? ' and what happened when they did' : ''}. It holds no estimate of what the other choice would have been worth, so it cannot say a choice was right or wrong, brave or timid, and it says nothing about the next game. A team that trails late goes for it because it has to; --by score shows how much of the going that is.`
  const progNote = () => { if (inProgress && seasonKeys.includes(inProgress)) warnings.push(`IN PROGRESS: ${inProgress} is still being played (weeks ${coverage.weeksBySeason[inProgress]} on file, latest game ${latestGame}). Its row is a partial season, as far as it has been played; it is not a projection of the full season.`) }

  if (by === 'team') {
    const perTeam = new Map()
    for (const p of plays) add(perTeam.get(p[col.posteam]) || perTeam.set(p[col.posteam], tally()).get(p[col.posteam]), p)
    const all = tally()
    for (const t of perTeam.values()) for (const k of Object.keys(all)) all[k] += t[k]
    const MIN = 20
    const rows = [...perTeam.entries()].filter(([, t]) => t.decisions >= MIN).sort((a, b) => rate(b[1]) - rate(a[1]) || a[0].localeCompare(b[0]))
      .map(([k, t]) => ({ team: k, ...t, rate: rate(t), convRate: convRate(t) }))
    progNote()
    const out = {
      question: `Team by team, on the defined decision${cuts}, how often did the team make the defined choice${canConvert ? ', and how often did it work' : ''}?`,
      definition: `rate = decisions where the team made the choice divided by all its decisions${canConvert ? '; converted = the try gained the first down or scored' : ''}; teams with ${MIN} or more decisions in the plays kept, highest rate first; the seasons asked for are pooled`,
      dictionary: dictionaryOut([ruleLine]), filters: steps, coverage,
      by: 'team', minDecisions: MIN, teams: rows, all: { ...all, rate: rate(all), convRate: convRate(all) }, inProgress, warnings,
      notInThisOutput: notIn + ' A team is not its coach: a team code covers every coach it had in the seasons asked for, and a rate is a count, not a verdict on anyone.',
    }
    if (args.json) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }
    const L = []
    L.push('QUESTION', `  ${out.question}`, `  ${out.definition}`, '')
    printDictionary(L, ruleLine)
    printFilters(L)
    L.push('', 'THEN, EVERY DECISION COUNTED, TEAM BY TEAM', `  ${coverageLine}`, `  ${fmt(all.decisions)} decisions; the choice was made on ${fmt(all.chosen)}`, '')
    L.push(`RESULT (teams with ${MIN} or more decisions, highest rate first)`)
    L.push('  team   decisions   chosen     rate   converted     rate')
    const line = (k, t) => `  ${String(k).padEnd(4)}   ${fmt(t.decisions).padStart(9)}   ${fmt(t.chosen).padStart(6)}   ${pct(rate(t)).padStart(6)}   ${(canConvert ? fmt(t.converted) : 'n/a').padStart(9)}   ${pct(convRate(t)).padStart(6)}`
    for (const r of rows) L.push(line(r.team, r))
    L.push(line('all', all))
    for (const w of warnings) L.push('', `  ${w}`)
    L.push('', 'NOT IN THIS OUTPUT', `  ${out.notInThisOutput}`)
    console.log(L.join('\n'))
    process.exit(0)
  }

  if (by) {
    const num = (p, c) => blank(p[col[c]]) ? null : +p[col[c]]
    const GROUPS = by === 'score'
      ? [['trailing by 9 or more', p => num(p, 'score_differential') !== null && num(p, 'score_differential') <= -9], ['within 8 points', p => num(p, 'score_differential') !== null && Math.abs(num(p, 'score_differential')) <= 8], ['leading by 9 or more', p => num(p, 'score_differential') !== null && num(p, 'score_differential') >= 9]]
      : by === 'distance'
        ? [['1 yard to go', p => num(p, 'ydstogo') === 1], ['2 yards to go', p => num(p, 'ydstogo') === 2], ['3 to 5 to go', p => num(p, 'ydstogo') >= 3 && num(p, 'ydstogo') <= 5], ['6 or more to go', p => num(p, 'ydstogo') >= 6]]
        : [['own side of midfield', p => num(p, 'yardline_100') !== null && num(p, 'yardline_100') > 50], ['midfield to the opponent 36', p => num(p, 'yardline_100') !== null && num(p, 'yardline_100') >= 36 && num(p, 'yardline_100') <= 50], ['inside the opponent 35', p => num(p, 'yardline_100') !== null && num(p, 'yardline_100') <= 35]]
    const byWords = { score: 'the score at the snap (the team with the ball\'s points minus the other team\'s)', distance: 'the yards to go', field: 'where the ball was (the yardline_100 column, yards from the opponent\'s goal line)' }[by]
    const perSeason = new Map(seasonKeys.map(s => [s, Object.fromEntries(GROUPS.map(g => [g[0], tally()]))]))
    const all = Object.fromEntries(GROUPS.map(g => [g[0], tally()]))
    let sorted = 0
    for (const p of plays) {
      const g = GROUPS.find(x => x[1](p)); if (!g) continue
      const t = perSeason.get(p[col.season]); if (!t) continue
      sorted++; add(t[g[0]], p); add(all[g[0]], p)
    }
    const rows = []
    for (const [s, t] of perSeason) {
      rows.push({ season: s, weeks: coverage.weeksBySeason[s] || null, inProgress: s === inProgress, groups: Object.fromEntries(GROUPS.map(g => [g[0], { ...t[g[0]], rate: rate(t[g[0]]), convRate: convRate(t[g[0]]) }])) })
      for (const g of GROUPS) if (t[g[0]].decisions > 0 && t[g[0]].decisions < 50) warnings.push(`SMALL SAMPLE in ${s}, ${g[0]}: ${t[g[0]].decisions} decisions. One decision moves that rate by ${(100 / t[g[0]].decisions).toFixed(1)} points.`)
    }
    const allRow = { season: 'all', weeks: null, inProgress: false, groups: Object.fromEntries(GROUPS.map(g => [g[0], { ...all[g[0]], rate: rate(all[g[0]]), convRate: convRate(all[g[0]]) }])) }
    progNote()
    const out = {
      question: `Season by season, on the defined decision${cuts}, how often did the team make the defined choice, by ${by === 'score' ? 'the score at the snap' : by === 'distance' ? 'the yards to go' : 'where the ball was'}?`,
      definition: `rate = decisions where the team made the choice divided by all decisions in the group; the groups are by ${byWords}: ${GROUPS.map(g => g[0]).join(', ')}`,
      dictionary: dictionaryOut([ruleLine]), filters: steps, coverage,
      by, groups: GROUPS.map(g => g[0]), rows, all: allRow, inProgress, warnings,
      notInThisOutput: notIn,
    }
    if (args.json) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }
    const L = []
    L.push('QUESTION', `  ${out.question}`, `  ${out.definition}`, '')
    printDictionary(L, ruleLine)
    printFilters(L)
    L.push('', `THEN, EVERY DECISION SORTED BY ${by === 'score' ? 'THE SCORE AT THE SNAP' : by === 'distance' ? 'THE YARDS TO GO' : 'WHERE THE BALL WAS'}, SEASON BY SEASON`, `  ${coverageLine}`, `  ${fmt(sorted)} decisions sorted into ${GROUPS.length} groups`, '')
    L.push('RESULT (the rate the choice was made, with the times chosen and the decisions behind each)')
    L.push(`  season   ${GROUPS.map(g => g[0].padStart(28)).join('   ')}`)
    const cell = (t) => t.decisions ? `${pct(rate(t))} (${fmt(t.chosen)} of ${fmt(t.decisions)})` : 'none'
    const line = (r) => `  ${String(r.season).padEnd(6)}   ${GROUPS.map(g => cell(r.groups[g[0]]).padStart(28)).join('   ')}${r.inProgress ? '   (in progress, weeks ' + r.weeks + ')' : ''}`
    for (const r of rows) L.push(line(r))
    L.push(line(allRow))
    for (const w of warnings) L.push('', `  ${w}`)
    L.push('', 'NOT IN THIS OUTPUT', `  ${out.notInThisOutput}`)
    console.log(L.join('\n'))
    process.exit(0)
  }

  // ---- season by season: one row per season, the shape the chart renderer draws
  const perSeason = new Map(seasonKeys.map(s => [s, tally()]))
  for (const p of plays) { const t = perSeason.get(p[col.season]); if (t) add(t, p) }
  const all = tally()
  for (const t of perSeason.values()) for (const k of Object.keys(all)) all[k] += t[k]
  if (all.decisions === 0) warnings.push('NO RESULT: no play in the plays kept is the defined decision.')
  const mkRow = (s, t, g) => ({ season: s, games: g, weeks: s === 'all' ? null : (coverage.weeksBySeason[s] || null), inProgress: s === inProgress,
    defined: { attempts: t.decisions, made: t.chosen, rate: rate(t), perGame: g ? t.chosen / g : null, perGameCount: t.chosen },
    other: { attempts: 0, made: 0, rate: null }, gap: null,
    decisions: t.decisions, chosen: t.chosen, converted: canConvert ? t.converted : null, convRate: convRate(t) })
  const rows = []
  for (const [s, t] of perSeason) {
    rows.push(mkRow(s, t, gamesBySeason[s].size))
    if (t.decisions > 0 && t.decisions < 50) warnings.push(`SMALL SAMPLE in ${s}: ${t.decisions} decisions. One decision moves that season's rate by ${(100 / t.decisions).toFixed(1)} points.`)
  }
  const totalGames = seasonKeys.reduce((n, s) => n + gamesBySeason[s].size, 0)
  const allRow = mkRow('all', all, totalGames)
  progNote()
  const choiceName = entry.name.replace(/-/g, ' ')
  const out = {
    question: `Season by season, on the defined decision${cuts}, how often did the team make the defined choice${canConvert ? ', and how often did it work' : ''}?`,
    definition: `rate = decisions where the team made the choice divided by all decisions; per game = times chosen divided by the games kept that season${canConvert ? '; converted = the try gained the first down or scored (the fourth_down_converted column on fourth down)' : ''}`,
    dictionary: dictionaryOut([ruleLine]), filters: steps, coverage,
    labels: { defined: `${entry.name}: the defined choice${cuts}`, rateTitle: `Made the choice (${choiceName}), as a share of decisions`, perGameTitle: `Times chosen per game, both teams${cuts}` },
    rows, all: allRow, inProgress, warnings,
    notInThisOutput: notIn,
  }
  if (args.json) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }
  const L = []
  L.push('QUESTION', `  ${out.question}`, `  ${out.definition}`, '')
  printDictionary(L, ruleLine)
  printFilters(L)
  L.push('', 'THEN, EVERY DECISION COUNTED, SEASON BY SEASON', `  ${coverageLine}`, `  ${fmt(all.decisions)} decisions; the choice was made on ${fmt(all.chosen)}`, '')
  L.push('RESULT')
  L.push('  season   games   decisions   chosen     rate   per game   converted     rate')
  const line = (r) => `  ${String(r.season).padEnd(6)} ${fmt(r.games).padStart(7)}   ${fmt(r.decisions).padStart(9)}   ${fmt(r.chosen).padStart(6)}   ${pct(r.defined.rate).padStart(6)}   ${(r.defined.perGame === null ? 'n/a' : r.defined.perGame.toFixed(2)).padStart(8)}   ${(r.converted === null ? 'n/a' : fmt(r.converted)).padStart(9)}   ${pct(r.convRate).padStart(6)}${r.inProgress ? '   (in progress, weeks ' + r.weeks + ')' : ''}`
  for (const r of rows) L.push(line(r))
  L.push(line(allRow))
  L.push(`  chosen = the decisions where the team made the defined choice (${choseWords})${canConvert ? '; converted = the try gained the first down or scored, as a share of the times chosen' : ''}`)
  for (const w of warnings) L.push('', `  ${w}`)
  L.push('', 'NOT IN THIS OUTPUT', `  ${out.notInThisOutput}`)
  console.log(L.join('\n'))
  process.exit(0)
}

// ================================================================ 8. the share (new in episode 6)
if (args.share) {
  // The primary passer per team per game, from every pass the filters above kept (the same
  // read as question 2), before the play filter below can remove the passes.
  const passes = new Map()
  for (const p of plays) {
    if (p[col.pass_attempt] !== '1') continue
    const who = blank(p[col.passer_player_id]) ? p[col.passer_player_name] : p[col.passer_player_id]
    if (blank(who)) continue
    const k = p[col.game_id] + '|' + p[col.posteam]
    const m = passes.get(k) || passes.set(k, new Map()).get(k)
    m.set(who, (m.get(who) || 0) + 1)
  }
  const primary = new Map()
  for (const [k, m] of passes) primary.set(k, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0])
  const PT = { rush: 'run', pass: 'pass' }
  const amongWords = { all: 'every rush and pass', rush: 'every rush', pass: 'every pass' }[R.among]
  step('a rush or a pass (kicks, punts, wiped-out plays, kneel-downs, spikes, two-point tries out)',
    p => !blank(p[col.posteam]) && (p[col.play_type] === 'run' || p[col.play_type] === 'pass') && !blank(p[col.down]))
  step(R.among === 'all' ? 'out of: every rush and pass' : `out of: ${amongWords} only (the definition's "among")`,
    R.among === 'all' ? null : p => p[col.play_type] === PT[R.among])
  const teamGames = {}
  for (const p of plays) (teamGames[p[col.season]] ||= new Set()).add(p[col.game_id] + '|' + p[col.posteam])
  const gamesOf = {}
  for (const p of plays) (gamesOf[p[col.season]] ||= new Set()).add(p[col.game_id])
  const parts = []
  if (R.playType !== 'any' && R.playType !== R.among) parts.push(R.playType === 'rush' ? 'a rush' : 'a pass')
  if (R.formation !== 'any') parts.push(R.formation === 'shotgun' ? 'from shotgun' : 'from under center (not shotgun)')
  if (R.tempo !== 'any') parts.push(R.tempo === 'no-huddle' ? 'with no huddle' : 'after a huddle')
  if (R.rusher === 'primary-passer') parts.push("run by the team's primary passer that game (the player with its most pass attempts)")
  const ruleLine = `out of ${amongWords}, the defined plays are those ${parts.join(', ')} (the play_type, shotgun, no_huddle, and rusher columns)`
  const isDefined = (p) => {
    if (R.playType !== 'any' && p[col.play_type] !== PT[R.playType]) return false
    if (R.formation === 'shotgun' && p[col.shotgun] !== '1') return false
    if (R.formation === 'under-center' && p[col.shotgun] === '1') return false
    if (R.tempo === 'no-huddle' && p[col.no_huddle] !== '1') return false
    if (R.tempo === 'huddle' && p[col.no_huddle] === '1') return false
    if (R.rusher === 'primary-passer') {
      const who = p[col.rusher_player_id]
      if (blank(who) || primary.get(p[col.game_id] + '|' + p[col.posteam]) !== who) return false
    }
    return true
  }
  const ok = (p) => p[col.first_down] === '1' || p[col.touchdown] === '1'
  const tally = () => ({ plays: 0, defined: 0, dYards: 0, dOk: 0, rest: 0, rYards: 0, rOk: 0 })
  const add = (t, p) => { t.plays++; const y = blank(p[col.yards_gained]) ? 0 : +p[col.yards_gained]; if (isDefined(p)) { t.defined++; t.dYards += y; t.dOk += ok(p) } else { t.rest++; t.rYards += y; t.rOk += ok(p) } }
  const share = (t) => t.plays ? t.defined / t.plays : null
  const seasonKeys = [...seasons].filter(s => teamGames[s]).sort().map(String)
  const { inProgress, latestGame } = inProgressSeason(seasonKeys)
  const warnings = []
  const progNote = () => { if (inProgress && seasonKeys.includes(inProgress)) warnings.push(`IN PROGRESS: ${inProgress} is still being played (weeks ${coverage.weeksBySeason[inProgress]} on file, latest game ${latestGame}). Its row is a partial season, as far as it has been played; it is not a projection of the full season.`) }
  const shareName = entry.name.replace(/-/g, ' ')
  const notIn = `Why a team chose these plays, or whether it should have. A share is a count of what teams did, and yards and first downs are what happened on those plays; teams pick these plays for the score and the clock, so the defined plays and the rest are not a fair trial of each other (--by score shows how much the score at the snap moves the share). Nothing here says what will happen next season.`

  if (by === 'score') {
    const GROUPS = [['trailing by 9 or more', d => d <= -9], ['within 8 points', d => d >= -8 && d <= 8], ['leading by 9 or more', d => d >= 9]]
    const perSeason = new Map(seasonKeys.map(s => [s, Object.fromEntries(GROUPS.map(g => [g[0], tally()]))]))
    const all = Object.fromEntries(GROUPS.map(g => [g[0], tally()]))
    let sorted = 0
    for (const p of plays) {
      if (blank(p[col.score_differential])) continue
      const d = +p[col.score_differential]
      const g = GROUPS.find(x => x[1](d)); if (!g) continue
      const t = perSeason.get(p[col.season]); if (!t) continue
      sorted++; add(t[g[0]], p); add(all[g[0]], p)
    }
    const rows = [...perSeason.entries()].map(([s, t]) => ({ season: s, weeks: coverage.weeksBySeason[s] || null, inProgress: s === inProgress, groups: Object.fromEntries(GROUPS.map(g => [g[0], { ...t[g[0]], share: share(t[g[0]]) }])) }))
    const allRow = { season: 'all', weeks: null, inProgress: false, groups: Object.fromEntries(GROUPS.map(g => [g[0], { ...all[g[0]], share: share(all[g[0]]) }])) }
    progNote()
    const out = {
      question: 'Season by season, what share of the plays were the defined plays, by the score at the snap?',
      definition: 'share = defined plays divided by the plays they are out of, in the group; the groups are by the score at the snap (the team with the ball\'s points minus the other team\'s): ' + GROUPS.map(g => g[0]).join(', '),
      dictionary: dictionaryOut([ruleLine]), filters: steps, coverage, by, groups: GROUPS.map(g => g[0]), rows, all: allRow, inProgress, warnings, notInThisOutput: notIn,
    }
    if (args.json) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }
    const L = []
    L.push('QUESTION', `  ${out.question}`, `  ${out.definition}`, '')
    printDictionary(L, ruleLine)
    printFilters(L)
    L.push('', 'THEN, EVERY PLAY SORTED BY THE SCORE AT THE SNAP, SEASON BY SEASON', `  ${coverageLine}`, `  ${fmt(sorted)} plays sorted into ${GROUPS.length} groups`, '')
    L.push('RESULT (the share of plays that were the defined plays, with the counts behind each)')
    L.push(`  season   ${GROUPS.map(g => g[0].padStart(28)).join('   ')}`)
    const cell = (t) => t.plays ? `${pct(share(t))} (${fmt(t.defined)} of ${fmt(t.plays)})` : 'none'
    const line = (r) => `  ${String(r.season).padEnd(6)}   ${GROUPS.map(g => cell(r.groups[g[0]]).padStart(28)).join('   ')}${r.inProgress ? '   (in progress, weeks ' + r.weeks + ')' : ''}`
    for (const r of rows) L.push(line(r))
    L.push(line(allRow))
    L.push('', 'AND HOW THE PLAYS DID, ALL SEASONS ASKED FOR, BY THE SCORE AT THE SNAP')
    L.push('  group                     yards per play: defined vs the rest   first down or touchdown: defined vs the rest')
    for (const g of GROUPS) { const t = all[g[0]]; L.push(`  ${g[0].padEnd(24)}  ${(t.defined ? (t.dYards / t.defined).toFixed(2) : 'n/a').padStart(14)} vs ${(t.rest ? (t.rYards / t.rest).toFixed(2) : 'n/a').padEnd(18)}   ${pct(t.defined ? t.dOk / t.defined : null).padStart(18)} vs ${pct(t.rest ? t.rOk / t.rest : null)}`) }
    for (const w of warnings) L.push('', `  ${w}`)
    L.push('', 'NOT IN THIS OUTPUT', `  ${out.notInThisOutput}`)
    console.log(L.join('\n'))
    process.exit(0)
  }

  const perSeason = new Map(seasonKeys.map(s => [s, tally()]))
  for (const p of plays) { const t = perSeason.get(p[col.season]); if (t) add(t, p) }
  const all = tally()
  for (const t of perSeason.values()) for (const k of Object.keys(all)) all[k] += t[k]
  if (all.defined === 0) warnings.push('NO RESULT: no play in the plays kept is a defined play.')
  const mkRow = (s, t, tg, g) => ({ season: s, teamGames: tg, games: g, weeks: s === 'all' ? null : (coverage.weeksBySeason[s] || null), inProgress: s === inProgress,
    plays: t.plays, defined: { attempts: t.plays, made: t.defined, rate: share(t), perGame: tg ? t.defined / tg : null, perGameCount: t.defined },
    other: { attempts: 0, made: 0, rate: null }, gap: null,
    yardsPerPlay: t.defined ? t.dYards / t.defined : null, restYardsPerPlay: t.rest ? t.rYards / t.rest : null,
    success: t.defined ? t.dOk / t.defined : null, restSuccess: t.rest ? t.rOk / t.rest : null, rest: t.rest })
  const rows = [...perSeason.entries()].map(([s, t]) => mkRow(s, t, teamGames[s].size, gamesOf[s].size))
  for (const r of rows) if (r.defined.made > 0 && r.defined.made < 50) warnings.push(`SMALL SAMPLE in ${r.season}: ${r.defined.made} defined plays. Read its yards and first-down rate with care.`)
  const allRow = mkRow('all', all, seasonKeys.reduce((n, s) => n + teamGames[s].size, 0), seasonKeys.reduce((n, s) => n + gamesOf[s].size, 0))
  progNote()
  const out = {
    question: 'Season by season, what share of the plays were the defined plays, and how did they do against the rest?',
    definition: 'share = defined plays divided by the plays they are out of; per team-game = defined plays divided by the games each team played (two per game); yards per play and the first-down-or-touchdown rate are for the defined plays, then for the rest of the same plays',
    dictionary: dictionaryOut([ruleLine]), filters: steps, coverage,
    labels: { defined: `${entry.name}: the defined plays`, rateTitle: `Share of plays (${shareName})`, perGameTitle: 'Defined plays per team-game' },
    rows, all: allRow, inProgress, warnings, notInThisOutput: notIn,
  }
  if (args.json) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }
  const L = []
  L.push('QUESTION', `  ${out.question}`, `  ${out.definition}`, '')
  printDictionary(L, ruleLine)
  printFilters(L)
  L.push('', 'THEN, EVERY PLAY COUNTED, SEASON BY SEASON', `  ${coverageLine}`, `  ${fmt(all.plays)} plays; ${fmt(all.defined)} are the defined plays`, '')
  L.push('RESULT')
  L.push('  season     plays   defined    share   per team-game   yards/play: defined   rest   first down or TD: defined     rest')
  const line = (r) => `  ${String(r.season).padEnd(6)} ${fmt(r.plays).padStart(9)} ${fmt(r.defined.made).padStart(9)}   ${pct(r.defined.rate).padStart(6)}   ${(r.defined.perGame === null ? 'n/a' : r.defined.perGame.toFixed(2)).padStart(13)}   ${(r.yardsPerPlay === null ? 'n/a' : r.yardsPerPlay.toFixed(2)).padStart(19)}   ${(r.restYardsPerPlay === null ? 'n/a' : r.restYardsPerPlay.toFixed(2)).padStart(4)}   ${pct(r.success).padStart(25)}   ${pct(r.restSuccess).padStart(6)}${r.inProgress ? '   (in progress, weeks ' + r.weeks + ')' : ''}`
  for (const r of rows) L.push(line(r))
  L.push(line(allRow))
  for (const w of warnings) L.push('', `  ${w}`)
  L.push('', 'NOT IN THIS OUTPUT', `  ${out.notInThisOutput}`)
  console.log(L.join('\n'))
  process.exit(0)
}

// The team filter is shared by questions 2 and 3: the team with the ball is the offense
// on a rush and the kicking team on a field goal.
step(team ? `team with the ball: ${team} only` : notTeam ? `team with the ball: every team but ${notTeam}` : 'team with the ball: any',
  team ? p => p[col.posteam] === team : notTeam ? p => !blank(p[col.posteam]) && p[col.posteam] !== notTeam : null)

// ================================================================ 3. the trend (a kick)
if (args.trend) {
  // Games are counted here, before the kick filter, so "per game" means per game played
  // in the seasons, weeks, and teams kept, not per game with a kick in it.
  const gamesBySeason = {}
  for (const p of plays) (gamesBySeason[p[col.season]] ||= new Set()).add(p[col.game_id])
  step('a field goal attempt with a result (made, missed, or blocked; a blocked kick counts as a miss) and a distance on file',
    p => p[col.field_goal_attempt] === '1' && ['made', 'missed', 'blocked'].includes(p[col.field_goal_result]) && !blank(p[col.kick_distance]))
  const isDefined = (p) => { const d = +p[col.kick_distance]; return d >= R.distanceMin && d <= R.distanceMax }
  const made = (p) => p[col.field_goal_result] === 'made'
  const BANDS = [['under 40', 0, 39], ['40 to 49', 40, 49], ['50 to 59', 50, 59], ['60 and over', 60, 999]]
  const bandOf = (d) => BANDS.find(b => d >= b[1] && d <= b[2])[0]
  const tally = () => ({ attempts: 0, made: 0 })
  const perSeason = new Map()
  for (const s of [...seasons].filter(s => gamesBySeason[s]).sort()) perSeason.set(String(s), { defined: tally(), other: tally(), bands: Object.fromEntries(BANDS.map(b => [b[0], tally()])) })
  const all = { defined: tally(), other: tally(), bands: Object.fromEntries(BANDS.map(b => [b[0], tally()])) }
  let definedTotal = 0
  for (const p of plays) {
    const t = perSeason.get(p[col.season])
    if (!t) continue
    const d = isDefined(p)
    for (const g of [d ? t.defined : t.other, d ? all.defined : all.other]) { g.attempts++; if (made(p)) g.made++ }
    if (d) {
      definedTotal++
      const b = bandOf(+p[col.kick_distance])
      for (const g of [t.bands[b], all.bands[b]]) { g.attempts++; if (made(p)) g.made++ }
    }
  }
  const rate = (g) => g.attempts ? g.made / g.attempts : null
  const gap = (t) => rate(t.defined) !== null && rate(t.other) !== null ? rate(t.defined) - rate(t.other) : null
  const { inProgress, latestGame } = inProgressSeason([...perSeason.keys()])
  const warnings = []
  if (definedTotal === 0) warnings.push('NO RESULT: no kick in the plays kept matches the definition.')
  const rows = []
  for (const [s, t] of perSeason) {
    const g = gamesBySeason[s].size
    rows.push({ season: s, games: g, weeks: coverage.weeksBySeason[s] || null, inProgress: s === inProgress,
      defined: { ...t.defined, rate: rate(t.defined), perGame: g ? t.defined.attempts / g : null },
      other: { ...t.other, rate: rate(t.other) }, gap: gap(t),
      bands: bands ? Object.fromEntries(Object.entries(t.bands).map(([b, v]) => [b, { ...v, rate: rate(v) }])) : undefined })
    if (t.defined.attempts > 0 && t.defined.attempts < 50) warnings.push(`SMALL SAMPLE in ${s}: ${t.defined.attempts} kicks match the definition. One kick moves that season's rate by ${(100 / t.defined.attempts).toFixed(1)} points.`)
  }
  const totalGames = Object.values(gamesBySeason).reduce((n, g) => n + g.size, 0)
  const allRow = { season: 'all', games: totalGames, weeks: null, inProgress: false,
    defined: { ...all.defined, rate: rate(all.defined), perGame: totalGames ? all.defined.attempts / totalGames : null },
    other: { ...all.other, rate: rate(all.other) }, gap: gap(all),
    bands: bands ? Object.fromEntries(Object.entries(all.bands).map(([b, v]) => [b, { ...v, rate: rate(v) }])) : undefined }
  if (inProgress) warnings.push(`IN PROGRESS: ${inProgress} is still being played (weeks ${coverage.weeksBySeason[inProgress]} on file, latest game ${latestGame}). Its row is a partial season.`)
  const ruleLine = `a field goal attempt of ${R.distanceMin} to ${R.distanceMax} yards`
  const out = {
    question: 'Season by season, how often was the defined kick made, against every other field goal attempt, and how often was it tried per game?',
    definition: 'made = the kick was good; a blocked kick is a miss; rate = made divided by attempts; per game = attempts divided by the games kept that season',
    dictionary: dictionaryOut([ruleLine]),
    filters: steps, coverage,
    bands: bands ? BANDS.map(b => b[0]) : null,
    rows, all: allRow, inProgress, warnings,
    notInThisOutput: 'Whether kickers are "too good", or why a rate moved. A rate is how often each kind of kick was made in the plays kept; per game is how often it was tried. Neither says who decided to try, or what the wind was doing.',
  }
  if (args.json) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }
  const L = []
  L.push('QUESTION', `  ${out.question}`, `  ${out.definition}`, '')
  printDictionary(L, ruleLine)
  printFilters(L)
  L.push('', 'THEN, THE DEFINITION SPLITS WHAT IS LEFT, SEASON BY SEASON')
  L.push(`  ${coverageLine}`)
  L.push(`  ${fmt(all.defined.attempts)} kicks match the definition; ${fmt(all.other.attempts)} are every other field goal attempt`)
  L.push('')
  L.push('RESULT')
  L.push('  season   games   defined kicks   made     rate   per game   other kicks   made     rate      gap')
  const line = (r) => `  ${String(r.season).padEnd(6)} ${fmt(r.games).padStart(7)}   ${fmt(r.defined.attempts).padStart(13)}   ${fmt(r.defined.made).padStart(4)}   ${pct(r.defined.rate).padStart(6)}   ${(r.defined.perGame === null ? 'n/a' : r.defined.perGame.toFixed(2)).padStart(8)}   ${fmt(r.other.attempts).padStart(11)}   ${fmt(r.other.made).padStart(4)}   ${pct(r.other.rate).padStart(6)}   ${(r.gap === null ? 'n/a' : (100 * r.gap).toFixed(1)).padStart(6)}${r.inProgress ? '   (in progress, weeks ' + r.weeks + ')' : ''}`
  for (const r of rows) L.push(line(r))
  L.push(line(allRow))
  L.push('  gap = the defined kicks\' rate minus the other kicks\' rate, in points')
  if (bands) {
    L.push('', 'BY DISTANCE (the defined kicks, in the chart standard\'s four bands)')
    L.push(`  season   ${BANDS.map(b => b[0].padStart(16)).join('   ')}`)
    const bl = (r) => `  ${String(r.season).padEnd(6)}   ${BANDS.map(b => { const v = r.bands[b[0]]; return (v.attempts ? `${pct(v.rate)} of ${fmt(v.attempts)}` : 'none').padStart(16) }).join('   ')}`
    for (const r of rows) L.push(bl(r))
    L.push(bl(allRow))
  }
  for (const w of warnings) L.push('', `  ${w}`)
  L.push('', 'NOT IN THIS OUTPUT', `  ${out.notInThisOutput}`)
  console.log(L.join('\n'))
  process.exit(0)
}

// ================================================================ 2. the defined play (a rush)
step(downs ? `downs: ${compact(downs)} only` : 'downs: any', downs ? p => downs.has(+p[col.down]) : null)
// The primary passer per team per game is read here, from every play the filters above
// kept, so the rush filter below cannot remove the passes it is counted from.
const passes = new Map()
for (const p of plays) {
  if (p[col.pass_attempt] !== '1') continue
  const who = blank(p[col.passer_player_id]) ? p[col.passer_player_name] : p[col.passer_player_id]
  if (blank(who)) continue
  const k = p[col.game_id] + '|' + p[col.posteam]
  const m = passes.get(k) || passes.set(k, new Map()).get(k)
  m.set(who, (m.get(who) || 0) + 1)
}
const primary = new Map()
for (const [k, m] of passes) primary.set(k, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0])
step('a rush by a team with the ball (passes, kicks, punts, penalties that wiped the play out, kneel-downs, and two-point tries out)',
  // A two-point try has no down. Before November 3, 2026 this filter did not check, so 195
  // tries from 2021 to 2025 stayed in, and all of them counted as not converted.
  p => !blank(p[col.posteam]) && p[col.rush_attempt] === '1' && p[col.play_type] === 'run' && !blank(p[col.down]))
const ytg = yardsToGo === null ? R.yardsToGoMax : yardsToGo
step(`yards to go: ${ytg} or fewer${yardsToGo === null ? " (the definition's distance)" : ` (the flag; the definition says ${R.yardsToGoMax})`}`,
  p => !blank(p[col.ydstogo]) && +p[col.ydstogo] <= ytg)
step(goalToGo ? 'goal to go: only plays where the yards to go were the yards to the goal line' : 'goal to go: any',
  goalToGo ? p => p[col.goal_to_go] === '1' : null)

// The definition splits what is left into the defined play and everything else.
const isDefined = (p) => {
  if (R.rusher === 'primary-passer') {
    const who = blank(p[col.rusher_player_id]) ? p[col.rusher_player_name] : p[col.rusher_player_id]
    if (blank(who) || primary.get(p[col.game_id] + '|' + p[col.posteam]) !== who) return false
  }
  if (R.formation === 'under-center' && p[col.shotgun] !== '0') return false
  if (R.formation === 'shotgun' && p[col.shotgun] !== '1') return false
  if (R.downs !== 'any' && !R.downs.includes(+p[col.down])) return false
  return true
}
const converted = (p) => p[col.first_down] === '1' || p[col.touchdown] === '1'
const ruleWords = [
  R.rusher === 'primary-passer' ? "the runner is the team's primary passer that game (the player with its most pass attempts)" : 'any runner',
  R.formation === 'under-center' ? 'not from shotgun' : R.formation === 'shotgun' ? 'from shotgun' : 'any formation',
  R.downs === 'any' ? 'any down' : `down ${R.downs.join(' or ')} only`,
]
const tally = () => ({ plays: 0, converted: 0 })
const groups = { defined: tally(), other: tally() }
const perKey = new Map()
for (const p of plays) {
  const d = isDefined(p)
  const g = d ? groups.defined : groups.other
  g.plays++; if (converted(p)) g.converted++
  if (by) {
    const key = by === 'season' ? p[col.season] : p[col.posteam]
    const t = perKey.get(key) || perKey.set(key, { defined: tally(), other: tally() }).get(key)
    const gg = d ? t.defined : t.other
    gg.plays++; if (converted(p)) gg.converted++
  }
}
const rate = (g) => g.plays ? g.converted / g.plays : null
const gap = (t) => rate(t.defined) !== null && rate(t.other) !== null ? rate(t.defined) - rate(t.other) : null
const warnings = []
if (groups.defined.plays === 0) warnings.push('NO RESULT: no play in the plays kept matches the definition.')
else if (groups.defined.plays < 50) warnings.push(`SMALL SAMPLE: ${groups.defined.plays} plays match the definition. One play moves its rate by ${(100 / groups.defined.plays).toFixed(1)} points.`)
if (groups.other.plays === 0) warnings.push('NO RESULT: no other rush in the same situation to compare with.')

const rows = []
if (by) {
  const keys = by === 'season' ? [...perKey.keys()].sort() : [...perKey.keys()].filter(k => perKey.get(k).defined.plays >= 10).sort((a, b) => perKey.get(b).defined.plays - perKey.get(a).defined.plays)
  for (const k of keys) {
    const t = perKey.get(k)
    rows.push({ key: k, defined: t.defined, other: t.other, gap: gap(t) })
  }
}

const out = {
  question: 'Does the defined play convert more often than every other rush in the same situation?',
  definition: 'converted = the play gained the first down or scored; rate = converted plays divided by plays',
  dictionary: dictionaryOut(ruleWords),
  filters: steps, coverage,
  result: {
    defined: { ...groups.defined, rate: rate(groups.defined) },
    other: { ...groups.other, rate: rate(groups.other) },
  },
  gapDefinedMinusOther: gap(groups),
  by: by ? { what: by, rows: rows.map(r => ({ key: r.key, defined: { ...r.defined, rate: rate(r.defined) }, other: { ...r.other, rate: rate(r.other) }, gap: r.gap })), minDefinedPlays: by === 'team' ? 10 : 1 } : null,
  warnings,
  notInThisOutput: 'Whether the play should be legal. A gap is how often each kind of play converted in the plays kept. It does not say why, and it does not say what the rule should be.',
}
if (args.json) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }

const L = []
L.push('QUESTION', `  ${out.question}`, `  ${out.definition}`, '')
printDictionary(L, `${ruleWords.join('; ')}; ${R.yardsToGoMax} or fewer yards to go`)
printFilters(L)
L.push('')
L.push('THEN, THE DEFINITION SPLITS WHAT IS LEFT')
L.push(`  ${coverageLine}`)
L.push(`  ${fmt(groups.defined.plays)} plays match the definition; ${fmt(groups.other.plays)} are every other rush in the same situation`)
L.push('')
L.push('RESULT')
L.push('  group                            plays   converted       rate')
L.push(`  1  the defined play        ${fmt(groups.defined.plays).padStart(12)}   ${fmt(groups.defined.converted).padStart(9)}   ${pct(rate(groups.defined)).padStart(8)}`)
L.push(`  2  other short-yardage rushes ${fmt(groups.other.plays).padStart(9)}   ${fmt(groups.other.converted).padStart(9)}   ${pct(rate(groups.other)).padStart(8)}`)
if (out.gapDefinedMinusOther !== null) L.push(`  gap, the defined play minus the others: ${(100 * out.gapDefinedMinusOther).toFixed(1)} points`)
for (const w of warnings) L.push('', `  ${w}`)
if (by) {
  L.push('', `BY ${by.toUpperCase()}${by === 'team' ? ' (teams with 10 or more plays matching the definition)' : ''}`)
  L.push(`  ${by.padEnd(8)}  defined plays   rate      other rushes   rate        gap`)
  for (const r of rows) L.push(`  ${String(r.key).padEnd(8)}  ${fmt(r.defined.plays).padStart(13)}   ${pct(rate(r.defined)).padStart(6)}   ${fmt(r.other.plays).padStart(12)}   ${pct(rate(r.other)).padStart(6)}   ${(r.gap === null ? 'n/a' : (100 * r.gap).toFixed(1)).padStart(6)}`)
  if (!rows.length) L.push('  (no row qualifies)')
}
L.push('', 'NOT IN THIS OUTPUT', `  ${out.notInThisOutput}`)
console.log(L.join('\n'))
