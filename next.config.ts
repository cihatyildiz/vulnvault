import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Native/heavy modules used only in Route Handlers and scripts; keep them out of the
  // bundler so their binaries resolve at runtime.
  serverExternalPackages: ['puppeteer', 'sharp'],
  // Response security headers, including the CSP, are set in `proxy.ts` — the policy
  // carries a per-request nonce, which a static header cannot. Verified by
  // tests/e2e/security-headers.spec.ts.
  poweredByHeader: false,
  experimental: {
    // Next buffers any body that passes through the proxy and, past this size (10 MB by
    // default), silently drops the rest, so it has to clear the largest limit a route
    // declares: a 500 MB backup bundle plus its multipart framing. It is one setting for
    // every path, and excluding the upload routes from the proxy instead would take
    // them out from under the headers and request checks applied there.
    proxyClientMaxBodySize: '510mb',
  },
};

export default nextConfig;
