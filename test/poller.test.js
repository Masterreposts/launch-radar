import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/store.js';
import { applyBaseline, createPoller, findNewLaunches } from '../src/poller.js';

const silentLogger = { info() {}, warn() {}, error() {} };

function createTestStore() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-radar-test-'));
  const store = createStore({ file: path.join(directory, 'state.json') });
  store.load();
  return { store, directory };
}

function makeSnapshot({ robinhoodOk = false } = {}) {
  return {
    updatedAt: '2026-12-20T13:00:00.000Z',
    launches: [
      { id: 'hype:1', chain: 'hype', symbol: 'H1', createdAt: '2026-12-20T12:00:00.000Z' },
      { id: 'bnb:1', chain: 'bnb', symbol: 'B1', createdAt: '2026-12-20T11:00:00.000Z' },
      { id: 'robinhood:1', chain: 'robinhood', symbol: 'R1', createdAt: '2026-12-20T10:00:00.000Z' },
    ],
    chains: {
      hype: { status: 'ok', okThisFetch: true, count: 1 },
      bnb: { status: 'ok', okThisFetch: true, count: 1 },
      robinhood: {
        status: robinhoodOk ? 'ok' : 'error',
        okThisFetch: robinhoodOk,
        count: 1,
      },
    },
    errors: robinhoodOk ? [] : [{ chain: 'robinhood', message: 'down' }],
  };
}

test('findNewLaunches only returns unseen launches from freshly fetched chains', () => {
  const result = findNewLaunches(makeSnapshot(), {
    hype: ['hype:1'],
    bnb: [],
    robinhood: [],
  });
  assert.deepEqual(result.map((launch) => launch.id), ['bnb:1']);
});

test('applyBaseline records current launches and refuses to baseline when every feed failed', () => {
  const { store, directory } = createTestStore();
  const saved = applyBaseline(store, makeSnapshot(), '2026-12-20T13:00:00.000Z');
  assert.equal(saved, true);
  assert.equal(store.getState().initialized, true);
  assert.equal(store.getState().lastPollAt, '2026-12-20T13:00:00.000Z');
  assert.deepEqual(store.getState().seen.hype, ['hype:1']);
  assert.deepEqual(store.getState().seen.bnb, ['bnb:1']);
  assert.deepEqual(store.getState().seen.robinhood, []);

  const allFailed = {
    launches: [],
    chains: {
      hype: { status: 'error', okThisFetch: false },
      bnb: { status: 'error', okThisFetch: false },
      robinhood: { status: 'error', okThisFetch: false },
    },
  };
  assert.equal(applyBaseline(store, allFailed, '2026-12-20T14:00:00.000Z'), false);
  assert.equal(store.getState().lastPollAt, '2026-12-20T13:00:00.000Z');
  fs.rmSync(directory, { recursive: true, force: true });
});

test('poller alerts once per new launch and persists seen ids', async () => {
  const { store, directory } = createTestStore();
  store.setBaseline({ initialized: true, lastPollAt: '2026-12-20T12:00:00.000Z' });
  store.markSeen('hype', ['hype:1']);
  store.markSeen('bnb', ['bnb:1']);
  store.markSeen('robinhood', ['robinhood:1']);
  store.subscribe(123);
  await store.save();

  const nextSnapshot = makeSnapshot({ robinhoodOk: true });
  nextSnapshot.updatedAt = '2026-12-20T13:01:00.000Z';
  nextSnapshot.launches.push({
    id: 'hype:2',
    chain: 'hype',
    symbol: 'H2',
    createdAt: '2026-12-20T13:00:30.000Z',
  });

  const alerts = [];
  const bot = {
    broadcastNewLaunches: async (launches, snapshot) => {
      alerts.push({ launches, snapshot });
    },
  };
  const logger = { info() {}, warn() {}, error() {} };
  const poller = createPoller({
    aggregator: { getSnapshot: async () => nextSnapshot },
    store,
    config: { pollIntervalMs: 60000 },
    bot,
    logger,
    now: () => Date.parse('2026-12-20T13:01:00.000Z'),
  });

  await poller.poll();
  assert.equal(alerts.length, 1);
  assert.deepEqual(alerts[0].launches.map((launch) => launch.id), ['hype:2']);
  assert.ok(store.getState().seen.hype.includes('hype:2'));
  assert.equal(store.getState().lastPollAt, '2026-12-20T13:01:00.000Z');

  await poller.poll();
  assert.equal(alerts.length, 1);

  const saved = JSON.parse(fs.readFileSync(path.join(directory, 'state.json'), 'utf8'));
  assert.deepEqual(saved.subscribers, [123]);
  assert.ok(saved.seen.hype.includes('hype:2'));
  fs.rmSync(directory, { recursive: true, force: true });
});

test('poller does not alert for launches on a failed feed', async () => {
  const { store, directory } = createTestStore();
  store.setBaseline({ initialized: true, lastPollAt: '2026-12-20T12:00:00.000Z' });
  store.markSeen('hype', ['hype:1']);
  store.markSeen('bnb', ['bnb:1']);
  await store.save();

  const alerts = [];
  const bot = {
    broadcastNewLaunches: async (launches) => alerts.push(launches),
  };
  const poller = createPoller({
    aggregator: { getSnapshot: async () => makeSnapshot() },
    store,
    config: { pollIntervalMs: 60000 },
    bot,
    logger: silentLogger,
    now: () => Date.parse('2026-12-20T13:01:00.000Z'),
  });

  await poller.poll();
  assert.equal(alerts.length, 0);
  assert.deepEqual(store.getState().seen.robinhood, []);
  fs.rmSync(directory, { recursive: true, force: true });
});
