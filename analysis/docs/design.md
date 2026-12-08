# Design: the data science articles on episodes 1 and 2

Written November 3, 2026, before any model below was fit. Before this file, I
had seen only: the published page numbers, a halftime-margin sweep of the
quartile gap, the within-game share of wins by the team that ran more, and
conversion rates by down, goal to go, and season for the episode 2 definition,
plus the cross-tab of that definition against FTN's charted sneaks. Everything
else below is specified without having seen its result.

## Shared rules

- Both languages compute every reported table from the same prepared files.
  Python and R must agree within 1e-9 (`python/04_reconcile.py`).
- Methods are deterministic: Wilson and Newcombe intervals, Newton fits for the
  logistic models, Mantel-Haenszel, and leave-one-team-out jackknife. No
  bootstrap. No betting columns, in keeping with the series' rule.
- Seasons 2021 to 2025 are the analysis set. 2026 through the games of
  November 1 is a holdout, read only after the analysis set is written.
- Numbers in the stories are bound to `output/` tables by `python/05_values.py`.

## Article 1: "You have to establish the run"

1. **Reproduce.** The tool's four views with the tool's own order, then a Wilson
   interval per group and a Newcombe interval per gap. Note that Newcombe treats
   team-games as independent; step 3 removes that assumption.
2. **Fragility.** Bounds on the gap from the tied rush shares at the quartile
   cuts, and the gap by halftime margin: 0, 1, 3, 7, 10, 14, and all games.
3. **One row per game.** Home team won, from a logistic model with the
   intercept as home advantage. Each term is home minus away.
   - Model A: first-half rush share.
   - Model B: A plus team strength, the team's win rate in its other games that
     season.
   - Model C: B plus the halftime margin. A halftime margin can be a result of
     the running, so C estimates a direct effect, not a total effect.
   - Model D, the primary test: rush share only on plays snapped before either
     team has scored, plus team strength. The scoreboard cannot have pushed
     these calls, and the model does not condition on a later score. Each team
     needs at least 5 such plays.
   - Report each share term as the win chance, at otherwise even odds, of the
     team that ran 10 points more of its plays.
4. **Measurement.** `rush_attempt` counts quarterback scrambles, which are
   called passes. Rerun models A and D with scrambles counted as passes.
5. **Holdout.** Models A and D and the within-game share on 2026.

Decision rule for the headline, set now: model D's term is the answer. If its
interval excludes 50%, running early has a detectable association. If it
contains 50%, report the largest edge the interval still allows.

## Article 2: "Ban the tush push"

1. **Reproduce.** The tool's published gap, then remove the 195 two-point tries
   the tool's filter line says are out. Report both. The corrected universe is
   the base for everything after this step.
2. **Validate the proxy.** Precision and recall against FTN's `is_qb_sneak`,
   2022 to 2025, with Wilson intervals. FTN is a human charting label for a
   sneak, not for a push, so it validates only the sneak half of the claim.
3. **Definition sensitivity.** The gap under: the entry; the entry without
   scrambles; the charted sneak (2022 to 2025); the entry and every other rush
   restricted to 2022 to 2025, so that the charted row has a fair partner.
4. **Adjustment.** Mantel-Haenszel risk difference across season by down by goal
   to go, with a leave-one-team-out jackknife interval that treats each team as
   the cluster. Also the same with Philadelphia left out.
5. **Comparison group.** The defined play against each of: other under-center
   non-quarterback rushes, shotgun non-quarterback rushes, and shotgun runs by
   the primary passer.
6. **Team differences.** Per-team gaps for teams with at least 20 defined plays,
   a DerSimonian-Laird random-effects mean, tau, and shrunken team estimates.
7. **Beyond conversion.** Mean EPA per play (MH-adjusted, same strata and
   jackknife), share of plays for no gain or a loss, and lost fumbles per play.
8. **Holdout.** The corrected gap on 2026, with the note that Jalen Hurts missed
   the Eagles' games from week 6.

Decision rule for the headline, set now: the adjusted, cluster-aware interval on
conversion is the answer. If it excludes zero, the edge is reported as a
measured association. Nothing here tests a ban, safety, or what a call would
have done in the same situation.

## Article 3: "Kickers are too good now"

Written November 17, 2026, before any table below was computed. Before this
section, I had seen only what aired: the episode 3 ruling
(`episode-3/examples/05-ruling.md`), which gives the long kick's make rate and
attempts per game by season, and its distance split (50 to 59 yards: 67.6% of
182 in 2021, 70.2% of 255 in 2025; 60 and over: 44.4% of 9, 52.2% of 23). I had
also checked that the 6,221 field goal rows have no blank kicker or distance.
Chester chose the scope on November 17: the distance adjustment and how much
change the counts can rule out. Weather, surface, kicker effects, and coaches'
decisions are out of scope for this article.

Data: `episode-3/data/plays.csv`, the file the show's tool reads, with the
tool's own universe: a field goal attempt with a result (made, missed, or
blocked; a blocked kick is a miss) and a distance, regular season and playoffs.
The long kick is the entry `long-field-goal`, 50 to 70 yards. The cluster for
every interval that needs one is the kicker (`kicker_player_name`), because one
kicker's attempts are not independent.

1. **Reproduce.** By season, 2021 to 2025: attempts, makes, and the make rate
   for the long kick and for every other attempt (18 to 49), with Wilson
   intervals, and attempts per game, games as the tool counts them. The tool
   recount (`python/06_check_tools.py`) must match these rows.
2. **What the raw counts can rule out.** The long kick's make rate in 2025
   minus 2021, with a Newcombe interval. The upper end is the largest rise the
   raw comparison allows.
3. **The mix of distances.** By season: the long kick's mean distance, and its
   attempts at 50 to 54, 55 to 59, and 60 and over.
4. **The distance adjustment, the primary test.** On long kicks, 2021 to 2025,
   a logistic model of a make on season (one indicator per season, 2021 as the
   base) and distance (linear, centered at 55 yards). Report each season's make
   chance at 55 yards, and 2025 minus 2021 at 55 yards, with a
   leave-one-kicker-out jackknife interval.
5. **Checks on the primary.**
   - The same model with season as one linear term: the change in make chance
     at 55 yards from 2021 to 2025 that the trend implies, same jackknife.
   - Without a model: a Mantel-Haenszel difference, 2025 against 2021, within
     each one-yard distance from 50 to 70, same jackknife.
   - The model on every attempt from 18 to 70, with distance and its square,
     both centered at 55: the 2025 minus 2021 difference at 55 yards.
6. **Holdout.** 2026 through the games of November 16, read after steps 1 to 5
   are written: the make chance at 55 yards from step 4's model refit with a
   2026 indicator, against 2025 and 2021.

Decision rule for the headline, set now: step 4's jackknife interval on the
2025 minus 2021 difference at 55 yards is the answer. If it excludes zero, the
distance-adjusted make chance changed, in the direction of the estimate. If it
contains zero, report the largest rise and the largest fall the interval
allows. Nothing here says why a kick was made or why a coach tried it.

## Article 4: "Win the turnover battle, win the game"

Written November 24, 2026, before any table below was computed. Before this
section, I had seen only what aired and the run's files in `episode-4/rulings/`
(run `092142`): the tool's `--battle turnover` rates by season (77.7% of 211
decided games in 2021, then 75.4%, 73.9%, 77.4%, and 77.8% of 216 in 2025;
76.8% of 112 in 2026 through week 11), the `--close 8` rates (70.7% to 75.1%,
with 2023 above its full-game rate), and the checker's `--split turnover` rates
per 100 plays by score at the snap. I had also seen the column list of
`episode-4/data/plays.csv`, which has `interception`, `fumble_lost`, and
`fumbled_1_team`. Chester chose the scope on November 24: the early-turnover
model is the primary test, and fumble-recovery luck is its check. Expected
points, turnover location, and which players turned the ball over are out of
scope for this article.

Data: `episode-4/data/plays.csv`, the file the show's tool reads. A turnover is
the dictionary entry `turnover`: a play with `interception` or `fumble_lost`,
charged to `posteam`, as the tool charges it. Seasons 2021 to 2025, regular
season and playoffs, are the analysis set. A decided game is one with a
nonzero `result`. Team strength is the team's win share in its other games that
season, a tie counting half, as in Article 1. The cluster for every jackknife is
the team: leave out every game a team played.

1. **Reproduce.** By season: the decided games in which one team had fewer
   turnovers, and that team's win share with a Wilson interval; the decided
   games with equal turnovers; and the tied games. The tool recount
   (`python/06_check_tools.py`) must match the `--battle` rows the show printed.
2. **Size of the margin.** 2021 to 2025 pooled: the win share of the team with
   fewer turnovers when the difference is 1, 2, and 3 or more, with Wilson
   intervals.
3. **Early turnovers, the primary test.** One row per decided game. An early
   turnover is one on a play snapped before the first snap at which either team
   led by 9 or more (`score_differential` at the snap). The scoreboard had not
   yet pulled either team away from its normal game, so trailing teams forcing
   passes cannot explain these. A logistic model of the home team winning on an
   intercept, home minus away early turnovers, and home minus away team
   strength. Report the win chance, at otherwise even odds, of the team with one
   fewer early turnover, with a leave-one-team-out jackknife interval. Report
   two contrasts beside it, same interval: the model without team strength, and
   the model with whole-game turnovers in place of early ones.
4. **Fumble-recovery luck, the check.** Count only fumbles by the team with the
   ball (`fumbled_1_team` equal to `posteam`), and lost fumbles among those. A
   season's recovery rate is lost over fumbled, across the league. A team's
   luck in a game is its lost fumbles minus its fumbles times that rate. A
   logistic model of the home team winning on home minus away luck, home minus
   away fumbles, and home minus away team strength. Fumble count is in the model
   so that the luck term measures only who recovered the ball. Report the win
   chance per extra lost fumble, same jackknife. The model rests on recovery
   being close to chance, so test that first: for each team-season, the share
   of its own fumbles it lost in odd weeks against even weeks, and the
   correlation of the two across team-seasons with a Fisher interval. This
   check covers fumbles only; interceptions have no comparable split.
5. **The show's close-game read.** The `--close 8` rates by season from the
   recount, beside the step 1 rates, so the article can say what that read
   leaves out and why step 3 differs from it.
6. **Holdout.** 2026 through the latest complete week when the article is
   built (week 11 as of this writing; the November 30 refresh adds week 12),
   read after steps 1 to 5 are written: step 1's row and step 3's model on 2026
   alone.

Decision rule for the headline, set now: step 3's jackknife interval on the
win chance of the team with one fewer early turnover is the answer. If it
excludes 50%, early turnovers have a detectable association with winning
beyond team strength, in the direction of the estimate. If it contains 50%,
report the largest edge the interval allows. Step 4 decides how far the
article may go toward cause: only if step 4's interval excludes 50%, agrees in
sign with step 3, and the odd-even correlation's interval contains zero may the
article say that turnovers that came down to chance moved results by about that
much. Otherwise the article says the plays cannot separate a turnover's effect
from the team that made it.

Decided November 30, 2026, while writing the code and before the first run, so not
informed by any result:

- The holdout is 2026 through week 11. Week 12's Monday night game had not been played
  on November 30, so week 11 was the latest complete week.
- Team strength is computed once from the whole season, so each leave-one-team-out fit
  changes the games, not the covariate.
- A drawn game counts half a win in team strength, as this plan says. Article 1's code
  dropped drawn games from strength instead; there are 5 drawn games in this file.
- Each step-3 and step-4 estimate is the win chance of the team with one fewer (early
  turnover, or lost fumble with fumbles held fixed), so the two read the same way.

## Article 5: "Coaches play it too safe on fourth down"

Written December 8, 2026, before any table below was computed. Before this
section, I had seen what aired and the run's files in `episode-5/rulings/` (run
`091925`): the go rate by season (20.7% of 3,981 decisions in 2021, then 18.9%,
19.7%, 20.4%, and 23.3% of 3,997 in 2025; 19.7% of 2,752 in 2026 through week
13), the close-game, quarters 1 to 3 go rates (14.8% to 16.8%), and the
checker's `--by score` read (39.0% of 4,471 when trailing by 9 or more, 16.7% of
15,417 within 8). The printout also showed a conversion column. On December 8,
to answer a viewer's Q&A question ("the conversion rate is around 50%... it
looks like that's gotten a little better"), I also saw:

- Conversion by season: 53.5% of 825 tries (2021), 51.5% of 767, 52.0% of 833,
  57.1% of 815, 55.2% of 931 (2025), and 54.0% of 541 (2026, weeks 1 to 13),
  with Wilson intervals.
- Conversion by season in close games, quarters 1 to 3: 58.8%, 55.9%, 60.0%,
  62.0%, 63.3%, and 66.4% (2026).
- Conversion by yards to go, 2021 to 2025 pooled: 1 yard 68.3% of 1,660, 2 yards
  58.3% of 630, 3 to 5 yards 50.8% of 961, 6 or more 28.3% of 920.
- A straight-line trend in conversion on season, 2021 to 2025, with no other
  term: +0.88 points per season, normal interval -0.17 to +1.94.
- The go rate by yards to go and season (`--by distance`): at 1 yard, 69.5% of
  476 decisions in 2021 and 76.9% of 493 in 2025.

I have not seen conversion by distance within a season, or any model with
distance in it. Chester chose the scope on December 8: did conversion rise with
distance held fixed, or did teams only try more short fourth downs? Whether a
try was the right call (expected points, win probability), run against pass,
who made the call, and the defense are out of scope. Nothing here says when a
coach should go (boundary 2).

Data: `episode-5/data/plays.csv`, the file the show's tool reads, with the
tool's own universe. A try is the dictionary entry `fourth-down-go`: a fourth
down with `play_type` run or pass, out of every fourth-down decision (run, pass,
punt, or field goal attempt). A conversion is `fourth_down_converted`, as the
tool counts it. Seasons 2021 to 2025, regular season and playoffs, are the
analysis set. The cluster for every jackknife is the offense (`posteam`): leave
out every try by one team.

Distance groups, set now: 1, 2, 3, 4 to 5, 6 to 9, and 10 or more yards to go,
plus a goal-to-go indicator, because a try at the goal line has no room behind
the marker.

1. **Reproduce.** By season, 2021 to 2025: decisions, tries, the go rate, and
   conversions with a Wilson interval. The tool recount
   (`python/06_check_tools.py`) must match the `--choice fourth-down-go` rows the
   show printed, conversions included.
2. **What the raw counts can rule out.** Conversion in 2025 minus 2021, with a
   Newcombe interval.
3. **The mix of tries.** By season: the mean yards to go of a try, and the share
   of tries in each distance group. Beside it, by season, the go rate in each
   distance group (the decisions behind each).
4. **The distance adjustment, the primary test.** On tries, 2021 to 2025, a
   logistic model of a conversion on season (one indicator per season, 2021 as
   the base), the distance groups, and goal to go. Report each season's
   conversion chance standardized to the pooled 2021 to 2025 mix of tries (the
   average of the fitted chance over every try, with its season set to that
   season), and 2025 minus 2021 on that scale, with a leave-one-team-out
   jackknife interval. Report the raw difference from step 2 beside it; the gap
   between the two is the part of the raw change the mix of tries accounts for.
5. **Checks on the primary.**
   - The same model with season as one linear term: the change from 2021 to
     2025 that the trend implies, same standardization and jackknife.
   - Without a model: a Mantel-Haenszel difference, 2025 against 2021, within the
     distance groups crossed with goal to go, same jackknife.
   - The primary model plus the score at the snap (trailing by 9 or more, within
     8, leading by 9 or more) and a fourth-quarter-or-overtime indicator, because
     a team that trails late tries long fourth downs it would otherwise punt on.
6. **Holdout.** 2026 through the latest complete week when the article is built,
   read after steps 1 to 5 are written: step 4's model refit with a 2026
   indicator, its standardized chance against 2025 and 2021, and step 1's row.

Decision rule for the headline, set now: step 4's jackknife interval on the
2025 minus 2021 standardized difference is the answer. If it excludes zero,
conversion changed with the mix of distances held fixed, in the direction of the
estimate. If it contains zero, report the largest rise and the largest fall the
interval allows, and say how much of step 2's raw change the mix accounts for.
The article states the viewer's "about 1 in 2" as the pooled rate, and gives the
distance split beside it. Nothing here says why a try worked or whether a coach
should go.

## Added during the analysis, after the plan above

Each of these was added after results were visible, so read them as exploration.

- Article 1: model B on model D's games, to separate a change of measure from a
  change of games.
- Article 2: the two-yard and any-formation definition rows, and the shotgun
  primary-passer comparison with scrambles removed.
