import type { Connect, Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { LIST_PAGE_ROUTE, listPageUrl } from './src/export/importLink.ts';

/**
 * GET /api/list-page?url=<list page address>: fetches one list page for **Import link**,
 * since the site doesn't let other pages read it. Only list page addresses are fetched,
 * and only when the user asks for one.
 */
const listPage: Connect.NextHandleFunction = (req, res) => {
  const send = (status: number, body: string, type = 'text/plain; charset=utf-8') => {
    res.statusCode = status;
    res.setHeader('Content-Type', type);
    res.end(body);
  };
  const url = listPageUrl(new URL(req.url ?? '', 'http://localhost').searchParams.get('url') ?? '');
  if (req.method !== 'GET' || !url) return send(400, 'Not a list page address.');
  fetch(url, { headers: { Accept: 'text/html' }, redirect: 'error', signal: AbortSignal.timeout(15000) })
    .then(async (r) => (r.ok ? send(200, await r.text(), 'text/html; charset=utf-8') : send(502, `The site answered ${r.status}.`)))
    .catch((e: Error) => send(502, `Couldn't reach the site: ${e.message}`));
};

const listPagePlugin = (): Plugin => ({
  name: 'list-page',
  configureServer: (server) => void server.middlewares.use(LIST_PAGE_ROUTE, listPage),
  configurePreviewServer: (server) => void server.middlewares.use(LIST_PAGE_ROUTE, listPage),
});

export default defineConfig({
  plugins: [react(), listPagePlugin()],
  // Listen on this machine only; nothing on the network can reach the dev server.
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
