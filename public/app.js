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

const BASE_CHAIN_ID = 8453;
const BASE_CHAIN_HEX = '0x2105';
const WETH_BASE = '0x4200000000000000000000000000000000000006';
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const SWAP_ROUTER_BASE = '0x2626664c2603336E57B271c5C0b26F421741e481';
const QUOTER_BASE = '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a';
const FACTORY_BASE = '0x33128a8fC17869897dcE68Ed026d694621f6FDfD';
const TRADE_AMOUNT_USDC = '0.5';
const TRADE_SLIPPAGE_BPS = 500; // 5%
const FALLBACK_SLIPPAGE_BPS = 1500; // 15% for DexScreener spot-price quotes
const WC_PROJECT_ID = '';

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
  wallet: { provider: null, account: null, chainId: null, connected: false, kind: null },
  autoTradeBase: false,
  tradedBase: new Set(),
  tradeLog: [],
  tradingInProgress: new Set(),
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

try {
  const storedAutoTrade = localStorage.getItem('launch-radar:auto-trade-base');
  state.autoTradeBase = storedAutoTrade === null ? true : storedAutoTrade === '1';
  const traded = localStorage.getItem('launch-radar:traded-base');
  if (traded) state.tradedBase = new Set(JSON.parse(traded));
  const log = localStorage.getItem('launch-radar:trade-log');
  if (log) state.tradeLog = JSON.parse(log);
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

  if (launch.chain === 'base') {
    const tokenKey = String(launch.address || '').toLowerCase();
    const buyBtn = el('button', 'buy-btn', state.tradingInProgress.has(tokenKey) ? 'Buying…' : 'Buy');
    buyBtn.type = 'button';
    buyBtn.dataset.token = tokenKey;
    if (state.tradingInProgress.has(tokenKey)) {
      buyBtn.disabled = true;
      buyBtn.classList.add('is-pending');
    }
    buyBtn.addEventListener('click', () => {
      if (state.tradingInProgress.has(tokenKey)) return;
      void executeBuy(launch);
    });
    links.append(buyBtn);
  }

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
  renderTrading();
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
    if (state.autoTradeBase) {
      void autoTradeBaseIfNeeded(data.launches);
    }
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

function shortWallet(address) {
  if (!address) return '—';
  const text = String(address);
  if (text.length <= 12) return text;
  return `${text.slice(0, 6)}…${text.slice(-4)}`;
}

function ethToWei(eth) {
  const parts = String(eth).split('.');
  const whole = parts[0] || '0';
  const frac = (parts[1] || '').padEnd(18, '0').slice(0, 18);
  return BigInt(whole) * 10n ** 18n + BigInt(frac || '0');
}

function usdcToUnits(usdc) {
  const parts = String(usdc).split('.');
  const whole = parts[0] || '0';
  const frac = (parts[1] || '').padEnd(6, '0').slice(0, 6);
  return BigInt(whole) * 10n ** 6n + BigInt(frac || '0');
}

function addrToWord(address) {
  return BigInt(address).toString(16).padStart(64, '0');
}

function uintToWord(value) {
  return BigInt(value).toString(16).padStart(64, '0');
}

function getInjectedProvider() {
  if (window.okxwallet && window.okxwallet.request) return { provider: window.okxwallet, kind: 'okx' };
  if (window.ethereum && window.ethereum.request) return { provider: window.ethereum, kind: 'injected' };
  return null;
}

function attachWalletListeners(provider) {
  if (!provider || provider._lrListeners) return;
  provider._lrListeners = true;
  if (typeof provider.on !== 'function') return;
  provider.on('accountsChanged', (accounts) => {
    if (Array.isArray(accounts) && accounts.length) {
      state.wallet.account = accounts[0];
      state.wallet.connected = true;
      renderTrading();
      render();
      if (state.autoTradeBase && state.wallet.connected && state.wallet.chainId === BASE_CHAIN_ID) {
        void autoTradeBaseIfNeeded(state.launches);
      }
    } else {
      state.wallet = { provider: state.wallet.provider, account: null, chainId: state.wallet.chainId, connected: false, kind: state.wallet.kind };
      renderTrading();
      render();
    }
  });
  provider.on('chainChanged', (chainIdHex) => {
    state.wallet.chainId = Number(chainIdHex);
    renderTrading();
    render();
    if (state.autoTradeBase && state.wallet.connected && state.wallet.chainId === BASE_CHAIN_ID) {
      void autoTradeBaseIfNeeded(state.launches);
    }
  });
}

async function tryAutoReconnect() {
  const injected = getInjectedProvider();
  if (!injected) return;
  const provider = injected.provider;
  try {
    const accounts = await provider.request({ method: 'eth_accounts' });
    if (!Array.isArray(accounts) || !accounts.length) return;
    const account = accounts[0];
    const chainIdHex = await provider.request({ method: 'eth_chainId' });
    const chainId = Number(chainIdHex);
    state.wallet = { provider, account, chainId, connected: true, kind: injected.kind };
    if (chainId !== BASE_CHAIN_ID) await switchToBase();
    attachWalletListeners(provider);
    renderTrading();
    render();
    void refresh();
    if (state.autoTradeBase && state.wallet.connected && state.wallet.chainId === BASE_CHAIN_ID) {
      void autoTradeBaseIfNeeded(state.launches);
    }
  } catch {
    // ignore: user has not authorized yet
  }
}

async function connectWallet(kindHint) {
  let provider = null;
  let kind = null;

  if (kindHint === 'walletconnect') {
    if (!WC_PROJECT_ID) {
      alert('WalletConnect needs a project ID. Add it to WC_PROJECT_ID in public/app.js.');
      return;
    }
    try {
      const mod = await import('https://esm.sh/@walletconnect/ethereum-provider@2');
      const EthereumProvider = mod.EthereumProvider || mod.default;
      provider = await EthereumProvider.init({
        projectId: WC_PROJECT_ID,
        chains: [BASE_CHAIN_ID],
        showQrModal: true,
      });
      await provider.connect();
      kind = 'walletconnect';
    } catch (err) {
      alert(`WalletConnect failed: ${err && err.message ? err.message : err}`);
      return;
    }
  } else {
    const injected = getInjectedProvider();
    if (!injected) {
      alert('No wallet found. Install OKX Wallet or MetaMask.');
      return;
    }
    provider = injected.provider;
    kind = injected.kind;
    try {
      await provider.request({ method: 'eth_requestAccounts' });
    } catch (err) {
      alert(`Connection rejected: ${err && err.message ? err.message : err}`);
      return;
    }
  }

  const accounts = await provider.request({ method: 'eth_accounts' });
  const account = Array.isArray(accounts) && accounts.length ? accounts[0] : null;
  const chainIdHex = await provider.request({ method: 'eth_chainId' });
  const chainId = Number(chainIdHex);

  state.wallet = { provider, account, chainId, connected: Boolean(account), kind };
  attachWalletListeners(provider);
  if (chainId !== BASE_CHAIN_ID) await switchToBase();
  renderTrading();
  render();
  if (state.autoTradeBase && state.wallet.connected && state.wallet.chainId === BASE_CHAIN_ID) {
    void autoTradeBaseIfNeeded(state.launches);
  }
}

async function switchToBase() {
  const provider = state.wallet.provider;
  if (!provider) return;
  try {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: BASE_CHAIN_HEX }],
    });
  } catch (err) {
    if (err && (err.code === 4902 || err.code === -32603)) {
      try {
        await provider.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId: BASE_CHAIN_HEX,
            chainName: 'Base',
            nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: ['https://mainnet.base.org'],
            blockExplorerUrls: ['https://basescan.org'],
          }],
        });
      } catch (addErr) {
        alert(`Could not add Base: ${addErr && addErr.message ? addErr.message : addErr}`);
        return;
      }
    } else {
      alert(`Could not switch to Base: ${err && err.message ? err.message : err}`);
      return;
    }
  }
  const chainIdHex = await provider.request({ method: 'eth_chainId' });
  state.wallet.chainId = Number(chainIdHex);
  renderTrading();
}

function setBuyButtonsPending(tokenKey, pending) {
  const buttons = document.querySelectorAll(`.buy-btn[data-token="${tokenKey}"]`);
  for (const btn of buttons) {
    btn.disabled = pending;
    btn.textContent = pending ? 'Buying…' : 'Buy';
    btn.classList.toggle('is-pending', pending);
  }
}

function disconnectWallet() {
  state.wallet = { provider: null, account: null, chainId: null, connected: false, kind: null };
  renderTrading();
  render();
}

async function fetchTokenDecimals(tokenAddress) {
  const provider = state.wallet.provider;
  if (!provider) return 18;
  try {
    const result = await provider.request({
      method: 'eth_call',
      params: [{ to: tokenAddress, data: '0x313ce567' }, 'latest'],
    });
    if (result && result.length >= 66) {
      const decimals = Number(BigInt('0x' + result.slice(2, 66)));
      if (Number.isFinite(decimals) && decimals >= 0 && decimals <= 36) return decimals;
    }
  } catch {
    // ignore
  }
  return 18;
}

async function findPoolFee(tokenA, tokenB) {
  const provider = state.wallet.provider;
  if (!provider) return null;
  const feeTiers = [10000, 3000, 500, 100];
  // Uniswap V3 factory indexes pools by sorted token0/token1, so normalize order.
  const a = String(tokenA).toLowerCase();
  const b = String(tokenB).toLowerCase();
  const [t0, t1] = a < b ? [tokenA, tokenB] : [tokenB, tokenA];
  let bestFee = null;
  let bestLiquidity = 0n;
  for (const fee of feeTiers) {
    try {
      // Uniswap V3 factory getPool(address,address,uint24) selector 0x1698ee82
      const data = '0x1698ee82' + addrToWord(t0) + addrToWord(t1) + uintToWord(fee);
      const result = await provider.request({
        method: 'eth_call',
        params: [{ to: FACTORY_BASE, data }, 'latest'],
      });
      if (result && result.length >= 66) {
        const pool = '0x' + result.slice(26, 66);
        if (!pool || pool === '0x0000000000000000000000000000000000000000') continue;
        // Verify the pool is initialized and has non-zero liquidity.
        try {
          const slot0 = await provider.request({
            method: 'eth_call',
            params: [{ to: pool, data: '0x3850c7bd' }, 'latest'], // slot0()
          });
          if (!slot0 || slot0 === '0x' || BigInt('0x' + slot0.slice(2, 66)) === 0n) continue;
          const liq = await provider.request({
            method: 'eth_call',
            params: [{ to: pool, data: '0x1a686502' }, 'latest'], // liquidity()
          });
          if (!liq || liq === '0x') continue;
          const liquidity = BigInt(liq);
          if (liquidity <= 0n) continue;
          if (liquidity > bestLiquidity) {
            bestLiquidity = liquidity;
            bestFee = fee;
          }
        } catch {
          continue;
        }
      }
    } catch {
      // try next fee tier
    }
  }
  return bestFee;
}

async function quoteFromDexScreener(tokenOut, amountIn) {
  try {
    const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${tokenOut}`, {
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const data = await response.json();
    const pairs = Array.isArray(data && data.pairs) ? data.pairs : [];
    const basePairs = pairs.filter((pair) => pair && pair.chainId === 'base');
    if (!basePairs.length) return null;
    // Prefer a pair quoted in USDC or WETH on Base.
    const usdcPair = basePairs.find((pair) =>
      pair.quoteToken && (String(pair.quoteToken.symbol || '').toUpperCase() === 'USDC' ||
        String(pair.quoteToken.address || '').toLowerCase() === USDC_BASE.toLowerCase()),
    );
    const pair = usdcPair || basePairs[0];
    const priceUsd = Number(pair && pair.priceUsd);
    if (!Number.isFinite(priceUsd) || priceUsd <= 0) return null;
    const decimals = await fetchTokenDecimals(tokenOut);
    // amountIn is in USDC (6 decimals) => USD value = amountIn / 1e6.
    const amountInUsd = Number(amountIn) / 1e6;
    const amountOutTokens = amountInUsd / priceUsd;
    if (!Number.isFinite(amountOutTokens) || amountOutTokens <= 0) return null;
    const amountOut = BigInt(Math.floor(amountOutTokens * 10 ** decimals));
    if (amountOut <= 0n) return null;
    // Determine a fee tier that actually has a pool on-chain, so the swap does not revert.
    const fee = await findPoolFee(USDC_BASE, tokenOut);
    if (fee === null) return null;
    return { amountOut, fee, fallback: true };
  } catch {
    return null;
  }
}

function extractRevertData(err) {
  if (!err) return null;
  const candidates = [err.data, err.error && err.error.data, err.result, err.body];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.startsWith('0x') && candidate.length >= 10) {
      return candidate;
    }
    if (candidate && typeof candidate === 'object') {
      if (typeof candidate.data === 'string' && candidate.data.startsWith('0x')) return candidate.data;
      if (typeof candidate.result === 'string' && candidate.result.startsWith('0x')) return candidate.result;
    }
  }
  // Some wallets nest the revert data under message or as a hex in the error text.
  const message = err && err.message ? String(err.message) : '';
  const match = message.match(/0x[0-9a-fA-F]{10,}/);
  if (match) return match[0];
  return null;
}

function decodeAmountOut(revertData) {
  if (!revertData || typeof revertData !== 'string' || !revertData.startsWith('0x')) return null;
  const hex = revertData.slice(2);
  // Try raw 96-byte revert (no selector): first 32 bytes = amountOut.
  if (hex.length >= 64) {
    try {
      const v = BigInt('0x' + hex.slice(0, 64));
      if (v > 0n) return v;
    } catch {
      // ignore
    }
  }
  // Try selector-prefixed (4 bytes selector + 32 bytes amountOut).
  if (hex.length >= 8 + 64) {
    try {
      const v = BigInt('0x' + hex.slice(8, 8 + 64));
      if (v > 0n) return v;
    } catch {
      // ignore
    }
  }
  return null;
}

async function quoteOutput(tokenIn, tokenOut, amountIn) {
  const provider = state.wallet.provider;
  if (!provider) return null;
  const feeTiers = [10000, 3000, 500, 100];
  for (const fee of feeTiers) {
    try {
      // QuoterV2 quoteExactInputSingle takes a struct: tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96.
      const data = '0xc6a5026a' +
        addrToWord(tokenIn) +
        addrToWord(tokenOut) +
        uintToWord(amountIn) +
        uintToWord(fee) +
        uintToWord(0);
      const result = await provider.request({
        method: 'eth_call',
        params: [{ to: QUOTER_BASE, data }, 'latest'],
      });
      if (result) {
        const amountOut = decodeAmountOut(result);
        if (amountOut && amountOut > 0n) return { amountOut, fee, fallback: false };
      }
    } catch (err) {
      // QuoterV2 reverts with the quote; extract revert data from the wallet error.
      const revertData = extractRevertData(err);
      const amountOut = decodeAmountOut(revertData);
      if (amountOut && amountOut > 0n) return { amountOut, fee, fallback: false };
      // try next fee tier
    }
  }
  // Fallback: use DexScreener price to compute an approximate quote.
  const dexQuote = await quoteFromDexScreener(tokenOut, amountIn);
  if (dexQuote) return dexQuote;
  return null;
}

function buildSwapCalldata(tokenIn, tokenOut, fee, recipient, amountIn, amountOutMin, deadline) {
  return '0x414bf389' +
    addrToWord(tokenIn) +
    addrToWord(tokenOut) +
    uintToWord(fee) +
    addrToWord(recipient) +
    uintToWord(deadline) +
    uintToWord(amountIn) +
    uintToWord(amountOutMin) +
    uintToWord(0);
}

async function waitForReceipt(txHash, timeoutMs = 180000) {
  const provider = state.wallet.provider;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const receipt = await provider.request({
        method: 'eth_getTransactionReceipt',
        params: [txHash],
      });
      if (receipt) return receipt;
    } catch {
      // not mined yet
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error('Timed out waiting for the approval transaction to be mined.');
}

async function ensureUsdcAllowance(amount) {
  const provider = state.wallet.provider;
  const account = state.wallet.account;
  // Check current allowance.
  let allowance = 0n;
  try {
    const data = '0xdd62ed3e' + addrToWord(account) + addrToWord(SWAP_ROUTER_BASE);
    const result = await provider.request({
      method: 'eth_call',
      params: [{ to: USDC_BASE, data }, 'latest'],
    });
    if (result && result.length >= 66) allowance = BigInt('0x' + result.slice(2, 66));
  } catch {
    allowance = 0n;
  }
  if (allowance >= amount) return;
  // Send approve tx for the exact amount (user signs), then wait for it to mine.
  const approveData = '0x095ea7b3' + addrToWord(SWAP_ROUTER_BASE) + uintToWord(amount);
  const txHash = await provider.request({
    method: 'eth_sendTransaction',
    params: [{ from: account, to: USDC_BASE, data: approveData, value: '0x0' }],
  });
  await waitForReceipt(txHash);
}

async function executeBuy(launch) {
  const tokenOut = launch.address;
  const tokenKey = String(tokenOut || '').toLowerCase();
  const validToken = /^0x[0-9a-fA-F]{40}$/.test(tokenKey);

  // Set the in-progress flag at the very start, before any await, to close
  // the double-submit race window. Cleared on every early return below.
  if (validToken) {
    state.tradingInProgress.add(tokenKey);
    setBuyButtonsPending(tokenKey, true);
  }

  if (!state.wallet.connected) {
    await connectWallet();
    if (!state.wallet.connected) {
      if (validToken) {
        state.tradingInProgress.delete(tokenKey);
        setBuyButtonsPending(tokenKey, false);
      }
      return;
    }
  }
  if (state.wallet.chainId !== BASE_CHAIN_ID) {
    await switchToBase();
    if (state.wallet.chainId !== BASE_CHAIN_ID) {
      if (validToken) {
        state.tradingInProgress.delete(tokenKey);
        setBuyButtonsPending(tokenKey, false);
      }
      return;
    }
  }

  if (!tokenOut || !validToken) {
    alert('No token address for this launch.');
    if (validToken) {
      state.tradingInProgress.delete(tokenKey);
      setBuyButtonsPending(tokenKey, false);
    }
    return;
  }

  const amountIn = usdcToUnits(TRADE_AMOUNT_USDC);

  try {
    let quote = await quoteOutput(USDC_BASE, tokenOut, amountIn);
    if (!quote) {
      alert('Could not get a price quote for this token. Trade aborted.');
      return;
    }
    let fee = quote.fee;
    let slippageBps = quote.fallback ? FALLBACK_SLIPPAGE_BPS : TRADE_SLIPPAGE_BPS;
    let amountOutMin = (quote.amountOut * BigInt(10000 - slippageBps)) / 10000n;
    const deadline = Math.floor(Date.now() / 1000) + 600;

    // Ensure USDC allowance for the router before swapping.
    await ensureUsdcAllowance(amountIn);

    // Re-quote right before sending the swap for spot-price (fallback) quotes,
    // so amountOutMin reflects the latest price and does not revert on movement.
    if (quote.fallback) {
      const freshQuote = await quoteOutput(USDC_BASE, tokenOut, amountIn);
      if (!freshQuote) {
        alert('Could not get a price quote for this token. Trade aborted.');
        return;
      }
      quote = freshQuote;
      fee = quote.fee;
      slippageBps = quote.fallback ? FALLBACK_SLIPPAGE_BPS : TRADE_SLIPPAGE_BPS;
      amountOutMin = (quote.amountOut * BigInt(10000 - slippageBps)) / 10000n;
    }

    const data = buildSwapCalldata(USDC_BASE, tokenOut, fee, state.wallet.account, amountIn, amountOutMin, deadline);

    const txHash = await state.wallet.provider.request({
      method: 'eth_sendTransaction',
      params: [{
        from: state.wallet.account,
        to: SWAP_ROUTER_BASE,
        data,
        value: '0x0',
      }],
    });
    const entry = `${new Date().toLocaleTimeString()} · ${launch.symbol || tokenOut} · ${txHash}`;
    state.tradeLog.unshift(entry);
    state.tradeLog = state.tradeLog.slice(0, 20);
    try {
      localStorage.setItem('launch-radar:trade-log', JSON.stringify(state.tradeLog));
    } catch {
      // ignore
    }
    state.tradedBase.add(tokenOut.toLowerCase());
    try {
      localStorage.setItem('launch-radar:traded-base', JSON.stringify([...state.tradedBase]));
    } catch {
      // ignore
    }
    renderTrading();
  } catch (err) {
    state.tradedBase.delete(String(tokenOut).toLowerCase());
    try {
      localStorage.setItem('launch-radar:traded-base', JSON.stringify([...state.tradedBase]));
    } catch {
      // ignore
    }
    alert(`Trade failed: ${err && err.message ? err.message : err}`);
  } finally {
    if (validToken) {
      state.tradingInProgress.delete(tokenKey);
      setBuyButtonsPending(tokenKey, false);
    }
  }
}

function hasMomentum(launch) {
  const pct = toNumber(launch.priceChange24hPct);
  if (pct !== null && pct > 0) return true;
  const buys = toNumber(launch.buys24h);
  const sells = toNumber(launch.sells24h);
  if (buys !== null && sells !== null && buys > 0 && buys > sells) return true;
  return false;
}

async function autoTradeBaseIfNeeded(launches) {
  if (!state.autoTradeBase || !state.wallet.connected) return;
  if (state.wallet.chainId !== BASE_CHAIN_ID) return;
  const baseLaunches = launches.filter((launch) => launch.chain === 'base' && launch.address && hasMomentum(launch));
  for (const launch of baseLaunches) {
    const key = String(launch.address).toLowerCase();
    if (state.tradedBase.has(key)) continue;
    state.tradedBase.add(key); // mark early to avoid duplicates
    try {
      localStorage.setItem('launch-radar:traded-base', JSON.stringify([...state.tradedBase]));
    } catch {
      // ignore
    }
    await executeBuy(launch);
  }
}

function renderTrading() {
  const status = $('walletStatus');
  const address = $('walletAddress');
  const chain = $('walletChain');
  const btn = $('connectWalletBtn');
  const disconnect = $('disconnectWalletBtn');
  const auto = $('autoTradeBase');
  const log = $('tradeLog');

  if (state.wallet.connected && state.wallet.account) {
    status.textContent = 'Wallet connected';
    status.classList.add('is-connected');
    address.textContent = shortWallet(state.wallet.account);
    chain.textContent = state.wallet.chainId === BASE_CHAIN_ID ? 'Base' : `Chain ${state.wallet.chainId}`;
    btn.textContent = shortWallet(state.wallet.account);
    disconnect.hidden = false;
  } else {
    status.textContent = 'Wallet not connected';
    status.classList.remove('is-connected');
    address.textContent = '—';
    chain.textContent = '—';
    btn.textContent = 'Connect Wallet';
    disconnect.hidden = true;
  }

  if (auto) {
    auto.checked = state.autoTradeBase;
  }

  if (log) {
    log.replaceChildren();
    for (const entry of state.tradeLog) {
      log.append(el('div', 'trade-log-entry', entry));
    }
  }
}

function init() {
  $('refreshBtn').addEventListener('click', () => {
    void refresh();
  });

  const connectBtn = $('connectWalletBtn');
  if (connectBtn) {
    connectBtn.addEventListener('click', () => {
      if (state.wallet.connected) return;
      const choice = window.prompt('Wallet type: okx, injected, or walletconnect', 'okx');
      if (choice === 'walletconnect') void connectWallet('walletconnect');
      else void connectWallet('injected');
    });
  }

  const disconnectBtn = $('disconnectWalletBtn');
  if (disconnectBtn) {
    disconnectBtn.addEventListener('click', () => disconnectWallet());
  }

  const autoToggle = $('autoTradeBase');
  if (autoToggle) {
    autoToggle.checked = state.autoTradeBase;
    autoToggle.addEventListener('change', (event) => {
      state.autoTradeBase = Boolean(event.target.checked);
      try {
        localStorage.setItem('launch-radar:auto-trade-base', state.autoTradeBase ? '1' : '0');
      } catch {
        // ignore
      }
      if (state.autoTradeBase && state.wallet.connected) {
        void autoTradeBaseIfNeeded(state.launches);
      }
      renderTrading();
    });
  }

  render();
  void tryAutoReconnect();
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
