// Prepara a foto do atleta do topo do site.
//   node tools/marca/preparar-atleta.mjs fotos/atleta.png.png
// A foto já vem recortada, mas com o corpo levemente translúcido (alfa ~253)
// e com uma franja vermelha/branca nas bordas. Aqui o corpo fica opaco, a
// borda escurece em direção ao fundo do site e o resultado sai em WebP.
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'

const origem = process.argv[2] || 'fotos/atleta.png'
const png = PNG.sync.read(readFileSync(origem))
const d = png.data
const FUNDO = [5, 8, 7]
for (let i = 0; i < d.length; i += 4) {
  const a = d[i + 3]
  if (a === 0) continue
  if (a >= 235) { d[i + 3] = 255; continue }
  // Borda: quanto mais transparente, mais perto da cor do fundo.
  const t = a / 235
  for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] * t + FUNDO[c] * (1 - t))
}
const limpo = PNG.sync.write(png)

const navegador = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })
const pagina = await navegador.newPage()
const webp = await pagina.evaluate(async (b64) => {
  const img = new Image()
  img.src = `data:image/png;base64,${b64}`
  await img.decode()
  const tela = document.createElement('canvas')
  tela.width = img.naturalWidth
  tela.height = img.naturalHeight
  tela.getContext('2d').drawImage(img, 0, 0)
  return tela.toDataURL('image/webp', 0.86).split(',')[1]
}, limpo.toString('base64'))
await navegador.close()

writeFileSync('public/marca/atleta.webp', Buffer.from(webp, 'base64'))
console.log(`atleta.webp: ${png.width}x${png.height}, ${Math.round(Buffer.from(webp, 'base64').length / 1024)} KB`)
