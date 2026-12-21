# Launch Radar

A memecoin launch tracker and Telegram bot for **HYPE (Hyperliquid)**, **BNB Chain**, **Robinhood Chain**, **Elysium**, **Base**, **Ethereum**, **Arc**, and **Ink**. It watches public launch feeds, shows new tokens on a live dashboard, and sends one Telegram digest when new launches appear.

No database, no build step, and no npm dependencies are needed. It uses Node's built-in `fetch`, `http`, and test runner.

## What it does

- Tracks new launches on all eight chains in one feed.
- Shows price, FDV or market cap, liquidity, 24h volume, 24h change, and buy/sell counts when the source provides them.
- Labels Montra pools on Elysium, and other DEX pools by name.
- Links each BNB, Robinhood, Elysium, Base, Ethereum, Arc, and Ink token to its [Axiom](https://axiom.trade/) page.
- Auto-refreshes the dashboard every 30 seconds.
- Runs a Telegram bot with `/new`, `/hype`, `/bnb`, `/robinhood`, `/elysium`, `/base`, `/ethereum`, `/arc`, `/ink`, `/alerts on`, `/alerts off`, and `/status`.
- Keeps a small local state file so restarts do not repeat old alerts.
- Keeps the last good data for a chain when one feed fails, and marks the feed as degraded.

## Quick start

Requires **Node.js 20.12 or newer** (tested on Node 24).

```bash
npm start
```

Open [http://localhost:3000](http://localhost:3000). The dashboard and API start together. No `npm install` is required.

For development with automatic restart:

```bash
npm run dev
```

## Telegram bot setup

The bot runs inside the same process as the dashboard. It uses long polling, so it does not need a public webhook URL.

1. Open [@BotFather](https://t.me/BotFather) in Telegram and send `/newbot`.
2. Copy the bot token.
3. Create `.env` from `.env.example` and set `TELEGRAM_BOT_TOKEN`:

   ```bash
   cp .env.example .env
   ```

   ```dotenv
   TELEGRAM_BOT_TOKEN=123456:your-token-here
   ```

4. Restart the app with `npm start`.
5. Open the bot in Telegram, send `/start`, then send `/alerts on` in the chat where you want alerts. For a group, add the bot to the group and send `/alerts on` there.

The dashboard's Telegram panel shows the connected bot name when the token is accepted. Keep the token out of commits and chat messages.

### Bot commands

| Command | What it does |
| --- | --- |
| `/start` | Welcome message and shortcut buttons |
| `/help` | Command list |
| `/new` | Latest 5 launches across all eight chains |
| `/hype` | Latest 5 HYPE launches |
| `/bnb` | Latest 5 BNB launches |
| `/robinhood` | Latest 5 Robinhood launches |
| `/elysium` | Latest 5 Elysium launches |
| `/base` | Latest 5 Base launches |
| `/ethereum` | Latest 5 Ethereum launches |
| `/arc` | Latest 5 Arc launches |
| `/ink` | Latest 5 Ink launches |
| `/alerts on` | Send new-launch digests to this chat |
| `/alerts off` | Stop digests in this chat |
| `/status` | Feed status and this chat's alert setting |

### How alerts work

- The first successful start records the current launches as a **baseline**. It does not alert on them.
- After that, each poll looks for launch IDs that are not in the saved state.
- A bot sends **one digest per poll** to every chat that ran `/alerts on`. The digest shows up to 3 launches per chain and 6 launches total, with a count of anything not shown.
- If the bot was offline longer than `BASELINE_IF_OLDER_SECONDS` (10 minutes by default), it starts a new baseline instead of alerting on launches from the downtime.
- Chats that blocked the bot are removed automatically.
- A chat must opt in with `/alerts on` before it gets alerts.

## Data sources

| Chain | Source | What it watches |
| --- | --- | --- |
| HYPE | [HyperliquidWatch](https://hyperliquidwatch.com/developers) | Newest HIP-1 spot token deployments on Hyperliquid, including deployer, deploy time, and market data when live |
| BNB | [GeckoTerminal](https://www.geckoterminal.com/bsc/new-pools) | Newest DEX pools on BNB Chain, with base token metadata and market data |
| Robinhood | [GeckoTerminal](https://www.geckoterminal.com/robinhood/new-pools) | Newest DEX pools on Robinhood Chain, with base token metadata and market data |
| Elysium | [GeckoTerminal](https://www.geckoterminal.com/elysium/new-pools) | Newest DEX pools on Elysium, including Montra pools, with base token metadata and market data |
| Base | [GeckoTerminal](https://www.geckoterminal.com/base/new-pools) | Newest DEX pools on Base, with base token metadata and market data |
| Ethereum | [GeckoTerminal](https://www.geckoterminal.com/eth/new-pools) | Newest DEX pools on Ethereum, with base token metadata and market data |
| Arc | [GeckoTerminal](https://www.geckoterminal.com/arc/new-pools) | Newest DEX pools on Arc, with base token metadata and market data |
| Ink | [GeckoTerminal](https://www.geckoterminal.com/ink/new-pools) | Newest DEX pools on Ink, with base token metadata and market data |
| Axiom (links only) | [Axiom](https://axiom.trade/) | No public launch feed. Token cards on BNB, Robinhood, Elysium, Base, Ethereum, Arc, and Ink link to the token page on Axiom |

All sources work without an API key for these endpoints. HyperliquidWatch allows 60 requests a minute and 3,000 a day per IP without a key. GeckoTerminal's public limit is about 10 calls a minute and can drop under shared IP load. The default poll interval is 60 seconds, which uses seven GeckoTerminal calls and one HyperliquidWatch call per poll. The API cache lasts 75 seconds, longer than the poll interval, so dashboard refreshes read the cache and do not add feed calls. If GeckoTerminal returns 429, the tracker keeps the last cached data and tries again on the next poll.

Notes:

- BNB tracking uses GeckoTerminal's new-pool feed because the four.meme site blocks this server's region. GeckoTerminal includes four.meme pools and other BNB DEX pools.
- Elysium tracking also uses GeckoTerminal. Montra's own public API docs point to `api.montraxyz.com`, which returned a deployment-not-found error during testing, and `montralaunch.com/api` returned HTTP 403 from this server. GeckoTerminal indexes Montra pools and other Elysium pools without a key.
- Axiom has no official public API for its launch feed. This tracker does not call Axiom. It only opens the token page on Axiom from a card link, and only for cards with a full 0x token address. HYPE HIP-1 tokens do not get an Axiom link.
- A new pool is a broad launch signal. It can include non-memecoin tokens or a new pool for an existing token. The feed dedupes by base token address on the EVM chains.
- HYPE uses HIP-1 spot token launches from HyperliquidWatch. A token can be listed before its market is live; those entries show "No market yet".
- Source data can be delayed, incomplete, or wrong. Treat every new launch as high risk. This project is not financial advice.

## Configuration

Copy `.env.example` to `.env` and change what you need.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Dashboard and API port |
| `POLL_INTERVAL_SECONDS` | `60` | How often the tracker fetches all feeds (minimum 10) |
| `CACHE_TTL_SECONDS` | `75` | How long the dashboard, API, and bot commands reuse the last feed result (minimum 5). Keep it longer than the poll interval |
| `TELEGRAM_BOT_TOKEN` | empty | Telegram bot token from BotFather. Leave empty to run only the dashboard |
| `ALERT_MAX_PER_CHAIN` | `3` | Maximum launches per chain in one alert digest |
| `ALERT_MAX_TOTAL` | `6` | Maximum launches across all chains in one alert digest |
| `BASELINE_IF_OLDER_SECONDS` | `600` | Start a new baseline if the saved state is older than this (minimum 60) |
| `STATE_FILE` | `data/state.json` | Optional path for subscribers and seen launch IDs |

## API

- `GET /api/launches` returns `{ updatedAt, launches, chains, errors, bot }`. `bot` contains only enabled, connected, and username status; it never exposes the token.
- `GET /healthz` returns `{ ok: true }`.
- Static files are served from `public/`.

If a chain fails, `/api/launches` still returns that chain's last cached launches, sets `chains[chain].status` to `"error"`, sets `okThisFetch` to `false`, and adds the error to `errors`. The dashboard shows a warning banner.

## Tests

```bash
npm test
```

The tests use Node's built-in test runner and cover:

- HYPE and GeckoTerminal response normalization, DEX labels, and Axiom links.
- Aggregator merging, sorting, caching, and stale data on a feed error.
- Baseline, new-launch detection, persistence, and failed-feed behavior in the poller.
- Telegram message formatting, HTML escaping, bot commands, buttons, and blocked-chat removal.

Tests use fixtures and mocked Telegram/feed calls. They do not need network access.

## Project layout

```text
src/
  index.js              Start dashboard, poller, and optional Telegram bot
  config.js             Environment settings
  chains.js             Chain names and order
  aggregator.js         Fetch all feeds, merge, cache, keep stale data on errors
  providers/
    hyperliquid.js      HyperliquidWatch HYPE launches
    geckoterminal.js    GeckoTerminal new pools for BNB, Robinhood, Elysium, Base, Ethereum, Arc and Ink
  store.js              JSON state for subscribers and seen launch IDs
  poller.js             Baseline, new-launch diff, alert fan-out
  messages.js           Telegram HTML messages
  telegram.js           Telegram long polling and commands
  server.js             HTTP API and static dashboard server
  format.js             Numbers, dates, HTML escaping, Axiom links
public/
  index.html            Dashboard page
  styles.css            Dashboard styles
  app.js                Dashboard data fetching and rendering
test/                   Node test files
```
