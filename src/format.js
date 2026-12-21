const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

export function formatUsd(value) {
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

export function formatPercent(value) {
  const number = toNumber(value);
  if (number === null) return '—';
  const sign = number > 0 ? '+' : '';
  return `${sign}${number.toFixed(1)}%`;
}

export function formatCount(value) {
  const number = toNumber(value);
  if (number === null) return '—';
  return Math.round(number).toLocaleString('en-US');
}

export function formatAge(createdAt, now = Date.now()) {
  if (!createdAt) return 'time unknown';
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created)) return 'time unknown';

  const seconds = Math.max(0, Math.floor((now - created) / 1000));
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

export function formatDateTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return 'unknown';

  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = MONTHS[date.getUTCMonth()];
  const year = date.getUTCFullYear();
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  return `${day} ${month} ${year}, ${hours}:${minutes} UTC`;
}

export function shortAddress(address) {
  if (!address) return '—';
  const text = String(address);
  if (text.length <= 12) return text;
  return `${text.slice(0, 6)}…${text.slice(-4)}`;
}

const AXIOM_CHAINS = {
  bnb: 'bnb',
  robinhood: 'robinhood',
  elysium: 'ely',
  base: 'base',
  ethereum: 'eth',
  arc: 'arc',
  ink: 'ink',
};

export function axiomTradeUrl(chain, address) {
  const slug = AXIOM_CHAINS[chain];
  if (!slug || typeof address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(address)) return null;
  return `https://axiom.trade/token/${address}?chain=${slug}`;
}

export function truncate(value, maxLength) {
  const text = String(value ?? '');
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1))}…`;
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return character;
    }
  });
}
