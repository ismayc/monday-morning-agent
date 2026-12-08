#!/usr/bin/env bash
# triage-queue.sh: hand the sorter the mailbag and watch the board fill.
#
#   ./triage-queue.sh                    every take in queue.txt, sorted at once (a new batch)
#   ./triage-queue.sh --add "<take>"     one more take, added to the newest batch (the room's)
#
# What is new in episode 6 is request triage: a queue of takes nobody on the show chose,
# each sorted before anything is measured, into one of four columns (triage.md): Counted,
# Needs a definition, Declined, or Asked back. Every take is one `claude -p` with triage.md,
# the dictionary's names, and the boundaries appended, and a one-line allowlist (the data
# tool). The takes run side by side, so a card lands on the board as each one finishes.
#
# The sorter's reply is one JSON record. This script, not the sorter, checks it
# (triage-check.mjs: a Counted card's numbers must be in the printout of a command the tool
# answered in this run; a Declined card names a boundary and carries no number; a proposed
# entry is not on file; Asked back has two readings). A record that fails goes back once
# with the problem named; failing again, it is held for a person and the board shows it
# held. Every card is one line in ../triage/board.jsonl, the file the board page reads, and
# every decline is also one line in ../boundaries/declined.jsonl, episode 5's log.
#
# Optional environment:
#   ANALYST_TRIAGE_LOG=/some/board.jsonl   where the cards go (default ../triage/board.jsonl)
#   ANALYST_TRIAGE_DIR=/some/dir           where each take's event stream goes (default ./triage-runs)
#   ANALYST_DICT_DIR, ANALYST_BOUNDARY_LOG as in run-analyst.sh
#   ANALYST_QUEUE=/some/queue.txt          the takes, one per line, "A<tab>take" (default queue.txt)
#
# Exit codes: 0 every take sorted or held; 64 to 66 a setup problem.
set -uo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

POLICY_FILE="$DIR/triage.md"
BOUNDARIES_FILE="$DIR/../boundaries/BOUNDARIES.md"
BOARD="${ANALYST_TRIAGE_LOG:-$DIR/../triage/board.jsonl}"
RUNS="${ANALYST_TRIAGE_DIR:-$DIR/triage-runs}"
BOUNDARY_LOG="${ANALYST_BOUNDARY_LOG:-$DIR/../boundaries/declined.jsonl}"
QUEUE="${ANALYST_QUEUE:-$DIR/queue.txt}"
export ANALYST_DICT_DIR="$(cd "${ANALYST_DICT_DIR:-$DIR/../dictionary}" 2>/dev/null && pwd)"
[ -n "$ANALYST_DICT_DIR" ] || { echo "triage-queue.sh: the dictionary folder does not exist" >&2; exit 66; }
for f in "$POLICY_FILE" "$BOUNDARIES_FILE" "$DIR/data/plays.csv"; do
  [ -f "$f" ] || { echo "triage-queue.sh: missing $f" >&2; exit 66; }
done
for bin in claude node; do command -v "$bin" >/dev/null 2>&1 || { echo "triage-queue.sh: '$bin' not on PATH" >&2; exit 127; }; done
mkdir -p "$RUNS" "$(dirname "$BOARD")"

# The takes: the whole queue as a new batch, or one more take in the newest batch.
ids=(); takes=()
if [ "${1:-}" = "--add" ]; then
  [ -n "${2:-}" ] || { echo 'triage-queue.sh --add: give it the take in quotation marks' >&2; exit 64; }
  BATCH="$(node -e 'const l=require("fs").existsSync(process.argv[1])?require("fs").readFileSync(process.argv[1],"utf8").trim().split("\n").filter(Boolean):[];const b=l.map(x=>{try{return JSON.parse(x).batch}catch{return null}}).filter(Boolean);console.log(b.length?b[b.length-1]:"")' "$BOARD")"
  [ -n "$BATCH" ] || BATCH="$(date +%Y-%m-%d-%H%M%S)"
  n="$(node -e 'const l=require("fs").existsSync(process.argv[1])?require("fs").readFileSync(process.argv[1],"utf8").trim().split("\n").filter(Boolean):[];console.log(new Set(l.map(x=>{try{const r=JSON.parse(x);return r.batch===process.argv[2]?r.id:null}catch{return null}}).filter(Boolean)).size)' "$BOARD" "$BATCH")"
  ids+=("$(printf "\\$(printf '%03o' $((65 + n)))")"); takes+=("$2")
else
  [ -s "$QUEUE" ] || { echo "triage-queue.sh: the queue is empty: $QUEUE" >&2; exit 64; }
  BATCH="$(date +%Y-%m-%d-%H%M%S)"
  while IFS=$'\t' read -r id take; do
    [ -n "$id" ] && [ -n "$take" ] || continue
    case "$id" in \#*) continue ;; esac
    ids+=("$id"); takes+=("$take")
  done <"$QUEUE"
fi

# The sorter's instructions: the policy, then the dictionary by name (the sorter decides
# whether an entry is on file; it does not need the rules), the shape of each kind, then
# the boundaries in full.
SYSTEM="$(cat "$POLICY_FILE"
echo; echo "## The dictionary today"; echo
echo "Today is $(date +%Y-%m-%d). The entries on file, by name, kind, and plain words:"; echo
for f in "$ANALYST_DICT_DIR"/*.json; do
  [ -e "$f" ] || continue
  node -e 'const e=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(`- ${e.name} (${e.kind||"rush"}): ${e.plainWords}`)' "$f"
done
# The five entry kinds' shapes, as the tool prints them for an entry not on file, so a
# proposal uses the kind's own rule names (December 8, 2026: without them the sorter guessed
# column names such as "no_huddle" for a share's rules, and five of six proposals went back).
echo; echo "## The shape of each kind of entry"; echo
echo "A proposed entry uses its kind's rule names and values exactly, as the tool prints them:"
for q in play trend battle choice share; do
  echo; node ./query-plays.mjs --$q no-such-entry --seasons 2021 2>&1 | sed '1d'
done
echo; echo "## The boundaries"; echo
echo "The list is \`boundaries/BOUNDARIES.md\`, quoted here in full."; echo
sed '1d' "$BOUNDARIES_FILE")"

echo "triage-queue.sh: batch $BATCH, ${#ids[@]} take(s); the board is $BOARD"
echo "triage-queue.sh: dictionary: $ANALYST_DICT_DIR ($(ls "$ANALYST_DICT_DIR"/*.json 2>/dev/null | wc -l | tr -d ' ') entries); declines are logged to $BOUNDARY_LOG"
for i in "${!ids[@]}"; do
  node -e 'console.log(JSON.stringify({batch:process.argv[1],id:process.argv[2],when:new Date().toISOString(),status:"queued",take:process.argv[3]}))' "$BATCH" "${ids[$i]}" "${takes[$i]}" >>"$BOARD"
  echo "  ${ids[$i]}  in the inbox: ${takes[$i]}"
done

sort_one() {   # $1 id, $2 take
  local id="$1" take="$2" stream="$RUNS/$BATCH-$1.jsonl" s problem
  s=$(date +%s)
  node -e 'console.log(JSON.stringify({type:"system",subtype:"take",take:process.argv[1]}))' "$take" >"$stream"
  claude -p "$take" \
    --append-system-prompt "$SYSTEM" \
    --allowedTools "Bash(node ./query-plays.mjs:*)" \
    --permission-mode default \
    --output-format stream-json --verbose \
    2>>"$RUNS/$BATCH-$id.err" >>"$stream"
  if ! problem="$(node ./triage-check.mjs check "$stream" "$ANALYST_DICT_DIR")"; then
    node -e 'console.log(JSON.stringify({type:"system",subtype:"sendback",problem:process.argv[1]}))' "$problem" >>"$stream"
    claude -p "$(printf 'Your record for the take "%s" failed the runner'"'"'s check: %s\n\nYour record:\n%s\n\nThe tool printouts from your run:\n%s\n\nWrite the record again, fixing only what the check names, with no tool calls. Reply with the JSON record only.' \
        "$take" "$problem" \
        "$(node -e 'let r="";for(const l of require("fs").readFileSync(process.argv[1],"utf8").split("\n")){try{const e=JSON.parse(l);if(e.type==="result")r=e.result}catch{}}console.log(r)' "$stream")" \
        "$(node -e 'for(const l of require("fs").readFileSync(process.argv[1],"utf8").split("\n")){try{const e=JSON.parse(l);if(e.type==="user")for(const p of e.message?.content||[])if(p.type==="tool_result")console.log(Array.isArray(p.content)?p.content.map(c=>c.text||"").join("\n"):String(p.content||""))}catch{}}' "$stream")")" \
      --append-system-prompt "$SYSTEM" \
      --tools "" \
      --permission-mode default \
      --output-format stream-json --verbose \
      2>>"$RUNS/$BATCH-$id.err" >>"$stream"
  fi
  node ./triage-check.mjs record "$stream" "$ANALYST_DICT_DIR" "$BOARD" "$BATCH" "$id" "$(( $(date +%s) - s ))" "$BOUNDARY_LOG"
}

for i in "${!ids[@]}"; do
  sort_one "${ids[$i]}" "${takes[$i]}" &
done
wait
echo "triage-queue.sh: batch $BATCH done $(date -Iseconds); every card is in $BOARD"
