import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// `base: './'` keeps the build valid both on localhost and on a GitHub Pages project
// subpath (https://user.github.io/gifts-craft/). Hash routing means no server rewrites.
export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // `prompt`, not `autoUpdate`: a new build waits for the person to accept it. With
      // auto-registration the new worker claimed the page and dropped the old precache
      // while the tab still ran the old bundle, and a navigation could land on nothing.
      // The banner and the reload live in src/components/UpdatePrompt.tsx; the guard for
      // a chunk that no longer exists is src/lib/pwa.ts.
      registerType: 'prompt',
      injectRegister: null,
      includeAssets: [
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/maskable-512.png',
        'icons/apple-touch-icon.png',
        'icons/mark-256.png',
        'icons/gift-256.png',
      ],
      manifest: {
        name: 'GiftsCraft',
        short_name: 'GiftsCraft',
        description: 'Group gifts and Secret Santa, without spoiling the surprise.',
        lang: 'en',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#FAF4E8',
        theme_color: '#D7262E',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        // Explicit, because the defaults follow `registerType`: the worker must not take
        // over a page it did not load. `cleanupOutdatedCaches` still runs, but only once
        // the new worker activates — i.e. after the reload the person accepted.
        skipWaiting: false,
        clientsClaim: false,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Real-time sync must never be served from cache.
            urlPattern: /^https:\/\/(firestore|identitytoolkit|securetoken)\.googleapis\.com\/.*/i,
            handler: 'NetworkOnly',
          },
          {
            // Product images from stores: cheap, non-critical.
            urlPattern: /^https:\/\/.*\.(png|jpe?g|webp|avif)(\?.*)?$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'product-images',
              expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 14 },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      output: {
        // Split Firebase into its own chunk: the app shell stays small and cacheable.
        manualChunks(id: string) {
          if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
            return 'firebase';
          }
          if (id.includes('node_modules/react')) return 'react';
          return undefined;
        },
      },
    },
  },
});
