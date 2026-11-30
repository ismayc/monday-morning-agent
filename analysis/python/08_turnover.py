"""Article 4: every table for "Win the turnover battle, win the game." See docs/design.md.

A turnover is the dictionary entry `turnover`: a play with `interception` or
`fumble_lost`, charged to `posteam`, as the episode 4 tool charges it. Seasons 2021
to 2025 are the analysis set; 2026 through week 11 is the holdout. Intervals that
need a cluster leave out one team at a time: every game that team played.

Two choices the plan left open, made before any result was read:
- Team strength is fixed from the whole season before the jackknife drops a team's
  games, so each delete-one fit changes the games, not the covariate.
- A drawn game counts half a win in team strength (the plan's wording). Article 1's
  code dropped drawn games from strength instead; drawn games are 5 of 1,481 here.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
import polars as pl

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lib  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "output"
SEASONS = [2021, 2022, 2023, 2024, 2025]
HOLDOUT = 2026
LEAD = 9  # an early turnover is snapped before the first snap with a lead of this many points
CLOSE = 8  # the show's --close 8


def load() -> pl.DataFrame:
    p = pl.read_csv(ROOT / "data/e4_plays.csv", null_values=[""], infer_schema_length=None)
    has_ball = pl.col("posteam").is_not_null()
    sd = pl.col("score_differential")
    p = p.with_columns(
        tov=(has_ball & ((pl.col("interception") == 1) | (pl.col("fumble_lost") == 1))).fill_null(False).cast(pl.Int32),
        fum=(has_ball & (pl.col("fumbled_1_team") == pl.col("posteam"))).fill_null(False).cast(pl.Int32),
        close=(sd.is_not_null() & (sd.abs() <= CLOSE)),
        big=(sd.is_not_null() & (sd.abs() >= LEAD)),
    )
    p = p.with_columns(lost=(pl.col("fum") * pl.col("fumble_lost").fill_null(0)).cast(pl.Int32))
    first_big = p.filter(pl.col("big")).group_by("game_id").agg(first_big=pl.col("ord").min())
    p = p.join(first_big, on="game_id", how="left").with_columns(
        early=pl.col("first_big").is_null() | (pl.col("ord") < pl.col("first_big")))
    return p


def games_table(p: pl.DataFrame) -> pl.DataFrame:
    """One row per game with a final score: each team's counts, and its strength."""
    g = (p.group_by("game_id").agg(pl.col("season", "week", "home_team", "away_team", "result").first())
         .filter(pl.col("result").is_not_null()))
    ev = p.filter(pl.col("posteam").is_not_null()).group_by("game_id", "posteam").agg(
        tov=pl.col("tov").sum(), early=(pl.col("tov") * pl.col("early")).sum(),
        close=(pl.col("tov") * pl.col("close")).sum(), fum=pl.col("fum").sum(), lost=pl.col("lost").sum())
    for side, col in [("h", "home_team"), ("a", "away_team")]:
        g = g.join(ev.rename({c: f"{c}_{side}" for c in ["tov", "early", "close", "fum", "lost"]}),
                   left_on=["game_id", col], right_on=["game_id", "posteam"], how="left")
    g = g.with_columns(pl.col(r"^(tov|early|close|fum|lost)_[ha]$").fill_null(0))
    long = pl.concat([
        g.select("game_id", "season", team=pl.col("home_team"),
                 w=pl.when(pl.col("result") > 0).then(1.0).when(pl.col("result") < 0).then(0.0).otherwise(0.5)),
        g.select("game_id", "season", team=pl.col("away_team"),
                 w=pl.when(pl.col("result") < 0).then(1.0).when(pl.col("result") > 0).then(0.0).otherwise(0.5)),
    ])
    tot = long.group_by("season", "team").agg(wins=pl.col("w").sum(), games=pl.len())
    long = long.join(tot, on=["season", "team"]).with_columns(
        strength=pl.when(pl.col("games") > 1).then((pl.col("wins") - pl.col("w")) / (pl.col("games") - 1)))
    g = (g.join(long.select("game_id", "team", s_h="strength"), left_on=["game_id", "home_team"], right_on=["game_id", "team"])
          .join(long.select("game_id", "team", s_a="strength"), left_on=["game_id", "away_team"], right_on=["game_id", "team"]))
    return g.with_columns(y=(pl.col("result") > 0).cast(pl.Int32), d_strength=pl.col("s_h") - pl.col("s_a"),
                          **{f"d_{c}": pl.col(f"{c}_h") - pl.col(f"{c}_a") for c in ["tov", "early", "close", "fum", "lost"]}
                          ).sort("game_id")


# ---------------------------------------------------------------- step 1, 2, 5: the battle
def battle(g: pl.DataFrame) -> pl.DataFrame:
    out = []
    for count, col in [("whole game", "tov"), (f"within {CLOSE}", "close")]:
        for s in SEASONS + [HOLDOUT]:
            d = g.filter(pl.col("season") == s)
            h, a, r = d[f"{col}_h"].to_numpy(), d[f"{col}_a"].to_numpy(), d["result"].to_numpy()
            equal = int(np.sum(h == a))
            drawn = int(np.sum((h != a) & (r == 0)))
            dec = (h != a) & (r != 0)
            won = int(np.sum(dec & ((r > 0) == (h < a))))
            n = int(np.sum(dec))
            lo, hi = lib.wilson(won, n)
            out.append({"count": count, "season": s, "games": d.height, "decided": n, "fewer_won": won,
                        "rate": won / n, "lo": lo, "hi": hi, "equal": equal, "drawn": drawn,
                        "events": int(h.sum() + a.sum())})
    return pl.DataFrame(out)


def margin(g: pl.DataFrame) -> pl.DataFrame:
    d = g.filter(pl.col("season").is_in(SEASONS), pl.col("result") != 0, pl.col("d_tov") != 0)
    gap = d["d_tov"].abs().to_numpy()
    won = ((d["result"].to_numpy() > 0) == (d["d_tov"].to_numpy() < 0))
    out = []
    for label, keep in [("1", gap == 1), ("2", gap == 2), ("3 or more", gap >= 3)]:
        k, n = int(won[keep].sum()), int(keep.sum())
        lo, hi = lib.wilson(k, n)
        out.append({"difference": label, "decided": n, "fewer_won": k, "rate": k / n, "lo": lo, "hi": hi})
    return pl.DataFrame(out)


# ---------------------------------------------------------------- step 3, 4, 6: the models
def fit_chance(d: pl.DataFrame, terms: list[str]) -> float:
    """Win chance, at otherwise even odds, of the team with one fewer of the first term."""
    X = np.column_stack([np.ones(d.height)] + [d[t].to_numpy().astype(float) for t in terms])
    b, _ = lib.logistic(X, d["y"].to_numpy().astype(float))
    return lib.plogis(-b[1])


def with_jackknife(label: str, d: pl.DataFrame, terms: list[str]) -> dict:
    full = fit_chance(d, terms)
    teams = sorted(set(d["home_team"].to_list()) | set(d["away_team"].to_list()))
    loo = [fit_chance(d.filter(pl.col("home_team") != t, pl.col("away_team") != t), terms) for t in teams]
    se, lo, hi = lib.jackknife(full, loo)
    return {"estimate": label, "terms": " + ".join(terms), "theta": full, "se": se, "lo": lo, "hi": hi,
            "teams": len(teams), "games": d.height, "loo_min": min(loo), "loo_max": max(loo)}


def recovery(g: pl.DataFrame) -> tuple[pl.DataFrame, pl.DataFrame]:
    """Each season's league rate of losing your own fumble, and each team's luck per game."""
    rates = []
    for s in SEASONS + [HOLDOUT]:
        d = g.filter(pl.col("season") == s)
        f = int(d["fum_h"].sum() + d["fum_a"].sum())
        lost = int(d["lost_h"].sum() + d["lost_a"].sum())
        lo, hi = lib.wilson(lost, f)
        rates.append({"season": s, "fumbles": f, "lost": lost, "rate": lost / f, "lo": lo, "hi": hi})
    rt = pl.DataFrame(rates)
    g = g.join(rt.select("season", rec_rate="rate"), on="season").with_columns(
        d_luck=(pl.col("lost_h") - pl.col("fum_h") * pl.col("rec_rate")) - (pl.col("lost_a") - pl.col("fum_a") * pl.col("rec_rate")))
    return rt, g


def odd_even(g: pl.DataFrame) -> pl.DataFrame:
    """Per team-season, the share of its own fumbles lost in odd weeks and in even weeks."""
    d = g.filter(pl.col("season").is_in(SEASONS))
    long = pl.concat([d.select("season", "week", team=pl.col("home_team"), fum=pl.col("fum_h"), lost=pl.col("lost_h")),
                      d.select("season", "week", team=pl.col("away_team"), fum=pl.col("fum_a"), lost=pl.col("lost_a"))])
    ts = (long.with_columns(odd=(pl.col("week") % 2 == 1))
          .group_by("season", "team", "odd").agg(fum=pl.col("fum").sum(), lost=pl.col("lost").sum())
          .filter(pl.col("fum") > 0).with_columns(share=pl.col("lost") / pl.col("fum")))
    pair = (ts.filter(pl.col("odd")).select("season", "team", odd=pl.col("share"))
            .join(ts.filter(~pl.col("odd")).select("season", "team", even=pl.col("share")), on=["season", "team"])
            .sort("season", "team"))  # a fixed order, so the sums are the same on every run
    r, lo, hi = lib.fisher_r(pair["odd"].to_numpy(), pair["even"].to_numpy())
    return pl.DataFrame([{"team_seasons": pair.height, "r": r, "lo": lo, "hi": hi,
                          "mean_odd": float(pair["odd"].mean()), "mean_even": float(pair["even"].mean())}])


def main() -> None:
    p = load()
    g = games_table(p)
    battle(g).write_csv(OUT / "e4_battle.csv")
    margin(g).write_csv(OUT / "e4_margin.csv")
    rt, g = recovery(g)
    rt.write_csv(OUT / "e4_recovery.csv")
    odd_even(g).write_csv(OUT / "e4_odd_even.csv")

    dec = g.filter(pl.col("result") != 0)
    five = dec.filter(pl.col("season").is_in(SEASONS))
    hold = dec.filter(pl.col("season") == HOLDOUT)
    rows = [
        with_jackknife("primary: one fewer early turnover", five, ["d_early", "d_strength"]),
        with_jackknife("contrast: early, without team strength", five, ["d_early"]),
        with_jackknife("contrast: whole-game turnovers in place of early", five, ["d_tov", "d_strength"]),
        with_jackknife("check: one fewer lost fumble, same fumbles", five, ["d_luck", "d_fum", "d_strength"]),
        with_jackknife("holdout 2026: one fewer early turnover", hold, ["d_early", "d_strength"]),
    ]
    pl.DataFrame(rows).write_csv(OUT / "e4_models.csv")

    # How much of the game the early window covers, for the article's description.
    cover = []
    for label, d in [("2021 to 2025", five), ("2026", hold)]:
        tov = int(d["tov_h"].sum() + d["tov_a"].sum())
        early = int(d["early_h"].sum() + d["early_a"].sum())
        cover.append({"games": label, "decided": d.height, "turnovers": tov, "early": early, "early_share": early / tov,
                      "never_led_by_9": int(p.filter(pl.col("game_id").is_in(d["game_id"].to_list()))
                                            .group_by("game_id").agg(n=pl.col("first_big").is_null().all())["n"].sum())})
    pl.DataFrame(cover).write_csv(OUT / "e4_early_cover.csv")
    with pl.Config(tbl_cols=12, tbl_width_chars=200):
        print(pl.read_csv(OUT / "e4_models.csv").select("estimate", "theta", "lo", "hi", "teams", "games"))


if __name__ == "__main__":
    main()
