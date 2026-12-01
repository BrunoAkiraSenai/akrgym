import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

// CPF e endereço de quem vende ficam em vendedor.local.json, fora do Git (o
// repositório é público). Entram só nas páginas legais do build.
const PAGINAS_LEGAIS = ['dist/termos.html', 'dist/privacidade.html']
export function lerVendedor(caminho = 'vendedor.local.json') {
  if (!existsSync(caminho)) return null
  const dados = JSON.parse(readFileSync(caminho, 'utf8'))
  const completo = /^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(dados.cpf || '') && String(dados.endereco || '').length > 10 && !/\[/.test(dados.endereco)
  return completo ? dados : null
}
const dadosDoVendedor = () => ({
  name: 'dados-do-vendedor',
  apply: 'build',
  closeBundle() {
    const vendedor = lerVendedor()
    for (const arquivo of PAGINAS_LEGAIS) {
      if (!existsSync(arquivo)) continue
      const html = readFileSync(arquivo, 'utf8')
      writeFileSync(arquivo, html
        .replaceAll('{{VENDEDOR_CPF}}', vendedor?.cpf || '[falta o CPF em vendedor.local.json]')
        .replaceAll('{{VENDEDOR_ENDERECO}}', vendedor?.endereco || '[falta o endereço em vendedor.local.json]'))
    }
  },
})

// Em produção o Firebase serve /treinos como treinos.html (cleanUrls). No
// servidor local o Vite não faz isso com as páginas de public/ e devolvia a
// Inicial; aqui o endereço sem .html passa a abrir a página certa.
const enderecosLimpos = () => ({
  name: 'enderecos-limpos',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const [caminho, consulta] = (req.url || '').split('?')
      if (/^\/[a-z0-9-]+\/?$/i.test(caminho)) {
        const nome = caminho.replace(/^\/|\/$/g, '')
        if (existsSync(`public/${nome}.html`) || existsSync(`${nome}.html`)) {
          req.url = `/${nome}.html${consulta ? `?${consulta}` : ''}`
        }
      }
      next()
    })
  },
})

export default defineConfig(() => ({
    plugins: [
      enderecosLimpos(),
      react(),
      tailwindcss(),
      dadosDoVendedor(),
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
