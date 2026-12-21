const CHAIN_META = {
  hype: { label: 'HYPE', name: 'Hyperliquid', color: '#5eead4' },
  bnb: { label: 'BNB', name: 'BNB Chain', color: '#f0b90b' },
  robinhood: { label: 'Robinhood', name: 'Robinhood Chain', color: '#a3e635' },
  elysium: { label: 'Elysium', name: 'Elysium', color: '#c084fc' },
  base: { label: 'Base', name: 'Base', color: '#60a5fa' },
  ethereum: { label: 'ETH', name: 'Ethereum', color: '#818cf8' },
  arc: { label: 'Arc', name: 'Arc', color: '#f472b6' },
  ink: { label: 'Ink', name: 'Ink', color: '#fb923c' },
};

const CHAIN_ORDER = ['hype', 'bnb', 'robinhood', 'elysium', 'base', 'ethereum', 'arc', 'ink'];
const AXIOM_CHAINS = {
  bnb: 'bnb',
  robinhood: 'robinhood',
  elysium: 'ely',
  base: 'base',
  ethereum: 'eth',
  arc: 'arc',
  ink: 'ink',
};
const FILTERS = ['all', ...CHAIN_ORDER];

const state = {
  launches: [],
  chains: {},
  errors: [],
  bot: {},
  updatedAt: null,
  fetchedAt: 0,
  filter: 'all',
  loading: false,
  loaded: false,
  error: null,
  enabledChains: new Set(CHAIN_ORDER),
};

try {
  const stored = localStorage.getItem('launch-radar:enabled-chains');
  if (stored) {
    const parsed = JSON.parse(stored);
    if (Array.isArray(parsed)) {
      state.enabledChains = new Set(parsed.filter((chain) => CHAIN_ORDER.includes(chain)));
      if (!state.enabledChains.size) state.enabledChains = new Set(CHAIN_ORDER);
    }
  }
} catch {
  // ignore storage errors
}

const $ = (id) => document.getElementById(id);

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '' && text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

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
  if (absolute >= 1e12) return `$${(number / 1e12).toFixed(2)}T`;
  if (absolute >= 1e9) return `$${(number / 1e9).toFixed(2)}B`;
  if (absolute >= 1e6) return `$${(number / 1e6).toFixed(2)}M`;
  if (absolute >= 1e3) return `$${(number / 1e3).toFixed(1)}K`;
  if (absolute >= 1) return `$${number.toFixed(2)}`;
  if (absolute >= 0.01) return `$${number.toFixed(4)}`;
  if (absolute >= 0.0001) return `$${number.toFixed(6)}`;

  const fixed = number.toFixed(12).replace(/0+$/, '').replace(/\.$/, '');
  if (fixed === '0' || fixed === '-0') return '~$0.000000000001';
  return `$${fixed}`;
}

function formatPercent(value) {
  const number = toNumber(value);
  if (number === null) return '—';
  return `${number > 0 ? '+' : ''}${number.toFixed(1)}%`;
}

function formatCount(value) {
  const number = toNumber(value);
  if (number === null) return '—';
  return Math.round(number).toLocaleString('en-US');
}

function formatAge(createdAt) {
  if (!createdAt) return 'time unknown';
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created)) return 'time unknown';

  const seconds = Math.max(0, Math.floor((Date.now() - created) / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const remainder = minutes % 60;
    return remainder ? `${hours}h ${remainder}m ago` : `${hours}h ago`;
  }

  const days = Math.floor(hours / 24);
  const remainder = hours % 24;
  return remainder ? `${days}d ${remainder}h ago` : `${days}d ago`;
}

function shortAddress(address) {
  if (!address) return '—';
  const text = String(address);
  if (text.length <= 12) return text;
  return `${text.slice(0, 6)}…${text.slice(-4)}`;
}

function safeUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function axiomTradeUrl(chain, address) {
  const slug = AXIOM_CHAINS[chain];
  if (!slug || typeof address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(address)) return null;
  return `https://axiom.trade/token/${address}?chain=${slug}`;
}

function launchTime(launch) {
  const parsed = Date.parse(launch.createdAt || '');
  return Number.isFinite(parsed) ? parsed : -Infinity;
}

function chainEnabled(chain) {
  return state.enabledChains.has(chain);
}

function toggleChain(chain) {
  if (state.enabledChains.has(chain)) {
    if (state.enabledChains.size <= 1) return;
    state.enabledChains.delete(chain);
  } else {
    state.enabledChains.add(chain);
  }
  try {
    localStorage.setItem('launch-radar:enabled-chains', JSON.stringify([...state.enabledChains]));
  } catch {
    // ignore storage errors
  }
  if (state.filter !== 'all' && !state.enabledChains.has(state.filter)) {
    state.filter = 'all';
  }
  render();
}

function visibleLaunches() {
  return state.launches
    .filter((launch) => chainEnabled(launch.chain))
    .filter((launch) => state.filter === 'all' || launch.chain === state.filter)
    .sort((first, second) => launchTime(second) - launchTime(first));
}

function isFresh(createdAt) {
  const parsed = Date.parse(createdAt || '');
  if (!Number.isFinite(parsed)) return false;
  const age = Date.now() - parsed;
  return age >= 0 && age < 10 * 60 * 1000;
}

function makeLink(href, label) {
  const link = el('a', 'link', label);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.append(el('span', 'link-arrow', '↗'));
  return link;
}

function createLaunchCard(launch) {
  const chain = CHAIN_META[launch.chain] ? launch.chain : 'hype';
  const card = el('article', `launch-card${launch.hasMarket ? '' : ' is-no-market'}`);
  card.dataset.chain = chain;

  const top = el('div', 'card-top');
  const identity = el('div', 'token-identity');
  const avatar = el('div', 'token-avatar');
  const letter = (String(launch.symbol || '?').trim()[0] || '?').toUpperCase();
  avatar.append(el('span', '', letter));

  const imageUrl = safeUrl(launch.imageUrl);
  if (imageUrl) {
    const image = document.createElement('img');
    image.src = imageUrl;
    image.alt = '';
    image.loading = 'lazy';
    image.addEventListener('error', () => image.remove());
    avatar.append(image);
  }

  const title = el('div', 'token-title');
  const symbolRow = el('div', 'token-symbol-row');
  symbolRow.append(el('span', 'token-symbol', `$${launch.symbol || '???'}`));
  if (isFresh(launch.createdAt)) symbolRow.append(el('span', 'new-badge', 'NEW'));
  title.append(symbolRow);

  const symbol = String(launch.symbol || '').toLowerCase();
  const name = String(launch.name || '');
  let nameText = '';
  if (name && name.toLowerCase() !== symbol) {
    nameText = name;
  } else if (launch.quoteSymbol) {
    nameText = `Pool: ${launch.symbol} / ${launch.quoteSymbol}`;
  }
  if (nameText) title.append(el('div', 'token-name', nameText));

  identity.append(avatar, title);

  const badges = el('div', 'card-badges');
  badges.append(
    el('span', `chain-badge ${chain}`, CHAIN_META[chain].label),
    el('span', 'age', formatAge(launch.createdAt)),
  );
  top.append(identity, badges);

  const stats = el('div', 'stats');
  const hasFdv = launch.fdvUsd !== null && launch.fdvUsd !== undefined;
  const statItems = [
    ['Price', formatUsd(launch.priceUsd)],
    [hasFdv ? 'FDV' : 'Market cap', formatUsd(hasFdv ? launch.fdvUsd : launch.marketCapUsd)],
    ['Liquidity', formatUsd(launch.liquidityUsd)],
    ['24h volume', formatUsd(launch.volume24hUsd)],
  ];
  for (const [label, value] of statItems) {
    const stat = el('div', 'stat');
    stat.append(el('span', 'stat-label', label), el('span', 'stat-value', value));
    stats.append(stat);
  }

  const meta = el('div', 'card-meta');
  meta.append(el('span', 'launchpad', launch.launchpad || launch.dexLabel || 'DEX pool'));
  if (launch.address) {
    const contract = el('span', 'contract', shortAddress(launch.address));
    contract.title = launch.address;
    meta.append(contract);
  }

  const footer = el('div', 'card-footer');
  const signals = el('div', 'signals');
  const change = el('span', 'change');
  const percent = toNumber(launch.priceChange24hPct);
  if (percent === null) {
    change.classList.add('is-flat');
    change.textContent = launch.hasMarket ? 'No 24h change' : 'No market yet';
  } else {
    change.classList.add(percent > 0 ? 'is-up' : percent < 0 ? 'is-down' : 'is-flat');
    change.textContent = `${formatPercent(percent)} 24h`;
  }
  signals.append(change);

  if (launch.buys24h !== null && launch.buys24h !== undefined && launch.sells24h !== null && launch.sells24h !== undefined) {
    signals.append(el('span', 'txns', `B ${formatCount(launch.buys24h)} · S ${formatCount(launch.sells24h)}`));
  }

  const links = el('div', 'links');
  const chartUrl = safeUrl(launch.pairUrl);
  const tradeUrl = safeUrl(axiomTradeUrl(launch.chain, launch.address));
  const sourceUrl = safeUrl(launch.sourceUrl);
  if (chartUrl) links.append(makeLink(chartUrl, 'Chart'));
  if (tradeUrl) links.append(makeLink(tradeUrl, 'Axiom'));
  if (sourceUrl && sourceUrl !== chartUrl) links.append(makeLink(sourceUrl, chartUrl ? 'Source' : 'Details'));
  if (!chartUrl && !tradeUrl && !sourceUrl) links.append(el('span', 'txns', 'No link'));

  footer.append(signals, links);
  card.append(top, stats, meta, footer);
  return card;
}

function renderConnection() {
  const pill = $('connection');
  const text = $('connectionText');
  pill.classList.remove('is-live', 'is-degraded', 'is-error', 'is-loading');

  if (state.error && !state.loaded) {
    pill.classList.add('is-error');
    text.textContent = 'Offline';
    return;
  }
  if (state.errors.length > 0) {
    pill.classList.add('is-degraded');
    text.textContent = 'Partial feed';
    return;
  }
  if (state.loaded) {
    pill.classList.add('is-live');
    text.textContent = 'Live';
    return;
  }
  pill.classList.add('is-loading');
  text.textContent = 'Connecting';
}

function renderSummary() {
  const container = $('chainSummary');
  container.replaceChildren();

  for (const chain of CHAIN_ORDER) {
    const meta = CHAIN_META[chain];
    const info = state.chains[chain] || { status: 'unknown' };
    const launches = state.launches.filter((launch) => launch.chain === chain);
    const newest = launches[0];

    const enabled = chainEnabled(chain);
    const card = el('article', `chain-card${enabled ? '' : ' is-disabled'}`);
    card.dataset.chain = chain;

    const top = el('div', 'chain-card-top');
    const name = el('span', 'chain-name');
    name.append(el('span', 'chain-dot'), document.createTextNode(meta.name));
    const statusClass = info.status === 'ok' ? 'is-ok' : info.status === 'error' ? 'is-error' : '';
    const statusText = info.status === 'ok' ? 'Feed live' : info.status === 'error' ? 'Feed error' : 'Waiting';
    const toggle = el('button', `chain-toggle${enabled ? ' is-on' : ' is-off'}`, enabled ? 'On' : 'Off');
    toggle.type = 'button';
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.addEventListener('click', () => toggleChain(chain));
    top.append(name, el('span', `chain-feed-state ${statusClass}`, statusText), toggle);

    const main = el('div', 'chain-card-main');
    const countLaunches = enabled ? launches : [];
    main.append(
      el('span', 'chain-count', String(enabled ? launches.length : 0)),
      el('span', 'chain-count-label', (enabled ? launches.length : 0) === 1 ? 'launch' : 'launches'),
    );

    const footText = enabled && newest
      ? `Newest: ${newest.symbol} · ${formatAge(newest.createdAt)}`
      : enabled ? 'No launches found yet' : 'Filtered out';
    card.append(top, main, el('div', 'chain-card-foot', footText));
    container.append(card);
  }
}

function renderTabs() {
  const tabs = $('tabs');
  tabs.replaceChildren();

  for (const filter of FILTERS) {
    const active = state.filter === filter;
    const button = el('button', `tab${active ? ' is-active' : ''}`);
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(active));

    if (filter !== 'all') {
      const dot = el('span', 'tab-dot');
      dot.style.setProperty('--tab-color', CHAIN_META[filter].color);
      button.append(dot);
    }
    button.append(el('span', '', filter === 'all' ? 'All' : CHAIN_META[filter].label));

    const count = filter === 'all'
      ? state.launches.filter((launch) => chainEnabled(launch.chain)).length
      : (chainEnabled(filter) ? state.launches.filter((launch) => launch.chain === filter).length : 0);
    button.append(el('span', 'tab-count', String(count)));
    button.addEventListener('click', () => {
      state.filter = filter;
      renderTabs();
      renderLaunches();
    });
    tabs.append(button);
  }
}

function renderLaunches() {
  const grid = $('launchGrid');
  const empty = $('emptyState');
  const launches = visibleLaunches();
  grid.replaceChildren();

  $('resultCount').textContent = `${launches.length} shown`;

  if (!launches.length) {
    empty.hidden = !state.loaded;
    if (state.loaded) {
      const heading = state.error ? 'Could not load launches' : 'No launches to show';
      const copy = state.error
        ? 'Check the feed status and try Refresh in a moment.'
        : 'Try another chain filter, or refresh in a moment.';
      empty.querySelector('h3').textContent = heading;
      empty.querySelector('p').textContent = copy;
    }
    return;
  }

  empty.hidden = true;
  for (const launch of launches) grid.append(createLaunchCard(launch));
}

function renderTelegram() {
  const bot = state.bot || {};
  const title = $('telegramTitle');
  const text = $('telegramText');
  const link = $('telegramLink');
  const status = $('telegramStatus');
  status.classList.toggle('is-connected', Boolean(bot.connected));

  const username = String(bot.username || '');
  if (bot.connected && /^[A-Za-z0-9_]{5,32}$/.test(username)) {
    title.textContent = `Alerts are ready in @${username}`;
    text.textContent = 'Open the bot, send /start, then /alerts on. I will send one digest when new launches appear.';
    link.textContent = `Open @${username}`;
    link.href = `https://t.me/${username}`;
    status.textContent = 'Telegram bot connected';
    return;
  }

  if (bot.enabled) {
    title.textContent = 'Telegram bot is not connected';
    text.textContent = 'The bot token was set, but Telegram did not accept it. Check TELEGRAM_BOT_TOKEN and restart the app.';
    link.textContent = 'Open BotFather';
    link.href = 'https://t.me/BotFather';
    status.textContent = 'Connection failed';
    return;
  }

  title.textContent = 'Get new launches in Telegram';
  text.textContent = 'Create a bot with BotFather, put its token in .env as TELEGRAM_BOT_TOKEN, and restart. Then send /alerts on to the bot.';
  link.textContent = 'Open BotFather';
  link.href = 'https://t.me/BotFather';
  status.textContent = 'No token set';
}

function renderErrorBanner() {
  const banner = $('errorBanner');
  let message = '';

  if (state.error) {
    message = `Could not refresh the feed: ${state.error}. Showing the last good data.`;
  } else if (state.errors.length) {
    const details = state.errors
      .map((error) => `${CHAIN_META[error.chain]?.label || error.chain} (${error.message})`)
      .join('; ');
    message = `Some feeds are unavailable: ${details}. Showing the last good data for those chains.`;
  }

  banner.textContent = message;
  banner.hidden = !message;
}

function renderUpdated() {
  const updated = $('updatedText');
  if (!state.fetchedAt) {
    updated.textContent = state.loading ? 'Fetching feeds…' : 'Waiting for data…';
    return;
  }

  const seconds = Math.max(0, Math.floor((Date.now() - state.fetchedAt) / 1000));
  const age = seconds < 5 ? 'just now' : `${seconds}s ago`;
  updated.textContent = state.error ? `Last good data: ${age}` : age;
}

function render() {
  $('loadingState').hidden = state.loaded;
  renderConnection();
  renderSummary();
  renderTabs();
  renderLaunches();
  renderTelegram();
  renderErrorBanner();
  renderUpdated();
}

async function refresh() {
  if (state.loading) return;
  state.loading = true;

  const button = $('refreshBtn');
  button.disabled = true;
  button.classList.add('is-spinning');
  renderUpdated();

  try {
    const response = await fetch('/api/launches', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    if (!data || !Array.isArray(data.launches)) throw new Error('Unexpected response');

    state.launches = data.launches;
    state.chains = data.chains && typeof data.chains === 'object' ? data.chains : {};
    state.errors = Array.isArray(data.errors) ? data.errors : [];
    state.bot = data.bot && typeof data.bot === 'object' ? data.bot : {};
    state.updatedAt = data.updatedAt || null;
    state.fetchedAt = Date.now();
    state.error = null;
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Network error';
  } finally {
    state.loading = false;
    state.loaded = true;
    button.disabled = false;
    button.classList.remove('is-spinning');
    render();
  }
}

function init() {
  $('refreshBtn').addEventListener('click', () => {
    void refresh();
  });

  render();
  void refresh();

  setInterval(() => {
    if (!document.hidden) void refresh();
  }, 30000);
  setInterval(renderUpdated, 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void refresh();
  });
}

init();
