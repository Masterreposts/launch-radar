import test from 'node:test';
import assert from 'node:assert/strict';
import { compareLaunches, createAggregator } from '../src/aggregator.js';

function sampleLaunch(id, chain, createdAt) {
  return { id, chain, symbol: id.toUpperCase(), createdAt };
}

test('aggregator merges all chains, sorts newest first, and keeps cached data on a feed error', async () => {
  let current = Date.parse('2026-12-20T13:00:00.000Z');
  let failBnb = false;
  let bnbLaunches = [sampleLaunch('bnb:1', 'bnb', '2026-12-20T12:30:00.000Z')];

  const aggregator = createAggregator({
    cacheTtlMs: 0,
    now: () => current,
    fetchHype: async () => [sampleLaunch('hype:1', 'hype', '2026-12-20T12:00:00.000Z')],
    fetchGecko: async (chain) => {
      if (chain === 'bnb') {
        if (failBnb) throw new Error('GeckoTerminal HTTP 429');
        return bnbLaunches;
      }
      return [sampleLaunch(`${chain}:1`, chain, '2026-12-20T12:45:00.000Z')];
    },
  });

  const first = await aggregator.getSnapshot({ force: true });
  assert.deepEqual(
    first.launches.map((launch) => launch.id),
    ['robinhood:1', 'elysium:1', 'base:1', 'ethereum:1', 'arc:1', 'ink:1', 'bnb:1', 'hype:1'],
  );
  assert.equal(first.errors.length, 0);
  assert.equal(first.chains.bnb.status, 'ok');
  assert.equal(first.chains.bnb.okThisFetch, true);

  current += 1000;
  failBnb = true;
  const second = await aggregator.getSnapshot({ force: true });
  assert.equal(second.chains.bnb.status, 'error');
  assert.equal(second.chains.bnb.okThisFetch, false);
  assert.equal(second.chains.bnb.count, 1);
  assert.match(second.chains.bnb.error, /429/);
  assert.deepEqual(second.errors, [{ chain: 'bnb', message: 'GeckoTerminal HTTP 429' }]);
  assert.ok(second.launches.some((launch) => launch.id === 'bnb:1'));

  current += 1000;
  failBnb = false;
  bnbLaunches = [sampleLaunch('bnb:2', 'bnb', '2026-12-20T13:01:00.000Z')];
  const third = await aggregator.getSnapshot({ force: true });
  assert.equal(third.chains.bnb.status, 'ok');
  assert.equal(third.chains.bnb.count, 1);
  assert.equal(third.errors.length, 0);
  assert.deepEqual(
    third.launches.map((launch) => launch.id),
    ['bnb:2', 'robinhood:1', 'elysium:1', 'base:1', 'ethereum:1', 'arc:1', 'ink:1', 'hype:1'],
  );
});

test('aggregator reuses the cached snapshot until the TTL expires', async () => {
  let current = Date.parse('2026-12-20T13:00:00.000Z');
  let calls = 0;
  const aggregator = createAggregator({
    cacheTtlMs: 20000,
    now: () => current,
    fetchHype: async () => {
      calls += 1;
      return [sampleLaunch('hype:1', 'hype', '2026-12-20T12:00:00.000Z')];
    },
    fetchGecko: async (chain) => [sampleLaunch(`${chain}:1`, chain, '2026-12-20T12:00:00.000Z')],
  });

  const first = await aggregator.getSnapshot();
  const second = await aggregator.getSnapshot();
  assert.equal(first, second);
  assert.equal(calls, 1);

  current += 20001;
  const third = await aggregator.getSnapshot();
  assert.notEqual(third, first);
  assert.equal(calls, 2);
});

test('compareLaunches puts launches without a time last and breaks ties by chain order', () => {
  const launches = [
    sampleLaunch('bnb:1', 'bnb', '2026-12-20T12:00:00.000Z'),
    sampleLaunch('hype:1', 'hype', '2026-12-20T12:00:00.000Z'),
    sampleLaunch('hype:null', 'hype', null),
  ];
  launches.sort(compareLaunches);
  assert.deepEqual(launches.map((launch) => launch.id), ['hype:1', 'bnb:1', 'hype:null']);
});
