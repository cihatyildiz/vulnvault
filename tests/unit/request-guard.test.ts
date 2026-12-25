import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from '@/proxy';

/**
 * There is no authentication, so these two checks are what stand between another website
 * open in the assessor's browser and their findings. Driven through the proxy itself
 * so that unhooking the guard fails here.
 */
function status(path: string, headers: Record<string, string>, method = 'GET'): number {
  return proxy(new NextRequest(`http://127.0.0.1:3000${path}`, { method, headers })).status;
}

const HOST = '127.0.0.1:3000';

describe('Host allowlist (DNS rebinding)', () => {
  it.each([HOST, 'localhost:3000', '[::1]:3000', 'LOCALHOST:3000', '127.0.0.1', 'localhost:8080'])(
    'allows %s',
    (host) => {
      expect(status('/', { host })).toBe(200);
    },
  );

  it.each([
    'evil.example',
    'evil.example:3000',
    '127.0.0.1.evil.example:3000',
    'localhost.evil.example',
    'evil.example@127.0.0.1:3000',
    '0.0.0.0:3000',
    '192.168.1.10:3000',
    '',
  ])('refuses %j', (host) => {
    expect(status('/api/backup/export', { host })).toBe(403);
    expect(status('/', { host })).toBe(403);
  });
});

describe('cross-origin requests (CSRF)', () => {
  const writes = ['/api/backup/import', '/api/uploads', '/api/branding', '/assessments/abc'];

  it.each(writes)('refuses a cross-site POST to %s', (path) => {
    expect(status(path, { host: HOST, 'sec-fetch-site': 'cross-site' }, 'POST')).toBe(403);
    expect(status(path, { host: HOST, origin: 'https://evil.example' }, 'POST')).toBe(403);
    expect(status(path, { host: HOST, origin: 'null' }, 'POST')).toBe(403);
  });

  it('treats another port on the same machine as foreign', () => {
    const headers = { host: HOST, 'sec-fetch-site': 'same-site' };
    expect(status('/api/uploads', headers, 'POST')).toBe(403);
    expect(status('/api/uploads', { host: HOST, origin: 'http://127.0.0.1:8080' }, 'POST')).toBe(403);
  });

  it('refuses a cross-site DELETE', () => {
    expect(status('/api/evidence/abc', { host: HOST, 'sec-fetch-site': 'cross-site' }, 'DELETE')).toBe(403);
  });

  it('refuses a cross-site GET of the API, backup export included', () => {
    expect(status('/api/backup/export', { host: HOST, 'sec-fetch-site': 'cross-site' })).toBe(403);
  });

  it('allows the app calling itself', () => {
    const origin = `http://${HOST}`;
    expect(status('/api/uploads', { host: HOST, origin, 'sec-fetch-site': 'same-origin' }, 'POST')).toBe(200);
    expect(status('/api/uploads', { host: HOST, origin }, 'POST')).toBe(200);
    // `Referrer-Policy: no-referrer` makes a plain form post send `Origin: null`.
    expect(status('/', { host: HOST, origin: 'null', 'sec-fetch-site': 'same-origin' }, 'POST')).toBe(200);
  });

  it('allows the address bar and non-browser clients', () => {
    expect(status('/api/backup/export', { host: HOST, 'sec-fetch-site': 'none' })).toBe(200);
    expect(status('/api/health', { host: HOST })).toBe(200);
  });

  it('allows following a link to a page from elsewhere', () => {
    expect(status('/', { host: HOST, 'sec-fetch-site': 'cross-site' })).toBe(200);
  });
});
