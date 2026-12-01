// Gera os ícones do site e do app a partir de public/marca/ak.svg.
//   node tools/marca/gerar-icones.mjs
// Saídas em public/: favicon.svg, favicon.ico (48), pwa-192x192.png,
// pwa-512x512.png, apple-touch-icon.png (180) e splash.png (1290x2796).
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'

const FUNDO = '#050807'
const marca = readFileSync('public/marca/ak.svg', 'utf8')
const dataUrl = `data:image/svg+xml;base64,${Buffer.from(marca).toString('base64')}`
// Logo completa (símbolo + nome) para a abertura; os ícones pequenos usam só o símbolo.
const dataUrlCompleta = `data:image/svg+xml;base64,${readFileSync('public/marca/akrgym.svg').toString('base64')}`

// Ícone quadrado: a marca ocupa ~62% da largura, dentro da zona segura do maskable.
const icone = (lado, proporcao = 0.62) => `<html><body style="margin:0;width:${lado}px;height:${lado}px;background:${FUNDO};display:grid;place-items:center">
  <img src="${dataUrl}" style="width:${Math.round(lado * proporcao)}px"></body></html>`

const splash = (largura, altura) => `<html><body style="margin:0;width:${largura}px;height:${altura}px;background:
  radial-gradient(circle at 50% 38%, rgba(40,215,155,.16), transparent 55%), ${FUNDO};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:70px;font-family:Archivo,Arial,sans-serif">
  <img src="${dataUrlCompleta}" style="width:${Math.round(largura * 0.66)}px">
</body></html>`

const navegador = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })
async function foto(html, largura, altura) {
  const pagina = await navegador.newPage({ viewport: { width: largura, height: altura } })
  await pagina.setContent(html)
  await pagina.waitForLoadState('networkidle')
  const png = await pagina.screenshot()
  await pagina.close()
  return png
}

writeFileSync('public/pwa-512x512.png', await foto(icone(512), 512, 512))
writeFileSync('public/pwa-192x192.png', await foto(icone(192), 192, 192))
writeFileSync('public/apple-touch-icon.png', await foto(icone(180), 180, 180))
writeFileSync('public/splash.png', await foto(splash(1290, 2796), 1290, 2796))
// Favicon: a marca maior, porque em 16-48 px cada pixel conta.
const png48 = await foto(icone(48, 0.84), 48, 48)
await navegador.close()

// ICO com uma imagem PNG dentro (aceito por todos os navegadores atuais).
const cabecalho = Buffer.alloc(22)
cabecalho.writeUInt16LE(0, 0); cabecalho.writeUInt16LE(1, 2); cabecalho.writeUInt16LE(1, 4)
cabecalho.writeUInt8(48, 6); cabecalho.writeUInt8(48, 7); cabecalho.writeUInt8(0, 8); cabecalho.writeUInt8(0, 9)
cabecalho.writeUInt16LE(1, 10); cabecalho.writeUInt16LE(32, 12)
cabecalho.writeUInt32LE(png48.length, 14); cabecalho.writeUInt32LE(22, 18)
writeFileSync('public/favicon.ico', Buffer.concat([cabecalho, png48]))
PNG.sync.read(png48) // confere que o PNG é válido

// favicon.svg: a marca sobre um quadrado escuro arredondado.
const corpo = marca.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
writeFileSync('public/favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1254 1254">
  <rect width="1254" height="1254" rx="260" fill="${FUNDO}"/>
  <svg x="90" y="290" width="1074" height="674" viewBox="110 335 990 532">${corpo}</svg>
</svg>
`)
console.log('ícones gerados')
