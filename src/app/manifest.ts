import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'LifeShelf',
    short_name: 'LifeShelf',
    description: 'Warranties, medicines and groceries in one place, with alerts before anything expires.',
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#f5f6f8',
    theme_color: '#18202e',
    categories: ['productivity', 'utilities', 'shopping'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
    // Long-press the app icon for these.
    shortcuts: [
      { name: 'Scan a bill', url: '/?add=scan', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
      { name: 'Medicines', url: '/medicines', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
      { name: 'Groceries & Household', short_name: 'Groceries', url: '/groceries', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
      { name: 'Personal care', short_name: 'Care', url: '/personal-care', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
    ],
    // Shown in Android/desktop Chrome's richer install sheet.
    screenshots: [
      { src: '/pwa/wide.png', sizes: '1440x900', type: 'image/png', form_factor: 'wide', label: 'Warranties, medicines and groceries at a glance' },
      { src: '/pwa/narrow.png', sizes: '390x844', type: 'image/png', form_factor: 'narrow', label: 'Know what is about to expire' },
    ],
  };
}
