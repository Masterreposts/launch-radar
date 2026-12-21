import { CHAINS, CHAIN_IDS, CHAIN_ORDER } from './chains.js';
import {
  axiomTradeUrl,
  escapeHtml,
  formatAge,
  formatDateTime,
  formatPercent,
  formatUsd,
  truncate,
} from './format.js';

function chainLabel(chain) {
  return CHAINS[chain]?.label || chain;
}

function chainNameList() {
  const labels = CHAIN_IDS.map((chain) => chainLabel(chain));
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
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

function launchTime(launch) {
  const parsed = Date.parse(launch?.createdAt || '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatLaunchBlock(launch, { index = null, now = Date.now() } = {}) {
  const lines = [];
  const symbol = `$${escapeHtml(launch.symbol || '???')}`;
  const label = escapeHtml(chainLabel(launch.chain));
  const prefix = index === null ? '' : `${index}. `;
  lines.push(`<b>${prefix}${symbol}</b> <i>· ${label}</i>`);

  if (launch.name && String(launch.name).toLowerCase() !== String(launch.symbol || '').toLowerCase()) {
    lines.push(`   ${escapeHtml(truncate(launch.name, 56))}`);
  }

  const stats = [];
  if (launch.priceUsd !== null && launch.priceUsd !== undefined) {
    stats.push(`Price ${formatUsd(launch.priceUsd)}`);
  }
  const hasFdv = launch.fdvUsd !== null && launch.fdvUsd !== undefined;
  const valuation = hasFdv ? launch.fdvUsd : launch.marketCapUsd;
  if (valuation !== null && valuation !== undefined) {
    stats.push(`${hasFdv ? 'FDV' : 'MCap'} ${formatUsd(valuation)}`);
  }
  if (launch.liquidityUsd !== null && launch.liquidityUsd !== undefined && launch.liquidityUsd > 0) {
    stats.push(`Liq ${formatUsd(launch.liquidityUsd)}`);
  }
  if (launch.volume24hUsd !== null && launch.volume24hUsd !== undefined && launch.volume24hUsd > 0) {
    stats.push(`Vol ${formatUsd(launch.volume24hUsd)}`);
  }
  if (launch.priceChange24hPct !== null && launch.priceChange24hPct !== undefined) {
    stats.push(`24h ${formatPercent(launch.priceChange24hPct)}`);
  }
  if (!stats.length) stats.push(launch.hasMarket ? 'Market live' : 'No market yet');

  lines.push(`   ${formatAge(launch.createdAt, now)} · ${stats.join(' · ')}`);

  const links = [];
  const chartUrl = safeUrl(launch.pairUrl);
  const tradeUrl = safeUrl(axiomTradeUrl(launch.chain, launch.address));
  const sourceUrl = safeUrl(launch.sourceUrl);
  if (chartUrl) links.push(`<a href="${escapeHtml(chartUrl)}">Chart</a>`);
  if (tradeUrl) links.push(`<a href="${escapeHtml(tradeUrl)}">Axiom</a>`);
  if (sourceUrl && sourceUrl !== chartUrl) {
    links.push(`<a href="${escapeHtml(sourceUrl)}">${chartUrl ? 'Source' : 'Details'}</a>`);
  }
  if (links.length) lines.push(`   ${links.join(' · ')}`);

  return lines.join('\n');
}

export function buildWelcomeMessage(firstName = '') {
  const name = escapeHtml(firstName || 'there');
  return [
    '<b>Launch Radar</b>',
    `Hi ${name}. I track new memecoin launches on ${escapeHtml(chainNameList())}.`,
    '',
    '<b>Commands</b>',
    '/new — latest launches on all chains',
    `/${CHAIN_IDS.join(', /')} — latest on one chain`,
    '/alerts on — get new-launch alerts in this chat',
    '/alerts off — stop alerts',
    '/status — feed status',
    '/help — this message',
    '',
    '<i>New launches are high-risk. This is data, not financial advice.</i>',
  ].join('\n');
}

export function buildHelpMessage() {
  return [
    '<b>Launch Radar help</b>',
    '',
    `/new — latest 5 launches across ${escapeHtml(chainNameList())}`,
    ...CHAIN_IDS.map((chain) => `/${chain} — latest 5 ${escapeHtml(chainLabel(chain))} launches`),
    '/alerts on — send new-launch digests to this chat',
    '/alerts off — stop sending digests to this chat',
    '/status — check every feed and your alert setting',
    '',
    '<i>Alerts are sent as one digest per poll. A chat must turn alerts on first.</i>',
  ].join('\n');
}

export function buildAlertsMessage(enabled) {
  if (enabled) {
    return '<b>Alerts are on.</b>\nI will send one digest in this chat when new launches appear. Send /alerts off to stop.';
  }
  return '<b>Alerts are off.</b>\nSend /alerts on to get new-launch alerts in this chat.';
}

export function buildAlertsUsageMessage(enabled) {
  return [
    `<b>Alerts are ${enabled ? 'ON' : 'OFF'} for this chat.</b>`,
    'Use /alerts on or /alerts off to change this.',
  ].join('\n');
}

export function buildMainKeyboard() {
  const chainButtons = CHAIN_IDS.map((chain) => ({ text: chainLabel(chain), callback_data: `cmd:${chain}` }));
  const rows = [[{ text: 'Latest', callback_data: 'cmd:new' }, chainButtons[0]]];
  for (let index = 1; index < chainButtons.length; index += 2) {
    rows.push(chainButtons.slice(index, index + 2));
  }
  rows.push([
    { text: 'Alerts on', callback_data: 'alerts:on' },
    { text: 'Alerts off', callback_data: 'alerts:off' },
  ]);
  return { inline_keyboard: rows };
}

export function buildLaunchListMessage({ title, launches = [], now = Date.now(), limit = 5 }) {
  const heading = `<b>${escapeHtml(title)}</b>`;
  if (!launches.length) {
    return `${heading}\nNo launches found yet. The feeds may be warming up. Try again in a moment.`;
  }

  const shown = launches.slice(0, limit);
  const blocks = shown.map((launch, index) => formatLaunchBlock(launch, { index: index + 1, now }));
  let text = `${heading}\n<i>Newest first · ${formatDateTime(now)}</i>\n\n${blocks.join('\n\n')}`;
  if (launches.length > shown.length) {
    text += `\n\n<i>Showing ${shown.length} of ${launches.length}. Use /new or the dashboard for more.</i>`;
  }
  return text;
}

export function buildAlertDigest(launches = [], { maxPerChain = 3, maxTotal = 6, now = Date.now() } = {}) {
  const sorted = [...launches].sort((first, second) => {
    const timeDifference = launchTime(second) - launchTime(first);
    if (timeDifference !== 0) return timeDifference;
    return (CHAIN_ORDER[first.chain] ?? 99) - (CHAIN_ORDER[second.chain] ?? 99);
  });

  const groups = new Map(CHAIN_IDS.map((chain) => [chain, []]));
  for (const launch of sorted) {
    if (groups.has(launch.chain)) groups.get(launch.chain).push(launch);
  }

  const selectedByChain = new Map(CHAIN_IDS.map((chain) => [chain, []]));
  let selectedCount = 0;

  // Give every chain with a new launch one slot first.
  for (const chain of CHAIN_IDS) {
    const group = groups.get(chain);
    if (group.length && selectedCount < maxTotal) {
      selectedByChain.get(chain).push(group[0]);
      selectedCount += 1;
    }
  }

  // Fill the remaining slots in rounds so one busy chain does not crowd out the others.
  let madeProgress = true;
  while (selectedCount < maxTotal && madeProgress) {
    madeProgress = false;
    for (const chain of CHAIN_IDS) {
      if (selectedCount >= maxTotal) break;
      const group = groups.get(chain);
      const chosen = selectedByChain.get(chain);
      const limit = Math.min(group.length, maxPerChain);
      if (chosen.length < limit) {
        chosen.push(group[chosen.length]);
        selectedCount += 1;
        madeProgress = true;
      }
    }
  }

  if (!selectedCount) return '';

  const sections = [];
  let index = 0;
  for (const chain of CHAIN_IDS) {
    const chosen = selectedByChain.get(chain);
    if (!chosen.length) continue;
    const blocks = chosen.map((launch) => formatLaunchBlock(launch, { index: (index += 1), now }));
    sections.push(`<b>${escapeHtml(chainLabel(chain))}</b>\n${blocks.join('\n\n')}`);
  }

  const total = launches.length;
  const header = `🚀 <b>New launches</b>\n<i>${total} new launch${total === 1 ? '' : 'es'} · ${formatDateTime(now)}</i>`;
  const footer = selectedCount < total
    ? `\n\n<i>Showing ${selectedCount} of ${total}. Use /new or the dashboard to see more.</i>`
    : '';
  return `${header}\n\n${sections.join('\n\n')}${footer}`;
}

export function buildStatusMessage(snapshot, { alertsOn = false, now = Date.now() } = {}) {
  const lines = ['<b>Feed status</b>'];

  for (const chain of CHAIN_IDS) {
    const info = snapshot.chains?.[chain];
    if (!info) {
      lines.push(`⚪ <b>${escapeHtml(chainLabel(chain))}</b> — no data yet`);
      continue;
    }
    if (info.status === 'ok') {
      lines.push(`🟢 <b>${escapeHtml(chainLabel(chain))}</b> — ${info.count} launches`);
    } else {
      const cached = info.count ? ` · showing ${info.count} cached` : '';
      lines.push(`🔴 <b>${escapeHtml(chainLabel(chain))}</b> — ${escapeHtml(info.error || 'feed failed')}${cached}`);
    }
  }

  lines.push('');
  lines.push(`Last update: ${formatDateTime(snapshot.updatedAt || now)}`);
  lines.push(`Alerts in this chat: <b>${alertsOn ? 'ON' : 'OFF'}</b>`);
  return lines.join('\n');
}
