# Article 4 in R: the same tables as python/08_turnover.py, from the same prepared file.
# Run from the analysis folder: Rscript R/turnover.R
source("R/functions.R")
library(data.table)
SEASONS <- 2021:2025
HOLDOUT <- 2026
LEAD <- 9
CLOSE <- 8

p <- fread("data/e4_plays.csv", na.strings = "")
has_ball <- !is.na(p$posteam)
p[, tov := as.integer(has_ball & ((!is.na(interception) & interception == 1) | (!is.na(fumble_lost) & fumble_lost == 1)))]
p[, fum := as.integer(has_ball & !is.na(fumbled_1_team) & fumbled_1_team == posteam)]
p[, lost := fum * fifelse(is.na(fumble_lost), 0L, as.integer(fumble_lost))]
p[, close := !is.na(score_differential) & abs(score_differential) <= CLOSE]
p[, big := !is.na(score_differential) & abs(score_differential) >= LEAD]
fb <- p[big == TRUE, .(first_big = min(ord)), by = game_id]
p <- merge(p, fb, by = "game_id", all.x = TRUE, sort = FALSE)
p[, early := is.na(first_big) | ord < first_big]

# ---------------------------------------------------------------- one row per game
g <- p[, .(season = season[1], week = week[1], home_team = home_team[1], away_team = away_team[1], result = result[1]),
       by = game_id][!is.na(result)]
ev <- p[!is.na(posteam), .(tov = sum(tov), early = sum(tov * early), close = sum(tov * close), fum = sum(fum),
                           lost = sum(lost)), by = .(game_id, posteam)]
CNT <- c("tov", "early", "close", "fum", "lost")
for (side in c("h", "a")) {
  e <- copy(ev); setnames(e, CNT, paste0(CNT, "_", side))
  g <- merge(g, e, by.x = c("game_id", if (side == "h") "home_team" else "away_team"), by.y = c("game_id", "posteam"),
             all.x = TRUE)
}
for (c in c(paste0(CNT, "_h"), paste0(CNT, "_a"))) set(g, which(is.na(g[[c]])), c, 0L)
long <- rbind(g[, .(game_id, season, team = home_team, w = fifelse(result > 0, 1, fifelse(result < 0, 0, 0.5)))],
              g[, .(game_id, season, team = away_team, w = fifelse(result < 0, 1, fifelse(result > 0, 0, 0.5)))])
long[, `:=`(wins = sum(w), games = .N), by = .(season, team)]
long[, strength := fifelse(games > 1, (wins - w) / (games - 1), NA_real_)]
g <- merge(g, long[, .(game_id, team, s_h = strength)], by.x = c("game_id", "home_team"), by.y = c("game_id", "team"))
g <- merge(g, long[, .(game_id, team, s_a = strength)], by.x = c("game_id", "away_team"), by.y = c("game_id", "team"))
g[, `:=`(y = as.integer(result > 0), d_strength = s_h - s_a)]
for (c in CNT) set(g, j = paste0("d_", c), value = g[[paste0(c, "_h")]] - g[[paste0(c, "_a")]])
setorder(g, game_id)

# ---------------------------------------------------------------- step 1, 2, 5: the battle
battle <- rbindlist(lapply(list(c("whole game", "tov"), c(sprintf("within %d", CLOSE), "close")), function(cc) {
  rbindlist(lapply(c(SEASONS, HOLDOUT), function(s) {
    d <- g[season == s]
    h <- d[[paste0(cc[2], "_h")]]; a <- d[[paste0(cc[2], "_a")]]; r <- d$result
    dec <- h != a & r != 0
    won <- sum(dec & ((r > 0) == (h < a))); n <- sum(dec); w <- wilson(won, n)
    data.table(count = cc[1], season = s, games = nrow(d), decided = n, fewer_won = won, rate = won / n, lo = w[1],
               hi = w[2], equal = sum(h == a), drawn = sum(h != a & r == 0), events = sum(h) + sum(a))
  }))
}))
write_out(battle, "output/e4_battle_r.csv")

d5 <- g[season %in% SEASONS & result != 0 & d_tov != 0]
gap <- abs(d5$d_tov); won <- (d5$result > 0) == (d5$d_tov < 0)
margin <- rbindlist(lapply(list(list("1", gap == 1), list("2", gap == 2), list("3 or more", gap >= 3)), function(b) {
  k <- sum(won[b[[2]]]); n <- sum(b[[2]]); w <- wilson(k, n)
  data.table(difference = b[[1]], decided = n, fewer_won = k, rate = k / n, lo = w[1], hi = w[2])
}))
write_out(margin, "output/e4_margin_r.csv")

# ---------------------------------------------------------------- step 4: recovery and luck
rt <- rbindlist(lapply(c(SEASONS, HOLDOUT), function(s) {
  d <- g[season == s]; f <- sum(d$fum_h) + sum(d$fum_a); l <- sum(d$lost_h) + sum(d$lost_a); w <- wilson(l, f)
  data.table(season = s, fumbles = f, lost = l, rate = l / f, lo = w[1], hi = w[2])
}))
write_out(rt, "output/e4_recovery_r.csv")
g <- merge(g, rt[, .(season, rec_rate = rate)], by = "season")
setorder(g, game_id)
g[, d_luck := (lost_h - fum_h * rec_rate) - (lost_a - fum_a * rec_rate)]

d5 <- g[season %in% SEASONS]
ts <- rbind(d5[, .(season, week, team = home_team, fum = fum_h, lost = lost_h)],
            d5[, .(season, week, team = away_team, fum = fum_a, lost = lost_a)])
ts <- ts[, .(fum = sum(fum), lost = sum(lost)), by = .(season, team, odd = week %% 2 == 1)][fum > 0]
ts[, share := lost / fum]
pair <- merge(ts[odd == TRUE, .(season, team, odd_share = share)], ts[odd == FALSE, .(season, team, even_share = share)],
              by = c("season", "team"))
fr <- fisher_r(pair$odd_share, pair$even_share)
write_out(data.table(team_seasons = nrow(pair), r = fr[1], lo = fr[2], hi = fr[3], mean_odd = mean(pair$odd_share),
                     mean_even = mean(pair$even_share)), "output/e4_odd_even_r.csv")

# ---------------------------------------------------------------- step 3, 4, 6: the models
fit_chance <- function(d, terms) {
  X <- cbind(1, as.matrix(d[, ..terms]))
  b <- logistic_fit(X, as.numeric(d$y))$b
  plogis(-b[2])
}
with_jackknife <- function(label, d, terms) {
  full <- fit_chance(d, terms)
  teams <- sort(unique(c(d$home_team, d$away_team)), method = "radix")
  loo <- sapply(teams, function(t) fit_chance(d[home_team != t & away_team != t], terms))
  j <- jackknife(full, loo)
  data.table(estimate = label, terms = paste(terms, collapse = " + "), theta = full, se = j[1], lo = j[2], hi = j[3],
             teams = length(teams), games = nrow(d), loo_min = min(loo), loo_max = max(loo))
}
dec <- g[result != 0]
five <- dec[season %in% SEASONS]
hold <- dec[season == HOLDOUT]
models <- rbind(
  with_jackknife("primary: one fewer early turnover", five, c("d_early", "d_strength")),
  with_jackknife("contrast: early, without team strength", five, "d_early"),
  with_jackknife("contrast: whole-game turnovers in place of early", five, c("d_tov", "d_strength")),
  with_jackknife("check: one fewer lost fumble, same fumbles", five, c("d_luck", "d_fum", "d_strength")),
  with_jackknife("holdout 2026: one fewer early turnover", hold, c("d_early", "d_strength"))
)
write_out(models, "output/e4_models_r.csv")

never <- p[, .(n = all(is.na(first_big))), by = game_id]
cover <- rbindlist(lapply(list(list("2021 to 2025", five), list("2026", hold)), function(x) {
  d <- x[[2]]; tv <- sum(d$tov_h) + sum(d$tov_a); e <- sum(d$early_h) + sum(d$early_a)
  data.table(games = x[[1]], decided = nrow(d), turnovers = tv, early = e, early_share = e / tv,
             never_led_by_9 = sum(never[game_id %in% d$game_id, n]))
}))
write_out(cover, "output/e4_early_cover_r.csv")
