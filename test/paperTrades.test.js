import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPaperTrade, evaluatePaperTrade, createPaperTradeStore } from '../src/paperTrades.js';
import { createSniperBots } from '../src/sniperBots.js';

test('createPaperTrade opens a $1 trade and skips launches without price', () => {
  const launch = { id: 'bnb:1', chain: 'bnb', symbol: 'AAA', name: 'Alpha', address: '0xabc', priceUsd: 0.5, hasMarket: true };
  const trade = createPaperTrade(launch, { botId: 'bnb:new-launch', botLabel: 'New Launch', strategy: 'new-launch', now: 1000 });
  assert.ok(trade);
  assert.equal(trade.sizeUsd, 1);
  assert.equal(trade.entryPrice, 0.5);
  assert.equal(trade.quantity, 2);
  assert.equal(trade.targetProfitUsd, 2.5);
  assert.equal(trade.stopLossPct, 0.3);
  assert.equal(trade.sellPct, 1);
  assert.equal(trade.status, 'open');

  const noPrice = createPaperTrade({ ...launch, priceUsd: null }, { botId: 'x', botLabel: 'x', strategy: 'x', now: 1000 });
  assert.equal(noPrice, null);
});

test('evaluatePaperTrade closes on target profit and stop loss', () => {
  const trade = createPaperTrade(
    { id: 'bnb:1', chain: 'bnb', symbol: 'AAA', address: '0xabc', priceUsd: 1, hasMarket: true },
    { botId: 'bnb:new-launch', botLabel: 'New Launch', strategy: 'new-launch', now: 1000 },
  );

  const target = evaluatePaperTrade(trade, 3.5, 2000);
  assert.equal(target.status, 'closed-target');
  assert.equal(target.closePrice, 3.5);
  assert.ok(target.pnlUsd >= 2.5);

  const stop = evaluatePaperTrade(trade, 0.6, 2000);
  assert.equal(stop.status, 'closed-stop');
  assert.equal(stop.closePrice, 0.6);
});

test('sniper bots open two paper trades per qualifying launch', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-bot-test-'));
  const store = createPaperTradeStore({ file: path.join(directory, 'paper.json') });
  store.load();
  const bots = createSniperBots({ paperTradeStore: store, logger: { info() {}, warn() {} }, now: () => 1000 });

  await bots.onNewLaunches([
    { id: 'bnb:1', chain: 'bnb', symbol: 'AAA', name: 'Alpha', address: '0xabc', priceUsd: 1, hasMarket: true, createdAt: '2026-12-20T12:00:00Z' },
  ]);

  assert.equal(store.list().length, 2);
  const strategies = store.list().map((trade) => trade.strategy).sort();
  assert.deepEqual(strategies, ['graduated', 'new-launch']);

  fs.rmSync(directory, { recursive: true, force: true });
});
