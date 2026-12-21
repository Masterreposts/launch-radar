import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAlertDigest,
  buildLaunchListMessage,
  buildStatusMessage,
  buildWelcomeMessage,
} from '../src/messages.js';
import { escapeHtml, formatAge, formatUsd } from '../src/format.js';

const NOW = Date.parse('2026-12-20T13:00:00.000Z');

function makeLaunch(overrides = {}) {
  return {
    id: 'hype:1',
    chain: 'hype',
    symbol: 'SYM',
    name: 'Sample Token',
    pairUrl: null,
    sourceUrl: 'https://example.com/token',
    createdAt: '2026-12-20T12:58:00.000Z',
    priceUsd: 0.001,
    fdvUsd: 100000,
    marketCapUsd: 90000,
    liquidityUsd: 20000,
    volume24hUsd: 5000,
    priceChange24hPct: 12.5,
    hasMarket: true,
    ...overrides,
  };
}

test('formats USD values, ages, and HTML safely', () => {
  assert.equal(formatUsd(0.0000000151), '$0.0000000151');
  assert.equal(formatUsd(1250000), '$1.25M');
  assert.equal(formatUsd(0), '$0');
  assert.equal(formatUsd(1e-15), '~$0.000000000001');
  assert.equal(formatUsd(null), '—');
  assert.equal(formatAge('2026-12-20T12:58:00.000Z', NOW), '2m ago');
  assert.equal(formatAge(null, NOW), 'time unknown');
  assert.equal(escapeHtml('<b>&"</b>'), '&lt;b&gt;&amp;&quot;&lt;/b&gt;');
});

test('launch list escapes token text and drops unsafe URLs', () => {
  const launch = makeLaunch({
    symbol: '<img src=x>',
    name: 'Bad <script>alert(1)</script>',
    sourceUrl: 'javascript:alert(1)',
  });
  const text = buildLaunchListMessage({
    title: 'Latest launches',
    launches: [launch],
    now: NOW,
    limit: 5,
  });

  assert.ok(text.includes('&lt;img src=x&gt;'));
  assert.ok(!text.includes('<img'));
  assert.ok(!text.includes('<script>alert(1)</script>'));
  assert.ok(!text.includes('javascript:'));
  assert.ok(text.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('launch list shows a limited number of launches and links', () => {
  const launches = [makeLaunch(), makeLaunch({ id: 'bnb:1', chain: 'bnb', sourceUrl: 'https://example.com/bnb' })];
  const text = buildLaunchListMessage({
    title: 'Latest launches — all chains',
    launches,
    now: NOW,
    limit: 1,
  });

  assert.ok(text.includes('Latest launches — all chains'));
  assert.ok(text.includes('$SYM'));
  assert.ok(!text.includes('example.com/bnb'));
  assert.ok(text.includes('Showing 1 of 2'));
});

test('alert digest includes every chain and respects per-chain and total caps', () => {
  const launches = [];
  for (let index = 4; index >= 1; index -= 1) {
    launches.push(makeLaunch({
      id: `hype:${index}`,
      chain: 'hype',
      symbol: `H${index}`,
      createdAt: `2026-12-20T12:5${index}:00.000Z`,
    }));
    launches.push(makeLaunch({
      id: `bnb:${index}`,
      chain: 'bnb',
      symbol: `B${index}`,
      createdAt: `2026-12-20T12:4${index}:00.000Z`,
    }));
  }
  launches.push(makeLaunch({
    id: 'robinhood:1',
    chain: 'robinhood',
    symbol: 'R1',
    createdAt: '2026-12-20T12:30:00.000Z',
  }));

  const text = buildAlertDigest(launches, { maxPerChain: 2, maxTotal: 4, now: NOW });

  assert.ok(text.includes('9 new launches'));
  assert.ok(text.includes('$H4'));
  assert.ok(text.includes('$H3'));
  assert.ok(text.includes('$B4'));
  assert.ok(text.includes('$R1'));
  assert.ok(!text.includes('$B3'));
  assert.ok(text.includes('Showing 4 of 9'));
  assert.ok(text.indexOf('<b>HYPE</b>') < text.indexOf('<b>BNB</b>'));
  assert.ok(text.indexOf('<b>BNB</b>') < text.indexOf('<b>Robinhood</b>'));
});

test('status message shows feed errors and alert state', () => {
  const text = buildStatusMessage(
    {
      updatedAt: '2026-12-20T13:00:00.000Z',
      chains: {
        hype: { status: 'ok', count: 30 },
        bnb: { status: 'error', count: 12, error: 'GeckoTerminal HTTP 429' },
        robinhood: { status: 'ok', count: 20 },
      },
    },
    { alertsOn: true, now: NOW },
  );

  assert.ok(text.includes('HYPE'));
  assert.ok(text.includes('30 launches'));
  assert.ok(text.includes('GeckoTerminal HTTP 429'));
  assert.ok(text.includes('showing 12 cached'));
  assert.ok(text.includes('Alerts in this chat: <b>ON</b>'));
});

test('welcome message greets the user safely', () => {
  const text = buildWelcomeMessage('<Ada>');
  assert.ok(text.includes('Hi &lt;Ada&gt;.'));
  assert.ok(text.includes('/alerts on'));
});
