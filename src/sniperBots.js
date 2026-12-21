import { CHAIN_IDS } from './chains.js';
import { createPaperTrade, evaluatePaperTrade } from './paperTrades.js';

export function botIdFor(chain, strategy) {
  return `${chain}:${strategy}`;
}

export function createSniperBots({ paperTradeStore, logger = console, priceFetcher = null, now = () => Date.now() } = {}) {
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

  async function tick(snapshot = {}) {
    const openTrades = paperTradeStore.openTrades();
    for (const trade of openTrades) {
      let price = null;
      const inSnapshot = Array.isArray(snapshot.launches)
        ? snapshot.launches.find((launch) => launch.id === trade.launchId)
        : null;
      if (inSnapshot) price = inSnapshot.priceUsd;

      if (price === null && typeof priceFetcher === 'function') {
        try {
          price = await priceFetcher(trade.chain, trade.address);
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
