const summaryEl = document.getElementById('summary');
const botsEl = document.getElementById('bots');
const newOpenEl = document.getElementById('newOpenTrades');
const newClosedEl = document.getElementById('newClosedTrades');
const gradOpenEl = document.getElementById('gradOpenTrades');
const gradClosedEl = document.getElementById('gradClosedTrades');
const newSellBar = document.getElementById('newSellBar');
const gradSellBar = document.getElementById('gradSellBar');
const refreshBtn = document.getElementById('refreshBtn');

function money(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return `$${number.toFixed(4)}`.replace(/\.?0+$/, (match) => (match.startsWith('.') ? match : ''));
}

function money2(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return `$${number.toFixed(2)}`;
}

function shortDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function statusClass(status) {
  return `status-${String(status || '').replace(/[^a-z-]/g, '')}`;
}

function tradeRowOpen(trade) {
  const bot = trade.botLabel || trade.botId;
  const pnl = Number(trade.pnlUsd);
  const pnlClass = pnl >= 0 ? 'status-open' : 'status-closed-stop';
  return `<tr>
    <td>${bot}</td>
    <td>${trade.chain}</td>
    <td>${trade.symbol || trade.address}</td>
    <td>${money(trade.entryPrice)}</td>
    <td>${money(trade.currentPrice)}</td>
    <td class="${pnlClass}">${money2(pnl)}</td>
    <td>${shortDate(trade.openedAt)}</td>
    <td class="${statusClass(trade.status)}">${trade.status}</td>
  </tr>`;
}

function tradeRowClosed(trade) {
  const bot = trade.botLabel || trade.botId;
  const pnl = Number(trade.pnlUsd);
  const pnlClass = pnl >= 0 ? 'status-open' : 'status-closed-stop';
  return `<tr>
    <td>${bot}</td>
    <td>${trade.chain}</td>
    <td>${trade.symbol || trade.address}</td>
    <td>${money(trade.entryPrice)}</td>
    <td>${money(trade.closePrice)}</td>
    <td class="${pnlClass}">${money2(pnl)}</td>
    <td>${shortDate(trade.openedAt)}</td>
    <td>${shortDate(trade.closedAt)}</td>
    <td class="${statusClass(trade.status)}">${trade.status}</td>
  </tr>`;
}

function renderSellBar(container, strategy) {
  const percents = [10, 30, 50, 70, 100];
  container.innerHTML = percents.map((p) => `<button class="sell-btn" data-strategy="${strategy}" data-percent="${p}">Sell ${p}% (all open)</button>`).join('');
  container.querySelectorAll('.sell-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const strategy = btn.dataset.strategy;
      const percent = Number(btn.dataset.percent);
      btn.disabled = true;
      try {
        await fetch('/api/paper-trades/sell-all', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ percent, strategy }),
        });
        await load();
      } finally {
        btn.disabled = false;
      }
    });
  });
}

async function load() {
  const [tradesRes, botsRes] = await Promise.all([
    fetch('/api/paper-trades'),
    fetch('/api/bots'),
  ]);
  const tradesPayload = await tradesRes.json();
  const botsPayload = await botsRes.json();

  const trades = Array.isArray(tradesPayload.trades) ? tradesPayload.trades : [];
  const summary = tradesPayload.summary || {};
  const bots = Array.isArray(botsPayload.bots) ? botsPayload.bots : [];

  summaryEl.innerHTML = `
    <div class="follow-card"><div class="label">Total trades</div><div class="value">${summary.total ?? 0}</div></div>
    <div class="follow-card"><div class="label">Open</div><div class="value">${summary.open ?? 0}</div></div>
    <div class="follow-card"><div class="label">Closed</div><div class="value">${summary.closed ?? 0}</div></div>
    <div class="follow-card"><div class="label">Realized P/L</div><div class="value">${money2(summary.realizedPnlUsd ?? 0)}</div></div>
  `;

  botsEl.innerHTML = bots.map((bot) => `
    <div class="bot-chip">
      <div class="bot-name">${bot.label}</div>
      <div class="bot-meta">${bot.chain} · ${bot.strategy} · ${bot.openTrades} open</div>
    </div>
  `).join('');

  const newTrades = trades.filter((t) => t.strategy === 'new-launch');
  const gradTrades = trades.filter((t) => t.strategy === 'graduated');

  const renderOpen = (list, el) => {
    const open = list.filter((t) => t.status === 'open');
    el.innerHTML = open.length ? open.map(tradeRowOpen).join('') : '<tr><td colspan="8" style="color:#8c9aaf;">No open trades.</td></tr>';
  };
  const renderClosed = (list, el) => {
    const closed = list.filter((t) => t.status !== 'open');
    el.innerHTML = closed.length ? closed.map(tradeRowClosed).join('') : '<tr><td colspan="9" style="color:#8c9aaf;">No closed trades.</td></tr>';
  };

  renderOpen(newTrades, newOpenEl);
  renderClosed(newTrades, newClosedEl);
  renderOpen(gradTrades, gradOpenEl);
  renderClosed(gradTrades, gradClosedEl);

  renderSellBar(newSellBar, 'new-launch');
  renderSellBar(gradSellBar, 'graduated');
}

refreshBtn.addEventListener('click', load);
load();
setInterval(load, 30000);
