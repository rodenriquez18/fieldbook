import type { MetadataRoute } from 'next';

/** Installable to the home screen (spec: Evidence capture > devices). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Fieldbook',
    short_name: 'Fieldbook',
    description: 'Physical-world experimentation platform',
    start_url: '/today',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#f7f5f0',
    theme_color: '#f7f5f0',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
