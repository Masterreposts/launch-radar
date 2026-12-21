import path from 'node:path';
import { config } from './config.js';
import { CHAIN_IDS } from './chains.js';
import { createAggregator } from './aggregator.js';
import { createStore } from './store.js';
import { applyBaseline, createPoller } from './poller.js';
import { createTelegramBot } from './telegram.js';
import { createServer } from './server.js';
import { createPaperTradeStore } from './paperTrades.js';
import { createSniperBots } from './sniperBots.js';
import { toNumber } from './format.js';
import { GECKO_NETWORKS } from './providers/geckoterminal.js';

async function main() {
  const store = createStore({ file: config.stateFile });
  store.load();

  const paperTradeStore = createPaperTradeStore({ file: path.join(config.rootDir, 'data', 'paper-trades.json') });
  paperTradeStore.load();

  const priceFetcher = async (chain, address) => {
    const network = GECKO_NETWORKS[chain];
    if (!network || !address) return null;
    const url = `https://api.geckoterminal.com/api/v2/networks/${network}/tokens/${address}`;
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json;version=20230302', 'User-Agent': 'LaunchRadar/1.0' },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return null;
      const payload = await response.json();
      return toNumber(payload?.data?.attributes?.price_usd);
    } catch {
      return null;
    }
  };

  const paperBots = createSniperBots({
    paperTradeStore,
    priceFetcher,
    logger: console,
    priceFetchLimit: config.paperPriceFetchLimit,
    priceFetchStaggerMs: config.paperPriceFetchStaggerMs,
  });

  const aggregator = createAggregator({
    cacheTtlMs: config.cacheTtlMs,
    staggerMs: config.geckoStaggerMs,
    geckoFilters: {
      minLiquidityUsd: config.minLiquidityUsd,
      minVolume24hUsd: config.minVolume24hUsd,
      requireSells: config.requireSells,
    },
    baseGeckoFilters: {
      minLiquidityUsd: config.baseMinLiquidityUsd,
      minVolume24hUsd: config.baseMinVolume24hUsd,
      requireSells: config.baseRequireSells,
    },
  });
  const state = store.getState();
  const lastPollMs = state.lastPollAt ? Date.parse(state.lastPollAt) : NaN;
  const isStale = !Number.isFinite(lastPollMs) || Date.now() - lastPollMs > config.baselineIfOlderMs;

  console.log(`Launch Radar starting: fetching ${CHAIN_IDS.map((chain) => chain.toUpperCase()).join(', ')} feeds...`);
  const firstSnapshot = await aggregator.getSnapshot({ force: true });
  const freshChains = CHAIN_IDS.filter((chain) => firstSnapshot.chains[chain].okThisFetch);

  if (freshChains.length) {
    if (!state.initialized || isStale) {
      applyBaseline(store, firstSnapshot, new Date().toISOString());
      await store.save();
      console.log(`Baseline saved for ${freshChains.join(', ')}. Alerts start for launches after this point.`);
    } else {
      console.log('State restored. The next poll will alert on launches since the last poll.');
    }
  } else {
    console.warn('No feed is available yet. The tracker will retry.');
  }

  for (const chain of CHAIN_IDS) {
    const info = firstSnapshot.chains[chain];
    if (info.status === 'ok') {
      console.log(`  ${chain}: ${info.count} launches`);
    } else {
      console.warn(`  ${chain}: feed failed (${info.error})`);
    }
  }

  let bot = null;
  let botStatus = {
    enabled: Boolean(config.telegramBotToken),
    connected: false,
    username: null,
  };

  if (config.telegramBotToken) {
    bot = createTelegramBot({
      token: config.telegramBotToken,
      store,
      aggregator,
      config,
    });
    try {
      const me = await bot.start();
      botStatus = bot.getStatus();
      console.log(`Telegram bot connected: @${me.username}. Send /start, then /alerts on.`);
    } catch (err) {
      console.error(`Telegram bot could not start: ${err.message}. The dashboard will still run.`);
      bot = null;
      botStatus = {
        enabled: true,
        connected: false,
        username: null,
        error: err.message,
      };
    }
  } else {
    console.log('Telegram bot is off. Set TELEGRAM_BOT_TOKEN in .env to enable alerts.');
  }

  const poller = createPoller({ aggregator, store, config, bot, paperBots });
  const server = createServer({ aggregator, getBotStatus: () => botStatus, paperTradeStore, paperBots });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, '0.0.0.0', resolve);
  });
  console.log(`Dashboard: http://localhost:${config.port}`);
  poller.start();

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}. Shutting down...`);
    poller.stop();
    if (bot) await bot.stop();
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
    process.exit(0);
  }

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

main().catch((err) => {
  console.error(`Launch Radar failed to start: ${err.stack || err.message}`);
  process.exit(1);
});
