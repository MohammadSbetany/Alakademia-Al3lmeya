import { isIPv4 } from 'node:net'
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
  // The limit in src/proxy.ts must see which pages the browser loads in advance. Without this, Next.js hides the header
  skipProxyUrlNormalize: true,
  // The site uses no next/image. Its service asks the site again without the address of the visitor, which makes a false alarm,
  // and writes the text of a visitor into the log
  images: { unoptimized: true },
  // The proxy does not see and count these folders. So a file that is missing there gets the short answer of the built files,
  // not a whole page, and no Server Action runs there
  rewrites: async () => ({
    beforeFiles: [],
    afterFiles: [{ source: '/:folder(fonts|images|pdfjs)/:path*', destination: '/_next/static/missing' }],
    fallback: [],
  }),
  headers: async () => [
    { source: '/:path*', headers },
    // Else the browser asks at every full load whether they are still the same. A new font needs a new file name
    { source: '/fonts/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    { source: '/images/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }] },
    // The version of pdfjs is in the path, so an update gets new addresses
    { source: '/pdfjs/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
  ],
  // globalNotFound: src/app/global-not-found.tsx, the page for an address that no page has, with the navigation.
  // With proxy.ts, Next.js silently cuts a body after 10 MB. A Word file may have exactly 10 MB, and the route must
  // see that a larger one is larger. It still reads at most 10 MB and one part
  experimental: { globalNotFound: true, proxyClientMaxBodySize: '11mb' },
}

// To try the development server on a phone (task 41): the address of this computer, as the phone opens it.
// Only one host name or IPv4 address, so no wildcard can let other sites in.
const phoneHost = process.env.PHONE_HOST ?? ''
const isHost = isIPv4(phoneHost) || /^([a-z0-9-]+\.)*[a-z0-9-]*[a-z][a-z0-9-]*$/i.test(phoneHost)
if (process.env.NODE_ENV === 'development' && isHost) {
  nextConfig.allowedDevOrigins = [phoneHost]
  // The round button of Next.js covers the page on a small screen
  nextConfig.devIndicators = false
}

export default nextConfig
