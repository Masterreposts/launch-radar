import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '..', 'public');

function readBody(request) {
  return new Promise((resolve) => {
    let data = '';
    request.on('data', (chunk) => { data += chunk; });
    request.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
    request.on('error', () => resolve({}));
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(response, statusCode, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  response.end(body);
}

export function createServer({
  aggregator,
  getBotStatus = () => ({ enabled: false, connected: false, username: null }),
  paperTradeStore = null,
  paperBots = null,
  logger = console,
}) {
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url || '/', 'http://localhost');

      if (request.method === 'GET' && url.pathname === '/api/launches') {
        const snapshot = await aggregator.getSnapshot();
        sendJson(response, 200, { ...snapshot, bot: getBotStatus() });
        return;
      }

      if (request.method === 'GET' && url.pathname === '/healthz') {
        sendJson(response, 200, { ok: true });
        return;
      }

      if (request.method === 'GET' && url.pathname === '/api/paper-trades') {
        const trades = paperTradeStore ? paperTradeStore.list() : [];
        sendJson(response, 200, {
          trades,
          bots: paperBots ? paperBots.getBots() : [],
          summary: paperTradeStore ? paperTradeStore.summary() : { total: 0, open: 0, closed: 0, realizedPnlUsd: 0, openSizeUsd: 0 },
        });
        return;
      }

      if (request.method === 'GET' && url.pathname === '/api/bots') {
        sendJson(response, 200, { bots: paperBots ? paperBots.getBots() : [] });
        return;
      }

      if (request.method === 'POST' && url.pathname === '/api/paper-trades/sell-all') {
        const body = await readBody(request);
        const percent = body?.percent;
        const strategy = body?.strategy || null;
        const candidates = paperTradeStore
          ? paperTradeStore.list().filter((trade) => trade.status === 'open' && (!strategy || trade.strategy === strategy))
          : [];
        const updated = [];
        for (const trade of candidates) {
          const result = paperTradeStore.sell(trade.id, percent, trade.currentPrice);
          if (result) updated.push(result);
        }
        sendJson(response, 200, {
          trades: updated,
          summary: paperTradeStore ? paperTradeStore.summary() : { total: 0, open: 0, closed: 0, realizedPnlUsd: 0, openSizeUsd: 0 },
        });
        return;
      }

      const sellMatch = url.pathname.match(/^\/api\/paper-trades\/([^/]+)\/sell$/);
      if (request.method === 'POST' && sellMatch) {
        const id = decodeURIComponent(sellMatch[1]);
        const body = await readBody(request);
        const trade = paperTradeStore ? paperTradeStore.findById(id) : null;
        if (!trade) {
          sendJson(response, 404, { error: 'Not found' });
          return;
        }
        const updated = paperTradeStore.sell(id, body?.percent, trade.currentPrice);
        sendJson(response, 200, { trade: updated });
        return;
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        sendJson(response, 405, { error: 'Method not allowed' });
        return;
      }

      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        sendJson(response, 400, { error: 'Bad request' });
        return;
      }

      const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const filePath = path.resolve(publicDir, relativePath);
      if (filePath !== publicDir && !filePath.startsWith(publicDir + path.sep)) {
        sendJson(response, 403, { error: 'Forbidden' });
        return;
      }

      let stat = null;
      try {
        stat = await fs.promises.stat(filePath);
      } catch {
        stat = null;
      }

      if (!stat || !stat.isFile()) {
        if (path.extname(relativePath) === '') {
          const html = await fs.promises.readFile(path.join(publicDir, 'index.html'));
          response.writeHead(200, {
            'Content-Type': MIME_TYPES['.html'],
            'Cache-Control': 'no-cache',
          });
          response.end(request.method === 'HEAD' ? undefined : html);
          return;
        }
        sendJson(response, 404, { error: 'Not found' });
        return;
      }

      const extension = path.extname(filePath).toLowerCase();
      const body = await fs.promises.readFile(filePath);
      response.writeHead(200, {
        'Content-Type': MIME_TYPES[extension] || 'application/octet-stream',
        'Cache-Control': (extension === '.html' || relativePath === 'app.js') ? 'no-cache' : 'public, max-age=300',
        'Content-Length': body.length,
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch (err) {
      logger.error(`HTTP request failed: ${err.message}`);
      if (!response.headersSent) {
        sendJson(response, 500, { error: 'Internal server error' });
      } else {
        response.end();
      }
    }
  });
}
