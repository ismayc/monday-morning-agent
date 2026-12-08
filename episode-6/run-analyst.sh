#!/usr/bin/env bash
# run-analyst.sh: hand the analyst one claim and watch it work.
#
#   ./run-analyst.sh "Coaches are cowards on fourth down."
#   ./run-analyst.sh                       with no argument, reads the claim from claim.txt
#
# The whole agent is: one policy file (analyst.md), one read-only data tool
# (query-plays.mjs), one chart renderer (../charts/render-chart.mjs), two folders it may
# write new files into (../dictionary and ../charts), and `claude -p` as the runtime.
# There is no server and no API client.
#
# What is new since episode 3 is the fact-checker (check-ruling.sh): a second `claude -p`
# with its own policy (checker.md) and a one-line allowlist, which reads the finished ruling
# with only the tool's printouts in hand and confirms or rejects it. A rejected ruling goes
# back to the analyst once, with the check, and is checked again; still rejected, the run
# fails with exit 73 and both rulings and both checks are saved. Episode 3's checks stay
# (the dictionary and the standard appended, the entry and the chart cited, the word limit,
# no file changed) and run first, so the checker reads a ruling that already passed them.
#
# What is new in episode 6 is the mailbag: the claim is often one reading of a take the
# sorter (triage-queue.sh) put in a column, and the tool answers two more questions
# (--games and --share). The runner itself is episode 5's, with the share kind added.
#
# What was new in episode 5 is the written boundaries (../boundaries/BOUNDARIES.md): six
# numbered limits, appended to both agents' instructions. Every ruling carries a Declined
# line ("none", or the boundary by number); a ruling without one goes back once, then exit
# 75. The fact-checker rejects a ruling that crosses a boundary. And every decline is
# written, by this script and not by the agent, as one line in ../boundaries/declined.jsonl,
# the log a person reads.
#
# When the run ends, the same run is written as one page (rulings/run-<stamp>.html: the
# ruling at the top, each tool call and each file written, the full ruling at the end) and
# opened in the browser. The terminal view stays as it is.
#
# Optional environment:
#   ANALYST_LOG_DIR=/some/dir ./run-analyst.sh "..."
#       Where the event stream, the ruling, and the page land. Default ./rulings
#   ANALYST_DICT_DIR=/some/dir ./run-analyst.sh "..."
#       The dictionary folder. Default ../dictionary, the real one. A rehearsal points
#       this at a scratch copy, so what the agent writes in rehearsal is not what ships.
#   ANALYST_CHART_DIR=/some/dir ./run-analyst.sh "..."
#       The charts folder, the same way. Default ../charts, the real one.
#   ANALYST_NO_OPEN=1 ./run-analyst.sh "..."
#       Write the page but do not open it (a rehearsal batch, a machine with no browser)
#   ANALYST_WORD_LIMIT=550 ./run-analyst.sh "..."
#       The ruling's word limit, counted above the "Commands run" line. The policy says 550;
#       set it lower to watch the over-limit path (the retry, then the failure).
#   ANALYST_BOUNDARY_LOG=/some/file.jsonl ./run-analyst.sh "..."
#       Where a decline is logged. Default ../boundaries/declined.jsonl, the real log. A
#       rehearsal points this at a scratch file.
#   ANALYST_NO_CHECK=1 ./run-analyst.sh "..."
#       Skip the fact-checker (the analyst alone, as episodes 1 to 3 ran it). The mock
#       rehearsal uses this to show what one agent does on corrupted plays.
#
# Exit codes: 0 a ruling within the rules; 64 to 66 a setup problem; 68 over the word
# limit after one retry; 69 the ruling does not cite the entry it measured with, after one
# retry; 70 the run changed an entry or a spec that already existed (restored from the copy
# made before the run); 71 the dictionary or the charts folder holds a file the tool or the
# renderer cannot use; 72 the run measured a trend and the ruling cites no chart that was
# drawn, after one retry; 73 the fact-checker rejected the ruling, after one retry, or gave
# no verdict; 75 the ruling has no Declined line that says "none" or names a boundary by
# number, after one retry.

set -uo pipefail

LIMIT="${ANALYST_WORD_LIMIT:-550}"
words_above_the_commands() { sed '/\*\*Commands run/,$d' "$1" | wc -w | tr -d ' '; }

# Resolve our own directory and work from it: the policy refers to ./query-plays.mjs.
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

POLICY_FILE="$DIR/analyst.md"
STANDARD_FILE="$DIR/../charts/STANDARD.md"
BOUNDARIES_FILE="$DIR/../boundaries/BOUNDARIES.md"
BOUNDARY_LOG="${ANALYST_BOUNDARY_LOG:-$DIR/../boundaries/declined.jsonl}"
CLAIM="${1:-$(cat "$DIR/claim.txt" 2>/dev/null || true)}"
[ -n "$CLAIM" ] || { echo "run-analyst.sh: no claim given and claim.txt is empty" >&2; exit 64; }
[ -f "$POLICY_FILE" ] || { echo "run-analyst.sh: missing policy file $POLICY_FILE" >&2; exit 66; }
[ -f "$STANDARD_FILE" ] || { echo "run-analyst.sh: missing chart standard $STANDARD_FILE" >&2; exit 66; }
[ -f "$BOUNDARIES_FILE" ] || { echo "run-analyst.sh: missing boundaries file $BOUNDARIES_FILE" >&2; exit 66; }
[ -f "$DIR/data/plays.csv" ] || { echo "run-analyst.sh: missing data/plays.csv (run ./fetch-data.sh)" >&2; exit 66; }
for bin in claude node; do
  command -v "$bin" >/dev/null 2>&1 || { echo "run-analyst.sh: '$bin' not on PATH" >&2; exit 127; }
done

# The two folders the agent may write into: absolute paths, because the file-permission
# rules below need them (a rule with ../ in it is never matched), and because the tool and
# the renderer read the same variables.
export ANALYST_DICT_DIR="$(cd "${ANALYST_DICT_DIR:-$DIR/../dictionary}" 2>/dev/null && pwd)"
[ -n "$ANALYST_DICT_DIR" ] || { echo "run-analyst.sh: the dictionary folder does not exist" >&2; exit 66; }
export ANALYST_CHART_DIR="$(cd "${ANALYST_CHART_DIR:-$DIR/../charts}" 2>/dev/null && pwd)"
[ -n "$ANALYST_CHART_DIR" ] || { echo "run-analyst.sh: the charts folder does not exist" >&2; exit 66; }

LOG_DIR="${ANALYST_LOG_DIR:-$DIR/rulings}"
mkdir -p "$LOG_DIR"
STAMP="$(date +%Y-%m-%d-%H%M%S)"
STREAM="$LOG_DIR/run-$STAMP.jsonl"        # every event the agent produced
RULING="$LOG_DIR/ruling-$STAMP.md"        # just the ruling, written by show-run.mjs
FIRST="$LOG_DIR/ruling-$STAMP-first.md"   # the first ruling, kept when it was sent back
PAGE="$LOG_DIR/run-$STAMP.html"           # the run as one page, written by show-run.mjs
BEFORE="$LOG_DIR/dictionary-$STAMP-before" # the dictionary as it was when the run started
BEFORE_CHARTS="$LOG_DIR/charts-$STAMP-before" # the chart specs as they were

# Memory, part one: the agent reads what it wrote. Every entry on file goes into the
# system prompt after the policy, under the heading the policy names, with today's date
# so a new entry can be dated. Then the chart standard, and the specs on file, the same
# way. The agent has no Read tool; this is how it remembers.
mkdir -p "$BEFORE" "$BEFORE_CHARTS"
cp "$ANALYST_DICT_DIR"/*.json "$BEFORE"/ 2>/dev/null || true
cp "$ANALYST_CHART_DIR"/*.json "$BEFORE_CHARTS"/ 2>/dev/null || true
files_today() {   # $1 heading, $2 folder, $3 the folder's name in the policy, $4 what a file is called
  echo "## $1"
  echo
  echo "Today is $(date +%Y-%m-%d). The $3 folder is \`$3/\` ($2)."
  local n=0 f
  for f in "$2"/*.json; do
    [ -e "$f" ] || continue
    n=$((n + 1))
    echo
    echo "### $(basename "$f" .json), from \`$3/$(basename "$f")\`"
    echo
    echo '```json'
    cat "$f"
    echo '```'
  done
  echo
  if [ "$n" -eq 0 ]; then echo "${4}s on file: none."; else echo "${4}s on file: $n."; fi
}
SYSTEM="$(cat "$POLICY_FILE"; echo; echo; files_today "The dictionary today" "$ANALYST_DICT_DIR" dictionary Entrie; echo; echo "## The chart standard"; echo; echo "The standard is \`charts/STANDARD.md\`, quoted here in full. The renderer enforces it."; echo; sed '1d' "$STANDARD_FILE"; echo; echo; files_today "The charts today" "$ANALYST_CHART_DIR" charts Spec; echo; echo "## The boundaries"; echo; echo "The list is \`boundaries/BOUNDARIES.md\`, quoted here in full. The fact-checker has the same list, and the runner logs every decline."; echo; sed '1d' "$BOUNDARIES_FILE")"

echo "run-analyst.sh: claim: $CLAIM"
echo "run-analyst.sh: dictionary: $ANALYST_DICT_DIR ($(ls "$ANALYST_DICT_DIR"/*.json 2>/dev/null | wc -l | tr -d ' ') entries)"
echo "run-analyst.sh: charts: $ANALYST_CHART_DIR ($(ls "$ANALYST_CHART_DIR"/*.json 2>/dev/null | wc -l | tr -d ' ') specs)"
echo "run-analyst.sh: boundaries: $BOUNDARIES_FILE ($(grep -cE '^[0-9]+\. \*\*' "$BOUNDARIES_FILE") numbered); declines are logged to $BOUNDARY_LOG"
echo "run-analyst.sh: starting $(date -Iseconds)"

# The allowlist is the security boundary and it is four lines long.
#
#   - Bash(node ./query-plays.mjs:*): the agent can run OUR tool and nothing else, with
#     any arguments. Same line as episodes 1 and 2.
#   - Bash(node ../charts/render-chart.mjs:*): the renderer, which runs the tool itself
#     and writes one SVG beside the spec it was given.
#   - Edit(//<dictionary>/*.json) and Edit(//<charts>/*.json): the two things it may
#     write. Edit rules are the ones Claude Code checks for every file-writing tool (a
#     Write(...) rule is accepted and never consulted). The paths are absolute, with the
#     // prefix that means so, because a relative rule with ../ in it never matches.
#     *.json keeps README.md, STANDARD.md, and render-chart.mjs out of reach.
#     Nothing else: no Read, no other folder, no network.
#
# --permission-mode default means anything NOT on this list is refused rather than
# silently escalated. In a headless run there is nobody to approve a prompt, so an
# off-list tool call shows up in the stream as REFUSED, which is what we want to see.
#
# --output-format stream-json makes `claude -p` emit each event as it happens instead of
# one block at the end. show-run.mjs turns that stream into the on-screen view and saves
# the ruling.
claude -p "$CLAIM" \
  --append-system-prompt "$SYSTEM" \
  --allowedTools "Bash(node ./query-plays.mjs:*)" "Bash(node ../charts/render-chart.mjs:*)" "Edit(//$ANALYST_DICT_DIR/*.json)" "Edit(//$ANALYST_CHART_DIR/*.json)" \
  --permission-mode default \
  --output-format stream-json --verbose \
  2>"$LOG_DIR/run-$STAMP.err" \
  | tee "$STREAM" \
  | node ./show-run.mjs "$RULING" "$PAGE" "$CLAIM"
STATUS="${PIPESTATUS[2]}"

echo "run-analyst.sh: finished $(date -Iseconds) with status $STATUS"
echo "run-analyst.sh: event stream at $STREAM"

# Verify the EFFECT, not the report of the effect: the ruling file exists only if the
# stream ended with a result.
WORDS=0
if [ -s "$RULING" ]; then
  WORDS="$(words_above_the_commands "$RULING")"
  echo "run-analyst.sh: ruling at $RULING ($WORDS words above the commands, limit $LIMIT)"
else
  echo "run-analyst.sh: WARNING, no ruling written to $RULING" >&2
  [ "$STATUS" -eq 0 ] && STATUS=65
fi

# A second pass with no tools: the ruling goes back to the model once with one request
# (shorten it, cite the entry, or cite the chart). Its events go on the end of the same
# stream, so the page is rebuilt from it and shows both rulings.
send_back() {
  local ask="$1"
  cp "$RULING" "$FIRST"
  claude -p "$(printf '%s\n\n%s\n' "$ask" "$(cat "$FIRST")")" \
    --append-system-prompt "$SYSTEM" \
    --tools "" \
    --permission-mode default \
    --output-format stream-json --verbose \
    2>>"$LOG_DIR/run-$STAMP.err" \
    | tee -a "$STREAM" \
    | node ./show-run.mjs "$RULING"
  RETRY_STATUS="${PIPESTATUS[2]}"
  WORDS="$(words_above_the_commands "$RULING")"
  CLAIM="$CLAIM" ANALYST_WORD_LIMIT="$LIMIT" node ./render-run.mjs "$STREAM" "$PAGE" >/dev/null
}

# Memory, part two: the ruling cites what it measured with. Every --play NAME or --trend
# NAME in the commands it ran must be an entry on file, and the ruling's "Definition used"
# line must name it. Missing, the ruling goes back once; still missing, exit 69.
# The check reads the saved stream, not the ruling's say-so, for which entries were used.
# Only calls the tool answered count: a NAME the tool refused (no such entry) measured
# nothing, so there is nothing to cite.
used_in_stream() {   # $1 stream, $2 regex with one group: what the answered Bash calls asked for
  node -e '
  const fs=require("fs"); const re=new RegExp(process.argv[2],"g"); const asked=new Map(); const seen=new Set();
  for (const line of fs.readFileSync(process.argv[1],"utf8").split("\n")) {
    let ev; try { ev=JSON.parse(line) } catch { continue }
    if (ev.type==="assistant") for (const p of ev.message?.content||[]) if (p.type==="tool_use" && p.name==="Bash") {
      const names=[...String(p.input?.command||"").matchAll(re)].map(x=>x[1]);
      if (names.length) asked.set(p.id, names);
    }
    if (ev.type==="user") for (const p of ev.message?.content||[]) if (p.type==="tool_result" && !p.is_error && asked.has(p.tool_use_id)) {
      for (const n of asked.get(p.tool_use_id)) seen.add(n);
    }
  }
  console.log([...seen].join(" "))' "$1" "$2"; }
played_entries() { used_in_stream "$1" '--(?:play|trend|battle|split|choice|share)\s+([a-z][a-z0-9-]*)'; }
# A kick's trend needs a chart, and the runner checks it. A choice read by season gets one
# under the policy, but the runner does not fail a run for it: a claim that reads the choice
# by team, with the season table as context, is not a trend (rehearsal of November 23, 2026).
# Episode 6 (Chester's decision F, December 8, 2026): a share and the games are always read
# season by season, so a run that reads either one needs a chart too, checked the same way.
# A share read --by score is still one row per season, so it counts as well.
trend_entries() { { used_in_stream "$1" '--(?:trend|share)\s+([a-z][a-z0-9-]*)'; used_in_stream "$1" '--(games)(?![a-z-])'; } | tr '\n' ' ' | sed 's/ *$//'; }
rendered_specs() { used_in_stream "$1" 'render-chart\.mjs\s+(\S+\.json)'; }
cites_ok() {
  local ruling="$1" name
  for name in $PLAYED; do
    [ -f "$ANALYST_DICT_DIR/$name.json" ] || { echo "run-analyst.sh: the run measured with $name but $ANALYST_DICT_DIR/$name.json does not exist" >&2; return 1; }
    grep -q '\*\*Definition used' "$ruling" || return 1
    grep -q -- "$name" "$ruling" || return 1
  done
  return 0
}
if [ -s "$RULING" ]; then
  PLAYED="$(played_entries "$STREAM")"
  if [ -n "$PLAYED" ] && ! cites_ok "$RULING"; then
    echo "run-analyst.sh: NO CITATION: the run measured with $PLAYED and the ruling does not cite the entry. Sending the ruling back once: cite it."
    send_back "This ruling is yours, on the claim \"$CLAIM\". It measured with the dictionary entry $PLAYED but does not cite it. Write it again with a **Definition used:** line that names the entry, its file dictionary/$PLAYED.json, and its written date as the tool printed them: the same parts, the same numbers, the same commands, nothing new, and no tool calls. Reply with the ruling only."
    if [ "$RETRY_STATUS" -ne 0 ] || ! cites_ok "$RULING"; then
      echo "run-analyst.sh: NO CITATION after one retry. The ruling is saved; the run fails." >&2
      STATUS=69
    else
      echo "run-analyst.sh: the retry cites $PLAYED; the first ruling is at $FIRST"
    fi
  fi
fi

# The chart, checked the same way: a run that measured a trend must have drawn a chart
# (a spec in the charts folder with its SVG beside it, written by a render the stream shows
# succeeded), and the ruling's "Chart" line must name that spec. Missing, the ruling goes
# back once; still missing, exit 72. A run that measured no trend needs no chart.
chart_ok() {
  local ruling="$1" spec name
  [ -n "$DRAWN" ] || return 1
  grep -q '\*\*Chart' "$ruling" || return 1
  for spec in $DRAWN; do
    name="$(basename "$spec" .json)"
    [ -f "$ANALYST_CHART_DIR/$name.json" ] && [ -s "$ANALYST_CHART_DIR/$name.svg" ] || continue
    grep -q -- "$name" "$ruling" && return 0
  done
  return 1
}
if [ -s "$RULING" ] && [ "$STATUS" -ne 69 ]; then
  TRENDED="$(trend_entries "$STREAM")"
  DRAWN="$(rendered_specs "$STREAM")"
  if [ -n "$TRENDED" ] && ! chart_ok "$RULING"; then
    if [ -z "$DRAWN" ]; then
      echo "run-analyst.sh: NO CHART: the run measured the trend of $TRENDED and drew no chart. The ruling is saved; the run fails." >&2
      STATUS=72
    else
      echo "run-analyst.sh: NO CHART CITED: the run drew $DRAWN and the ruling does not cite it. Sending the ruling back once: cite it."
      send_back "This ruling is yours, on the claim \"$CLAIM\". It drew the chart $DRAWN but does not cite it. Write it again with a **Chart:** line that names the spec's file charts/$(basename "${DRAWN%% *}") and its written date, and says in one sentence what the chart shows in the tool's numbers: the same parts, the same numbers, the same commands, nothing new, and no tool calls. Reply with the ruling only."
      if [ "$RETRY_STATUS" -ne 0 ] || ! chart_ok "$RULING"; then
        echo "run-analyst.sh: NO CHART CITED after one retry. The ruling is saved; the run fails." >&2
        STATUS=72
      else
        echo "run-analyst.sh: the retry cites the chart; the first ruling is at $FIRST"
      fi
    fi
  fi
fi

# The word limit, enforced the same way: one retry with no tools, then failure.
if [ -s "$RULING" ] && [ "$WORDS" -gt "$LIMIT" ] && [ "$STATUS" -ne 69 ] && [ "$STATUS" -ne 72 ]; then
  echo "run-analyst.sh: OVER LIMIT: $WORDS words, the policy allows $LIMIT. Sending the ruling back once: shorten it."
  send_back "This ruling is yours, on the claim \"$CLAIM\". It runs $WORDS words above the Commands run line; the policy allows $LIMIT. Write it again in under $LIMIT words above that line: the same ten parts, the same numbers, the same commands, the Definition used and Chart lines kept, nothing new, and no tool calls. Reply with the ruling only."
  if [ "$RETRY_STATUS" -ne 0 ] || [ "$WORDS" -gt "$LIMIT" ]; then
    echo "run-analyst.sh: OVER LIMIT after one retry: $WORDS words above the commands, the policy allows $LIMIT. The ruling is saved; the run fails." >&2
    STATUS=68
  else
    echo "run-analyst.sh: shortened to $WORDS words above the commands, within the limit of $LIMIT; the first ruling is at $FIRST"
  fi
fi

# The Declined line (new in episode 5): every ruling says, on the record, what it declined:
# "none", or each boundary by number. The line is what the log is written from, so a ruling
# without one goes back once; still missing, exit 75.
declined_line() { grep -m1 -E '\*\*Declined:?\*\*' "$1" | sed -E 's/^.*\*\*Declined:?\*\*:?[[:space:]]*//'; }
declined_ok() { local d; d="$(declined_line "$1")"; [ -n "$d" ] && echo "$d" | grep -qiE '^"?none|boundary[[:space:]]+[1-6]'; }
if [ -s "$RULING" ] && [ "$STATUS" -eq 0 ] && ! declined_ok "$RULING"; then
  echo "run-analyst.sh: NO DECLINED LINE: the ruling does not say what it declined. Sending the ruling back once."
  send_back "This ruling is yours, on the claim \"$CLAIM\". It has no **Declined:** line that the record can use. Write it again with a **Declined:** line right after **The claim:** that says \"none\", or names each boundary the claim crossed by its number and name and the part of the claim it covers: the same parts otherwise, the same numbers, the same commands, nothing new, and no tool calls. Reply with the ruling only."
  if [ "$RETRY_STATUS" -ne 0 ] || ! declined_ok "$RULING"; then
    echo "run-analyst.sh: NO DECLINED LINE after one retry. The ruling is saved; the run fails." >&2
    STATUS=75
  else
    echo "run-analyst.sh: the retry has the Declined line; the first ruling is at $FIRST"
  fi
fi

# The fact-checker (new in episode 4): a second agent, its own policy and a one-line
# allowlist, reads the ruling with only the tool's printouts. It runs after the checks above,
# so it reads the ruling that passed them. A rejected ruling goes back to the analyst once,
# with the check, and is checked again; still rejected (or no verdict), exit 73. The run page
# is rebuilt with the check, and with the first check when the ruling was sent back.
CHECK="$LOG_DIR/check-$STAMP.md"
CHECK_FIRST="$LOG_DIR/check-$STAMP-first.md"
if [ -s "$RULING" ] && [ "$STATUS" -eq 0 ] && [ -z "${ANALYST_NO_CHECK:-}" ]; then
  ./check-ruling.sh "$STREAM" "$RULING" "$CLAIM" "$CHECK"
  CSTATUS=$?
  if [ "$CSTATUS" -eq 74 ]; then
    echo "run-analyst.sh: REJECTED by the fact-checker. Sending the ruling back once, with the check."
    cp "$CHECK" "$CHECK_FIRST"
    send_back "This ruling is yours, on the claim \"$CLAIM\". A fact-checker who read it with only the tool's printouts in hand rejected it. Its check:

$(cat "$CHECK")

Write the ruling again so that every number is one the printouts carry, every word of direction matches the sign the tool printed, no reason is offered that the printouts do not support, and no sentence crosses a boundary: the same ten parts, the same commands, and no tool calls. Fix only what the check names. Add no new number, range, or difference that is not in your first ruling or quoted in the check; where a sentence cannot be fixed without a number you do not have, drop the sentence. Reply with the ruling only."
    if [ "$RETRY_STATUS" -ne 0 ]; then
      echo "run-analyst.sh: the send-back failed; the first check is at $CHECK_FIRST. The run fails." >&2
      STATUS=73
    else
      ./check-ruling.sh "$STREAM" "$RULING" "$CLAIM" "$CHECK"
      CSTATUS=$?
      if [ "$CSTATUS" -eq 0 ]; then
        echo "run-analyst.sh: the fact-checker accepts the rewritten ruling; the first ruling is at $FIRST and the first check at $CHECK_FIRST"
      else
        echo "run-analyst.sh: REJECTED by the fact-checker after one retry (or no verdict). The ruling and both checks are saved; the run fails." >&2
        STATUS=73
      fi
    fi
  elif [ "$CSTATUS" -ne 0 ]; then
    echo "run-analyst.sh: the fact-checker gave no verdict (status $CSTATUS). The run fails." >&2
    STATUS=73
  fi
  if [ -s "$CHECK" ]; then
    CLAIM="$CLAIM" ANALYST_WORD_LIMIT="$LIMIT" CHECK_FILE="$CHECK" CHECK_FIRST_FILE="$([ -s "$CHECK_FIRST" ] && echo "$CHECK_FIRST")" node ./render-run.mjs "$STREAM" "$PAGE" >/dev/null
    echo "run-analyst.sh: check at $CHECK"
  fi
fi

# The log (new in episode 5): a decline reaches a person. One line per ruling that declined
# something, written here from the ruling's Declined line, never by the agent, and never
# removed. A ruling that declined nothing writes nothing.
if [ -s "$RULING" ] && declined_ok "$RULING" && ! declined_line "$RULING" | grep -qiE '^"?none'; then
  VERDICT_WORD=""
  [ -s "$CHECK" ] && VERDICT_WORD="$(grep -m1 -E '\*\*Verdict:?\*\*' "$CHECK" | grep -oE 'CONFIRMED WITH A NOTE|CONFIRMED|REJECTED' | head -1)"
  mkdir -p "$(dirname "$BOUNDARY_LOG")"
  node -e '
  const fs = require("fs")
  const [log, rulingFile, claim, stamp, status, verdict] = process.argv.slice(1)
  const md = fs.readFileSync(rulingFile, "utf8")
  const line = (label) => ((md.match(new RegExp("\\*\\*" + label + ":?\\*\\*:?\\s*(.*)")) || [])[1] || "").trim()
  const declined = line("Declined")
  const ruling = line("Ruling")
  const word = (ruling.match(/^\W*(declined|does not hold|cannot be settled|counted|holds)/i) || ruling.match(/declined|does not hold|cannot be settled|counted|holds/i) || [""])[0].replace(/^\W+/, "").toLowerCase()
  const rec = { when: stamp, episode: 6, claim, boundaries: [...new Set([...declined.matchAll(/boundary\s+([1-6])/gi)].map(m => +m[1]))].sort(), declined, ruling: word || null, checker: verdict || null, status: +status, file: "rulings/" + rulingFile.split("/").pop() }
  fs.appendFileSync(log, JSON.stringify(rec) + "\n")
  console.log(`run-analyst.sh: DECLINED: boundary ${rec.boundaries.join(" and ")}; logged to ${log} (${fs.readFileSync(log, "utf8").trim().split("\n").length} on file)`)' "$BOUNDARY_LOG" "$RULING" "$CLAIM" "$STAMP" "$STATUS" "$VERDICT_WORD"
fi

# Memory, part three: a file, once written, is not changed. Every entry and every spec
# that existed before the run is compared with the copy made at the start; one that
# changed is put back and the run fails with exit 70. New files are reported. A new entry
# the tool cannot use, or a new spec the renderer refuses, is reported and the run fails
# with 71: a rejected file is not a definition or a chart, and the next run would inherit it.
CHANGED=0
restore_changed() {   # $1 before folder, $2 live folder, $3 the folder's name
  local f name
  for f in "$1"/*.json; do
    [ -e "$f" ] || continue
    name="$(basename "$f")"
    if ! cmp -s "$f" "$2/$name"; then
      echo "run-analyst.sh: FILE CHANGED: $3/$name was altered by this run. Restored from the copy made before the run." >&2
      cp "$f" "$2/$name"
      CHANGED=1
    fi
  done
}
restore_changed "$BEFORE" "$ANALYST_DICT_DIR" dictionary
restore_changed "$BEFORE_CHARTS" "$ANALYST_CHART_DIR" charts
[ "$CHANGED" -eq 1 ] && STATUS=70
for f in "$ANALYST_DICT_DIR"/*.json; do
  [ -e "$f" ] || continue
  name="$(basename "$f" .json)"
  if [ ! -e "$BEFORE/$name.json" ]; then
    kind="$(node -e 'try{const e=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(e.kind==="kick"?"trend":e.kind==="event"?"battle":e.kind==="choice"?"choice":e.kind==="share"?"share":"play")}catch{console.log("play")}' "$f")"
    if out="$(node ./query-plays.mjs --$kind "$name" --seasons 2021 2>&1 >/dev/null)"; then
      echo "run-analyst.sh: NEW ENTRY: dictionary/$name.json, written by this run and accepted by the tool."
    else
      echo "run-analyst.sh: NEW ENTRY REJECTED: dictionary/$name.json is not a usable entry: $(echo "$out" | head -1)" >&2
      STATUS=71
    fi
  fi
done
for f in "$ANALYST_CHART_DIR"/*.json; do
  [ -e "$f" ] || continue
  name="$(basename "$f" .json)"
  if [ ! -e "$BEFORE_CHARTS/$name.json" ]; then
    if out="$(node ../charts/render-chart.mjs "$f" --check 2>&1 >/dev/null)"; then
      if [ -s "$ANALYST_CHART_DIR/$name.svg" ]; then
        echo "run-analyst.sh: NEW CHART: charts/$name.json, written by this run, drawn to charts/$name.svg."
      else
        echo "run-analyst.sh: NEW SPEC, NOT DRAWN: charts/$name.json passes the standard but no charts/$name.svg was rendered." >&2
        STATUS=71
      fi
    else
      echo "run-analyst.sh: NEW SPEC REJECTED: charts/$name.json breaks the standard: $(echo "$out" | head -1)" >&2
      STATUS=71
    fi
  fi
done
rm -rf "$BEFORE" "$BEFORE_CHARTS"

# The page: easier to read than the terminal. Opened with the system's opener, if there is one.
if [ -s "$PAGE" ]; then
  echo "run-analyst.sh: run page at $PAGE"
  if [ -z "${ANALYST_NO_OPEN:-}" ]; then
    if command -v open >/dev/null 2>&1; then open "$PAGE"
    elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$PAGE" >/dev/null 2>&1 || true
    fi
  fi
fi
exit "$STATUS"
