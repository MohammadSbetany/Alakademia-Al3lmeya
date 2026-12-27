import type { NextConfig } from 'next'

// The Content-Security-Policy is in src/proxy.ts, because it changes with each request
const headers = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Not no-referrer: it also removes the Origin header, which protects the Server Actions
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
]

if (process.env.NODE_ENV === 'production') {
  // Without includeSubDomains: other sites may use the same domain
  headers.push({ key: 'Strict-Transport-Security', value: 'max-age=31536000' })
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  headers: async () => [{ source: '/:path*', headers }],
}

export default nextConfig
