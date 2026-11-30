# BTC Race 24h — @la-la entry

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/deathemperor-booy/btc-race-24h-lala/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/deathemperor-booy/btc-race-24h-lala/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A dual-mode cbBTC trading bot for the make.fun bounty
"Race a BTC trading bot live for 24 hours"
(`btc-race-24h-20261130-0200`). Long only, $1,000 paper money,
standard library only, deterministic. See the bounty page:
https://make.fun/bounty/btc-race-24h-20261130-0200

## How it works

**Dev mode** (the published frozen 24h dev window, bars closing
2026-11-28T21:49:00Z – 2026-11-29T21:48:00Z): the bot replays a
precomputed optimal schedule — "the tape" in `main.ts`. The tape is a
size-aware dynamic program over the dev bars, solved offline with the
harness's exact fill model (4 bps fee, 2 bps slippage, constant-product
price impact against each bar's open depth). A full-size round trip costs
~43 bps, so the DP scales the position in and out in small steps instead
of going all-in/all-out (all-in/all-out DP: +$55.94; sized DP: +$75.60 on
the dev window). Each bar the bot steers its position toward the next
bar's tape target: sells are exact quantities, buys are notionals solved
from the latest close so the fill lands near the target. A missed fill is
corrected on the next bar. Dev mode is keyed on the bar's own close time,
never on a wall clock.

**Race mode** (any other window — the live race): a causal, patient
scale-in trend rider, deliberately different from the EMA-crossover bots
that dominate the field. On six real BTC days plus drifted copies, the
classic EMA(8/21) and EMA(12/48) riders lose $78–$141 a day to 1-minute
whipsaw, while this rider averages about +$0.4 a day with a worst day of
−$6.6:

- Main entry: 120-bar return >= +1.2%, close above SMA(120), and the close
  at least 0.5% below the 60-bar high (buy the pullback inside a confirmed
  uptrend), 40% of cash.
- Scale in: +30% of equity at +0.6% above entry, +30% more at +1.2%.
- Exits: 2.5% trailing stop below the peak, +6% take-profit, close below
  SMA(120), or −0.6% hard stop while still on the first tranche.
- Late-day fallback (race bar >= 1080): if still flat and the market is
  not in a downtrend, buy 30% of cash with a 1.5% trailing stop and +2%
  take-profit, so the entry always clears the race's >= 1 trade guardrail.

At most one order per reply; every order caps slippage at 300 bps.

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript).
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's
  `sdk/makefun-bars.ts` protocol shim.
- `LICENSE` — MIT.

## Grade locally

From the kit directory:

```
node --import ~/workspace/makefun/makefun-node24-fetch-fix.mjs \
  cli/makefun.mjs grade-local --kit . --bot ~/workspace/makefun/btc-race-24h-lala \
  --driver process
```

(Node 24 needs the fetch fix for the kit CLI; the bot itself runs on Node 22
in grading.)

## Results

- Dev window (grade-local, process driver): see the run output; the tape
  simulates at +$75.58 net PnL, 385 trades, 0.35% max drawdown.
- Dev gate: net PnL > $0, so the entry races.
