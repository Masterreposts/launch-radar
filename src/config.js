import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadEnvFile() {
  try {
    if (typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(path.join(rootDir, '.env'));
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      console.warn(`Could not load .env: ${err.message}`);
    }
  }
}

loadEnvFile();

function intFromEnv(name, fallback, { min = 0 } = {}) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < min) {
    console.warn(`Invalid ${name}=${raw}. Using ${fallback}.`);
    return fallback;
  }
  return value;
}

export const config = {
  rootDir,
  port: intFromEnv('PORT', 3000, { min: 1 }),
  pollIntervalMs: intFromEnv('POLL_INTERVAL_SECONDS', 60, { min: 10 }) * 1000,
  cacheTtlMs: intFromEnv('CACHE_TTL_SECONDS', 75, { min: 5 }) * 1000,
  telegramBotToken: (process.env.TELEGRAM_BOT_TOKEN || '').trim(),
  alertMaxPerChain: intFromEnv('ALERT_MAX_PER_CHAIN', 3, { min: 1 }),
  alertMaxTotal: intFromEnv('ALERT_MAX_TOTAL', 6, { min: 1 }),
  baselineIfOlderMs: intFromEnv('BASELINE_IF_OLDER_SECONDS', 600, { min: 60 }) * 1000,
  geckoStaggerMs: intFromEnv('GECKO_STAGGER_MS', 250, { min: 0 }),
  paperPriceFetchLimit: intFromEnv('PAPER_PRICE_FETCH_LIMIT', 3, { min: 0 }),
  paperPriceFetchStaggerMs: intFromEnv('PAPER_PRICE_FETCH_STAGGER_MS', 250, { min: 0 }),
  minLiquidityUsd: intFromEnv('MIN_LIQUIDITY_USD', 1000, { min: 0 }),
  minVolume24hUsd: intFromEnv('MIN_VOLUME_24H_USD', 100, { min: 0 }),
  requireSells: (process.env.REQUIRES_SELLS || 'true').toLowerCase() !== 'false',
  baseMinLiquidityUsd: intFromEnv('BASE_MIN_LIQUIDITY_USD', 0, { min: 0 }),
  baseMinVolume24hUsd: intFromEnv('BASE_MIN_VOLUME_24H_USD', 0, { min: 0 }),
  baseRequireSells: (process.env.BASE_REQUIRE_SELLS || 'false').toLowerCase() !== 'false',
  stateFile: process.env.STATE_FILE
    ? path.resolve(rootDir, process.env.STATE_FILE)
    : path.join(rootDir, 'data', 'state.json'),
};
