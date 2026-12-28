import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { Engine } from './engine.ts';

const PAGES: Record<string, [string, string]> = {
  '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'],
};

async function body(req: IncomingMessage): Promise<unknown> {
  let text = '';
  for await (const part of req) {
    text += part;
    if (text.length > 10_000) throw new Error('Too much data');
  }
  return JSON.parse(text);
}

// Runs on this computer only. Other websites open in the same browser must not be able to press Approve,
// so the address, the origin and the content type are all checked.
export function dashboard(engine: Engine): Server {
  const server = createServer(async (req, res) => {
    const send = (status: number, type: string, data: string | Buffer) => res.writeHead(status, {
      'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    }).end(data);
    const json = (status: number, data: unknown) => send(status, 'application/json', JSON.stringify(data));
    try {
      const { port } = server.address() as { port: number };
      const host = req.headers.host;
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return json(403, { error: 'Wrong address' });
      const page = PAGES[req.url ?? ''];
      if (req.method === 'GET' && page) return send(200, page[1], readFileSync(new URL(`../web/${page[0]}`, import.meta.url)));
      if (req.method === 'GET' && req.url === '/api/state') return json(200, engine.view());
      if (req.method === 'POST' && req.url === '/api/decide') {
        if (req.headers.origin !== `http://${host}` || req.headers['content-type'] !== 'application/json') return json(403, { error: 'Not allowed' });
        const { incident, decision, digest } = await body(req) as Record<string, unknown>;
        if (typeof incident !== 'number' || typeof digest !== 'string' || (decision !== 'approved' && decision !== 'rejected')) return json(400, { error: 'Something is missing' });
        return json(200, { branch: engine.decide(incident, decision, digest) });
      }
      return json(404, { error: 'Not found' });
    } catch (error) {
      return json(400, { error: error instanceof Error ? error.message : 'Failed' });
    }
  });
  return server;
}
