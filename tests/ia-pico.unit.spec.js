import test from 'node:test'
import assert from 'node:assert/strict'
import { chaveCacheIA, comEsperaNoPico, guardarAnalise, lerAnalise } from '../src/utils/iaCliente.js'
import { callGemini } from '../cloudflare-worker/analisar-refeicao/src/index.js'

function memoria() {
  const dados = new Map()
  return { getItem: k => dados.get(k) ?? null, setItem: (k, v) => dados.set(k, v) }
}

test('reaproveita o mesmo texto da mesma conta, ignorando maiúsculas e espaços', () => {
  const armazenamento = memoria()
  guardarAnalise('u1', '100g  Arroz', { kcal: 128 }, { armazenamento, agora: 1000 })
  assert.deepEqual(lerAnalise('u1', ' 100g arroz ', { armazenamento, agora: 2000 }), { kcal: 128 })
  assert.equal(lerAnalise('u2', '100g arroz', { armazenamento, agora: 2000 }), null)
  assert.equal(lerAnalise('u1', '200g arroz', { armazenamento, agora: 2000 }), null)
})

test('análise guardada vence em 30 dias e a lista não passa de 60', () => {
  const armazenamento = memoria()
  guardarAnalise('u1', 'velha', { kcal: 1 }, { armazenamento, agora: 0 })
  assert.equal(lerAnalise('u1', 'velha', { armazenamento, agora: 31 * 864e5 }), null)
  for (let i = 0; i < 70; i++) guardarAnalise('u1', `item ${i}`, { kcal: i }, { armazenamento, agora: 1000 + i })
  assert.equal(JSON.parse(armazenamento.getItem(chaveCacheIA('u1'))).itens.length, 60)
})

test('armazenamento estragado ou bloqueado não quebra a análise', () => {
  const ruim = { getItem: () => 'lixo', setItem: () => { throw new Error('cheio') } }
  assert.equal(lerAnalise('u1', 'arroz', { armazenamento: ruim }), null)
  assert.doesNotThrow(() => guardarAnalise('u1', 'arroz', {}, { armazenamento: ruim }))
})

test('no pico espera e tenta mais duas vezes, com intervalo sorteado', async () => {
  const esperas = []; let avisos = 0
  const respostas = [{ pico: true }, { pico: true }, { pico: false, ok: 1 }]
  const resultado = await comEsperaNoPico(async () => respostas.shift(), { aguardar: async ms => { esperas.push(ms) }, sorteio: () => 1, aoEsperar: () => avisos++ })
  assert.equal(resultado.ok, 1)
  assert.deepEqual(esperas, [12000, 24000])
  assert.equal(avisos, 2)
})

test('sem pico não espera; pico persistente desiste na terceira', async () => {
  let chamadas = 0
  await comEsperaNoPico(async () => { chamadas++; return { pico: false } }, { aguardar: async () => assert.fail('não devia esperar') })
  assert.equal(chamadas, 1)
  chamadas = 0
  const fim = await comEsperaNoPico(async () => { chamadas++; return { pico: true } }, { aguardar: async () => {} })
  assert.equal(chamadas, 3)
  assert.equal(fim.pico, true)
})

function google(respostas) {
  return async () => {
    const [status, corpo = ''] = respostas.shift()
    return { ok: status === 200, status, text: async () => corpo, json: async () => ({}) }
  }
}
const falha = async respostas => {
  const aviso = console.warn; console.warn = () => {}
  try { await callGemini('arroz', 'k', { fetcher: google(respostas), aguardar: async () => {}, modelos: ['a', 'a', 'b'] }) }
  catch (erro) { return erro } finally { console.warn = aviso }
  assert.fail('devia falhar')
}

test('Worker distingue cota do minuto, do dia e do modelo reserva', async () => {
  const minuto = await falha([[429, 'PerMinute'], [404]])
  assert.deepEqual([minuto.status, minuto.doDia], [429, false])
  const dia = await falha([[429, 'GenerateRequestsPerDayPerProject'], [429, 'PerMinute']])
  assert.deepEqual([dia.status, dia.doDia], [429, true])
  const reserva = await falha([[503], [503], [429, 'PerDay']])
  assert.deepEqual([reserva.status, reserva.doDia], [429, false])
})
