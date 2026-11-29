// Mercado Pago, API de Orders, só com fetch. Pix avulso: a pessoa paga o QR e
// o Mercado Pago avisa o webhook.
// Documentação: https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/pix

const API = 'https://api.mercadopago.com'
// Tempo para pagar o QR (formato ISO 8601).
export const VALIDADE_PIX = 'PT30M'

async function chamar(env, caminho, opcoes = {}, fetcher = fetch) {
  const resposta = await fetcher(`${API}${caminho}`, {
    ...opcoes,
    headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json', ...opcoes.headers },
  })
  const corpo = await resposta.json().catch(() => ({}))
  if (!resposta.ok) throw Object.assign(new Error(`Mercado Pago ${resposta.status}`), { status: resposta.status, corpo })
  return corpo
}

export function corpoPedidoPix({ valor, referencia, email, descricao, nomeTeste }) {
  return {
    type: 'online',
    total_amount: valor,
    external_reference: referencia,
    description: descricao,
    processing_mode: 'automatic',
    transactions: { payments: [{ amount: valor, payment_method: { id: 'pix', type: 'bank_transfer' }, expiration_time: VALIDADE_PIX }] },
    // No modo de teste, o nome "APRO" faz o Mercado Pago aprovar o Pix sozinho.
    payer: nomeTeste ? { email: 'test_payer@example.com', first_name: nomeTeste } : { email },
  }
}

/** Cria a cobrança e devolve só o que o app precisa mostrar. */
export async function criarPix(env, dados, chaveIdempotencia, fetcher = fetch) {
  const pedido = await chamar(env, '/v1/orders', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': chaveIdempotencia },
    body: JSON.stringify(corpoPedidoPix(dados)),
  }, fetcher)
  const metodo = pedido?.transactions?.payments?.[0]?.payment_method || {}
  if (!pedido?.id || !metodo.qr_code) throw new Error('Mercado Pago não devolveu o QR do Pix')
  return { id: pedido.id, qrCode: metodo.qr_code, qrCodeBase64: metodo.qr_code_base64 || null, link: metodo.ticket_url || null }
}

export const consultarPedido = (env, id, fetcher = fetch) => chamar(env, `/v1/orders/${encodeURIComponent(id)}`, {}, fetcher)

/** 'pago', 'estornado' ou null (pendente, expirado, recusado...). */
export function situacaoDoPedido(pedido) {
  const status = String(pedido?.status || '')
  if (status === 'refunded' || status === 'charged_back') return 'estornado'
  if (status === 'processed' && ['accredited', 'partially_refunded'].includes(String(pedido?.status_detail || 'accredited'))) return 'pago'
  return null
}

// ===== Assinatura do webhook =====
// x-signature: "ts=...,v1=..." ; v1 = HMAC-SHA256 (hex) de
// "id:{data.id};request-id:{x-request-id};ts:{ts};" com a chave secreta do painel.
function hex(bytes) {
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
}

function iguais(a, b) {
  if (a.length !== b.length) return false
  let diferenca = 0
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diferenca === 0
}

export async function webhookAutentico({ assinatura, requestId, dataId, segredo, agora = Date.now(), toleranciaMs = 10 * 60 * 1000 }) {
  if (!segredo || !assinatura || !dataId) return false
  const partes = Object.fromEntries(String(assinatura).split(',').map(p => p.trim().split('=')).filter(p => p.length === 2))
  const ts = partes.ts, v1 = String(partes.v1 || '').toLowerCase()
  if (!ts || !v1) return false
  // ts vem em milissegundos; aviso muito antigo pode ser repetição.
  const tsMs = Number(ts) < 1e12 ? Number(ts) * 1000 : Number(ts)
  if (!Number.isFinite(tsMs) || Math.abs(agora - tsMs) > toleranciaMs) return false
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  // A documentação pede o id em minúsculas quando alfanumérico; aceita também como veio.
  for (const id of new Set([String(dataId).toLowerCase(), String(dataId)])) {
    const manifesto = `id:${id};${requestId ? `request-id:${requestId};` : ''}ts:${ts};`
    const esperado = hex(await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(manifesto)))
    if (iguais(esperado, v1)) return true
  }
  return false
}
