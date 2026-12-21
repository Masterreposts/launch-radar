import fs from 'node:fs';
import path from 'node:path';
import { CHAIN_IDS } from './chains.js';

const MAX_SEEN_PER_CHAIN = 2000;

function emptySeen() {
  return Object.fromEntries(CHAIN_IDS.map((chain) => [chain, []]));
}

function initialState() {
  return {
    version: 1,
    initialized: false,
    seen: emptySeen(),
    subscribers: [],
    lastPollAt: null,
    updatedAt: null,
  };
}

export function createStore({ file, now = () => Date.now(), logger = console } = {}) {
  let state = initialState();
  let saveChain = Promise.resolve();

  function load() {
    try {
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw);
      const seen = emptySeen();

      for (const chain of CHAIN_IDS) {
        const ids = Array.isArray(parsed?.seen?.[chain]) ? parsed.seen[chain] : [];
        seen[chain] = [...new Set(ids.filter((id) => typeof id === 'string'))].slice(-MAX_SEEN_PER_CHAIN);
      }

      const subscribers = Array.isArray(parsed?.subscribers)
        ? [...new Set(parsed.subscribers.filter((id) => Number.isInteger(id)))]
        : [];

      state = {
        version: 1,
        initialized: Boolean(parsed?.initialized),
        seen,
        subscribers,
        lastPollAt: typeof parsed?.lastPollAt === 'string' ? parsed.lastPollAt : null,
        updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : null,
      };
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        logger.warn(`Could not read ${file}: ${err.message}. Starting with empty state.`);
      }
    }
    return state;
  }

  function markSeen(chain, ids) {
    const list = state.seen[chain];
    if (!list) return 0;

    const existing = new Set(list);
    let added = 0;
    for (const id of ids) {
      if (!existing.has(id)) {
        existing.add(id);
        list.push(id);
        added += 1;
      }
    }

    if (list.length > MAX_SEEN_PER_CHAIN) {
      state.seen[chain] = list.slice(-MAX_SEEN_PER_CHAIN);
    }
    return added;
  }

  function subscribe(chatId) {
    if (!Number.isInteger(chatId)) return false;
    if (state.subscribers.includes(chatId)) return false;
    state.subscribers.push(chatId);
    return true;
  }

  function unsubscribe(chatId) {
    const before = state.subscribers.length;
    state.subscribers = state.subscribers.filter((id) => id !== chatId);
    return state.subscribers.length !== before;
  }

  function setBaseline({ initialized = true, lastPollAt = new Date(now()).toISOString() } = {}) {
    state.initialized = initialized;
    state.lastPollAt = lastPollAt;
  }

  function save() {
    saveChain = saveChain
      .catch(() => {})
      .then(async () => {
        state.updatedAt = new Date(now()).toISOString();
        const payload = JSON.stringify(state, null, 2);
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
        const temporaryFile = `${file}.${process.pid}.tmp`;
        await fs.promises.writeFile(temporaryFile, payload, 'utf8');
        await fs.promises.rename(temporaryFile, file);
      })
      .catch((err) => {
        logger.error(`Could not save ${file}: ${err.message}`);
      });
    return saveChain;
  }

  return {
    load,
    save,
    markSeen,
    subscribe,
    unsubscribe,
    setBaseline,
    getState: () => state,
    getSubscribers: () => [...state.subscribers],
  };
}
