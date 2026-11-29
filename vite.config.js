import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig(() => ({
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
      registerType: 'autoUpdate',
      // Registra o service worker sem travar o primeiro desenho da página.
      injectRegister: 'script-defer',
      includeAssets: ['favicon.svg', 'robots.txt', 'apple-touch-icon.png'],
      manifest: {
        name: 'AkrGym | Treino, dieta e evolução',
        short_name: 'AkrGym',
        description: 'Registre treinos, organize a dieta e acompanhe sua evolução.',
        theme_color: '#06080f',
        background_color: '#06080f',
        display: 'standalone',
        orientation: 'portrait',
        // O app mora em /app; o id fixo mantém a mesma instalação para quem já tem o ícone.
        id: '/',
        scope: '/',
        start_url: '/app',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/apple-touch-icon.png',
            sizes: '180x180',
            type: 'image/png',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,xml,txt,webmanifest}'],
        // A splash só é lida pelo iPhone ao abrir o app instalado; não precisa
        // ser baixada na primeira visita. Imagens .webp entram sob demanda (abaixo).
        globIgnores: ['**/splash.png'],
        // Sem rede, só caminhos do app caem no app; "/" e as páginas públicas vêm do cache delas.
        navigateFallback: 'app.html',
        navigateFallbackAllowlist: [/^\/app(\/|$|\?)/],
        navigateFallbackDenylist: [/\.xml$/, /\.txt$/, /\.webmanifest$/],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/firestore\.googleapis\.com\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'firestore-cache',
              expiration: {
                maxEntries: 50,
                maxAgeSeconds: 60 * 60 * 24,
              },
            },
          },
          {
            // Ilustrações (ex.: arte da Home): baixadas quando aparecem, depois ficam offline.
            urlPattern: ({ sameOrigin, url }) => sameOrigin && url.pathname.startsWith('/images/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'imagens',
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
        ],
      },
      }),
    ],
    build: {
      rollupOptions: {
        // Apresentação (index.html), app (app.html → /app) e calculadora pública.
        input: { index: 'index.html', app: 'app.html', calculadora: 'calculadora.html' },
        output: {
          manualChunks: (id) => {
            if (id.includes('node_modules')) {
              if (id.includes('react-dom') || id.includes('/react/')) return 'react-vendor'
              if (id.includes('firebase')) return 'firebase-vendor'
            }
          },
        },
      },
    },
}))
