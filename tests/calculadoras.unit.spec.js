import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { calcularMetas, gastoEmRepouso, lerMetasCalculadas, PISO_KCAL } from '../src/utils/calculadoras.js'

const base = { sexo: 'homem', idade: '25', peso: '80', altura: '180', atividade: 'moderado', objetivo: 'manter' }

test('Mifflin-St Jeor para homem e mulher', () => {
  assert.equal(gastoEmRepouso({ sexo: 'homem', idade: 25, peso: 80, altura: 180 }), 1805)
  assert.equal(gastoEmRepouso({ sexo: 'mulher', idade: 25, peso: 80, altura: 180 }), 1639)
})

test('objetivo muda as calorias em -20%, 0 e +10%', () => {
  const kcal = objetivo => calcularMetas({ ...base, objetivo }).metas.kcal
  assert.equal(kcal('manter'), 2800)
  assert.equal(kcal('perder'), 2240)
  assert.equal(kcal('ganhar'), 3080)
})

test('macros fecham com as calorias e a proteína segue o peso', () => {
  const { metas } = calcularMetas({ ...base, objetivo: 'perder' })
  assert.equal(metas.proteinas, 160)
  assert.ok(Math.abs(metas.proteinas * 4 + metas.carboidratos * 4 + metas.gorduras * 9 - metas.kcal) <= 4)
})

test('aceita vírgula no peso e altura em metros', () => {
  const resultado = calcularMetas({ ...base, peso: '80,0', altura: '1,80' })
  assert.equal(resultado.metas.kcal, calcularMetas(base).metas.kcal)
})

test('recusa menor de idade, campo vazio e sexo não escolhido', () => {
  assert.match(calcularMetas({ ...base, idade: '17' }).erro, /maiores de 18/)
  assert.equal(calcularMetas({ ...base, peso: '' }).campo, 'peso')
  assert.equal(calcularMetas({ ...base, sexo: '' }).campo, 'sexo')
  assert.equal(calcularMetas({ ...base, altura: 'abc' }).campo, 'altura')
})

test('o déficit não desce abaixo da margem nem passa do gasto', () => {
  const pequena = { sexo: 'mulher', idade: '60', peso: '45', altura: '150', atividade: 'sedentario', objetivo: 'perder' }
  const resultado = calcularMetas(pequena)
  assert.equal(resultado.limitadoPeloPiso, true)
  assert.ok(resultado.metas.kcal <= PISO_KCAL.mulher)
  assert.ok(resultado.metas.kcal <= resultado.gasto + 10)
  assert.ok(resultado.metas.carboidratos >= 0)
})

test('metas guardadas só são aceitas no formato da calculadora', () => {
  const { metas } = calcularMetas(base)
  assert.deepEqual(lerMetasCalculadas(JSON.stringify({ metas })), metas)
  assert.equal(lerMetasCalculadas(null), null)
  assert.equal(lerMetasCalculadas('{"metas":{"kcal":"2000"}}'), null)
  assert.equal(lerMetasCalculadas('lixo'), null)
})

test('a página pública calcula sem enviar dados', () => {
  const html = readFileSync(new URL('../calculadora.html', import.meta.url), 'utf8')
  const script = readFileSync(new URL('../src/calculadoraPagina.js', import.meta.url), 'utf8')
  assert.match(html, /<link rel="canonical" href="https:\/\/akrgym\.com\/calculadora" \/>/)
  assert.match(html, /<h1>[^<]+(?:<span class="destaque">[^<]+<\/span>)?<\/h1>/)
  assert.doesNotMatch(script, /fetch\(|firebase|sendBeacon/)
  const titulo = html.match(/<title>([^<]+)<\/title>/)[1]
  const descricao = html.match(/<meta name="description" content="([^"]+)"/)[1]
  assert.ok(titulo.length >= 20 && titulo.length <= 60)
  assert.ok(descricao.length >= 80 && descricao.length <= 160, String(descricao.length))
})
