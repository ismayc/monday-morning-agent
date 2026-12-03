# The dictionary

The written definitions this show's agent measures with. One file per entry,
`NAME.json`, in a fixed format. It started in episode 2, "Ban the tush push,"
because the play everybody argues about has no name in the play-by-play data: not
one of 260,927 play descriptions from 2021 through the 2026 season contains the
words "tush push." Before the agent could judge the play it had to say, in rules
the data can apply, what it was going to count as one. That definition is page one.

## How an entry is used

The agent's tool (`episode-2/query-plays.mjs`, then `episode-3/query-plays.mjs`, and
from episode 4 on `episode-4/query-plays.mjs`) only speaks this dictionary. `--play NAME`,
`--trend NAME`, `--battle NAME`, or `--split NAME` reads `dictionary/NAME.json`, applies
the rules written there, and prints them at the top of its output, quoted, with the
file's name and date. There
is no flag for a definition made up on the spot: with no entry of that name the
tool stops and prints an example entry. Every ruling that measures a play
cites the entry it used, and the runner checks that the citation is there.

An entry is one of three kinds. A **rush** (episode 2's kind, below) is measured
with `--play`: how often the defined play converted against every other rush with
the same yards to go. A **kick** (added for episode 3, "Kickers are too good now")
is measured with `--trend`: season by season, how often the defined field goal was
made against every other field goal attempt, and how often it was tried per game. An
**event** (added for episode 4, "Win the turnover battle, win the game") is a thing a
team is charged with on a play, measured with `--battle`: season by season, in the
games where one team was charged with fewer, how often that team won; and with
`--split`: how often it happened per 100 plays, by the score at the snap. An entry
with no `kind` is a rush, so episode 2's entry did not change.

## How an entry is made

The agent writes it, during a run, with a file-writing permission scoped to this
folder and to `.json` files in it (`Edit(//<repo>/dictionary/*.json)` on the
runner's allowlist). It may write a new entry. It may not change one that exists:
a different definition is a new entry with a new name, and the runner restores any
existing entry a run altered and fails the run. Entries written on air are committed
after the episode; a rehearsal writes into a scratch copy of this folder
(`ANALYST_DICT_DIR`), so nothing here is a rehearsal.

## The format of a rush entry

```json
{
  "name": "tush-push",
  "written": "2026-10-26",
  "by": "the analyst, episode 2",
  "plainWords": "A quarterback run with two or fewer yards to go, not from shotgun.",
  "rules": {
    "rusher": "primary-passer",
    "yardsToGoMax": 2,
    "formation": "under-center",
    "downs": "any"
  },
  "comparedWith": "every other rush with the same yards to go",
  "cannotSee": "who pushed the runner, or any formation detail beyond shotgun or not"
}
```

| Key | What it is |
|---|---|
| `name` | The file is `dictionary/<name>.json`. Lowercase letters, digits, and hyphens. |
| `written` | The day it was written, `YYYY-MM-DD`. The tool prints it with every result. |
| `by` | Who wrote it. Optional. |
| `plainWords` | The definition in one sentence a fan would accept. The tool prints it. |
| `rules.rusher` | `"primary-passer"`: the runner is the player with the most pass attempts for that team in that game, which is how the data says "the quarterback" without a position column. Or `"any"`. |
| `rules.yardsToGoMax` | The play is a short-yardage play: this many yards to go or fewer. 1 to 10. The comparison group is every other rush with the same yards to go. |
| `rules.formation` | `"under-center"` (the shotgun column is 0), `"shotgun"`, or `"any"`. Shotgun or not is the only formation detail the data carries. |
| `rules.downs` | `"any"`, or a list such as `[3, 4]`. |
| `comparedWith` | What the defined play is measured against, in words. |
| `cannotSee` | What the fan's meaning includes that these rules cannot see. Optional, and worth writing. |

### The format of a kick entry

```json
{
  "name": "long-field-goal",
  "kind": "kick",
  "written": "2026-11-09",
  "by": "the analyst, episode 3",
  "plainWords": "A field goal attempt from 50 yards or more.",
  "rules": {
    "distanceMin": 50,
    "distanceMax": 70
  },
  "comparedWith": "every other field goal attempt",
  "cannotSee": "the wind, the surface, or whether a timeout was called to ice the kicker"
}
```

| Key | What it is |
|---|---|
| `kind` | `"kick"`. Left out, the entry is a rush and takes the rush rules above. |
| `rules.distanceMin`, `rules.distanceMax` | The kick's distance in yards, from the first to the second, both included. Whole numbers from 18 to 70. A field goal attempt with a result (made, missed, or blocked; a blocked kick is a miss) and a distance on file is a kick. |
| `comparedWith` | What the defined kick is measured against: every field goal attempt outside its distances. An entry that covers every distance has an empty comparison group, and says so. |

### The format of an event entry

```json
{
  "name": "turnover",
  "kind": "event",
  "written": "2026-11-09",
  "by": "Chester, before episode 4",
  "plainWords": "A turnover: an interception, or a fumble the other team recovered.",
  "rules": {
    "flags": ["interception", "fumble_lost"],
    "charge": "team-with-the-ball"
  },
  "comparedWith": "the other team in the same game, by its own count of the same event",
  "cannotSee": "whether the fumble was forced or dropped, or a turnover on downs"
}
```

| Key | What it is |
|---|---|
| `kind` | `"event"`. |
| `rules.flags` | Which play columns count as the event: `"interception"`, `"fumble_lost"`, or both. A play with any listed flag set is one event. |
| `rules.charge` | Who the event is charged to: `"team-with-the-ball"` (the offense on the play, `posteam`), or `"fumbling-team"` (the team that fumbled, `fumbled_1_team`, which on a muffed punt is the return team; an interception is always the team with the ball). |
| `comparedWith` | What the count is measured against: the other team in the same game. A battle is decided when the two counts differ and the game was not drawn. |

The tool rejects an entry with a missing key, an unknown key, or a value outside
these choices, and says which. A rejected entry is not a definition.

## Entries

| Entry | Written | Plain words |
|---|---|---|
| [`tush-push`](tush-push.json) | 2026-10-26, by the analyst, episode 2, on air | The quarterback takes the snap under center with one yard or less to go and runs straight ahead, with teammates pushing him from behind. In these plays it is any run by the team's primary passer, not from shotgun, with one yard or less to go, on any down. |
| [`field-goal`](field-goal.json) | 2026-10-26, by Chester, before episode 3; words revised 2026-12-03 | Any field goal attempt from 18 to 70 yards: every attempt on file from 2021 to 2025, and all but one in 2026. The first kick entry, so the trend of every kick can be read by hand before the agent writes its own entry on air. |
| [`long-field-goal`](long-field-goal.json) | 2026-11-09, by the analyst, episode 3, on air; words revised 2026-12-03 | The long field goal, the kick fans mean when they say kickers now make kicks that used to be out of range. In these plays it is any field goal attempt from 50 yards or more, out to 70 yards (through 2025, the longest attempt on file). Compared with every other attempt, 18 to 49 yards. |
| [`turnover`](turnover.json) | 2026-11-09, by Chester, before episode 4 | A turnover: the team with the ball gave it away, by a pass the other team intercepted or by a fumble the other team recovered, charged to the team that had the ball. The first event entry, so the turnover battle can be read by hand before the agents run. |

The entry is committed exactly as the agent wrote it on air on October 26, 2026,
in the run `episode-2/examples/04-run-on-screen.txt` shows. Three rehearsal runs
had chosen two or fewer yards to go; the agent on air chose one yard or less, and
that is the definition every later ruling cites. A different definition is a new
entry with a new name.

**Revised December 3, 2026: the `field-goal` entry's words, not its rule.** The data
refresh through week 12 of 2026 holds a 71-yard field goal attempt (week 11, Minnesota
at San Francisco, missed), the first attempt on file longer than 70 yards. The entry's
rule stays 18 to 70 yards, the most the tool accepts, so that kick is left out. Its old
words, "Any field goal attempt, from the shortest on file to the longest" and, compared
with, "nothing; every field goal attempt is in the defined group, so the other group is
empty", were true for every season when they were written and are not true for 2026, so
they now say what the rule does. No count from 2021 to 2025 changes, and nothing shown
in episode 3 changes. The `--trend field-goal` row for 2026 now has one kick in the other
group, and its gap column compares the 751 defined kicks with that one miss; read it as
one kick, not as a gap. The `long-field-goal` entry (50 to 70 yards) also leaves the
71-yard kick out. Its words said "out to the longest attempt on file", and the same day
they were revised the same way: "out to 70 yards", with the 2026 kick named. Its rule,
its date, and the rest of its words are the agent's, as written on air;
`episode-3/examples/` keeps the entry exactly as it was written.

The `long-field-goal` entry was committed as the agent wrote it on air on November 9,
2026 (`episode-3/examples/04-run-on-screen.txt`), after the tool refused the trend of
an entry that did not exist. The agent chose 50 yards as the line, the same line the
chart standard's third distance band starts at, and named the kicks a coach never
tried as something the rules cannot see.
