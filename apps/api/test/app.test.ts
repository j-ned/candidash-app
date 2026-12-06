import { request as rawHttp } from 'node:http';
import { serve } from '@hono/node-server';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { request, testEnv } from './helpers.js';

describe('app', () => {
  it('reports health once the database answers', async () => {
    const res = await request('/health');

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'ok' });
  });

  it('answers unknown routes with the Nest error shape', async () => {
    const res = await request('/nope');

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      statusCode: 404,
      message: 'Cannot GET /api/v1/nope',
      error: 'Not Found',
    });
  });

  it('sends security headers and only trusts the configured origin', async () => {
    const res = await request('/health', { headers: { Origin: 'https://evil.example' } });

    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});

// GHSA-jpvv-r467-5p4w : le serveur Node lisait un `\` brut comme `/` et résolvait les `..`, ce qui
// faisait atteindre une autre route que celle demandée.
describe('serveur Node', () => {
  it('rejects a raw backslash in the request path', async () => {
    const app = createApp();
    const server = serve({ fetch: (req) => app.fetch(req, testEnv()), port: 0, hostname: '127.0.0.1' });
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('serveur sans port TCP');
    const { port } = address;

    try {
      const status = await new Promise<number | undefined>((resolve, reject) => {
        rawHttp({ host: '127.0.0.1', port, path: '/api/v1/nope\\..\\health' }, (res) => {
          res.resume();
          resolve(res.statusCode);
        })
          .on('error', reject)
          .end();
      });

      expect(status).toBe(400);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
