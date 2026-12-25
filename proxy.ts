import { NextResponse, type NextRequest } from 'next/server';
import { refusalReason } from '@/lib/request-guard';

/**
 * Response security headers, including a nonce-based Content-Security-Policy.
 *
 * This was deferred for a long time on the grounds that an unverified CSP is worse than a
 * documented gap. It is verified now: `tests/e2e/security-headers.spec.ts` loads every
 * page state, fails on any CSP violation reported by the browser, and asserts the policy
 * still contains the directives that matter.
 *
 * Why a nonce rather than `script-src 'unsafe-inline'`: Next inlines its bootstrap and
 * streaming payload scripts, so a policy without a nonce would need `unsafe-inline`,
 * which is the one thing a CSP exists to prevent. Next reads the nonce back out of this
 * request header and stamps it onto the scripts it emits. Nonces force dynamic rendering,
 * which costs nothing here because every route is already `force-dynamic`.
 *
 * `style-src` keeps `unsafe-inline` deliberately. Next injects inline `<style>` blocks,
 * and the report preview and risk matrix use inline `style` attributes so the printed PDF
 * is self-contained. Inline style is not a script-execution sink, and the alternative
 * would be an unverifiable policy nobody could keep green.
 */
export function proxy(request: NextRequest): NextResponse {
  const refused = refusalReason(request.method, request.nextUrl.pathname, request.headers);
  if (refused) return new NextResponse(refused, { status: 403 });

  const nonce = crypto.randomUUID().replace(/-/g, '');
  const isProduction = process.env.NODE_ENV === 'production';

  const csp = [
    "default-src 'self'",
    // 'strict-dynamic' lets a nonced script load the chunks it needs without listing them.
    // 'unsafe-eval' is dev-only: the dev server compiles with eval, production does not.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isProduction ? '' : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    // Evidence is served from /api/uploads ('self'); data: covers inlined SVG icons.
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    // Server Actions post back to the same origin. Nothing else is contacted, which is
    // the guarantee docs/SECURITY.md makes about outbound traffic.
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join('; ');

  // Next reads the nonce from the *request* header it is handed.
  const headers = new Headers(request.headers);
  headers.set('content-security-policy', csp);

  const response = NextResponse.next({ request: { headers } });

  response.headers.set('content-security-policy', csp);
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('x-frame-options', 'DENY');
  // Findings and client names appear in URLs; never leak them to another origin.
  response.headers.set('referrer-policy', 'no-referrer');
  response.headers.set('cross-origin-opener-policy', 'same-origin');
  response.headers.set(
    'permissions-policy',
    'camera=(), microphone=(), geolocation=(), usb=(), payment=(), display-capture=()',
  );

  return response;
}

export const config = {
  /*
   * Everything except Next's own build output. `_next/static` is immutable and
   * fingerprinted, and running the proxy over it would add a nonce round trip to every
   * chunk request for no benefit. `_next/image` is deliberately included: the optimiser
   * can fetch local URLs, evidence among them, so it must not sidestep the Host check.
   */
  matcher: ['/((?!_next/static).*)'],
};
