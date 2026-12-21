import { config } from './config.js';
import { CHAIN_IDS } from './chains.js';
import { createAggregator } from './aggregator.js';
import { createStore } from './store.js';
import { applyBaseline, createPoller } from './poller.js';
import { createTelegramBot } from './telegram.js';
import { createServer } from './server.js';

async function main() {
  const store = createStore({ file: config.stateFile });
  store.load();

  const aggregator = createAggregator({ cacheTtlMs: config.cacheTtlMs, staggerMs: config.geckoStaggerMs });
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

  const poller = createPoller({ aggregator, store, config, bot });
  const server = createServer({ aggregator, getBotStatus: () => botStatus });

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
