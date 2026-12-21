import { toNumber } from '../format.js';

export const HYPE_LAUNCHES_URL = 'https://hyperliquidwatch.com/api/v1/tokens/launches?limit=30';

export function normalizeHypeLaunches(payload) {
  const tokens = Array.isArray(payload?.launches) ? payload.launches : [];
  const seen = new Set();
  const launches = [];

  for (const token of tokens) {
    const id = `hype:${token.index ?? token.tokenId ?? token.ticker}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const price = toNumber(token.market?.price);
    const circulatingSupply = toNumber(token.circulatingSupply);
    const totalSupply = toNumber(token.totalSupply);
    const maxSupply = toNumber(token.maxSupply);
    const marketCapUsd = price !== null && circulatingSupply !== null ? price * circulatingSupply : null;
    const supplyForFdv = maxSupply ?? totalSupply;
    const fdvUsd = price !== null && supplyForFdv !== null ? price * supplyForFdv : null;
    const ticker = token.ticker || '';
    const symbol = ticker || '???';
    const name = token.fullName || symbol;
    const quote = token.market?.quote || null;
    const tokenId = token.tokenId || null;

    launches.push({
      id,
      chain: 'hype',
      name,
      symbol,
      address: tokenId || token.evmContract || null,
      tokenId,
      evmContract: token.evmContract || null,
      pairAddress: null,
      pairUrl: null,
      createdAt: token.deployTime || null,
      priceUsd: price,
      fdvUsd,
      marketCapUsd,
      liquidityUsd: null,
      volume24hUsd: toNumber(token.market?.volume24hUsd ?? token.volume24hUsd),
      priceChange24hPct: toNumber(token.market?.change24hPct),
      buys24h: null,
      sells24h: null,
      quoteSymbol: quote,
      dexId: 'hypercore',
      dexLabel: quote ? `HIP-1 · ${quote}` : 'HIP-1 spot',
      launchpad: 'Hyperliquid HIP-1',
      deployer: token.deployer || null,
      hasMarket: Boolean(token.market && token.market.coin),
      imageUrl: null,
      source: 'HyperliquidWatch',
      sourceUrl: ticker
        ? `https://hyperliquidwatch.com/tokens/${encodeURIComponent(ticker)}`
        : 'https://hyperliquidwatch.com/tokens',
    });
  }

  return launches;
}

export async function fetchHypeLaunches({ fetchImpl = fetch } = {}) {
  const response = await fetchImpl(HYPE_LAUNCHES_URL, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'LaunchRadar/1.0',
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`HyperliquidWatch HTTP ${response.status}`);
  }

  const payload = await response.json();
  if (!payload || !Array.isArray(payload.launches)) {
    throw new Error('HyperliquidWatch returned an unexpected response');
  }

  return normalizeHypeLaunches(payload);
}
