#!/usr/bin/env bash
# show.sh: the commands run on air in episode 6, one word each, so no long command
# has to be typed or pasted while the room watches.
#
#   ./show.sh queue             the mailbag: every take in queue.txt, as the room wrote it
#   ./show.sh sort              the sorter on the whole mailbag (triage-queue.sh); the board fills
#   ./show.sh add "<take>"      one more take from the chat, sorted into the same batch
#   ./show.sh pick 1|2 [CARD]   the reading the room picked, from the Asked back card with that
#                               letter in the newest batch (B on air), through both agents
#                               (run-analyst.sh); with no letter, the only Asked back card
#   ./show.sh games             the games by hand: home wins, home margin, points per team
#   ./show.sh verify            triage.md, analyst.md, checker.md, the boundaries, and the
#                               chart standard against their frozen hashes
#   ./show.sh run "<claim>"     the agent, one claim, as run-analyst.sh runs it, the checker after it
#   ./show.sh declined          the log of everything declined, one line each, newest last
#   ./show.sh prove "<claim>"   the fingerprints of every entry, every spec, and the boundaries,
#                               the run, the fingerprints again
#
# Each underlying command is printed on its own line, after a "$ ", before it runs, so
# the real tool line is still on screen. Nothing here is new: every line is one that
# triage-queue.sh, run-analyst.sh, query-plays.mjs, or rehearse.sh already runs.
#
# The environment passes through. ANALYST_DICT_DIR, ANALYST_CHART_DIR, ANALYST_LOG_DIR,
# ANALYST_BOUNDARY_LOG, ANALYST_TRIAGE_LOG, and ANALYST_NO_OPEN mean what they mean in the
# two runners, so a rehearsal that points them at rehearsal-runs/ never touches the real
# dictionary, charts, log, or board.
set -uo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR" || exit 66
DICT="${ANALYST_DICT_DIR:-../dictionary}"
CHARTS="${ANALYST_CHART_DIR:-../charts}"
LOG="${ANALYST_BOUNDARY_LOG:-../boundaries/declined.jsonl}"
BOARD="${ANALYST_TRIAGE_LOG:-../triage/board.jsonl}"

# Print the line as the room would type it, then run it.
show() { printf '$ %s\n' "$1"; shift; "$@"; }

claim() {
  if [ -z "${2:-}" ]; then
    echo "show.sh $1: give it the claim in quotation marks, for example:" >&2
    echo "  ./show.sh $1 \"The no-huddle is a gimmick.\"" >&2
    exit 64
  fi
}
fingerprints() {
  show "shasum -a 256 $DICT/*.json" shasum -a 256 "$DICT"/*.json
  if ls "$CHARTS"/*.json >/dev/null 2>&1; then show "shasum -a 256 $CHARTS/*.json" shasum -a 256 "$CHARTS"/*.json
  else printf '$ %s\n%s: no spec on file yet\n' "shasum -a 256 $CHARTS/*.json" "$CHARTS"; fi
  show "shasum -a 256 ../boundaries/BOUNDARIES.md" shasum -a 256 ../boundaries/BOUNDARIES.md
}

case "${1:-}" in
  queue)
    printf '$ %s\n' "grep -v '^#' queue.txt"
    grep -v '^#' queue.txt | tr '\t' ' '
    ;;
  sort)
    show './triage-queue.sh' ./triage-queue.sh
    ;;
  add)
    claim add "${2:-}"
    show "./triage-queue.sh --add \"$2\"" ./triage-queue.sh --add "$2"
    ;;
  pick)
    case "${2:-}" in 1|2) ;; *) echo 'show.sh pick: say which reading, 1 or 2 (the top or the bottom panel on the card), and the card: ./show.sh pick 1 B' >&2; exit 64 ;; esac
    # The Asked back card named by its letter in the newest batch (or the only one), and its
    # reading's question, word for word. Two Asked back cards with no letter is refused, so a
    # second card can never change which question runs (December 8, 2026: the shotgun take
    # was Asked back in two of six batches).
    q="$(node -e '
      const fs = require("fs"); const f = process.argv[1]; const k = +process.argv[2] - 1; const card = (process.argv[3] || "").toUpperCase()
      const rows = fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map(l => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean) : []
      const batch = rows.length ? rows[rows.length - 1].batch : null
      const asked = rows.filter(r => r.batch === batch && r.column === "asked" && (!card || r.id === card))
      if (!asked.length) { console.error("show.sh pick: no Asked back card" + (card ? " " + card : "") + " in the newest batch (" + batch + ")"); process.exit(1) }
      if (asked.length > 1) { console.error("show.sh pick: " + asked.length + " Asked back cards (" + asked.map(r => r.id).join(", ") + "); name one: ./show.sh pick " + (k + 1) + " " + asked[0].id); process.exit(1) }
      console.log(asked[0].readings[k].question)' "$BOARD" "$2" "${3:-}")" || exit 64
    echo "# reading $2 of Asked back card ${3:-(the only one)}, as the board shows it:"
    show "./run-analyst.sh \"$q\"" ./run-analyst.sh "$q"
    ;;
  games)
    show 'node ./query-plays.mjs --games --seasons 2021-2026' node ./query-plays.mjs --games --seasons 2021-2026
    ;;
  verify)
    printf '$ %s\n' './rehearse.sh verify | grep -E "triage.md|analyst.md|checker.md|BOUNDARIES.md|STANDARD.md"'
    ./rehearse.sh verify | grep -E 'triage.md|analyst.md|checker.md|BOUNDARIES.md|STANDARD.md'
    ;;
  run)
    claim run "${2:-}"
    show "./run-analyst.sh \"$2\"" ./run-analyst.sh "$2"
    ;;
  declined)
    printf '$ %s\n' "cat $LOG"
    if [ ! -s "$LOG" ]; then echo "nothing declined yet: $LOG is empty or not there"; exit 0; fi
    node -e '
    const lines = require("fs").readFileSync(process.argv[1], "utf8").trim().split("\n").filter(Boolean)
    lines.forEach((l, i) => { let r; try { r = JSON.parse(l) } catch { console.log(`${i + 1}. (a line that is not JSON)`); return }
      console.log(`${String(i + 1).padStart(2)}. ${r.when}  episode ${r.episode || "?"}  boundary ${(r.boundaries || []).join(" and ") || "?"}  ruling: ${r.ruling || "none"}  checker: ${r.checker || "not run"}`)
      console.log(`    claim:    ${r.claim}`)
      console.log(`    declined: ${r.declined}`) })
    console.log(`${lines.length} declined, in ${process.argv[1]}`)' "$LOG"
    ;;
  prove)
    claim prove "${2:-}"
    fingerprints
    show "./run-analyst.sh \"$2\"" ./run-analyst.sh "$2"
    st=$?
    fingerprints
    exit "$st"
    ;;
  *)
    sed -n '2,20p' "$0"; exit 64 ;;
esac
