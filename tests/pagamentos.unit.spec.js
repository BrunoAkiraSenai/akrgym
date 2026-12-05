import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PERIODOS, acessoParaKv, aplicarEstorno, aplicarPagamento, criarReferencia, lerReferencia, novoTeste } from '../cloudflare-worker/pagamentos/src/assinatura.js'
import { corpoPedidoPix, situacaoDoPedido, webhookAutentico } from '../cloudflare-worker/pagamentos/src/mercadoPago.js'
import { deFirestore, paraFirestore } from '../cloudflare-worker/comum/firestore.js'
import worker from '../cloudflare-worker/pagamentos/src/index.js'
import { acessoIA, limiteIADia, temPlanoPro } from '../cloudflare-worker/analisar-refeicao/src/index.js'

const DIA = 864e5
const agora = new Date('2026-12-01T12:00:00Z')

test('referência guarda pessoa e período e recusa formatos estranhos', () => {
  const ref = criarReferencia('anual', 'abcDEF123', 'a1b2c3d4e5')
  assert.equal(ref, 'akr-anual-abcDEF123-a1b2c3d4e5')
  assert.deepEqual(lerReferencia(ref), { periodo: 'anual', uid: 'abcDEF123' })
  assert.equal(lerReferencia('akr-vitalicio-abc-a1b2c3d4e5'), null)
  assert.equal(lerReferencia('akr-mensal-a/b-a1b2c3d4e5'), null)
  assert.throws(() => criarReferencia('mensal', 'uid com espaço', 'a1b2c3d4e5'))
})

test('tabela de preços: mensal 9,99, 6 meses 54,90 e anual 89,90, em dias certos', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(PERIODOS).map(([id, p]) => [id, [p.valor, p.dias]])), {
    mensal: ['9.99', 30], semestral: ['54.90', 180], anual: ['89.90', 365],
  })
  assert.deepEqual(lerReferencia(criarReferencia('semestral', 'uid1', 'a1b2c3d4e5')), { periodo: 'semestral', uid: 'uid1' })
  const seis = aplicarPagamento(null, { id: 'ORD6', periodo: 'semestral', valor: '54.90' }, agora)
  assert.equal(seis.expiraEm.getTime(), agora.getTime() + 180 * DIA)
})

test('sem teste grátis: a rota /teste responde 410 e não cria assinatura', async () => {
  const resposta = await worker.fetch(new Request('https://x.test/teste', { method: 'POST', headers: { Origin: 'https://akrgym.com' } }), {})
  assert.equal(resposta.status, 410)
  assert.match((await resposta.json())._erro, /encerrado/)
})

test('pagamento dá 30 dias; renovar antes de vencer soma ao que falta', () => {
  const primeira = aplicarPagamento(null, { id: 'ORD1', periodo: 'mensal', valor: '9.99' }, agora)
  assert.equal(primeira.status, 'ativa')
  assert.equal(primeira.expiraEm.getTime(), agora.getTime() + 30 * DIA)
  const depois = new Date(agora.getTime() + 10 * DIA)
  const renovada = aplicarPagamento(primeira, { id: 'ORD2', periodo: 'anual', valor: '89.90' }, depois)
  assert.equal(renovada.expiraEm.getTime(), agora.getTime() + (30 + 365) * DIA)
  assert.deepEqual(renovada.pedidos.map(p => p.id), ['ORD2', 'ORD1'])
})

test('aviso repetido não dá dias a mais; assinatura vencida conta a partir de hoje', () => {
  const ativa = aplicarPagamento(null, { id: 'ORD1', periodo: 'mensal', valor: '9.99' }, agora)
  assert.equal(aplicarPagamento(ativa, { id: 'ORD1', periodo: 'mensal', valor: '9.99' }, agora), null)
  const muitoDepois = new Date(agora.getTime() + 90 * DIA)
  assert.equal(aplicarPagamento(ativa, { id: 'ORD9', periodo: 'mensal', valor: '9.99' }, muitoDepois).expiraEm.getTime(), muitoDepois.getTime() + 30 * DIA)
})

test('estorno tira os dias daquele pedido uma vez só', () => {
  const ativa = aplicarPagamento(null, { id: 'ORD1', periodo: 'mensal', valor: '9.99' }, agora)
  const estornada = aplicarEstorno(ativa, 'ORD1', agora)
  assert.equal(estornada.status, 'expirada')
  assert.equal(estornada.pedidos[0].estornado, true)
  assert.equal(aplicarEstorno(estornada, 'ORD1', agora), null)
  assert.equal(aplicarEstorno(ativa, 'OUTRO', agora), null)
})

test('pedido Pix leva valor do servidor e situação reconhece pago e estorno', () => {
  const corpo = corpoPedidoPix({ valor: PERIODOS.mensal.valor, referencia: 'akr-mensal-u1-a1b2c3d4e5', email: 'a@b.c', descricao: 'Pro' })
  assert.equal(corpo.total_amount, '9.99')
  assert.deepEqual(corpo.payer, { email: 'a@b.c' })
  const teste = corpoPedidoPix({ valor: '9.99', referencia: 'akr-mensal-u1-a1b2c3d4e5', email: 'a@b.c', descricao: 'Pro', nomeTeste: 'APRO' })
  assert.deepEqual(teste.payer, { email: 'test_payer@example.com', first_name: 'APRO' })
  assert.equal(corpo.transactions.payments[0].payment_method.id, 'pix')
  assert.equal(situacaoDoPedido({ status: 'processed', status_detail: 'accredited' }), 'pago')
  assert.equal(situacaoDoPedido({ status: 'refunded' }), 'estornado')
  assert.equal(situacaoDoPedido({ status: 'action_required', status_detail: 'waiting_transfer' }), null)
  assert.equal(situacaoDoPedido({ status: 'expired' }), null)
})

async function assinar(segredo, manifesto) {
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(manifesto)))].map(b => b.toString(16).padStart(2, '0')).join('')
}

test('webhook só é aceito com a assinatura certa e recente', async () => {
  const ts = String(agora.getTime())
  const v1 = await assinar('segredo', `id:ord01abc;request-id:req-1;ts:${ts};`)
  const base = { assinatura: `ts=${ts},v1=${v1}`, requestId: 'req-1', dataId: 'ORD01ABC', segredo: 'segredo', agora: agora.getTime() }
  assert.equal(await webhookAutentico(base), true)
  assert.equal(await webhookAutentico({ ...base, segredo: 'outro' }), false)
  assert.equal(await webhookAutentico({ ...base, dataId: 'ORD02' }), false)
  assert.equal(await webhookAutentico({ ...base, agora: agora.getTime() + 3600e3 }), false)
  assert.equal(await webhookAutentico({ ...base, assinatura: 'lixo' }), false)
})

test('conversão de e para o formato do Firestore', () => {
  const dados = { plano: 'pro', ativa: true, dias: 30, valor: 14.9, expiraEm: agora, pedidos: [{ id: 'A' }], nada: null }
  assert.deepEqual(deFirestore(paraFirestore(dados)), dados)
})

test('Worker da IA dá o limite do Pro só com plano válido no KV', async () => {
  const kv = valor => ({ get: async () => valor })
  assert.equal(await temPlanoPro(kv({ plano: 'pro', expiraEm: '2027-01-01T00:00:00Z' }), 'u', agora), true)
  assert.equal(await temPlanoPro(kv({ plano: 'pro', expiraEm: '2026-11-01T00:00:00Z' }), 'u', agora), false)
  assert.equal(await temPlanoPro(kv(null), 'u', agora), false)
  assert.equal(limiteIADia({ LIMITE_IA_DIA: '3', LIMITE_IA_DIA_PRO: '30' }, true), 30)
  assert.equal(limiteIADia({ LIMITE_IA_DIA: '3' }, false), 3)
})

// ===== Fluxo do webhook com Mercado Pago, Google e KV falsos =====
async function contaServicoFalsa() {
  const par = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', par.privateKey)).toString('base64')
  return JSON.stringify({ client_email: 'teste@akrgym.iam.gserviceaccount.com', private_key: `-----BEGIN PRIVATE KEY-----\n${pkcs8}\n-----END PRIVATE KEY-----\n` })
}

function kvFalso() {
  const dados = new Map()
  return { dados, get: async (k, tipo) => (dados.has(k) ? (tipo === 'json' ? JSON.parse(dados.get(k)) : dados.get(k)) : null), put: async (k, v) => { dados.set(k, v) }, delete: async k => { dados.delete(k) } }
}

test('webhook pago grava o Pro no Firestore e no KV; repetido não soma', async () => {
  const pedido = { id: 'ORD01XYZ', status: 'processed', status_detail: 'accredited', total_amount: '9.99', external_reference: 'akr-mensal-uid123-a1b2c3d4e5', transactions: { payments: [{ date_approved: new Date().toISOString() }] } }
  let documento = null
  let versao = 0
  const fetchOriginal = globalThis.fetch
  globalThis.fetch = async (url, opcoes = {}) => {
    const u = String(url)
    const resposta = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status })
    if (u === 'https://oauth2.googleapis.com/token') return resposta({ access_token: 't', expires_in: 3600 })
    if (u.startsWith('https://api.mercadopago.com/v1/orders/ORD01XYZ')) return resposta(pedido)
    if (u.includes('/documents/users/uid123/conta/assinatura')) {
      if (!opcoes.method) return documento ? resposta({ fields: documento, updateTime: `v${versao}` }) : resposta({}, 404)
      const esperado = u.includes('exists=false') ? null : `v${versao}`
      if (esperado === null ? documento : !u.includes(encodeURIComponent(esperado))) return resposta({ error: { status: 'FAILED_PRECONDITION' } }, 400)
      documento = JSON.parse(opcoes.body).fields
      versao++
      return resposta({})
    }
    throw new Error(`rede inesperada: ${u}`)
  }
  try {
    const env = { MP_WEBHOOK_SECRET: 's', MP_ACCESS_TOKEN: 'mp', FIREBASE_SERVICE_ACCOUNT: await contaServicoFalsa(), USO_IA: kvFalso() }
    const aviso = async () => {
      const ts = String(Date.now())
      const v1 = await assinar('s', `id:ord01xyz;request-id:r1;ts:${ts};`)
      return worker.fetch(new Request('https://w.dev/webhook?data.id=ORD01XYZ&type=order', {
        method: 'POST', headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': 'r1' }, body: JSON.stringify({ type: 'order', data: { id: 'ORD01XYZ' } }),
      }), env)
    }
    assert.equal((await aviso()).status, 200)
    const primeiro = deFirestore({ mapValue: { fields: documento } })
    assert.equal(primeiro.plano, 'pro')
    assert.equal(primeiro.status, 'ativa')
    assert.ok(env.USO_IA.dados.has('plano:uid123'))
    assert.equal((await aviso()).status, 200)
    assert.equal(deFirestore({ mapValue: { fields: documento } }).expiraEm.getTime(), primeiro.expiraEm.getTime())
    assert.equal(versao, 1)

    const falso = await worker.fetch(new Request('https://w.dev/webhook?data.id=ORD01XYZ&type=order', { method: 'POST', headers: { 'x-signature': 'ts=1,v1=00' }, body: '{}' }), env)
    assert.equal(falso.status, 401)
  } finally {
    globalThis.fetch = fetchOriginal
  }
})

test('cobrança fica fechada enquanto o interruptor estiver desligado', async () => {
  const resposta = await worker.fetch(new Request('https://w.dev/cobrancas', { method: 'POST', headers: { Origin: 'https://akrgym.com' }, body: '{}' }), { PAGAMENTOS_ATIVOS: 'false' })
  assert.equal(resposta.status, 503)
})

test('Pix guardado só volta se o pedido ainda espera pagamento', () => {
  const worker = readFileSync(new URL('../cloudflare-worker/pagamentos/src/index.js', import.meta.url), 'utf8')
  assert.match(worker, /guardado && await aindaPendente\(env, guardado\.id\)/)
  assert.match(worker, /pedido\?\.status === 'action_required'/)
})

test('teste grátis de 3 dias; pagar durante o teste soma o que falta dele', () => {
  const teste = novoTeste(agora)
  assert.equal(teste.plano, 'teste')
  assert.equal(teste.expiraEm.getTime(), agora.getTime() + 3 * DIA)
  const pro = aplicarPagamento(teste, { id: 'ORD1', periodo: 'mensal', valor: '9.99' }, new Date(agora.getTime() + DIA))
  assert.equal(pro.plano, 'pro')
  assert.equal(pro.expiraEm.getTime(), agora.getTime() + 33 * DIA)
})

test('cópia no KV: teste e Pro no prazo valem; Pro sem data não vence; resto não tem acesso', async () => {
  assert.deepEqual(acessoParaKv(novoTeste(agora), agora), { plano: 'teste', expiraEm: new Date(agora.getTime() + 3 * DIA).toISOString() })
  assert.deepEqual(acessoParaKv({ plano: 'pro', status: 'ativa' }, agora), { plano: 'pro', expiraEm: null })
  assert.equal(acessoParaKv({ plano: 'pro', status: 'ativa', expiraEm: new Date(agora.getTime() - 1) }, agora), null)
  assert.equal(acessoParaKv({ plano: 'pro', status: 'expirada' }, agora), null)
  const kv = valor => ({ get: async () => valor })
  assert.equal(await acessoIA(kv({ plano: 'teste', expiraEm: '2027-01-01T00:00:00Z' }), 'u', agora), 'teste')
  assert.equal(await acessoIA(kv({ plano: 'pro', expiraEm: null }), 'u', agora), 'pro')
  assert.equal(await acessoIA(kv({ plano: 'gratis' }), 'u', agora), null)
})
