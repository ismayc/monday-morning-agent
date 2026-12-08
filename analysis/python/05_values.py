"""Write the numbers the two blog posts print, as formatted text read straight from
the committed tables, plus the rows for each chart. The posts template these values,
so no number in a post is typed by hand. Output: output/values_<article>.json (establish, tush, kick, turnover, fourth), which sunbirds.ai's tools/build_blog.py reads."""
from __future__ import annotations

import csv
import json
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "output"


def rows(name: str) -> list[dict]:
    return list(csv.DictReader((OUT / f"{name}.csv").open()))


def pct(x, d=1) -> str:
    return f"{100 * float(x):.{d}f}%"


def p(x, d=1) -> str:
    """Percentage points, or a percent without its sign, with a real minus sign."""
    return f"{100 * float(x):.{d}f}".replace("-", "−")


def signed(x, d=1) -> str:
    v = 100 * float(x)
    return (f"+{v:.{d}f}" if v > 0 else f"{v:.{d}f}").replace("-", "−")


def num(x) -> str:
    return f"{int(float(x)):,}"


def f100(x) -> float:
    return round(100 * float(x), 4)


def establish() -> dict:
    v = {}
    views = {r["view"]: r for r in rows("e1_views")}
    for key, name in [("whole", "whole game"), ("h1", "first half"), ("h2", "second half"), ("ht", "first half, within 3 at halftime")]:
        r = views[name]
        v |= {f"{key}_most": pct(r["rate_most"]), f"{key}_least": pct(r["rate_least"]), f"{key}_gap": signed(r["gap"]),
              f"{key}_lo": signed(r["gap_lo"]), f"{key}_hi": signed(r["gap_hi"]), f"{key}_n": num(r["per_group"]),
              f"{key}_tied": num(r["tied_at_cuts"]), f"{key}_tie_min": signed(r["tie_gap_min"]), f"{key}_tie_max": signed(r["tie_gap_max"]),
              f"{key}_tg": num(r["team_games"])}
    for r in rows("e1_sweep"):
        m = r["margin"]
        v |= {f"sw{m}_gap": signed(r["gap"]), f"sw{m}_lo": signed(r["gap_lo"]), f"sw{m}_hi": signed(r["gap_hi"]), f"sw{m}_n": num(r["per_group"])}
    m_rows = [r for r in rows("e1_models") if r["term"] == "d_share"]
    tag = {"A": "a", "B": "b", "C": "c", "D": "d", "A called": "ac", "D called": "dc", "B on D's games": "bd"}
    for r in m_rows:
        k = ("" if r["sample"] == "2021-2025" else "y26_") + tag[r["model"]]
        v |= {f"{k}_chance": pct(r["chance"]), f"{k}_lo": pct(r["chance_lo"]), f"{k}_hi": pct(r["chance_hi"]), f"{k}_games": num(r["games"])}
    v["d_edge_max"] = p(float(next(r for r in m_rows if r["model"] == "D" and r["sample"] == "2021-2025")["chance_hi"]) - 0.5)
    for r in rows("e1_within"):
        k = ("" if r["sample"] == "2021-2025" else "y26_") + ("wg_all" if r["games"] == "every game" else "wg_ht")
        v |= {f"{k}_rate": pct(r["rate"]), f"{k}_lo": pct(r["lo"]), f"{k}_hi": pct(r["hi"]), f"{k}_n": num(r["n"]), f"{k}_wins": num(r["wins"])}
    c = rows("e1_counts")[0]
    v |= {"plays": num(c["plays"]), "scrambles": num(c["scrambles"]), "rushes": num(c["rushes"]), "games": num(c["games"]),
          "games_2026": num(c["games_2026"]), "h1_median_gap": f"{float(c['h1_abs_gap_median']):.1f}",
          "scramble_share": pct(float(c["scrambles"]) / float(c["rushes"]))}
    charts = {
        "groups": [{"label": f"{'Ran most' if g['group'] == '1' else 'Ran least' if g['group'] == '4' else 'Group ' + g['group']}, {g['half']}",
                    "est": f100(g["rate"]), "lo": f100(g["lo"]), "hi": f100(g["hi"]), "section": g["half"]} for g in rows("e1_groups")],
        "sweep": [{"label": {"0": "Tied at halftime", "999": "Every game"}.get(r["margin"], f"Within {r['margin']}"),
                   "est": f100(r["gap"]), "lo": f100(r["gap_lo"]), "hi": f100(r["gap_hi"])} for r in rows("e1_sweep")],
        "models": [{"label": lab, "est": f100(r["chance"]), "lo": f100(r["chance_lo"]), "hi": f100(r["chance_hi"])}
                   for lab, mod in [("A: first half", "A"), ("B: A plus team strength", "B"), ("C: B plus halftime score", "C"),
                                    ("B, on model D's games", "B on D's games"), ("D: before any score", "D")]
                   for r in m_rows if r["model"] == mod and r["sample"] == "2021-2025"],
    }
    return {"values": v, "charts": charts}


def tush() -> dict:
    v = {}
    rep = {r["label"]: r for r in rows("e2_reproduce")}
    for key, name in [("pub", "as published, two-point tries in"), ("pub_np", "as published, without the Eagles"),
                      ("cor", "corrected, two-point tries out"), ("cor_np", "corrected, without the Eagles"), ("phi", "corrected, the Eagles alone")]:
        r = rep[name]
        v |= {f"{key}_n1": num(r["n1"]), f"{key}_r1": pct(r["r1"]), f"{key}_n0": num(r["n0"]), f"{key}_r0": pct(r["r0"]),
              f"{key}_gap": signed(r["gap"]), f"{key}_gapu": p(r["gap"]), f"{key}_lo": signed(r["lo"]), f"{key}_hi": signed(r["hi"])}
    t = rows("e2_two_point")[0]
    v |= {"tp": num(t["two_point_tries"]), "tp_def": num(t["in_defined"]), "tp_oth": num(t["in_other"])}
    val = {r["measure"]: r for r in rows("e2_validation")}
    for key, name in [("prec", "precision: charted sneak among defined plays"), ("rec", "recall: defined play among charted sneaks"),
                      ("prec2", "precision after removing scrambles"), ("fp_sc", "defined non-sneaks that were scrambles"),
                      ("fn_oth", "missed sneaks by another runner"), ("oth_sn", "charted rate among other rushes")]:
        r = val[name]
        v |= {f"{key}": pct(r["rate"]), f"{key}_lo": pct(r["lo"]), f"{key}_hi": pct(r["hi"]), f"{key}_k": num(r["k"]), f"{key}_n": num(r["n"])}
    c = rows("e2_confusion")[0]
    v |= {"cf_all": num(c["charted_plays"]), "cf_both": num(c["both"]), "cf_def": num(c["defined_only"]), "cf_sn": num(c["sneak_only"]),
          "cf_neither": num(c["neither"]), "fp_scr_conv": pct(c["fp_scramble_conv"], 0)}
    sens = rows("e2_sensitivity")
    gaps = [float(r["gap"]) for r in sens]
    v |= {"sens_min": p(min(gaps)), "sens_max": p(max(gaps))}
    for key, r in zip(["s_entry", "s_nosc", "s_anyf", "s_two", "s_e22", "s_chart"], sens):
        v |= {f"{key}_gap": signed(r["gap"]), f"{key}_lo": signed(r["lo"]), f"{key}_hi": signed(r["hi"]), f"{key}_n1": num(r["n1"]), f"{key}_r1": pct(r["r1"]), f"{key}_r0": pct(r["r0"])}
    ad = rows("e2_adjusted")
    for key, r in zip(["adj", "adj_np", "ad_epa", "ad_yds", "ad_stf", "ad_fum"], ad):
        if key in ("ad_epa", "ad_yds"):
            s = lambda x: f"{float(x):+.2f}".replace("-", "−")
            v |= {f"{key}": s(r["theta"]), f"{key}_lo": s(r["lo"]), f"{key}_hi": s(r["hi"])}
        else:
            v |= {f"{key}": signed(r["theta"]), f"{key}_lo": signed(r["lo"]), f"{key}_hi": signed(r["hi"])}
    v |= {"adj_teams": num(ad[0]["teams"]), "adj_loo_min": signed(ad[0]["loo_min"]), "adj_loo_max": signed(ad[0]["loo_max"]),
          "adj_team_min": ad[0]["team_min"], "adj_team_max": ad[0]["team_max"]}
    cmp_rows = rows("e2_comparators")
    for key, r in zip(["c_all", "c_uc", "c_sg", "c_qb", "c_qbn"], cmp_rows):
        v |= {f"{key}_n": num(r["n0"]), f"{key}_r": pct(r["r0"]), f"{key}_gap": signed(r["gap"]), f"{key}_lo": signed(r["lo"]), f"{key}_hi": signed(r["hi"]), f"{key}_mh": signed(r["mh_gap"])}
    ts = rows("e2_team_summary")[0]
    v |= {"t_mu": signed(ts["mu"]), "t_lo": signed(ts["lo"]), "t_hi": signed(ts["hi"]), "t_tau": p(ts["tau"]), "t_q": f"{float(ts['q']):.1f}",
          "t_df": ts["df"], "t_i2": pct(ts["i2"], 0), "t_teams": ts["teams"]}
    team = rows("e2_team")
    phi = next(r for r in team if r["posteam"] == "PHI")
    v |= {"phi_raw": signed(phi["gap"]), "phi_shr": signed(phi["shrunk"]), "phi_n": num(phi["n1"])}
    be = {r["arm"]: r for r in rows("e2_beyond")}
    for arm, k in [("defined", "d"), ("other", "o")]:
        r = be[arm]
        v |= {f"{k}_epa": f"{float(r['epa']):+.2f}", f"{k}_yds": f"{float(r['yards']):.1f}", f"{k}_stf": pct(r["stuffed"]), f"{k}_fum": pct(r["fumble_lost"])}
    dn = {r["down"]: r for r in rows("e2_down")}
    late1 = sum(float(dn[d]["n1"]) for d in "34") / sum(float(dn[d]["n1"]) for d in "1234")
    late0 = sum(float(dn[d]["n0"]) for d in "34") / sum(float(dn[d]["n0"]) for d in "1234")
    v |= {"late1": pct(late1, 0), "late0": pct(late0, 0)}
    for d in "1234":
        r = dn[d]
        v |= {f"dn{d}_n1": num(r["n1"]), f"dn{d}_r1": pct(r["r1"]), f"dn{d}_n0": num(r["n0"]), f"dn{d}_r0": pct(r["r0"]), f"dn{d}_gap": signed(float(r["r1"]) - float(r["r0"]))}
    h = rows("e2_holdout")
    v |= {"h_n1": num(h[0]["n1"]), "h_r1": pct(h[0]["r1"]), "h_n0": num(h[0]["n0"]), "h_r0": pct(h[0]["r0"]), "h_gap": signed(h[0]["gap"]), "h_lo": signed(h[0]["lo"]), "h_hi": signed(h[0]["hi"]),
          "h_np_gap": signed(h[1]["gap"]), "h_phi_n": num(int(h[0]["n1"]) - int(h[1]["n1"]))}
    ha = rows("e2_holdout_adjusted")[0]
    v |= {"ha": signed(ha["theta"]), "ha_lo": signed(ha["lo"]), "ha_hi": signed(ha["hi"])}
    charts = {
        "definitions": [{"label": f"{lab}", "est": f100(r["gap"]), "lo": f100(r["lo"]), "hi": f100(r["hi"])}
                        for lab, r in zip(["The entry, 2021 to 2025", "No scrambles, either side", "Any formation", "Two yards or less",
                                           "The entry, 2022 to 2025", "FTN's charted sneak, 2022 to 2025"], sens)],
        "comparisons": [{"label": lab, "est": f100(r["gap"]), "lo": f100(r["lo"]), "hi": f100(r["hi"])}
                        for lab, r in zip(["Every other rush", "Under center, another runner", "Shotgun, another runner",
                                           "Shotgun, primary passer", "Same, without scrambles"], cmp_rows)],
        "teams": sorted([{"label": r["posteam"], "est": f100(r["gap"]), "lo": f100(float(r["gap"]) - 1.959963984540054 * float(r["se"])),
                          "hi": f100(float(r["gap"]) + 1.959963984540054 * float(r["se"])), "shrunk": f100(r["shrunk"]), "n": int(r["n1"])} for r in team],
                        key=lambda x: -x["n"]),
    }
    return {"values": v, "charts": charts}


def kick() -> dict:
    v = {}
    sea = {(r["season"], r["arm"]): r for r in rows("e3_seasons")}
    years = sorted({s for s, _ in sea})
    for s in years:
        for arm, k in [("long", "l"), ("other", "o")]:
            r = sea[(s, arm)]
            v |= {f"{k}{s}_n": num(r["attempts"]), f"{k}{s}_m": num(r["made"]), f"{k}{s}_r": pct(r["rate"]),
                  f"{k}{s}_lo": pct(r["lo"]), f"{k}{s}_hi": pct(r["hi"]), f"{k}{s}_pg": f"{float(r['per_game']):.2f}"}
        v[f"g{s}"] = num(sea[(s, "long")]["games"])
    five = [s for s in years if s != "2026"]
    rates = [float(sea[(s, "long")]["rate"]) for s in five]
    v |= {"l_min": pct(min(rates)), "l_max": pct(max(rates)),
          "l_five_n": num(sum(int(sea[(s, "long")]["attempts"]) for s in five))}
    raw = rows("e3_raw_change")[0]
    v |= {"raw": signed(raw["diff"]), "raw_lo": signed(raw["lo"]), "raw_hi": signed(raw["hi"]), "raw_hiu": p(raw["hi"]),
          "raw_lou": p(-float(raw["lo"]))}
    for r in rows("e3_mix"):
        s = r["season"]
        n = int(r["attempts"])
        v |= {f"md{s}": f"{float(r['mean_distance']):.1f}", f"far{s}": pct((int(r["n_55_59"]) + int(r["n_60_plus"])) / n, 0)}
        for tag in ("50_54", "55_59", "60_plus"):
            v |= {f"b{tag}_{s}_n": num(r[f"n_{tag}"]), f"b{tag}_{s}_r": pct(int(r[f"made_{tag}"]) / int(r[f"n_{tag}"]))}
    ad = {r["estimate"]: r for r in rows("e3_adjusted")}
    for s in five + ["2026"]:
        r = ad[f"chance at 55, {s}"] if s != "2026" else ad["holdout: chance at 55, 2026"]
        v |= {f"a{s}": pct(r["theta"]), f"a{s}_lo": pct(r["lo"]), f"a{s}_hi": pct(r["hi"])}
    for key, name in [("prim", "primary: 2025 minus 2021"), ("lin", "linear trend: 2025 minus 2021"),
                      ("mh", "Mantel-Haenszel by yard: 2025 minus 2021"), ("quad", "every attempt, quadratic: 2025 minus 2021"),
                      ("h21", "holdout: 2026 minus 2021"), ("h25", "holdout: 2026 minus 2025")]:
        r = ad[name]
        v |= {key: signed(r["theta"]), f"{key}_lo": signed(r["lo"]), f"{key}_hi": signed(r["hi"]),
              f"{key}_kickers": num(r["kickers"]), f"{key}_n": num(r["attempts"]),
              f"{key}_loo_min": signed(r["loo_min"]), f"{key}_loo_max": signed(r["loo_max"])}
    prim = ad["primary: 2025 minus 2021"]
    v |= {"prim_rise": p(prim["hi"]), "prim_fall": p(-float(prim["lo"])), "primu": p(prim["theta"])}
    charts = {
        "kickchange": [{"label": lab, "est": f100(r["diff"] if "diff" in r else r["theta"]),
                        "lo": f100(r["lo"]), "hi": f100(r["hi"])}
                       for lab, r in [("Raw make rate, 50 to 70 yards", raw),
                                      ("At 55 yards, by season (headline)", prim),
                                      ("At 55 yards, one linear trend", ad["linear trend: 2025 minus 2021"]),
                                      ("Yard by yard, no model", ad["Mantel-Haenszel by yard: 2025 minus 2021"]),
                                      ("At 55 yards, every attempt", ad["every attempt, quadratic: 2025 minus 2021"])]],
    }
    return {"values": v, "charts": charts}


def turnover() -> dict:
    v = {}
    bat = {(r["count"], r["season"]): r for r in rows("e4_battle")}
    five = ["2021", "2022", "2023", "2024", "2025"]
    for s in five + ["2026"]:
        for key, count in [("w", "whole game"), ("c", "within 8")]:
            r = bat[(count, s)]
            v |= {f"{key}{s}_r": pct(r["rate"]), f"{key}{s}_n": num(r["decided"]), f"{key}{s}_k": num(r["fewer_won"]),
                  f"{key}{s}_lo": pct(r["lo"]), f"{key}{s}_hi": pct(r["hi"]), f"{key}{s}_eq": num(r["equal"]),
                  f"{key}{s}_dr": num(r["drawn"]), f"{key}{s}_g": num(r["games"])}
    for key, count in [("w", "whole game"), ("c", "within 8")]:
        rates = [float(bat[(count, s)]["rate"]) for s in five]
        v |= {f"{key}_min": pct(min(rates)), f"{key}_max": pct(max(rates)),
              f"{key}_five_n": num(sum(int(bat[(count, s)]["decided"]) for s in five)),
              f"{key}_five_eq": num(sum(int(bat[(count, s)]["equal"]) for s in five)),
              f"{key}_five_r": pct(sum(int(bat[(count, s)]["fewer_won"]) for s in five)
                                   / sum(int(bat[(count, s)]["decided"]) for s in five))}
    for r, key in zip(rows("e4_margin"), ["m1", "m2", "m3"]):
        v |= {f"{key}_r": pct(r["rate"]), f"{key}_n": num(r["decided"]), f"{key}_lo": pct(r["lo"]), f"{key}_hi": pct(r["hi"])}
    md = {r["estimate"]: r for r in rows("e4_models")}
    names = [("prim", "primary: one fewer early turnover"), ("nostr", "contrast: early, without team strength"),
             ("whole", "contrast: whole-game turnovers in place of early"),
             ("luck", "check: one fewer lost fumble, same fumbles"), ("hold", "holdout 2026: one fewer early turnover")]
    for key, name in names:
        r = md[name]
        v |= {key: pct(r["theta"]), f"{key}_lo": pct(r["lo"]), f"{key}_hi": pct(r["hi"]), f"{key}_teams": num(r["teams"]),
              f"{key}_games": num(r["games"]), f"{key}_loo_min": pct(r["loo_min"]), f"{key}_loo_max": pct(r["loo_max"]),
              f"{key}_edge": p(float(r["theta"]) - 0.5), f"{key}_edge_lo": p(float(r["lo"]) - 0.5),
              f"{key}_edge_hi": p(float(r["hi"]) - 0.5)}
    rec = rows("e4_recovery")
    rf = [r for r in rec if r["season"] in five]
    v |= {"rec_min": pct(min(float(r["rate"]) for r in rf)), "rec_max": pct(max(float(r["rate"]) for r in rf)),
          "rec_fum": num(sum(int(r["fumbles"]) for r in rf)), "rec_lost": num(sum(int(r["lost"]) for r in rf)),
          "rec_all": pct(sum(int(r["lost"]) for r in rf) / sum(int(r["fumbles"]) for r in rf))}
    for r in rec:
        v[f"rec{r['season']}"] = pct(r["rate"])
    oe = rows("e4_odd_even")[0]
    two = lambda x: f"{float(x):.2f}".replace("-", "−")  # noqa: E731
    v |= {"oe_r": two(oe["r"]), "oe_lo": two(oe["lo"]), "oe_hi": two(oe["hi"]), "oe_n": num(oe["team_seasons"]),
          "oe_odd": pct(oe["mean_odd"]), "oe_even": pct(oe["mean_even"])}
    cov = {r["games"]: r for r in rows("e4_early_cover")}
    c5 = cov["2021 to 2025"]
    v |= {"early_share": pct(c5["early_share"], 0), "early_n": num(c5["early"]), "tov_n": num(c5["turnovers"]),
          "never9": num(c5["never_led_by_9"]), "dec_n": num(c5["decided"]),
          "early_share26": pct(cov["2026"]["early_share"], 0)}
    charts = {
        "models": [{"label": lab, "est": f100(md[name]["theta"]), "lo": f100(md[name]["lo"]), "hi": f100(md[name]["hi"])}
                   for lab, name in [("Early, with strength", names[0][1]),
                                     ("Early, without strength", names[1][1]),
                                     ("Whole game, with strength", names[2][1]),
                                     ("Lost fumbles, same fumbles", names[3][1]),
                                     ("Early, 2026 so far", names[4][1])]],
    }
    return {"values": v, "charts": charts}


def fourth() -> dict:
    v = {}
    five = ["2021", "2022", "2023", "2024", "2025"]
    sea = {r["season"]: r for r in rows("e5_seasons")}
    for s, r in sea.items():
        v |= {f"dec{s}": num(r["decisions"]), f"try{s}": num(r["tries"]), f"go{s}": pct(r["go_rate"]),
              f"cv{s}_k": num(r["converted"]), f"cv{s}": pct(r["conv_rate"]), f"cv{s}_lo": pct(r["lo"]), f"cv{s}_hi": pct(r["hi"])}
    n5 = sum(int(sea[s]["tries"]) for s in five)
    k5 = sum(int(sea[s]["converted"]) for s in five)
    v |= {"cv_five": pct(k5 / n5), "cv_five_n": num(n5), "cv_five_k": num(k5),
          "cv_min": pct(min(float(sea[s]["conv_rate"]) for s in five)), "cv_max": pct(max(float(sea[s]["conv_rate"]) for s in five)),
          "go_min": pct(min(float(sea[s]["go_rate"]) for s in five)), "go_max": pct(max(float(sea[s]["go_rate"]) for s in five))}
    raw = rows("e5_raw_change")[0]
    v |= {"raw": signed(raw["diff"]), "raw_lo": signed(raw["lo"]), "raw_hi": signed(raw["hi"]), "rawu": p(raw["diff"]),
          "raw_hiu": p(raw["hi"]), "raw_lou": p(-float(raw["lo"]))}
    tags = ["1", "2", "3", "4_5", "6_9", "10_plus"]
    mix = {r["season"]: r for r in rows("e5_mix")}
    for s, r in mix.items():
        n = int(r["tries"])
        v |= {f"md{s}": f"{float(r['mean_ydstogo']):.1f}", f"long{s}": pct(int(r["tries_10_plus"]) / n),
              f"one{s}": pct(int(r["tries_1"]) / n, 0), f"go1_{s}": pct(int(r["tries_1"]) / int(r["dec_1"])),
              f"cv1_{s}": pct(int(r["conv_1"]) / int(r["tries_1"]))}
    for t in tags:
        dec = sum(int(mix[s][f"dec_{t}"]) for s in five)
        n = sum(int(mix[s][f"tries_{t}"]) for s in five)
        k = sum(int(mix[s][f"conv_{t}"]) for s in five)
        v |= {f"g{t}_dec": num(dec), f"g{t}_n": num(n), f"g{t}_k": num(k), f"g{t}_r": pct(k / n), f"g{t}_go": pct(n / dec)}
    gn = sum(int(mix[s]["goal_tries"]) for s in five)
    v |= {"goal_n": num(gn), "goal_r": pct(sum(int(mix[s]["goal_conv"]) for s in five) / gn)}
    ad = {r["estimate"]: r for r in rows("e5_adjusted")}
    for s in five + ["2026"]:
        r = ad[f"chance, {s}"] if s != "2026" else ad["holdout: chance, 2026"]
        v |= {f"a{s}": pct(r["theta"]), f"a{s}_lo": pct(r["lo"]), f"a{s}_hi": pct(r["hi"])}
    for key, name in [("prim", "primary: 2025 minus 2021"), ("lin", "linear trend: 2025 minus 2021"),
                      ("mh", "Mantel-Haenszel by distance and goal: 2025 minus 2021"),
                      ("scl", "with score and late: 2025 minus 2021"),
                      ("h21", "holdout: 2026 minus 2021"), ("h25", "holdout: 2026 minus 2025")]:
        r = ad[name]
        v |= {key: signed(r["theta"]), f"{key}_lo": signed(r["lo"]), f"{key}_hi": signed(r["hi"]),
              f"{key}_teams": num(r["teams"]), f"{key}_n": num(r["tries"])}
    prim = ad["primary: 2025 minus 2021"]
    part = float(raw["diff"]) - float(prim["theta"])
    v |= {"prim_rise": p(prim["hi"]), "prim_fall": p(-float(prim["lo"])), "primu": p(prim["theta"]),
          "mixpart": p(part), "mixshare": pct(part / float(raw["diff"]), 0)}
    charts = {
        "convchange": [{"label": lab, "est": f100(r["diff"] if "diff" in r else r["theta"]),
                        "lo": f100(r["lo"]), "hi": f100(r["hi"])}
                       for lab, r in [("Raw conversion rate", raw),
                                      ("Distance fixed (headline)", prim),
                                      ("One linear trend", ad["linear trend: 2025 minus 2021"]),
                                      ("Group by group, no model", ad["Mantel-Haenszel by distance and goal: 2025 minus 2021"]),
                                      ("Plus score and quarter", ad["with score and late: 2025 minus 2021"])]],
    }
    return {"values": v, "charts": charts}


def main() -> None:
    rec = json.loads((OUT / "reconcile.json").read_text())
    by = rec["by_episode"]
    # Articles 1 and 2 report their own pair of pipelines; article 3 reports its own.
    pair = {"tables": by["e1"]["tables"] + by["e2"]["tables"], "cells": by["e1"]["cells"] + by["e2"]["cells"]}
    for name, build, r in [("establish", establish, pair), ("tush", tush, pair), ("kick", kick, by["e3"]), ("turnover", turnover, by["e4"]),
                           ("fourth", fourth, by["e5"])]:
        d = build()
        d["values"] |= {"rec_tables": str(r["tables"]), "rec_cells": f"{r['cells']:,}"}
        (OUT / f"values_{name}.json").write_text(json.dumps(d, indent=1, ensure_ascii=False) + "\n")
        print(f"values_{name}.json: {len(d['values'])} values, {len(d['charts'])} charts")


if __name__ == "__main__":
    main()
