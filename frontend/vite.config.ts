import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// The browser can't call Transport for NSW directly (CORS), so /api/* is forwarded.
// Dev: this proxy. Deployed: the Lambda in ../backend.
const proxy = {
  '/api': {
    target: 'https://api.transport.nsw.gov.au',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api/, '/v1/tp'),
  },
};

// GitHub Pages serves the app from /<repo>/; the deploy workflow sets BASE_PATH.
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  server: { proxy },
  preview: { proxy },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: 'Commute View',
        short_name: 'Commute',
        description: 'Sydney train departures, door to door.',
        theme_color: '#0d1114',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        start_url: base,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell is cached; live API calls always go to the network.
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [],
      },
    }),
  ],
});
