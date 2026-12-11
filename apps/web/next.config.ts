import path from 'node:path';
import type { NextConfig } from 'next';

// The browser only ever talks to this server. /api/* is proxied to the Express API,
// so the session cookie is first-party and no CORS setup is needed.
const API_URL = process.env.API_URL ?? 'http://localhost:4000';

const config: NextConfig = {
  output: 'standalone',
  // The app lives in a monorepo; trace dependencies from the repo root so the standalone bundle is complete.
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  poweredByHeader: false,
  // Compression buffers server-sent events; answers are streamed token by token.
  compress: false,
  experimental: { proxyClientMaxBodySize: '30mb' },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default config;
