// Uso: instale fontkit@2.0.4 e wawoff2@2.0.1 numa pasta temporária, copie este
// arquivo para lá e rode: node lockup.mjs <caminho do repositório>
// Gera public/marca/akrgym.svg: símbolo AK + nome "AkrGym" em curvas (Archivo 800).
import * as fontkit from 'fontkit'
import { readFileSync, writeFileSync } from 'node:fs'

const raiz = process.argv[2]
import wawoff2 from 'wawoff2'
const ttf = await wawoff2.decompress(readFileSync(`${raiz}/node_modules/@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2`))
const fonte = fontkit.create(Buffer.from(ttf)).getVariation({ wght: 800 })
const ak = readFileSync(`${raiz}/public/marca/ak.svg`, 'utf8')
const corpoAk = ak.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').trim()

// Símbolo: x 110..1100, y 335..867; letras de 342 a 860 (altura 518).
const alturaCaps = 518 * 0.6
const escala = alturaCaps / fonte.capHeight
const centro = (342 + 860) / 2
const base = centro + alturaCaps / 2
const xInicio = 1100 + 120
const espaco = -0.03 * fonte.unitsPerEm // letter-spacing -0.03em

function trecho(texto, x0) {
  const run = fonte.layout(texto)
  let x = 0
  const partes = []
  run.glyphs.forEach((g, i) => {
    const caminho = g.path.scale(escala, -escala).translate(x0 + x * escala, base)
    partes.push(caminho.toSVG())
    x += run.positions[i].xAdvance + espaco
  })
  return { d: partes.join(' '), fim: x0 + x * escala }
}
const akr = trecho('Akr', xInicio)
const gym = trecho('Gym', akr.fim)
const largura = Math.ceil(gym.fim + 20)

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="110 335 ${largura - 110} 532" role="img" aria-label="AkrGym">
  ${corpoAk}
  <path fill="#fff" d="${akr.d}"/>
  <path fill="#28d79b" d="${gym.d}"/>
</svg>
`
writeFileSync(`${raiz}/public/marca/akrgym.svg`, svg)
console.log('akrgym.svg', largura - 110, 'x 532', Math.round(svg.length / 1024) + ' KB')
