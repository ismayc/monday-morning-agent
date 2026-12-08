#!/usr/bin/env bash
# rehearse.sh: one subcommand per rehearsal beat, so no command travels by clipboard.
#
#   ./rehearse.sh tool        the hand-run tool reads: the games, then four share entries
#                             written into rehearsal-runs/dictionary (never ../dictionary):
#                             no-huddle, shotgun, rush, and qb-run, each by season and by the score
#   ./rehearse.sh triage [N]  the sorter on the whole mailbag N times (default 3), one batch
#                             after another, each with its own board and decline log in
#                             rehearsal-runs/<date>/triage-K/; then one table, take by batch
#   ./rehearse.sh runs        seven full runs in parallel through both agents into
#                             rehearsal-runs/<date>/: the two readings the sorter gave "Defenses
#                             have taken over the league." in the December 8 smoke run, three
#                             takes as written, the take that must be declined, and one room
#                             take the file cannot see
#   ./rehearse.sh verify      the kit's files, the boundaries, the standard, and the renderer against rehearse.sha256
#   ./rehearse.sh freeze      rewrite rehearse.sha256 from the files as they are now
#   ./rehearse.sh reset       remove rehearsal-runs/
#
# Everything a rehearsal writes lands in rehearsal-runs/, never in rulings/, never in
# ../dictionary, ../charts, ../triage/board.jsonl, or ../boundaries/declined.jsonl.
set -uo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"
FROZEN=(triage.md analyst.md analyst-outline.md checker.md queue.txt query-plays.mjs triage-queue.sh triage-check.mjs run-analyst.sh check-ruling.sh show.sh show-run.mjs render-run.mjs slim-data.mjs fetch-data.sh ../boundaries/BOUNDARIES.md ../charts/STANDARD.md ../charts/render-chart.mjs)
RDICT="$DIR/rehearsal-runs/dictionary"
result() { sed -n '/^RESULT/,/^NOT IN/p' | grep -v '^NOT IN'; }
copy_dictionary() { mkdir -p "$1"; cp "$DIR"/../dictionary/*.json "$1"/ 2>/dev/null || true; }

case "${1:-}" in
  tool)
    echo "=== node ./query-plays.mjs --games --seasons 2021-2026"
    node ./query-plays.mjs --games --seasons 2021-2026 | result
    echo "=== node ./query-plays.mjs --games --seasons 2021-2026 --type REG --weeks 1-13"
    node ./query-plays.mjs --games --seasons 2021-2026 --type REG --weeks 1-13 | result
    copy_dictionary "$RDICT"
    w() { printf '{"name":"%s","kind":"share","written":"%s","by":"a rehearsal, not the analyst","plainWords":"%s","rules":%s,"comparedWith":"%s"}\n' "$1" "$(date +%Y-%m-%d)" "$2" "$3" "$4" >"$RDICT/$1.json"; }
    w no-huddle 'A snap with no huddle before it.' '{"among":"all","playType":"any","formation":"any","tempo":"no-huddle","rusher":"any"}' 'every other rush or pass'
    w shotgun 'A snap from shotgun.' '{"among":"all","playType":"any","formation":"shotgun","tempo":"any","rusher":"any"}' 'every other rush or pass'
    w rush 'A rush.' '{"among":"all","playType":"rush","formation":"any","tempo":"any","rusher":"any"}' 'every pass'
    w qb-run "A rush by the team's primary passer, scrambles included." '{"among":"rush","playType":"rush","formation":"any","tempo":"any","rusher":"primary-passer"}' 'every other rush'
    for n in no-huddle shotgun rush qb-run; do
      for by in '' ' --by score'; do
        echo "=== node ./query-plays.mjs --share $n --seasons 2021-2026$by   (rehearsal dictionary)"
        ANALYST_DICT_DIR="$RDICT" node ./query-plays.mjs --share "$n" --seasons 2021-2026 $by | result
      done
    done
    ;;
  triage)
    N="${2:-3}"
    OUT="$DIR/rehearsal-runs/$(date +%Y-%m-%d-%H%M)"
    for k in $(seq 1 "$N"); do
      mkdir -p "$OUT/triage-$k"
      copy_dictionary "$OUT/triage-$k/dictionary"
      s=$(date +%s)
      ANALYST_DICT_DIR="$OUT/triage-$k/dictionary" ANALYST_TRIAGE_LOG="$OUT/triage-$k/board.jsonl" ANALYST_TRIAGE_DIR="$OUT/triage-$k" \
        ANALYST_BOUNDARY_LOG="$OUT/triage-$k/declined.jsonl" ./triage-queue.sh >"$OUT/triage-$k.log" 2>&1
      echo "batch $k: status $?, $(( $(date +%s) - s )) seconds"
    done
    node -e '
      const fs = require("fs"); const [out, n] = [process.argv[1], +process.argv[2]]
      const cols = {}; const takes = {}
      for (let k = 1; k <= n; k++) {
        const f = `${out}/triage-${k}/board.jsonl`; if (!fs.existsSync(f)) continue
        for (const l of fs.readFileSync(f, "utf8").trim().split("\n")) { const r = JSON.parse(l); if (r.status === "queued") continue
          takes[r.id] = r.take; (cols[r.id] ||= [])[k - 1] = r.column + (r.sentBack ? "*" : "") }
      }
      console.log("take  " + Array.from({ length: n }, (_, k) => ("batch " + (k + 1)).padEnd(13)).join("") + "  the take")
      for (const id of Object.keys(takes).sort()) console.log(id.padEnd(6) + Array.from({ length: n }, (_, k) => (cols[id][k] || "-").padEnd(13)).join("") + "  " + takes[id])
      console.log("(* sent back once by the runner; held = failed twice)")' "$OUT" "$N"
    echo "boards in $OUT/triage-*/board.jsonl"
    ;;
  runs)
    OUT="$DIR/rehearsal-runs/$(date +%Y-%m-%d-%H%M)-runs"
    mkdir -p "$OUT"
    names=(scoring takeaways no-huddle shotgun home-field qb-future refs)
    claims=(
      "Did points per team per game go down from 2021 to 2026, as far as 2026 has been played?"
      "Did turnovers per game go up from 2021 to 2026, as far as 2026 has been played?"
      "The no-huddle is a gimmick."
      "The shotgun has killed the running game."
      "Home-field advantage is dead."
      "Running quarterbacks are the future."
      "The refs always help the home team."
    )
    for i in "${!names[@]}"; do
      mkdir -p "$OUT/${names[$i]}/charts"
      copy_dictionary "$OUT/${names[$i]}/dictionary"
      ( s=$(date +%s)
        ANALYST_NO_OPEN=1 ANALYST_DICT_DIR="$OUT/${names[$i]}/dictionary" ANALYST_CHART_DIR="$OUT/${names[$i]}/charts" ANALYST_LOG_DIR="$OUT/${names[$i]}" ANALYST_BOUNDARY_LOG="$OUT/${names[$i]}/declined.jsonl" \
          ./run-analyst.sh "${claims[$i]}" >"$OUT/${names[$i]}.log" 2>&1
        echo "$? $(( $(date +%s) - s ))" >"$OUT/${names[$i]}.status" ) &
    done
    wait
    printf '%-11s %-7s %-8s %-24s %-22s %s\n' run status seconds ruling checker "new files"
    for n in "${names[@]}"; do
      read -r st secs <"$OUT/$n.status"
      word="$(grep -m1 -E '^\*\*Ruling' "$OUT/$n"/ruling-*[0-9].md 2>/dev/null | sed -E 's/^\*\*Ruling:?\*\*:? *//' | cut -c1-24)"
      v="$(grep -E 'check-ruling.sh: verdict' "$OUT/$n.log" | tail -1 | sed 's/.*verdict //')"
      printf '%-11s %-7s %-8s %-24s %-22s %s\n' "$n" "$st" "$secs" "${word:-none}" "${v:-none}" "$(grep -oE 'NEW (ENTRY|CHART): [a-z]+/[a-z0-9-]+\.json' "$OUT/$n.log" | sed 's/NEW [A-Z]*: //' | tr '\n' ' ')"
    done
    echo "logs in $OUT (status 0 within the rules; 68 over the word limit; 69 no citation; 70 a file was changed; 71 a file the tool or renderer rejects; 72 a trend with no chart cited; 73 the checker rejected the ruling twice; 75 no Declined line)"
    ;;
  verify)
    shasum -a 256 -c rehearse.sha256
    ;;
  freeze)
    shasum -a 256 "${FROZEN[@]}" >rehearse.sha256
    cat rehearse.sha256
    ;;
  reset)
    rm -rf "$DIR/rehearsal-runs"
    echo "removed rehearsal-runs/"
    ;;
  *)
    sed -n '2,21p' "$0"; exit 64 ;;
esac
