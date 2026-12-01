// Worker de pagamentos do AkrGym.
//   POST /cobrancas  (app, com login)  cria o Pix do plano Pro e devolve o QR
//   POST /webhook    (Mercado Pago)    confirma o pagamento e libera o plano
// Segredos (cadastrados por Bruno com `wrangler secret put`): MP_ACCESS_TOKEN,
// MP_WEBHOOK_SECRET e FIREBASE_SERVICE_ACCOUNT.
import { contaAnonima, getOrigin, verificarPedido } from '../../comum/firebase.js'
import { gravarDocumento, lerDocumento } from '../../comum/firestore.js'
import { PERIODOS, acessoParaKv, aplicarEstorno, aplicarPagamento, criarReferencia, lerReferencia, novoTeste } from './assinatura.js'
import { consultarPedido, criarPix, situacaoDoPedido, webhookAutentico } from './mercadoPago.js'

const COBRANCAS_POR_HORA = 10
const PIX_GUARDADO_S = 25 * 60
const TENTATIVAS_GRAVACAO = 4

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin || 'null',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Firebase-AppCheck',
    'Access-Control-Max-Age': '3600',
    Vary: 'Origin',
  }
}

const json = (corpo, status, origin) => new Response(JSON.stringify(corpo), {
  status,
  headers: { ...(origin !== undefined ? cors(origin) : {}), 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' },
})

const sufixoAleatorio = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 16)
const horaAtual = () => new Date().toISOString().slice(0, 13)

async function aindaPendente(env, id) {
  const pedido = await consultarPedido(env, id).catch(() => null)
  return pedido?.status === 'action_required'
}

// ===== Cobrança pedida pelo app =====
async function criarCobranca(request, env, origin) {
  if (env.PAGAMENTOS_ATIVOS !== 'true') return json({ _erro: 'A assinatura ainda não está disponível.' }, 503, origin)
  let token
  try { token = await verificarPedido(request, env) } catch (erro) { return json({ _erro: erro.message }, erro.status || 401, origin) }
  if (contaAnonima(token)) return json({ _erro: 'Crie uma conta para assinar.', _motivo: 'conta' }, 403, origin)
  if (!token.email) return json({ _erro: 'Sua conta precisa de um e-mail para receber o comprovante.' }, 400, origin)

  const corpo = await request.json().catch(() => null)
  const periodo = corpo?.periodo
  if (!PERIODOS[periodo] || corpo?.maiorDeIdade !== true || Object.keys(corpo).length !== 2) {
    return json({ _erro: 'Pedido inválido.' }, 400, origin)
  }
  const uid = token.sub
  const kv = env.USO_IA

  // O mesmo Pix ainda válido volta, em vez de criar outro a cada toque.
  const chavePix = `pix:${uid}:${periodo}`
  const guardado = await kv.get(chavePix, 'json').catch(() => null)
  // O KV pode devolver por até 1 minuto um Pix já apagado: só vale se o pedido
  // ainda estiver esperando pagamento.
  if (guardado && await aindaPendente(env, guardado.id)) return json(guardado, 200, origin)

  const chaveLimite = `cobrancas:${uid}:${horaAtual()}`
  const feitas = Number(await kv.get(chaveLimite).catch(() => 0)) || 0
  if (feitas >= COBRANCAS_POR_HORA) return json({ _erro: 'Muitas tentativas. Tente de novo em uma hora.' }, 429, origin)
  await kv.put(chaveLimite, String(feitas + 1), { expirationTtl: 2 * 60 * 60 })

  const { valor, nome } = PERIODOS[periodo]
  const sufixo = sufixoAleatorio()
  try {
    const pix = await criarPix(env, { valor, referencia: criarReferencia(periodo, uid, sufixo), email: token.email, descricao: nome, nomeTeste: env.MP_PAGADOR_TESTE }, `${uid}-${sufixo}`)
    const resposta = { ...pix, periodo, valor, expiraEm: new Date(Date.now() + PIX_GUARDADO_S * 1000).toISOString() }
    await kv.put(chavePix, JSON.stringify(resposta), { expirationTtl: PIX_GUARDADO_S })
    return json(resposta, 200, origin)
  } catch (erro) {
    console.warn('pagamentos: cobrança falhou', erro.status || '', String(erro.message).slice(0, 120))
    return json({ _erro: 'Não foi possível gerar o Pix agora. Tente de novo em instantes.' }, 502, origin)
  }
}

// Cópia do acesso no KV para o Worker da IA (sem ela, a IA recusa).
async function guardarAcesso(env, uid, assinatura) {
  const acesso = acessoParaKv(assinatura)
  if (!acesso) return env.USO_IA.delete(`plano:${uid}`)
  const opcoes = acesso.expiraEm ? { expiration: Math.floor(new Date(acesso.expiraEm).getTime() / 1000) } : {}
  return env.USO_IA.put(`plano:${uid}`, JSON.stringify(acesso), opcoes)
}

// ===== Teste grátis =====
async function comecarTeste(request, env, origin) {
  // Sem teste grátis desde 01/12/2026: a rota só funciona se TESTE_GRATIS = "true".
  if (env.TESTE_GRATIS !== 'true') return json({ _erro: 'O teste grátis foi encerrado. Escolha um plano para usar o AkrGym.' }, 410, origin)
  let token
  try { token = await verificarPedido(request, env) } catch (erro) { return json({ _erro: erro.message }, erro.status || 401, origin) }
  if (contaAnonima(token)) return json({ _erro: 'Crie uma conta para começar.', _motivo: 'conta' }, 403, origin)
  const uid = token.sub
  const caminho = `users/${uid}/conta/assinatura`
  // Só cria se a conta nunca teve assinatura: um teste por conta.
  const criada = await gravarDocumento(env, caminho, novoTeste(), null)
  const atual = criada ? null : (await lerDocumento(env, caminho))?.dados
  const assinatura = atual || novoTeste()
  if (criada) await guardarAcesso(env, uid, assinatura)
  return json({ ok: true, novo: criada, plano: assinatura.plano, expiraEm: assinatura.expiraEm }, 200, origin)
}

// ===== Aviso do Mercado Pago =====
async function atualizarAssinatura(env, uid, mudar) {
  const caminho = `users/${uid}/conta/assinatura`
  for (let tentativa = 0; tentativa < TENTATIVAS_GRAVACAO; tentativa++) {
    const atual = await lerDocumento(env, caminho)
    const nova = mudar(atual?.dados || null)
    if (!nova) return atual?.dados || null // Já aplicado: nada a fazer.
    if (await gravarDocumento(env, caminho, nova, atual?.atualizadoEm)) return nova
  }
  throw new Error('assinatura mudou durante a gravação')
}

async function receberWebhook(request, env) {
  const url = new URL(request.url)
  const corpo = await request.json().catch(() => ({}))
  const dataId = url.searchParams.get('data.id') || corpo?.data?.id
  const tipo = url.searchParams.get('type') || corpo?.type
  const autentico = await webhookAutentico({
    assinatura: request.headers.get('x-signature'),
    requestId: request.headers.get('x-request-id'),
    dataId,
    segredo: env.MP_WEBHOOK_SECRET,
  })
  if (!autentico) return json({ ok: false }, 401)
  if (tipo !== 'order') return json({ ok: true, ignorado: true }, 200)

  // A fonte da verdade é a consulta à API, não o corpo do aviso.
  const pedido = await consultarPedido(env, dataId)
  const referencia = lerReferencia(pedido.external_reference)
  const situacao = situacaoDoPedido(pedido)
  if (!referencia || !situacao) return json({ ok: true }, 200)
  const { periodo, uid } = referencia

  let assinatura
  if (situacao === 'pago') {
    if (Number(pedido.total_amount) !== Number(PERIODOS[periodo].valor)) {
      console.warn('pagamentos: valor diferente do preço', pedido.id)
      return json({ ok: true }, 200)
    }
    const pagoEm = pedido?.transactions?.payments?.[0]?.date_approved || pedido.last_updated_date
    assinatura = await atualizarAssinatura(env, uid, atual => aplicarPagamento(atual, { id: pedido.id, periodo, valor: PERIODOS[periodo].valor, pagoEm }))
  } else {
    assinatura = await atualizarAssinatura(env, uid, atual => aplicarEstorno(atual, pedido.id))
  }
  await env.USO_IA.delete(`pix:${uid}:${periodo}`).catch(() => {})
  await guardarAcesso(env, uid, assinatura)
  return json({ ok: true }, 200)
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    try {
      if (pathname === '/webhook' && request.method === 'POST') return await receberWebhook(request, env)
      if (pathname === '/cobrancas' || pathname === '/teste') {
        const origin = getOrigin(request, env)
        if (request.method === 'OPTIONS') return new Response(null, { status: origin ? 204 : 403, headers: cors(origin) })
        if (!origin || request.method !== 'POST') return json({ _erro: 'Requisição não permitida.' }, origin ? 405 : 403, origin)
        return pathname === '/teste' ? await comecarTeste(request, env, origin) : await criarCobranca(request, env, origin)
      }
      return json({ _erro: 'Não encontrado.' }, 404)
    } catch (erro) {
      // 500 faz o Mercado Pago reenviar o aviso mais tarde.
      console.warn('pagamentos: erro', String(erro?.message || erro).slice(0, 160))
      return json({ _erro: 'Erro interno.' }, 500)
    }
  },
}
