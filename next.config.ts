import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV === 'development';
const useEmulators = process.env.NEXT_PUBLIC_USE_EMULATORS === 'true';

/** Orígenes permitidos: Firebase (Auth y Firestore) y el SDK de Meta para Embedded Signup. */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://connect.facebook.net${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob: data:",
  "font-src 'self'",
  `connect-src 'self' https://*.googleapis.com https://www.facebook.com https://graph.facebook.com${
    isDev || useEmulators ? ' http://127.0.0.1:* http://localhost:* ws://localhost:* ws://127.0.0.1:*' : ''
  }`,
  'frame-src https://www.facebook.com https://web.facebook.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  poweredByHeader: false,
  serverExternalPackages: ['firebase-admin'],
  // /instalacion publica este archivo en Firebase.
  outputFileTracingIncludes: { '/api/instalacion': ['firestore.rules'] },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
        ],
      },
      { source: '/api/(.*)', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
    ];
  },
};

export default nextConfig;
