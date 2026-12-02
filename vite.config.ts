/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // Relative, so the same build works at a domain root or under a sub-path such as a GitHub Pages project site.
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // The manifest is the hand-written public/manifest.webmanifest linked from index.html.
      manifest: false,
      includeAssets: ['manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png'],
      workbox: {
        // The shell: every built asset, so the app opens with no network at all.
        globPatterns: ['**/*.{js,css,html,png,webmanifest}'],
        // Any navigation is answered by the cached shell (a deep link or a relaunch from the home screen).
        navigateFallback: 'index.html',
        // Deliberately NO runtime cache for api.themeparks.wiki. The app keeps its own age-stamped cache with an
        // explicit `stale` flag; a service-worker copy would answer offline with an old body and a 200, which the
        // app cannot tell from a live reading (it would show it as live and record it as a fresh observation).
      },
    }),
  ],
  test: {
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'collector/**/*.test.mjs'],
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
  },
})
