# Article 5 in R: the same tables as python/09_fourth.py, from the same prepared file.
# Run from the analysis folder: Rscript R/fourth.R
source("R/functions.R")
library(data.table)
SEASONS <- 2021:2025
HOLDOUT <- 2026
GROUPS <- list(c("1", 1, 1), c("2", 2, 2), c("3", 3, 3), c("4_5", 4, 5), c("6_9", 6, 9), c("10_plus", 10, 99))
GNAMES <- sapply(GROUPS, `[`, 1)
LEAD <- 9

d <- fread("data/e5_decisions.csv", na.strings = "")
d[, tried := play_type %in% c("run", "pass")]
d[, conv := as.integer(!is.na(fourth_down_converted) & fourth_down_converted == 1)]
d[, grp := NA_character_]
for (g in GROUPS) d[ydstogo >= as.numeric(g[2]) & ydstogo <= as.numeric(g[3]), grp := g[1]]
d[, `:=`(trail = as.numeric(score_differential <= -LEAD), lead = as.numeric(score_differential >= LEAD),
         late = as.numeric(qtr >= 4))]

seasons_tab <- rbindlist(lapply(c(SEASONS, HOLDOUT), function(s) {
  a <- d[season == s]; t <- a[tried == TRUE]
  n <- nrow(t); k <- sum(t$conv); w <- wilson(k, n)
  data.table(season = s, decisions = nrow(a), tries = n, go_rate = n / nrow(a), converted = k, conv_rate = k / n,
             lo = w[1], hi = w[2])
}))
write_out(seasons_tab, "output/e5_seasons_r.csv")

tries <- d[tried == TRUE]
five <- tries[season %in% SEASONS]
a <- five[season == 2025]; b <- five[season == 2021]
nc <- newcombe(sum(a$conv), nrow(a), sum(b$conv), nrow(b))
write_out(data.table(n1 = nrow(a), k1 = sum(a$conv), n0 = nrow(b), k0 = sum(b$conv), diff = nc[1], lo = nc[2], hi = nc[3]),
          "output/e5_raw_change_r.csv")

mix <- rbindlist(lapply(c(SEASONS, HOLDOUT), function(s) {
  a <- d[season == s]; t <- a[tried == TRUE]
  row <- data.table(season = s, tries = nrow(t), mean_ydstogo = sum(t$ydstogo) / nrow(t),
                    goal_tries = sum(t$goal_to_go), goal_conv = sum(t[goal_to_go == 1]$conv))
  for (nm in GNAMES) {
    g <- a[grp == nm]; gt <- g[tried == TRUE]
    row[[paste0("dec_", nm)]] <- nrow(g)
    row[[paste0("tries_", nm)]] <- nrow(gt)
    row[[paste0("conv_", nm)]] <- sum(gt$conv)
  }
  row
}))
write_out(mix, "output/e5_mix_r.csv")

# ---------------------------------------------------------------- models
covariates <- function(t, extra = FALSE) {
  Z <- cbind(sapply(GNAMES[-1], function(nm) as.numeric(t$grp == nm)), as.numeric(t$goal_to_go))
  if (extra) Z <- cbind(Z, t$trail, t$lead, t$late)
  Z
}
chances <- function(t, seasons, extra = FALSE) {
  Z <- covariates(t, extra)
  X <- cbind(1, sapply(seasons[-1], function(s) as.numeric(t$season == s)), Z)
  b <- logistic_fit(X, as.numeric(t$conv))$b
  ref <- t$season %in% SEASONS
  base <- drop(Z[ref, , drop = FALSE] %*% b[(length(seasons) + 1):length(b)])
  shift <- b[1] + c(0, b[2:length(seasons)])
  setNames(sapply(shift, function(sh) mean(plogis(base + sh))), seasons)
}
trend_change <- function(t) {
  Z <- covariates(t)
  X <- cbind(1, t$season - 2023, Z)
  b <- logistic_fit(X, as.numeric(t$conv))$b
  base <- drop(Z %*% b[3:length(b)])
  at <- function(yr) mean(plogis(base + b[1] + b[2] * (yr - 2023)))
  at(2025) - at(2021)
}
mh_change <- function(t) {
  rows <- rbindlist(lapply(GNAMES, function(nm) rbindlist(lapply(0:1, function(goal) {
    cell <- t[grp == nm & goal_to_go == goal]
    a <- cell[season == 2025]; b <- cell[season == 2021]
    data.table(n1 = nrow(a), m1 = if (nrow(a)) sum(a$conv) / nrow(a) else 0,
               n0 = nrow(b), m0 = if (nrow(b)) sum(b$conv) / nrow(b) else 0)
  }))))
  mh_rd(rows$n1, rows$m1, rows$n0, rows$m0)
}
with_jackknife <- function(label, t, f) {
  full <- f(t)
  teams <- sort(unique(t$posteam), method = "radix")
  loo <- sapply(teams, function(tm) f(t[posteam != tm]))
  j <- jackknife(full, loo)
  data.table(estimate = label, theta = full, se = j[1], lo = j[2], hi = j[3], teams = length(teams),
             tries = nrow(t), loo_min = min(loo), loo_max = max(loo))
}

d25 <- function(cc) cc[["2025"]] - cc[["2021"]]
per <- lapply(SEASONS, function(s) with_jackknife(sprintf("chance, %d", s), five,
                                                    function(t) chances(t, SEASONS)[[as.character(s)]]))
diffs <- list(
  with_jackknife("primary: 2025 minus 2021", five, function(t) d25(chances(t, SEASONS))),
  with_jackknife("linear trend: 2025 minus 2021", five, trend_change),
  with_jackknife("Mantel-Haenszel by distance and goal: 2025 minus 2021", five, mh_change),
  with_jackknife("with score and late: 2025 minus 2021", five, function(t) d25(chances(t, SEASONS, TRUE)))
)
s6 <- c(SEASONS, HOLDOUT)
six <- tries[season %in% s6]
hold <- list(
  with_jackknife("holdout: chance, 2026", six, function(t) chances(t, s6)[["2026"]]),
  with_jackknife("holdout: 2026 minus 2021", six, function(t) { cc <- chances(t, s6); cc[["2026"]] - cc[["2021"]] }),
  with_jackknife("holdout: 2026 minus 2025", six, function(t) { cc <- chances(t, s6); cc[["2026"]] - cc[["2025"]] })
)
write_out(rbindlist(c(per, diffs, hold)), "output/e5_adjusted_r.csv")
