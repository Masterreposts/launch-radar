import { CHAIN_IDS, CHAIN_ORDER } from './chains.js';
import { fetchHypeLaunches } from './providers/hyperliquid.js';
import { fetchGeckoLaunches } from './providers/geckoterminal.js';

function launchTimestamp(launch) {
  const parsed = Date.parse(launch?.createdAt || '');
  return Number.isFinite(parsed) ? parsed : -Infinity;
}

export function compareLaunches(first, second) {
  const firstTime = launchTimestamp(first);
  const secondTime = launchTimestamp(second);
  if (firstTime !== secondTime) return secondTime - firstTime;

  const chainDifference = (CHAIN_ORDER[first.chain] ?? 99) - (CHAIN_ORDER[second.chain] ?? 99);
  if (chainDifference !== 0) return chainDifference;
  return String(first.id).localeCompare(String(second.id));
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createAggregator({
  cacheTtlMs = 75000,
  fetchHype = fetchHypeLaunches,
  fetchGecko = fetchGeckoLaunches,
  staggerMs = 0,
  sleep = defaultSleep,
  now = () => Date.now(),
  geckoFilters = {},
  baseGeckoFilters = null,
} = {}) {
  const providers = {
    hype: () => fetchHype(),
    bnb: () => fetchGecko('bnb', { filters: geckoFilters }),
    robinhood: () => fetchGecko('robinhood', { filters: geckoFilters }),
    elysium: () => fetchGecko('elysium', { filters: geckoFilters }),
    base: () => fetchGecko('base', { filters: baseGeckoFilters || geckoFilters, maxRetries: 4 }),
    ethereum: () => fetchGecko('ethereum', { filters: geckoFilters }),
    arc: () => fetchGecko('arc', { filters: geckoFilters }),
    ink: () => fetchGecko('ink', { filters: geckoFilters }),
  };
  const cache = new Map();
  let lastSnapshot = null;
  let inflight = null;

  async function fetchAll() {
    const results = [];
    let geckoCalls = 0;
    for (const chain of CHAIN_IDS) {
      if (chain !== 'hype' && geckoCalls > 0 && staggerMs > 0) {
        await sleep(staggerMs);
      }
      try {
        const value = await providers[chain]();
        results.push({ status: 'fulfilled', value });
      } catch (reason) {
        results.push({ status: 'rejected', reason });
      }
      if (chain !== 'hype') geckoCalls += 1;
    }
    const fetchedAtMs = now();
    const chains = {};

    CHAIN_IDS.forEach((chain, index) => {
      const result = results[index];
      if (result.status === 'fulfilled') {
        const launches = Array.isArray(result.value) ? result.value : [];
        cache.set(chain, { launches, fetchedAtMs });
        chains[chain] = {
          status: 'ok',
          okThisFetch: true,
          count: launches.length,
          fetchedAt: new Date(fetchedAtMs).toISOString(),
          error: null,
        };
        return;
      }

      const previous = cache.get(chain);
      chains[chain] = {
        status: 'error',
        okThisFetch: false,
        count: previous?.launches.length ?? 0,
        fetchedAt: previous ? new Date(previous.fetchedAtMs).toISOString() : null,
        error: result.reason instanceof Error ? result.reason.message : String(result.reason ?? 'Feed failed'),
      };
    });

    const launches = [];
    for (const chain of CHAIN_IDS) {
      const entry = cache.get(chain);
      if (entry) launches.push(...entry.launches);
    }
    launches.sort(compareLaunches);

    const snapshot = {
      updatedAt: new Date(fetchedAtMs).toISOString(),
      launches,
      chains,
      errors: CHAIN_IDS.filter((chain) => chains[chain].status === 'error').map((chain) => ({
        chain,
        message: chains[chain].error,
      })),
    };
    lastSnapshot = snapshot;
    return snapshot;
  }

  async function getSnapshot({ force = false } = {}) {
    const nowMs = now();
    if (!force && lastSnapshot && nowMs - Date.parse(lastSnapshot.updatedAt) < cacheTtlMs) {
      return lastSnapshot;
    }
    if (!inflight) {
      inflight = fetchAll().finally(() => {
        inflight = null;
      });
    }
    return inflight;
  }

  return { getSnapshot };
}
