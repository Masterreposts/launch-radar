import { CHAIN_IDS } from './chains.js';
import { createPaperTrade, evaluatePaperTrade } from './paperTrades.js';

export function botIdFor(chain, strategy) {
  return `${chain}:${strategy}`;
}

export function createSniperBots({ paperTradeStore, logger = console, priceFetcher = null, now = () => Date.now(), priceFetchLimit = 3, priceFetchStaggerMs = 250 } = {}) {
  const bots = [];
  for (const chain of CHAIN_IDS) {
    bots.push({ id: botIdFor(chain, 'new-launch'), chain, strategy: 'new-launch', label: 'New Launch' });
    bots.push({ id: botIdFor(chain, 'graduated'), chain, strategy: 'graduated', label: 'Graduated' });
  }

  async function onNewLaunches(launches = []) {
    for (const launch of launches) {
      const newLaunchBot = bots.find((bot) => bot.id === botIdFor(launch.chain, 'new-launch'));
      if (newLaunchBot && !paperTradeStore.hasOpen(newLaunchBot.id, launch.id)) {
        const trade = createPaperTrade(launch, {
          botId: newLaunchBot.id,
          botLabel: newLaunchBot.label,
          strategy: 'new-launch',
          now: now(),
        });
        if (trade) {
          paperTradeStore.add(trade);
          logger.info?.(`Paper trade opened (${newLaunchBot.label}) on ${launch.chain}: ${launch.symbol}`);
        }
      }

      const graduatedBot = bots.find((bot) => bot.id === botIdFor(launch.chain, 'graduated'));
      if (graduatedBot && launch.hasMarket && !paperTradeStore.hasOpen(graduatedBot.id, launch.id)) {
        const trade = createPaperTrade(launch, {
          botId: graduatedBot.id,
          botLabel: graduatedBot.label,
          strategy: 'graduated',
          now: now(),
        });
        if (trade) {
          paperTradeStore.add(trade);
          logger.info?.(`Paper trade opened (${graduatedBot.label}) on ${launch.chain}: ${launch.symbol}`);
        }
      }
    }
  }

  let fetchOffset = 0;

  async function tick(snapshot = {}) {
    const openTrades = paperTradeStore.openTrades();
    if (!openTrades.length) return;

    // Prices already in the snapshot cost no extra feed calls.
    const snapshotPriceById = new Map();
    const needsFetch = [];
    for (const trade of openTrades) {
      const inSnapshot = Array.isArray(snapshot.launches)
        ? snapshot.launches.find((launch) => launch.id === trade.launchId)
        : null;
      if (inSnapshot) {
        snapshotPriceById.set(trade.id, inSnapshot.priceUsd);
      } else {
        needsFetch.push(trade);
      }
    }

    // Limit live price fetches per poll to avoid extra 429 errors.
    // Rotate through open trades so each one is eventually priced.
    const limit = Math.max(0, Number(priceFetchLimit) || 0);
    const toFetch = [];
    if (limit > 0 && needsFetch.length > 0) {
      if (needsFetch.length <= limit) {
        toFetch.push(...needsFetch);
      } else {
        const start = fetchOffset % needsFetch.length;
        for (let i = 0; i < limit; i += 1) {
          toFetch.push(needsFetch[(start + i) % needsFetch.length]);
        }
        fetchOffset = (fetchOffset + limit) % needsFetch.length;
      }
    }
    const fetchSet = new Set(toFetch.map((trade) => trade.id));

    for (const trade of openTrades) {
      let price = snapshotPriceById.has(trade.id) ? snapshotPriceById.get(trade.id) : null;

      if (price === null && fetchSet.has(trade.id) && typeof priceFetcher === 'function') {
        try {
          price = await priceFetcher(trade.chain, trade.address);
          if (priceFetchStaggerMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, priceFetchStaggerMs));
          }
        } catch (err) {
          logger.warn?.(`Price fetch failed for ${trade.symbol}: ${err.message}`);
        }
      }

      if (price !== null && price !== undefined) {
        const updated = evaluatePaperTrade(trade, price, now());
        if (updated && updated.id === trade.id) {
          paperTradeStore.update(trade.id, updated);
        }
      }
    }
  }

  return {
    bots,
    onNewLaunches,
    tick,
    getBots: () => [...bots],
  };
}
