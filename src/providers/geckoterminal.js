import { toNumber } from '../format.js';

export const GECKO_NETWORKS = {
  bnb: 'bsc',
  robinhood: 'robinhood',
  elysium: 'elysium',
  base: 'base',
  ethereum: 'eth',
  arc: 'arc',
  ink: 'ink',
};

const DEX_LABELS = {
  'four-meme': 'four.meme',
  fourmeme: 'four.meme',
  pancakeswap_v2: 'PancakeSwap v2',
  pancakeswap_v3: 'PancakeSwap v3',
  pancakeswap_v4: 'PancakeSwap v4',
  'uniswap-v2-robinhood': 'Uniswap v2',
  'uniswap-v3-robinhood': 'Uniswap v3',
  'uniswap-v4-robinhood': 'Uniswap v4',
  'pons-v3': 'Pons',
  pons: 'Pons',
  flap: 'Flap.sh',
  bankr: 'Bankr',
  long: 'Long.xyz',
  flywheel: 'Flywheel',
  'king-of-the-markets': 'King of the Markets',
  montra: 'Montra',
  'uniswap-v4-elysium': 'Uniswap v4',
  'uniswap-v3-elysium': 'Uniswap v3',
  'uniswap-v2-elysium': 'Uniswap v2',
  'uniswap-v4-base': 'Uniswap v4',
  'uniswap-v3-base': 'Uniswap v3',
  'uniswap-v2-base': 'Uniswap v2',
  'doppler-base': 'Doppler',
  'uniswap-v4-ethereum': 'Uniswap v4',
  'uniswap-v3-ethereum': 'Uniswap v3',
  'uniswap-v2-ethereum': 'Uniswap v2',
  'uniswap-v4-arc': 'Uniswap v4',
  'uniswap-v3-arc': 'Uniswap v3',
  'aero-slipstream-arc': 'Aerodrome Slipstream',
  'uniswap-v4-ink': 'Uniswap v4',
  'uniswap-v3-ink': 'Uniswap v3',
  'uniswap-v2-ink': 'Uniswap v2',
};

export function dexLabel(dexId) {
  if (!dexId) return 'DEX pool';
  if (DEX_LABELS[dexId]) return DEX_LABELS[dexId];
  return String(dexId)
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function normalizeGeckoPools(payload, { chain, network, filters = {} } = {}) {
  const included = new Map(
    (Array.isArray(payload?.included) ? payload.included : []).map((item) => [item.id, item.attributes || {}]),
  );
  const seen = new Set();
  const launches = [];

  for (const pool of Array.isArray(payload?.data) ? payload.data : []) {
    const attributes = pool.attributes || {};
    const relationships = pool.relationships || {};
    const baseId = relationships.base_token?.data?.id || null;
    const quoteId = relationships.quote_token?.data?.id || null;
    const baseToken = baseId ? included.get(baseId) : null;
    const quoteToken = quoteId ? included.get(quoteId) : null;

    let address = baseToken?.address || null;
    if (!address && baseId) {
      address = baseId.startsWith(`${network}_`) ? baseId.slice(network.length + 1) : baseId;
    }
    address = address || attributes.address || null;
    if (!address) continue;

    const id = `${chain}:${String(address).toLowerCase()}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const fallbackSymbol = attributes.name ? String(attributes.name).split(' / ')[0] : '???';
    const symbol = baseToken?.symbol || fallbackSymbol;
    const name = baseToken?.name || symbol;
    const dexId = relationships.dex?.data?.id || null;
    const poolAddress = attributes.address || null;
    const validPoolAddress = typeof poolAddress === 'string' && /^0x[a-fA-F0-9]{40}$/.test(poolAddress);
    const pairUrl = validPoolAddress ? `https://www.geckoterminal.com/${network}/pools/${poolAddress}` : null;
    const imageUrl = typeof baseToken?.image_url === 'string' && baseToken.image_url.startsWith('https://')
      ? baseToken.image_url
      : null;

    const liquidityUsd = toNumber(attributes.reserve_in_usd);
    const volume24hUsd = toNumber(attributes.volume_usd?.h24);
    const sells24h = toNumber(attributes.transactions?.h24?.sells);
    const minLiquidityUsd = toNumber(filters?.minLiquidityUsd);
    const minVolume24hUsd = toNumber(filters?.minVolume24hUsd);
    const requireSells = Object.prototype.hasOwnProperty.call(filters || {}, 'requireSells')
      ? (filters.requireSells !== false && filters.requireSells !== 0 && filters.requireSells !== 'false')
      : false;
    if (minLiquidityUsd !== null && (liquidityUsd || 0) < minLiquidityUsd) continue;
    if (minVolume24hUsd !== null && (volume24hUsd || 0) < minVolume24hUsd) continue;
    if (requireSells && !(sells24h > 0)) continue;

    launches.push({
      id,
      chain,
      name,
      symbol,
      address,
      tokenId: null,
      evmContract: null,
      pairAddress: validPoolAddress ? poolAddress : null,
      pairUrl,
      createdAt: attributes.pool_created_at || null,
      priceUsd: toNumber(attributes.base_token_price_usd),
      fdvUsd: toNumber(attributes.fdv_usd),
      marketCapUsd: toNumber(attributes.market_cap_usd),
      liquidityUsd,
      volume24hUsd,
      priceChange24hPct: toNumber(attributes.price_change_percentage?.h24),
      buys24h: toNumber(attributes.transactions?.h24?.buys),
      sells24h,
      quoteSymbol: quoteToken?.symbol || null,
      dexId,
      dexLabel: dexLabel(dexId),
      launchpad: dexLabel(dexId),
      deployer: null,
      hasMarket: true,
      imageUrl,
      source: 'GeckoTerminal',
      sourceUrl: pairUrl || `https://www.geckoterminal.com/${network}/new-pools`,
    });
  }

  return launches;
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchGeckoLaunches(chain, { fetchImpl = fetch, sleep = defaultSleep, maxRetries = 2, filters = {} } = {}) {
  const network = GECKO_NETWORKS[chain];
  if (!network) throw new Error(`No GeckoTerminal network for ${chain}`);

  const url = `https://api.geckoterminal.com/api/v2/networks/${network}/new_pools?page=1&include=base_token,quote_token`;

  let attempt = 0;
  while (true) {
    let response;
    try {
      response = await fetchImpl(url, {
        headers: {
          Accept: 'application/json;version=20230302',
          'User-Agent': 'LaunchRadar/1.0',
        },
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      if (attempt < maxRetries) {
        attempt += 1;
        await sleep(1000 * attempt);
        continue;
      }
      throw err;
    }

    if (response.status === 429 && attempt < maxRetries) {
      const retryAfter = Number(response.headers?.get?.('retry-after'));
      const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1000
        : 2000 * (attempt + 1);
      console.warn(`GeckoTerminal ${chain} HTTP 429 (attempt ${attempt + 1}); retrying in ${delayMs}ms`);
      attempt += 1;
      await sleep(delayMs);
      continue;
    }

    if (!response.ok) {
      throw new Error(`GeckoTerminal HTTP ${response.status}`);
    }

    const payload = await response.json();
    if (!payload || !Array.isArray(payload.data)) {
      throw new Error('GeckoTerminal returned an unexpected response');
    }

    return normalizeGeckoPools(payload, { chain, network, filters });
  }
}
