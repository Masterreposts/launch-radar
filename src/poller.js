import { CHAIN_IDS } from './chains.js';

export function findNewLaunches(snapshot, seenByChain = {}) {
  const seenSets = new Map(
    CHAIN_IDS.map((chain) => [chain, new Set(Array.isArray(seenByChain[chain]) ? seenByChain[chain] : [])]),
  );

  return (snapshot.launches || []).filter((launch) => {
    if (!snapshot.chains?.[launch.chain]?.okThisFetch) return false;
    return !seenSets.get(launch.chain)?.has(launch.id);
  });
}

export function applyBaseline(store, snapshot, timestamp = new Date().toISOString()) {
  const freshChains = CHAIN_IDS.filter((chain) => snapshot.chains?.[chain]?.okThisFetch);
  if (!freshChains.length) return false;

  for (const chain of freshChains) {
    const ids = (snapshot.launches || [])
      .filter((launch) => launch.chain === chain)
      .map((launch) => launch.id);
    store.markSeen(chain, ids);
  }
  store.setBaseline({ initialized: true, lastPollAt: timestamp });
  return true;
}

export function createPoller({ aggregator, store, config, bot = null, paperBots = null, logger = console, now = () => Date.now() }) {
  let timer = null;
  let running = false;

  async function poll() {
    if (running) return;
    running = true;

    try {
      const snapshot = await aggregator.getSnapshot({ force: true });
      const state = store.getState();

      if (!state.initialized) {
        if (applyBaseline(store, snapshot, new Date(now()).toISOString())) {
          await store.save();
          logger.info('Baseline saved. Alerts start for launches after this point.');
        }
        return;
      }

      const newLaunches = findNewLaunches(snapshot, state.seen);
      for (const chain of CHAIN_IDS) {
        const ids = newLaunches.filter((launch) => launch.chain === chain).map((launch) => launch.id);
        if (ids.length) store.markSeen(chain, ids);
      }

      if (paperBots) {
        try {
          await paperBots.onNewLaunches(newLaunches);
          await paperBots.tick(snapshot);
        } catch (err) {
          logger.warn?.(`Paper bot update failed: ${err.message}`);
        }
      }

      state.lastPollAt = new Date(now()).toISOString();
      await store.save();

      if (newLaunches.length) {
        logger.info(`${newLaunches.length} new launch${newLaunches.length === 1 ? '' : 'es'} found.`);
        if (bot) await bot.broadcastNewLaunches(newLaunches, snapshot);
      }

      for (const error of snapshot.errors || []) {
        logger.warn(`Feed ${error.chain} failed: ${error.message}`);
      }
    } catch (err) {
      logger.error(`Poll failed: ${err.message}`);
    } finally {
      running = false;
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => {
      void poll();
    }, config.pollIntervalMs);
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { poll, start, stop };
}
