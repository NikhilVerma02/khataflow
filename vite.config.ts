import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icon.svg',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'pwa-maskable-512x512.png',
        'badge-96x96.png',
        'share-target-sw.js',
      ],
      manifest: {
        name: 'KhataFlow — Expense Tracker',
        short_name: 'KhataFlow',
        description:
          'Local-first expense tracker with flatmate splits, monthly budgets, and credit card billing cycles.',
        theme_color: '#0f766e',
        background_color: '#f6f4ef',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: './',
        scope: './',
        shortcuts: [
          {
            name: 'Add expense',
            short_name: 'Add',
            description: 'Log an expense or split in under 10 seconds',
            url: './#/add',
            icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }],
          },
          {
            name: 'Settle up',
            short_name: 'Settle',
            description: 'Pay friends via UPI or record a settlement',
            url: './#/people',
            icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }],
          },
          {
            name: 'Scan screenshot',
            short_name: 'Scan',
            description: 'Turn a payment screenshot into an expense draft',
            url: './#/add?shared=screenshot',
            icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }],
          },
          {
            name: 'Summary',
            short_name: 'Summary',
            description: 'View monthly spend and card billing statements',
            url: './#/summary',
            icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }],
          },
        ],
        share_target: {
          action: './share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            title: 'title',
            text: 'text',
            files: [
              {
                name: 'screenshot',
                accept: ['image/*'],
              },
            ],
          },
        },
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
        ],
      },
      workbox: {
        importScripts: ['share-target-sw.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: 'index.html',
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/echarts') || id.includes('node_modules/zrender')) {
            return 'charts';
          }
          if (id.includes('node_modules/jspdf')) {
            return 'pdf';
          }
          if (id.includes('node_modules/dexie')) {
            return 'db';
          }
        },
      },
    },
  },
  test: {
    globals: false,
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
