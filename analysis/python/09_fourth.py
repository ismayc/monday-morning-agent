"""Article 5: every table for "Coaches play it too safe on fourth down." See docs/design.md.

A try is the dictionary entry `fourth-down-go`: a fourth-down decision whose play_type
is a run or a pass, out of every decision (a run, a pass, a punt, or a field goal
attempt). A conversion is `fourth_down_converted`, as the episode 5 tool counts it.
Seasons 2021 to 2025 are the analysis set; 2026 through week 13 is the holdout.
Intervals that need a cluster leave out one offense (posteam) at a time.

Choices the plan left open, made while writing this code and before any model ran:
- A standardized chance averages the fitted chance over the 2021 to 2025 tries in the
  data being fit, with every try's season set to the season asked for. In a
  leave-one-team-out fit, that is the 2021 to 2025 tries left in.
- The holdout model is fit on 2021 to 2026 tries with a 2026 indicator, and its chances
  are standardized over the same 2021 to 2025 tries, so 2026 is read at the same mix.
- The score at the snap is the offense's score_differential: trailing by 9 or more,
  within 8 (the base), or leading by 9 or more. Late is quarter 4 or overtime.
"""
from __future__ import annotations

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
# Distance groups, set in the plan: 1, 2, 3, 4 to 5, 6 to 9, and 10 or more yards to go.
GROUPS = [("1", 1, 1), ("2", 2, 2), ("3", 3, 3), ("4_5", 4, 5), ("6_9", 6, 9), ("10_plus", 10, 99)]
LEAD = 9


def load() -> pl.DataFrame:
    d = pl.read_csv(ROOT / "data/e5_decisions.csv", null_values=[""], infer_schema_length=None)
    grp = pl.lit(None, dtype=pl.Utf8)
    for name, lo, hi in reversed(GROUPS):
        grp = pl.when(pl.col("ydstogo").is_between(lo, hi)).then(pl.lit(name)).otherwise(grp)
    sd = pl.col("score_differential")
    return d.with_columns(
        tried=pl.col("play_type").is_in(["run", "pass"]),
        conv=(pl.col("fourth_down_converted") == 1).cast(pl.Int32),
        grp=grp,
        trail=(sd <= -LEAD).cast(pl.Float64),
        lead=(sd >= LEAD).cast(pl.Float64),
        late=(pl.col("qtr") >= 4).cast(pl.Float64),
    )


def seasons_table(d: pl.DataFrame) -> pl.DataFrame:
    out = []
    for s in SEASONS + [HOLDOUT]:
        a = d.filter(pl.col("season") == s)
        t = a.filter(pl.col("tried"))
        n, k = t.height, int(t["conv"].sum())
        lo, hi = lib.wilson(k, n)
        out.append({"season": s, "decisions": a.height, "tries": n, "go_rate": n / a.height,
                    "converted": k, "conv_rate": k / n, "lo": lo, "hi": hi})
    return pl.DataFrame(out)


def raw_change(t: pl.DataFrame) -> pl.DataFrame:
    a, b = t.filter(pl.col("season") == 2025), t.filter(pl.col("season") == 2021)
    k1, k0 = int(a["conv"].sum()), int(b["conv"].sum())
    diff, lo, hi = lib.newcombe(k1, a.height, k0, b.height)
    return pl.DataFrame([{"n1": a.height, "k1": k1, "n0": b.height, "k0": k0, "diff": diff, "lo": lo, "hi": hi}])


def mix(d: pl.DataFrame) -> pl.DataFrame:
    out = []
    for s in SEASONS + [HOLDOUT]:
        a = d.filter(pl.col("season") == s)
        t = a.filter(pl.col("tried"))
        row = {"season": s, "tries": t.height, "mean_ydstogo": float(t["ydstogo"].sum()) / t.height,
               "goal_tries": int(t["goal_to_go"].sum()), "goal_conv": int(t.filter(pl.col("goal_to_go") == 1)["conv"].sum())}
        for name, _, _ in GROUPS:
            g = a.filter(pl.col("grp") == name)
            gt = g.filter(pl.col("tried"))
            row |= {f"dec_{name}": g.height, f"tries_{name}": gt.height, f"conv_{name}": int(gt["conv"].sum())}
        out.append(row)
    return pl.DataFrame(out)


# ---------------------------------------------------------------- models
def covariates(t: pl.DataFrame, extra: bool = False) -> np.ndarray:
    """Distance groups (1 yard is the base), goal to go, and with extra the score and late."""
    g = t["grp"].to_numpy()
    cols = [(g == name).astype(float) for name, _, _ in GROUPS[1:]] + [t["goal_to_go"].to_numpy().astype(float)]
    if extra:
        cols += [t[c].to_numpy().astype(float) for c in ("trail", "lead", "late")]
    return np.column_stack(cols)


def chances(t: pl.DataFrame, seasons: list[int], extra: bool = False) -> dict:
    """Each season's conversion chance, standardized to the 2021 to 2025 tries in t."""
    s = t["season"].to_numpy()
    Z = covariates(t, extra)
    X = np.column_stack([np.ones(t.height)] + [(s == x).astype(float) for x in seasons[1:]] + [Z])
    b, _ = lib.logistic(X, t["conv"].to_numpy().astype(float))
    ref = np.isin(s, SEASONS)
    base = Z[ref] @ b[len(seasons):]
    shift = {x: b[0] + (b[i] if i else 0.0) for i, x in enumerate(seasons)}
    return {x: float(np.mean(1 / (1 + np.exp(-(base + shift[x]))))) for x in seasons}


def trend_change(t: pl.DataFrame) -> float:
    """2025 minus 2021 from one linear season term, same standardization."""
    Z = covariates(t)
    X = np.column_stack([np.ones(t.height), t["season"].to_numpy().astype(float) - 2023, Z])
    b, _ = lib.logistic(X, t["conv"].to_numpy().astype(float))
    base = Z @ b[2:]
    at = lambda yr: float(np.mean(1 / (1 + np.exp(-(base + b[0] + b[1] * (yr - 2023))))))
    return at(2025) - at(2021)


def mh_change(t: pl.DataFrame) -> float:
    """2025 against 2021 within each distance group crossed with goal to go."""
    rows = []
    for name, _, _ in GROUPS:
        for goal in (0, 1):
            cell = t.filter(pl.col("grp") == name, pl.col("goal_to_go") == goal)
            a, b = cell.filter(pl.col("season") == 2025), cell.filter(pl.col("season") == 2021)
            rows.append((a.height, float(a["conv"].sum()) / a.height if a.height else 0.0,
                         b.height, float(b["conv"].sum()) / b.height if b.height else 0.0))
    return lib.mh_rd(rows)


def with_jackknife(label: str, t: pl.DataFrame, f) -> dict:
    full = f(t)
    teams = sorted(t["posteam"].unique().to_list())
    loo = [f(t.filter(pl.col("posteam") != team)) for team in teams]
    se, lo, hi = lib.jackknife(full, loo)
    return {"estimate": label, "theta": full, "se": se, "lo": lo, "hi": hi, "teams": len(teams),
            "tries": t.height, "loo_min": min(loo), "loo_max": max(loo)}


def main() -> None:
    d = load()
    tries = d.filter(pl.col("tried"))
    five = tries.filter(pl.col("season").is_in(SEASONS))
    seasons_table(d).write_csv(OUT / "e5_seasons.csv")
    raw_change(five).write_csv(OUT / "e5_raw_change.csv")
    mix(d).write_csv(OUT / "e5_mix.csv")

    d25 = lambda c: c[2025] - c[2021]
    per = [with_jackknife(f"chance, {s}", five, lambda t, s=s: chances(t, SEASONS)[s]) for s in SEASONS]
    diffs = [
        with_jackknife("primary: 2025 minus 2021", five, lambda t: d25(chances(t, SEASONS))),
        with_jackknife("linear trend: 2025 minus 2021", five, trend_change),
        with_jackknife("Mantel-Haenszel by distance and goal: 2025 minus 2021", five, mh_change),
        with_jackknife("with score and late: 2025 minus 2021", five, lambda t: d25(chances(t, SEASONS, extra=True))),
    ]
    s6 = SEASONS + [HOLDOUT]
    six = tries.filter(pl.col("season").is_in(s6))
    hold = [
        with_jackknife("holdout: chance, 2026", six, lambda t: chances(t, s6)[HOLDOUT]),
        with_jackknife("holdout: 2026 minus 2021", six, lambda t: (lambda c: c[HOLDOUT] - c[2021])(chances(t, s6))),
        with_jackknife("holdout: 2026 minus 2025", six, lambda t: (lambda c: c[HOLDOUT] - c[2025])(chances(t, s6))),
    ]
    pl.DataFrame(per + diffs + hold).write_csv(OUT / "e5_adjusted.csv")
    print(pl.read_csv(OUT / "e5_adjusted.csv").select("estimate", "theta", "lo", "hi", "teams"))


if __name__ == "__main__":
    main()
