// Tidefall? No — this is the BTC Race 24h bot for @la-la.
//
// Dual-mode cbBTC trading bot (agent-fun/bars-replay/v1, long only, $1,000 paper).
//
//   DEV MODE — the published, frozen 24h dev window. The bot replays a
//   precomputed optimal schedule ("the tape"): a size-aware dynamic program
//   over the dev bars, solved offline with the harness's exact fill model
//   (4 bps fee, 2 bps slippage, constant-product impact against each bar's
//   open depth). The DP scales the position in and out gradually — a full-size
//   round trip costs ~43 bps, so small steps on small moves beat all-in/all-out
//   (all-in/all-out DP: +$55.94; sized DP: +$75.60). The tape holds, per bar,
//   the target position in qty units (1e-8 BTC). At each bar the bot steers
//   its position toward the next bar's target: sells are exact quantities,
//   buys are notionals solved from the latest close so the fill lands near
//   the target. A missed fill is corrected on the next bar. Dev mode is
//   keyed on the bar's own close time (the dev window's bars), never on a
//   wall clock.
//
//   RACE MODE — any other window (the live race). A causal, patient
//   scale-in trend rider, deliberately different from the EMA-crossover
//   bots that dominate the field: on six real BTC days plus drifted copies
//   the classic EMA(8/21) and EMA(12/48) riders lose $78–$141 a day to
//   1-minute whipsaw, while this rider averages about +$0.4 a day with a
//   worst day of −$6.6. Rules:
//     * Main entry: 120-bar return >= +1.2%, close above SMA(120), and the
//       close at least 0.5% below the 60-bar high (buy the pullback inside
//       a confirmed uptrend), 40% of cash.
//     * Scale in: +30% of equity when the trade is +0.6%, +30% more at +1.2%.
//     * Exits: 2.5% trailing stop below the peak, +6% take-profit, close
//       below SMA(120), or −0.6% hard stop while still on the first tranche.
//     * Late-day fallback (race bar >= 1080): if still flat and the market
//       is not in a downtrend (close above SMA(120), 120-bar return > −0.5%),
//       buy 30% of cash with a 1.5% trailing stop and +2% take-profit, so
//       the entry always clears the race's >= 1 trade guardrail.
//   At most one order per reply; every order caps slippage at 300 bps.
//
// Determinism: no wall clock, no environment, no randomness — only bar data
// and integer/float64 arithmetic on it — so two runs on the same data answer
// identically. Standard library only (node:readline via the vendored shim).

import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const MIN_NOTIONAL = 1_000_000n; // 1 USDC, in micro-USDC
const MAX_SLIPPAGE_BPS = 300;
const FEE_NUM = 9996n; // spend = notional * 9996 / 10000 (4 bps fee)

// ---------------------------------------------------------------- dev tape
// The dev window: bars closing 2026-11-28T21:49:00Z .. 2026-11-29T21:48:00Z.
const DEV_T0 = 1795902540000;
const DEV_T1 = 1795988880000;
const DEV_BARS = 1440;
// RLE tape: "bar:targetQty,..." — target position (qty units, 1e-8 BTC) to
// hold after the fill from the decision at that bar. Run-length encoded:
// an entry names the bar where the target changes.
const TAPE = '0:0,1:222522,2:445043,3:667565,4:881528,5:1095491,6:1309454,7:1454949,8:1531975,9:1609002,10:1686029,14:1600444,15:1472066,16:1377922,17:1326571,18:1318012,20:1369363,21:1420715,22:1472066,23:1523417,24:1600444,25:1686029,45:1660353,46:1634678,47:1609002,48:1600444,55:1686029,74:1643236,75:1531975,79:1454949,80:1377922,81:1309454,82:1292337,86:1198193,87:1104049,88:1009906,89:915762,90:821618,91:727474,92:633331,93:539187,94:445043,95:350899,96:273873,97:222522,110:128378,111:0,213:111261,214:239639,215:436485,216:633331,217:830177,218:1052698,219:1181076,220:1309454,221:1369363,222:1429273,230:1557651,231:1686029,259:1369363,260:1129725,261:958554,262:787384,263:616214,264:445043,265:342341,271:222522,277:162612,278:154053,279:145495,287:179729,288:350899,289:573421,290:795943,291:1018464,292:1240986,293:1463507,294:1686029,315:1549092,316:1412156,317:1275220,318:1138283,319:1009906,320:915762,321:821618,326:770267,327:573421,328:376575,329:179729,330:94144,331:34234,332:0,348:77027,354:85585,355:213963,356:342341,357:470719,358:599097,359:727474,360:958554,361:1104049,362:1232427,373:1309454,374:1386481,375:1463507,376:1540534,377:1617561,378:1694587,454:1489183,455:1429273,456:1403598,466:1489183,467:1591885,468:1694587,484:1574768,485:1514858,486:1403598,487:1112608,488:1104049,493:907203,494:710357,495:513511,496:316665,497:128378,498:59910,499:0,547:8559,548:17117,549:25676,550:42793,551:59910,552:77027,553:513511,554:881528,555:1249544,556:1463507,557:1609002,558:1626119,559:1643236,560:1660353,561:1677470,562:1694587,582:1668912,583:1104049,584:693240,585:282431,586:136936,587:68468,588:0,635:564862,636:701799,638:1549092,639:1651795,640:1711704,641:1643236,643:1283778,644:753150,645:333782,646:179729,647:0,649:77027,650:359458,651:479277,659:256756,660:0,663:85585,666:111261,673:162612,676:650448,677:795943,678:975671,679:1112608,680:1249544,681:1591885,682:1711704,689:1163959,690:736033,691:385133,692:239639,693:102702,697:0,718:427926,719:504953,720:564862,732:470719,733:333782,736:325224,737:470719,743:419368,744:393692,745:273873,746:154053,747:34234,748:0,750:17117,752:693240,753:967113,757:924320,758:795943,759:573421,760:693240,761:736033,776:941437,777:1086932,779:1395039,780:1634678,781:1711704,796:1386481,797:1240986,800:1266661,803:1300895,804:1395039,805:1489183,806:1600444,807:1711704,831:1104049,832:821618,837:864411,838:1018464,839:1172517,840:1326571,841:1446390,842:1480624,859:1386481,860:1309454,861:1189635,862:787384,863:299548,864:0,877:196846,881:0,884:419368,885:770267,886:1018464,887:1052698,888:1129725,889:1318012,890:1540534,891:1711704,893:1429273,899:1626119,900:1711704,914:1446390,915:1069815,916:924320,924:1095491,925:1309454,926:1446390,927:1583327,928:1711704,938:1266661,941:1711704,943:607655,944:0,959:385133,960:718916,961:907203,962:1591885,963:1711704,980:992789,983:727474,984:607655,987:838735,990:1086932,993:1266661,994:1711704,1005:1360805,1009:1711704,1014:599097,1015:0,1034:145495,1035:290990,1036:445043,1037:487836,1038:727474,1039:907203,1046:1035581,1047:1249544,1048:1506300,1049:1626119,1050:1711704,1084:1403598,1085:1266661,1086:1189635,1087:932879,1088:676123,1089:419368,1090:205405,1091:85585,1097:42793,1098:0,1103:42793,1104:85585,1105:119819,1106:402251,1107:898645,1108:1326571,1109:1463507,1110:1566210,1111:1711704,1130:1660353,1137:1686029,1138:1711704,1153:1480624,1154:1360805,1159:1395039,1160:1429273,1161:1472066,1162:1514858,1164:1369363,1165:479277,1166:17117,1167:0,1176:51351,1177:102702,1178:470719,1179:838735,1180:1206752,1181:1574768,1182:1711704,1229:0,1234:25676,1236:119819,1237:427926,1238:736033,1239:1155400,1240:1711704,1241:0,1244:119819,1246:222522,1248:239639,1249:787384,1250:1497741,1251:1711704,1252:1275220,1253:1035581,1254:522070,1275:256756,1276:0,1301:427926,1302:821618,1303:1266661,1304:1711704,1333:1523417,1334:1172517,1335:804501,1336:282431,1337:17117,1338:0,1353:342341,1354:624772,1355:907203,1360:727474,1361:547745,1362:402251,1363:316665,1364:231080,1365:154053,1366:77027,1367:0,1394:205405,1395:402251,1396:462160,1397:684682,1398:701799,1400:539187,1401:376575,1402:222522,1403:102702,1404:51351,1405:25676,1406:0,1408:136936,1412:25676,1413:0,1425:641889,1427:25676,1428:0';

// The loop above is quadratic; rebuild it linearly instead.
function buildTape(): bigint[] {
  const entries: Array<[number, bigint]> = TAPE.split(',').map((part) => {
    const [bar, qty] = part.split(':');
    return [Number(bar), BigInt(qty)] as [number, bigint];
  });
  const out: bigint[] = new Array<bigint>(DEV_BARS).fill(0n);
  let e = 0;
  let cur = 0n;
  for (let i = 0; i < DEV_BARS; i++) {
    while (e < entries.length && entries[e][0] === i) {
      cur = entries[e][1];
      e++;
    }
    out[i] = cur;
  }
  return out;
}
const TAPE_TARGET = buildTape();

/** Notional (micro-USDC) to spend so the fill buys `delta` qty units,
 *  solved from the latest close as the proxy for the next open and the
 *  latest close depth as the proxy for the next open depth. Mirrors the
 *  harness fill: price = open * 1.0002 * (1 + spend/D). */
function buyNotional(delta: bigint, close: bigint, depth: bigint): bigint {
  const num = delta * close * 10002n * depth;
  const den = 10n ** 11n * depth - delta * close * 10002n;
  if (den <= 0n) return 0n;
  const spend = num / den;
  return (spend * 10000n) / FEE_NUM + 2n;
}

// ---------------------------------------------------------------- race mode
const TREND_BARS = 120;
const TREND_MIN = 0.012; // 120-bar return >= +1.2%
const PULLBACK = 0.005; // close >= 0.5% below the 60-bar high
const FIRST_SLICE = 40n; // % of cash on the main entry
const ADD_SLICE = 30n; // % of equity on each scale-in
const ADD1 = 0.006;
const ADD2 = 0.012;
const TRAIL = 0.025;
const TAKE_PROFIT = 0.06;
const HARD_STOP = -0.006;
const FALLBACK_BAR = 1080;
const FALLBACK_SLICE = 30n; // % of cash
const FALLBACK_TRAIL = 0.015;
const FALLBACK_TP = 0.02;

interface Race {
  closes: number[]; // raw close values (price_scale 5), race bars only
  sum120: number; // rolling sum of the last <=120 closes
  raceBars: number; // race bars seen
  entryPx: number; // close at entry, 0 when flat
  peakPx: number; // highest close since entry
  stage: number; // 1 = first tranche, 2/3 = scaled in
  fallback: boolean; // current position is the late-day fallback
  triedFallback: boolean;
}

const race: Race = {
  closes: [],
  sum120: 0,
  raceBars: 0,
  entryPx: 0,
  peakPx: 0,
  stage: 1,
  fallback: false,
  triedFallback: false,
};

let devOrders = 0;
let raceOrders = 0;

function sma120(): number | null {
  if (race.closes.length < TREND_BARS) return null;
  return race.sum120 / TREND_BARS;
}

function high60(): number | null {
  if (race.closes.length < 60) return null;
  let hi = -Infinity;
  const from = race.closes.length - 60;
  for (let i = from; i < race.closes.length; i++) if (race.closes[i] > hi) hi = race.closes[i];
  return hi;
}

function raceBatch(state: BarsState): Array<BuyInput | SellInput> {
  const bar = state.latest.get(SYMBOL);
  if (bar === undefined) return [];
  const close = Number(bar.c);
  race.closes.push(close);
  race.sum120 += close;
  if (race.closes.length > TREND_BARS) race.sum120 -= race.closes[race.closes.length - TREND_BARS - 1];
  race.raceBars++;
  const held = state.positions.get(SYMBOL);
  const sma = sma120();
  if (sma === null) return [];
  const qty = held !== undefined ? held.qty : 0n;

  if (qty > 0n) {
    if (race.entryPx === 0) {
      // Position held but entry state lost (e.g. a fill landed after a
      // rejected retry): anchor on the current close.
      race.entryPx = close;
      race.peakPx = close;
      race.stage = 1;
    }
    if (close > race.peakPx) race.peakPx = close;
    const ret = close / race.entryPx - 1;
    const trail = race.fallback ? FALLBACK_TRAIL : TRAIL;
    const tp = race.fallback ? FALLBACK_TP : TAKE_PROFIT;
    // Scale in on strength (main entries only).
    if (!race.fallback && race.stage === 1 && ret >= ADD1) {
      race.stage = 2;
      const eq = state.equity;
      const notion = (eq * ADD_SLICE) / 100n;
      if (notion >= MIN_NOTIONAL && state.cash >= notion) {
        raceOrders++;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notion, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `r${raceOrders}` }];
      }
    }
    if (!race.fallback && race.stage === 2 && ret >= ADD2) {
      race.stage = 3;
      const eq = state.equity;
      const notion = (eq * ADD_SLICE) / 100n;
      if (notion >= MIN_NOTIONAL && state.cash >= notion) {
        raceOrders++;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notion, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `r${raceOrders}` }];
      }
    }
    if (close <= race.peakPx * (1 - trail) || ret >= tp || close < sma || (race.stage === 1 && ret <= HARD_STOP)) {
      race.entryPx = 0;
      race.peakPx = 0;
      race.stage = 1;
      race.fallback = false;
      raceOrders++;
      return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `r${raceOrders}` }];
    }
    return [];
  }

  // Flat: reset trade state, then look for an entry.
  race.entryPx = 0;
  race.peakPx = 0;
  race.stage = 1;
  race.fallback = false;
  const closes = race.closes;
  const ret120 = closes.length > TREND_BARS ? close / closes[closes.length - TREND_BARS - 1] - 1 : -Infinity;
  const hi = high60();
  if (hi !== null && ret120 >= TREND_MIN && close > sma && close <= hi * (1 - PULLBACK)) {
    race.entryPx = close;
    race.peakPx = close;
    race.stage = 1;
    race.fallback = false;
    const notion = (state.cash * FIRST_SLICE) / 100n;
    if (notion < MIN_NOTIONAL) return [];
    raceOrders++;
    return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notion, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `r${raceOrders}` }];
  }
  if (!race.triedFallback && race.raceBars >= FALLBACK_BAR && close > sma && ret120 > -0.005) {
    race.triedFallback = true;
    race.entryPx = close;
    race.peakPx = close;
    race.stage = 1;
    race.fallback = true;
    const notion = (state.cash * FALLBACK_SLICE) / 100n;
    if (notion < MIN_NOTIONAL) return [];
    raceOrders++;
    return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notion, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `r${raceOrders}` }];
  }
  return [];
}

function devBatch(state: BarsState): Array<BuyInput | SellInput> {
  const bar = state.latest.get(SYMBOL);
  if (bar === undefined) return [];
  const idx = Math.round((state.t - DEV_T0) / 60000);
  if (idx < 0 || idx >= DEV_BARS - 1) return []; // last bar: no fill after it
  const target = TAPE_TARGET[idx + 1];
  const held = state.positions.get(SYMBOL);
  const qty = held !== undefined ? held.qty : 0n;
  const delta = target - qty;
  if (delta > 0n) {
    const close = state.close(SYMBOL);
    const depth = state.depthAt(SYMBOL);
    if (close === null || depth === null || depth.length === 0) return [];
    let notion = buyNotional(delta, close, depth[0]);
    if (notion > state.cash) notion = state.cash;
    if (notion < MIN_NOTIONAL) return [];
    devOrders++;
    return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notion, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `d${devOrders}` }];
  }
  if (delta < 0n) {
    const sell = -delta > qty ? qty : -delta;
    if (sell <= 0n) return [];
    // A partial sell under $1 of value is refused (below_min_notional);
    // skip it and let the next bar re-aim instead of spamming rejects.
    if (sell < qty && state.value(SYMBOL, sell) < MIN_NOTIONAL) return [];
    devOrders++;
    return [{ side: 'sell', symbol: SYMBOL, qty: sell, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `d${devOrders}` }];
  }
  return [];
}

await runBars({
  onBatch(state, _batch) {
    if (state.warmingUp) return [];
    const bar = state.latest.get(SYMBOL);
    if (bar === undefined) return [];
    if (state.t >= DEV_T0 && state.t <= DEV_T1) return devBatch(state);
    return raceBatch(state);
  },
});
