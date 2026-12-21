import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeHypeLaunches } from '../src/providers/hyperliquid.js';
import { dexLabel, normalizeGeckoPools } from '../src/providers/geckoterminal.js';
import { axiomTradeUrl } from '../src/format.js';

test('normalizes HYPE HIP-1 launches and computes valuation fields', () => {
  const launches = normalizeHypeLaunches({
    launches: [
      {
        ticker: 'BACKKK',
        fullName: null,
        tokenId: '0x1ed0',
        index: 1344,
        evmContract: null,
        market: {
          coin: '@1199',
          quote: 'USDC',
          price: 5,
          change24hPct: 10.5,
          volume24hUsd: 1200,
        },
        volume24hUsd: 1200,
        circulatingSupply: 1000000,
        totalSupply: 1000000,
        maxSupply: 1012000,
        deployer: '0xabc',
        deployTime: '2026-12-04T20:07:50.316Z',
      },
    ],
  });

  assert.equal(launches.length, 1);
  const launch = launches[0];
  assert.equal(launch.id, 'hype:1344');
  assert.equal(launch.chain, 'hype');
  assert.equal(launch.symbol, 'BACKKK');
  assert.equal(launch.name, 'BACKKK');
  assert.equal(launch.priceUsd, 5);
  assert.equal(launch.marketCapUsd, 5_000_000);
  assert.equal(launch.fdvUsd, 5_060_000);
  assert.equal(launch.liquidityUsd, null);
  assert.equal(launch.volume24hUsd, 1200);
  assert.equal(launch.priceChange24hPct, 10.5);
  assert.equal(launch.hasMarket, true);
  assert.equal(launch.source, 'HyperliquidWatch');
  assert.equal(launch.sourceUrl, 'https://hyperliquidwatch.com/tokens/BACKKK');
  assert.equal(launch.launchpad, 'Hyperliquid HIP-1');
});

test('keeps HYPE launches that do not have a market yet', () => {
  const [launch] = normalizeHypeLaunches({
    launches: [
      {
        ticker: 'LIQDV',
        fullName: 'Tokenize any Hyperliquid trader on Elysium',
        tokenId: '0x3b85',
        index: 1345,
        market: null,
        deployer: null,
        deployTime: '2026-12-07T01:25:38.803Z',
      },
    ],
  });

  assert.equal(launch.hasMarket, false);
  assert.equal(launch.priceUsd, null);
  assert.equal(launch.marketCapUsd, null);
  assert.equal(launch.fdvUsd, null);
  assert.equal(launch.name, 'Tokenize any Hyperliquid trader on Elysium');
  assert.equal(launch.symbol, 'LIQDV');
});

test('normalizes GeckoTerminal pools, looks up base tokens, and dedupes by token', () => {
  const payload = {
    data: [
      {
        id: 'pool1',
        type: 'pool',
        attributes: {
          address: '0x1111111111111111111111111111111111111111',
          name: 'AAA / WBNB',
          pool_created_at: '2026-12-20T13:00:00Z',
          base_token_price_usd: '0.0001',
          fdv_usd: '100000',
          market_cap_usd: null,
          reserve_in_usd: '5000',
          volume_usd: { h24: '2500' },
          price_change_percentage: { h24: '12.5' },
          transactions: { h24: { buys: 10, sells: 4 } },
        },
        relationships: {
          base_token: { data: { id: 'bsc_0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', type: 'token' } },
          quote_token: { data: { id: 'bsc_0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', type: 'token' } },
          dex: { data: { id: 'four-meme', type: 'dex' } },
        },
      },
      {
        id: 'pool2',
        type: 'pool',
        attributes: {
          address: '0x2222222222222222222222222222222222222222',
          name: 'AAA / USDT',
          pool_created_at: '2026-12-20T12:00:00Z',
        },
        relationships: {
          base_token: { data: { id: 'bsc_0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', type: 'token' } },
          quote_token: { data: { id: 'bsc_0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', type: 'token' } },
          dex: { data: { id: 'pancakeswap_v2', type: 'token' } },
        },
      },
    ],
    included: [
      {
        type: 'token',
        id: 'bsc_0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        attributes: {
          address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          name: 'Alpha',
          symbol: 'AAA',
          image_url: 'https://example.com/a.png',
        },
      },
      {
        type: 'token',
        id: 'bsc_0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        attributes: {
          address: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
          name: 'Wrapped BNB',
          symbol: 'WBNB',
        },
      },
    ],
  };

  const launches = normalizeGeckoPools(payload, { chain: 'bnb', network: 'bsc' });
  assert.equal(launches.length, 1);
  const launch = launches[0];
  assert.equal(launch.id, 'bnb:0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  assert.equal(launch.chain, 'bnb');
  assert.equal(launch.symbol, 'AAA');
  assert.equal(launch.name, 'Alpha');
  assert.equal(launch.quoteSymbol, 'WBNB');
  assert.equal(launch.launchpad, 'four.meme');
  assert.equal(launch.dexLabel, 'four.meme');
  assert.equal(launch.pairUrl, 'https://www.geckoterminal.com/bsc/pools/0x1111111111111111111111111111111111111111');
  assert.equal(launch.fdvUsd, 100000);
  assert.equal(launch.liquidityUsd, 5000);
  assert.equal(launch.volume24hUsd, 2500);
  assert.equal(launch.priceChange24hPct, 12.5);
  assert.equal(launch.buys24h, 10);
  assert.equal(launch.sells24h, 4);
  assert.equal(launch.imageUrl, 'https://example.com/a.png');
});

test('handles missing token metadata, bad pool addresses, and unknown DEX labels', () => {
  const launches = normalizeGeckoPools(
    {
      data: [
        {
          id: 'pool',
          attributes: {
            name: 'XYZ / WETH',
            pool_created_at: '2026-12-20T13:00:00Z',
            address: 'not-an-address',
          },
          relationships: {
            base_token: { data: { id: 'robinhood_0xcccccccccccccccccccccccccccccccccccccccc' } },
            dex: { data: { id: 'new-dex' } },
          },
        },
      ],
      included: [],
    },
    { chain: 'robinhood', network: 'robinhood' },
  );

  assert.equal(launches.length, 1);
  const launch = launches[0];
  assert.equal(launch.symbol, 'XYZ');
  assert.equal(launch.name, 'XYZ');
  assert.equal(launch.address, '0xcccccccccccccccccccccccccccccccccccccccc');
  assert.equal(launch.pairUrl, null);
  assert.equal(launch.sourceUrl, 'https://www.geckoterminal.com/robinhood/new-pools');
  assert.equal(launch.launchpad, 'New Dex');
  assert.equal(dexLabel('four-meme'), 'four.meme');
  assert.equal(dexLabel('montra'), 'Montra');
  assert.equal(dexLabel('uniswap-v4-elysium'), 'Uniswap v4');
  assert.equal(dexLabel(null), 'DEX pool');
});

test('normalizes Elysium Montra pools and builds Axiom links for EVM tokens', () => {
  const address = '0x77bcd88cb9a793e52ce9828e91dd478d9d6edc24';
  const launches = normalizeGeckoPools(
    {
      data: [
        {
          id: 'pool',
          attributes: {
            address: '0xabc',
            name: 'GIFT / USDC',
            pool_created_at: '2026-12-20T15:01:55Z',
            base_token_price_usd: '0.000004',
            fdv_usd: '4351',
          },
          relationships: {
            base_token: { data: { id: `elysium_${address}` } },
            quote_token: { data: { id: 'elysium_0xusdc' } },
            dex: { data: { id: 'montra' } },
          },
        },
      ],
      included: [
        { id: `elysium_${address}`, attributes: { address, name: 'Gift', symbol: 'GIFT' } },
        { id: 'elysium_0xusdc', attributes: { address: '0xusdc', symbol: 'USDC' } },
      ],
    },
    { chain: 'elysium', network: 'elysium' },
  );

  assert.equal(launches.length, 1);
  assert.equal(launches[0].id, `elysium:${address}`);
  assert.equal(launches[0].chain, 'elysium');
  assert.equal(launches[0].launchpad, 'Montra');
  assert.equal(launches[0].quoteSymbol, 'USDC');
  assert.equal(launches[0].sourceUrl, 'https://www.geckoterminal.com/elysium/new-pools');

  assert.equal(
    axiomTradeUrl('elysium', address),
    `https://axiom.trade/token/${address}?chain=ely`,
  );
  assert.equal(axiomTradeUrl('hype', '0x1ed0'), null);
  assert.equal(axiomTradeUrl('bnb', '0x1234'), null);
  assert.equal(axiomTradeUrl('base', address), `https://axiom.trade/token/${address}?chain=base`);
  assert.equal(axiomTradeUrl('ethereum', address), `https://axiom.trade/token/${address}?chain=eth`);
  assert.equal(axiomTradeUrl('arc', address), `https://axiom.trade/token/${address}?chain=arc`);
  assert.equal(axiomTradeUrl('ink', address), `https://axiom.trade/token/${address}?chain=ink`);
  assert.equal(dexLabel('uniswap-v4-base'), 'Uniswap v4');
  assert.equal(dexLabel('doppler-base'), 'Doppler');
  assert.equal(dexLabel('aero-slipstream-arc'), 'Aerodrome Slipstream');
});
