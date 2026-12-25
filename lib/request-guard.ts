/**
 * The app has no authentication, so binding to loopback is the access control — and a
 * browser on the same machine can cross it on behalf of any site it has open. Two checks
 * close that:
 *
 * - **Host.** DNS rebinding points an attacker's own domain at 127.0.0.1, which makes
 *   their page same-origin with this app. The browser still sends their domain as `Host`.
 *   Any port is accepted: rebinding cannot change the name, and the published port is
 *   the operator's choice.
 * - **Origin.** A form post or `no-cors` fetch reaches the server without a preflight.
 *   It cannot read the answer, but the write has already happened.
 *
 * Runs in the edge runtime: web APIs only.
 */
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i;

/** Returns why a request must be refused, or `null` to let it through. */
export function refusalReason(method: string, pathname: string, headers: Headers): string | null {
  const host = headers.get('host') ?? '';
  if (!LOOPBACK_HOST.test(host)) return 'Host is not a loopback address';

  // Following a link to a page is harmless, since the linking site cannot read it. The
  // API is different: a GET there can export every finding and writes an audit entry.
  const isRead = method === 'GET' || method === 'HEAD';
  if (isRead && !pathname.startsWith('/api/')) return null;

  // Fetch Metadata is set by the browser and cannot be forged by a page. It wins over
  // `Origin`, which our own `Referrer-Policy: no-referrer` turns into "null" on a plain
  // form post. `none` means the user typed the address or used a bookmark.
  const site = headers.get('sec-fetch-site');
  if (site) return site === 'same-origin' || site === 'none' ? null : 'Cross-origin request';

  // No Fetch Metadata: an older browser, which still sends `Origin` on writes, or a
  // non-browser client such as the container healthcheck, which sends neither.
  const origin = headers.get('origin');
  if (origin === null || originHost(origin) === host.toLowerCase()) return null;
  return 'Cross-origin request';
}

function originHost(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}
