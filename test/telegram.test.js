import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/store.js';
import { createTelegramBot } from '../src/telegram.js';

const silentLogger = { info() {}, warn() {}, error() {} };

function createTestStore() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-radar-bot-'));
  const store = createStore({ file: path.join(directory, 'state.json') });
  store.load();
  return { store, directory };
}

function createFakeTelegram({ failChatIds = [] } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const payload = JSON.parse(options.body);
    calls.push({ url, payload });
    if (failChatIds.includes(payload.chat_id)) {
      return {
        ok: false,
        status: 403,
        json: async () => ({
          ok: false,
          error_code: 403,
          description: 'Forbidden: bot was blocked by the user',
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, result: { message_id: calls.length } }),
    };
  };
  return { calls, fetchImpl };
}

function makeBot({ store, fetchImpl, snapshot = { launches: [], chains: {}, errors: [], updatedAt: '2026-12-20T13:00:00.000Z' } }) {
  return createTelegramBot({
    token: '123:test',
    store,
    aggregator: { getSnapshot: async () => snapshot },
    config: { alertMaxPerChain: 3, alertMaxTotal: 6 },
    logger: silentLogger,
    fetchImpl,
    now: () => Date.parse('2026-12-20T13:00:00.000Z'),
  });
}

test('telegram bot turns alerts on and off for a chat', async () => {
  const { store, directory } = createTestStore();
  const { calls, fetchImpl } = createFakeTelegram();
  const bot = makeBot({ store, fetchImpl });

  await bot.handleUpdate({
    message: { text: '/alerts on', chat: { id: 42 }, from: { first_name: 'Ada' } },
  });
  assert.deepEqual(store.getSubscribers(), [42]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].payload.text, /Alerts are on/);
  assert.equal(calls[0].payload.parse_mode, 'HTML');

  await bot.handleUpdate({ message: { text: '/alerts off', chat: { id: 42 } } });
  assert.deepEqual(store.getSubscribers(), []);
  assert.equal(calls.length, 2);
  assert.match(calls[1].payload.text, /Alerts are off/);

  fs.rmSync(directory, { recursive: true, force: true });
});

test('telegram bot answers inline buttons and sends chain lists', async () => {
  const { store, directory } = createTestStore();
  const { calls, fetchImpl } = createFakeTelegram();
  const snapshot = {
    updatedAt: '2026-12-20T13:00:00.000Z',
    launches: [
      {
        id: 'hype:1',
        chain: 'hype',
        symbol: 'HYPE1',
        name: 'Hype One',
        pairUrl: null,
        sourceUrl: 'https://hyperliquidwatch.com/tokens/HYPE1',
        createdAt: '2026-12-20T12:59:00.000Z',
        priceUsd: 1,
        fdvUsd: 1000000,
        marketCapUsd: 900000,
        liquidityUsd: null,
        volume24hUsd: 1000,
        priceChange24hPct: 5,
        hasMarket: true,
      },
    ],
    chains: {
      hype: { status: 'ok', count: 1 },
      bnb: { status: 'ok', count: 0 },
      robinhood: { status: 'ok', count: 0 },
    },
    errors: [],
  };
  const bot = makeBot({ store, fetchImpl, snapshot });

  await bot.handleUpdate({
    callback_query: {
      id: 'callback-1',
      data: 'alerts:on',
      message: { chat: { id: 77 } },
    },
  });
  assert.deepEqual(store.getSubscribers(), [77]);
  assert.equal(calls[0].url.endsWith('/answerCallbackQuery'), true);
  assert.equal(calls[1].url.endsWith('/sendMessage'), true);
  assert.match(calls[1].payload.text, /Alerts are on/);

  await bot.handleUpdate({ message: { text: '/hype@LaunchRadarBot', chat: { id: 77 } } });
  assert.match(calls[2].payload.text, /Latest HYPE launches/);
  assert.match(calls[2].payload.text, /\$HYPE1/);

  fs.rmSync(directory, { recursive: true, force: true });
});

test('broadcast sends one digest and removes blocked chats', async () => {
  const { store, directory } = createTestStore();
  store.subscribe(100);
  store.subscribe(200);
  const { calls, fetchImpl } = createFakeTelegram({ failChatIds: [200] });
  const bot = makeBot({ store, fetchImpl });

  await bot.broadcastNewLaunches(
    [
      {
        id: 'hype:1',
        chain: 'hype',
        symbol: 'HYPE1',
        name: 'Hype One',
        pairUrl: null,
        sourceUrl: 'https://hyperliquidwatch.com/tokens/HYPE1',
        createdAt: '2026-12-20T12:59:00.000Z',
        priceUsd: 1,
        fdvUsd: 1000000,
        liquidityUsd: null,
        volume24hUsd: 0,
        priceChange24hPct: null,
        hasMarket: true,
      },
    ],
    { chains: {} },
  );

  assert.equal(calls.length, 2);
  assert.deepEqual(store.getSubscribers(), [100]);
  assert.match(calls[0].payload.text, /New launches/);

  fs.rmSync(directory, { recursive: true, force: true });
});
