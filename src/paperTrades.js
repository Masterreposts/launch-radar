import fs from 'node:fs';
import path from 'node:path';
import { toNumber } from './format.js';

export const PAPER_TRADE_DEFAULTS = {
  tradeSizeUsd: 1,
  targetProfitUsd: 2.5,
  stopLossPct: 0.3,
  sellPct: 1.0,
};

let idCounter = 0;

export function createPaperTrade(launch, { botId, botLabel, strategy, now = Date.now() } = {}) {
  const entryPrice = toNumber(launch?.priceUsd);
  if (!entryPrice || entryPrice <= 0) return null;

  const sizeUsd = PAPER_TRADE_DEFAULTS.tradeSizeUsd;
  const quantity = sizeUsd / entryPrice;
  idCounter += 1;

  return {
    id: `pt-${now}-${idCounter}`,
    botId: botId || null,
    botLabel: botLabel || null,
    strategy: strategy || null,
    chain: launch.chain,
    launchId: launch.id,
    symbol: launch.symbol || '???',
    name: launch.name || null,
    address: launch.address || null,
    entryPrice,
    sizeUsd,
    quantity,
    targetProfitUsd: PAPER_TRADE_DEFAULTS.targetProfitUsd,
    stopLossPct: PAPER_TRADE_DEFAULTS.stopLossPct,
    sellPct: PAPER_TRADE_DEFAULTS.sellPct,
    remainingQuantity: quantity,
    realizedPnlUsd: 0,
    sells: [],
    status: 'open',
    openedAt: new Date(now).toISOString(),
    closedAt: null,
    closePrice: null,
    pnlUsd: 0,
    currentPrice: entryPrice,
    updatedAt: new Date(now).toISOString(),
  };
}

export function evaluatePaperTrade(trade, currentPrice, now = Date.now()) {
  if (!trade || trade.status !== 'open') return trade;

  const price = toNumber(currentPrice);
  const timestamp = new Date(now).toISOString();
  if (price === null) {
    return { ...trade, updatedAt: timestamp };
  }

  const remainingQuantity = toNumber(trade.remainingQuantity);
  const quantity = remainingQuantity !== null ? remainingQuantity : trade.quantity;
  const pnlUsd = (price - trade.entryPrice) * quantity + (toNumber(trade.realizedPnlUsd) || 0);
  const lossPct = price < trade.entryPrice
    ? (trade.entryPrice - price) / trade.entryPrice
    : 0;

  const updated = {
    ...trade,
    currentPrice: price,
    pnlUsd,
    updatedAt: timestamp,
  };

  if (pnlUsd >= trade.targetProfitUsd) {
    return {
      ...updated,
      status: 'closed-target',
      closedAt: timestamp,
      closePrice: price,
      pnlUsd,
      soldPct: trade.sellPct,
      remainingQuantity: 0,
      realizedPnlUsd: pnlUsd,
    };
  }

  if (lossPct >= trade.stopLossPct) {
    return {
      ...updated,
      status: 'closed-stop',
      closedAt: timestamp,
      closePrice: price,
      pnlUsd,
      soldPct: trade.sellPct,
      remainingQuantity: 0,
      realizedPnlUsd: pnlUsd,
    };
  }

  return updated;
}

export function sellPaperTrade(trade, percent, price, now = Date.now()) {
  if (!trade || trade.status !== 'open') return trade;

  const currentPrice = toNumber(price) !== null ? toNumber(price) : toNumber(trade.currentPrice);
  if (currentPrice === null) return trade;

  const remainingQuantity = toNumber(trade.remainingQuantity);
  const quantity = remainingQuantity !== null ? remainingQuantity : toNumber(trade.quantity);
  if (!quantity || quantity <= 0) return trade;

  const pct = Math.max(0, Math.min(100, Number(percent) || 0));
  if (pct <= 0) return trade;

  const sellQuantity = quantity * (pct / 100);
  const delta = (currentPrice - trade.entryPrice) * sellQuantity;
  const newRemaining = quantity - sellQuantity;
  const newRealized = (toNumber(trade.realizedPnlUsd) || 0) + delta;
  const timestamp = new Date(now).toISOString();
  const sellRecord = { percent: pct, price: currentPrice, quantity: sellQuantity, pnlUsd: delta, at: timestamp };
  const sells = [...(Array.isArray(trade.sells) ? trade.sells : []), sellRecord];

  if (pct >= 100 || newRemaining <= 1e-12) {
    return {
      ...trade,
      status: 'closed-manual',
      closedAt: timestamp,
      closePrice: currentPrice,
      currentPrice,
      remainingQuantity: 0,
      realizedPnlUsd: newRealized,
      pnlUsd: newRealized,
      soldPct: 1,
      sells,
      updatedAt: timestamp,
    };
  }

  const unrealized = (currentPrice - trade.entryPrice) * newRemaining;
  return {
    ...trade,
    remainingQuantity: newRemaining,
    realizedPnlUsd: newRealized,
    currentPrice,
    pnlUsd: newRealized + unrealized,
    sells,
    updatedAt: timestamp,
  };
}

export function createPaperTradeStore({ file, now = () => Date.now(), logger = console } = {}) {
  let trades = [];
  let loaded = false;

  function load() {
    try {
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw);
      trades = Array.isArray(parsed?.trades) ? parsed.trades : [];
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        logger.warn(`Could not read ${file}: ${err.message}. Starting with empty paper trades.`);
      }
      trades = [];
    }
    loaded = true;
    return trades;
  }

  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temporaryFile = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temporaryFile, JSON.stringify({ version: 1, trades }, null, 2), 'utf8');
      fs.renameSync(temporaryFile, file);
    } catch (err) {
      logger.error(`Could not save ${file}: ${err.message}`);
    }
  }

  function list() {
    return [...trades];
  }

  function openTrades() {
    return trades.filter((trade) => trade.status === 'open');
  }

  function closedTrades() {
    return trades.filter((trade) => trade.status !== 'open');
  }

  function hasOpen(botId, launchId) {
    return trades.some((trade) => trade.botId === botId && trade.launchId === launchId && trade.status === 'open');
  }

  function add(trade) {
    if (!trade) return null;
    trades.push(trade);
    save();
    return trade;
  }

  function update(id, updatedTrade) {
    const index = trades.findIndex((trade) => trade.id === id);
    if (index === -1) return null;
    trades[index] = updatedTrade;
    save();
    return updatedTrade;
  }

  function findById(id) {
    return trades.find((trade) => trade.id === id) || null;
  }

  function sell(id, percent, price, nowOverride = now()) {
    const index = trades.findIndex((trade) => trade.id === id);
    if (index === -1) return null;
    const updated = sellPaperTrade(trades[index], percent, price, nowOverride);
    if (!updated || updated === trades[index]) return trades[index];
    trades[index] = updated;
    save();
    return updated;
  }

  function summary() {
    const closed = closedTrades();
    const realizedPnl = closed.reduce((sum, trade) => sum + (toNumber(trade.pnlUsd) || 0), 0);
    const openValue = openTrades().reduce((sum, trade) => sum + (toNumber(trade.sizeUsd) || 0), 0);
    return {
      total: trades.length,
      open: openTrades().length,
      closed: closed.length,
      realizedPnlUsd: realizedPnl,
      openSizeUsd: openValue,
    };
  }

  if (!loaded) load();

  return {
    load,
    save,
    list,
    openTrades,
    closedTrades,
    hasOpen,
    add,
    update,
    findById,
    sell,
    summary,
    getState: () => ({ trades: [...trades] }),
  };
}
