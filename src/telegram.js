import { CHAINS, CHAIN_IDS } from './chains.js';
import {
  buildAlertDigest,
  buildAlertsMessage,
  buildAlertsUsageMessage,
  buildHelpMessage,
  buildLaunchListMessage,
  buildMainKeyboard,
  buildStatusMessage,
  buildWelcomeMessage,
} from './messages.js';

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createTelegramBot({
  token,
  store,
  aggregator,
  config,
  logger = console,
  fetchImpl = fetch,
  sleepImpl = defaultSleep,
  now = () => Date.now(),
}) {
  const apiBase = `https://api.telegram.org/bot${token}`;
  let me = null;
  let running = false;
  let loopPromise = null;
  let initialOffset = 0;

  async function api(method, payload = {}, { timeoutMs = 15000 } = {}) {
    const response = await fetchImpl(`${apiBase}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });

    let data = null;
    try {
      data = await response.json();
    } catch {
      // The error below includes the HTTP status.
    }

    if (!response.ok || !data?.ok) {
      const error = new Error(data?.description || `Telegram ${method} failed with HTTP ${response.status}`);
      error.errorCode = data?.error_code ?? response.status;
      error.retryAfter = data?.parameters?.retry_after ?? null;
      throw error;
    }
    return data.result;
  }

  async function sendMessage(chatId, text, extra = {}) {
    const payload = {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...extra,
    };

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await api('sendMessage', payload);
      } catch (err) {
        if (err.errorCode === 429 && attempt === 0) {
          await sleepImpl(Math.max(1, Number(err.retryAfter) || 1) * 1000);
          continue;
        }
        throw err;
      }
    }
    return null;
  }

  function isAlertsOn(chatId) {
    return store.getState().subscribers.includes(chatId);
  }

  async function sendAlertsToggle(chatId, enabled) {
    const changed = enabled ? store.subscribe(chatId) : store.unsubscribe(chatId);
    if (changed) await store.save();
    await sendMessage(chatId, buildAlertsMessage(enabled), { reply_markup: buildMainKeyboard() });
  }

  async function sendLaunchList(chatId, chain = null) {
    const snapshot = await aggregator.getSnapshot();
    const launches = chain
      ? snapshot.launches.filter((launch) => launch.chain === chain)
      : snapshot.launches;
    const title = chain ? `Latest ${CHAINS[chain].label} launches` : 'Latest launches — all chains';
    await sendMessage(
      chatId,
      buildLaunchListMessage({ title, launches, now: now(), limit: 5 }),
      { reply_markup: buildMainKeyboard() },
    );
  }

  async function handleCommand(chatId, command, args = [], firstName = '') {
    switch (command) {
      case '/start':
        await sendMessage(chatId, buildWelcomeMessage(firstName), { reply_markup: buildMainKeyboard() });
        return;
      case '/help':
        await sendMessage(chatId, buildHelpMessage(), { reply_markup: buildMainKeyboard() });
        return;
      case '/new':
        await sendLaunchList(chatId);
        return;
      case '/hype':
      case '/bnb':
      case '/robinhood':
      case '/elysium':
      case '/base':
      case '/ethereum':
      case '/arc':
      case '/ink':
        if (CHAIN_IDS.includes(command.slice(1))) {
          await sendLaunchList(chatId, command.slice(1));
          return;
        }
        break;
      case '/alerts': {
        const action = String(args[0] || '').toLowerCase();
        if (action === 'on') {
          await sendAlertsToggle(chatId, true);
          return;
        }
        if (action === 'off') {
          await sendAlertsToggle(chatId, false);
          return;
        }
        await sendMessage(chatId, buildAlertsUsageMessage(isAlertsOn(chatId)), {
          reply_markup: buildMainKeyboard(),
        });
        return;
      }
      case '/status': {
        const snapshot = await aggregator.getSnapshot();
        await sendMessage(
          chatId,
          buildStatusMessage(snapshot, { alertsOn: isAlertsOn(chatId), now: now() }),
        );
        return;
      }
      default:
        await sendMessage(chatId, 'Unknown command. Send /help to see the available commands.');
    }
  }

  async function handleCallback(query) {
    const chatId = query?.message?.chat?.id;
    const data = query?.data || '';
    if (!chatId) return;

    try {
      await api('answerCallbackQuery', { callback_query_id: query.id });
    } catch (err) {
      logger.warn(`Could not answer callback query: ${err.message}`);
    }

    if (data.startsWith('cmd:')) {
      const command = data.slice(4);
      if (command === 'new' || CHAIN_IDS.includes(command)) {
        await sendLaunchList(chatId, command === 'new' ? null : command);
      }
      return;
    }
    if (data === 'alerts:on') {
      await sendAlertsToggle(chatId, true);
      return;
    }
    if (data === 'alerts:off') {
      await sendAlertsToggle(chatId, false);
    }
  }

  async function handleUpdate(update) {
    if (update.message) {
      const message = update.message;
      const text = typeof message.text === 'string' ? message.text.trim() : '';
      const chatId = message.chat?.id;
      if (!text || !chatId || !text.startsWith('/')) return;

      const parts = text.split(/\s+/);
      const command = parts[0].split('@')[0].toLowerCase();
      await handleCommand(chatId, command, parts.slice(1), message.from?.first_name || '');
      return;
    }

    if (update.callback_query) {
      await handleCallback(update.callback_query);
    }
  }

  async function pollLoop() {
    let offset = initialOffset;
    while (running) {
      try {
        const updates = await api(
          'getUpdates',
          { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] },
          { timeoutMs: 35000 },
        );
        for (const update of updates || []) {
          offset = Math.max(offset, update.update_id + 1);
          try {
            await handleUpdate(update);
          } catch (err) {
            logger.error(`Telegram update failed: ${err.message}`);
          }
        }
      } catch (err) {
        if (!running) break;
        logger.error(`Telegram polling failed: ${err.message}`);
        await sleepImpl(5000);
      }
    }
  }

  async function start() {
    me = await api('getMe');
    try {
      // Skip commands that arrived while the bot was offline instead of replaying them.
      const pending = await api('getUpdates', { offset: -1, timeout: 0, limit: 1 });
      const lastUpdate = Array.isArray(pending) ? pending[pending.length - 1] : null;
      initialOffset = lastUpdate ? lastUpdate.update_id + 1 : 0;
    } catch (err) {
      logger.warn(`Could not reset the Telegram update offset: ${err.message}`);
    }
    if (!running) {
      running = true;
      loopPromise = pollLoop();
    }
    return me;
  }

  async function stop() {
    running = false;
    loopPromise = null;
  }

  async function broadcastNewLaunches(launches, snapshot) {
    const subscribers = store.getSubscribers();
    if (!subscribers.length || !launches.length) return;

    const text = buildAlertDigest(launches, {
      maxPerChain: config.alertMaxPerChain,
      maxTotal: config.alertMaxTotal,
      now: now(),
    });
    if (!text) return;

    for (const chatId of subscribers) {
      try {
        await sendMessage(chatId, text, { reply_markup: buildMainKeyboard() });
      } catch (err) {
        const unreachable = err.errorCode === 403
          || (err.errorCode === 400 && /chat not found|bot was blocked|user is deactivated/i.test(err.message));
        if (unreachable) {
          store.unsubscribe(chatId);
          await store.save();
          logger.warn(`Removed unreachable Telegram chat ${chatId}: ${err.message}`);
        } else {
          logger.error(`Could not alert Telegram chat ${chatId}: ${err.message}`);
        }
      }
    }
  }

  function getStatus() {
    return {
      enabled: Boolean(token),
      connected: Boolean(me),
      username: me?.username || null,
    };
  }

  return { start, stop, handleUpdate, handleCommand, broadcastNewLaunches, getStatus, sendMessage };
}
