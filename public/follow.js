const CHAIN_META = {
  hype: { label: 'HYPE' },
  bnb: { label: 'BNB' },
  robinhood: { label: 'Robinhood' },
  elysium: { label: 'Elysium' },
  base: { label: 'Base' },
  ethereum: { label: 'ETH' },
  arc: { label: 'Arc' },
  ink: { label: 'Ink' },
};

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function formatUsd(value) {
  const number = toNumber(value);
  if (number === null) return '—';
  if (number === 0) return '$0';
  const absolute = Math.abs(number);
  if (absolute >= 1e9) return `$${(number / 1e9).toFixed(2)}B`;
  if (absolute >= 1e6) return `$${(number / 1e6).toFixed(2)}M`;
  if (absolute >= 1e3) return `$${(number / 1e3).toFixed(1)}K`;
  if (absolute >= 1) return `$${number.toFixed(2)}`;
  if (absolute >= 0.01) return `$${number.toFixed(4)}`;
  if (absolute >= 0.0001) return `$${number.toFixed(6)}`;
  return `$${number.toFixed(8)}`;
}

function formatAge(iso) {
  if (!iso) return '—';
  const created = Date.parse(iso);
  if (!Number.isFinite(created)) return '—';
  const seconds = Math.max(0, Math.floor((Date.now() - created) / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function el(tag, text = '') {
  const node = document.createElement(tag);
  if (text !== '' && text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

function td(text, className = '') {
  const cell = el('td', text);
  if (className) cell.className = className;
  return cell;
}

function renderSummary(data) {
  const container = document.getElementById('summary');
  container.replaceChildren();
  const summary = data.summary || {};
  const items = [
    ['Total trades', summary.total ?? 0],
    ['Open trades', summary.open ?? 0],
    ['Closed trades', summary.closed ?? 0],
    ['Realized P/L', formatUsd(summary.realizedPnlUsd ?? 0)],
  ];
  for (const [label, value] of items) {
    const card = el('div', '');
    card.className = 'follow-card';
    card.append(el('div', label), el('div', String(value)));
    card.querySelector('div').className = 'label';
    card.querySelector('div:last-child').className = 'value';
    container.append(card);
  }
}

function renderBots(data) {
  const container = document.getElementById('bots');
  container.replaceChildren();
  const bots = data.bots || [];
  for (const bot of bots) {
    const chip = el('div', '');
    chip.className = 'bot-chip';
    const name = el('div', `${CHAIN_META[bot.chain]?.label || bot.chain} · ${bot.label}`);
    name.className = 'bot-name';
    const meta = el('div', bot.strategy);
    meta.className = 'bot-meta';
    chip.append(name, meta);
    container.append(chip);
  }
}

function renderOpenTrades(data) {
  const tbody = document.getElementById('openTrades');
  tbody.replaceChildren();
  const trades = (data.trades || []).filter((trade) => trade.status === 'open');
  if (!trades.length) {
    const row = document.createElement('tr');
    const cell = td('No open paper trades yet.');
    cell.colSpan = 8;
    row.append(cell);
    tbody.append(row);
    return;
  }
  for (const trade of trades) {
    const row = document.createElement('tr');
    const pnl = toNumber(trade.pnlUsd) || 0;
    const pnlClass = pnl >= 0 ? 'status-open' : 'status-closed-stop';
    row.append(
      td(`${CHAIN_META[trade.chain]?.label || trade.chain} ${trade.botLabel}`),
      td(CHAIN_META[trade.chain]?.label || trade.chain),
      td(`$${trade.symbol}`),
      td(formatUsd(trade.entryPrice)),
      td(formatUsd(trade.currentPrice)),
      td(formatUsd(pnl), pnlClass),
      td(formatAge(trade.openedAt)),
      td('Open', 'status-open'),
    );
    tbody.append(row);
  }
}

function renderClosedTrades(data) {
  const tbody = document.getElementById('closedTrades');
  tbody.replaceChildren();
  const trades = (data.trades || []).filter((trade) => trade.status !== 'open');
  if (!trades.length) {
    const row = document.createElement('tr');
    const cell = td('No closed paper trades yet.');
    cell.colSpan = 9;
    row.append(cell);
    tbody.append(row);
    return;
  }
  for (const trade of trades) {
    const row = document.createElement('tr');
    const pnl = toNumber(trade.pnlUsd) || 0;
    const pnlClass = pnl >= 0 ? 'status-closed-target' : 'status-closed-stop';
    const reason = trade.status === 'closed-target' ? 'Target hit' : trade.status === 'closed-stop' ? 'Stop loss' : trade.status;
    row.append(
      td(`${CHAIN_META[trade.chain]?.label || trade.chain} ${trade.botLabel}`),
      td(CHAIN_META[trade.chain]?.label || trade.chain),
      td(`$${trade.symbol}`),
      td(formatUsd(trade.entryPrice)),
      td(formatUsd(trade.closePrice)),
      td(formatUsd(pnl), pnlClass),
      td(formatAge(trade.openedAt)),
      td(formatAge(trade.closedAt)),
      td(reason),
    );
    tbody.append(row);
  }
}

async function refresh() {
  const button = document.getElementById('refreshBtn');
  if (button) button.disabled = true;
  try {
    const response = await fetch('/api/paper-trades', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    renderSummary(data);
    renderBots(data);
    renderOpenTrades(data);
    renderClosedTrades(data);
  } catch (err) {
    console.error(err);
  } finally {
    if (button) button.disabled = false;
  }
}

function init() {
  const button = document.getElementById('refreshBtn');
  if (button) button.addEventListener('click', () => { void refresh(); });
  void refresh();
  setInterval(() => { void refresh(); }, 30000);
}

init();
