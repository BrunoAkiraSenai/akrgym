// Regras puras do plano pago: preços, referência do pedido e o que muda na
// assinatura quando um pagamento chega ou é estornado.

// Preço definido aqui, no servidor: o app só escolhe o período.
export const PERIODOS = {
  mensal: { valor: '9.99', dias: 30, nome: 'AkrGym Pro, 30 dias' },
  semestral: { valor: '54.90', dias: 180, nome: 'AkrGym Pro, 6 meses' },
  anual: { valor: '89.90', dias: 365, nome: 'AkrGym Pro, 12 meses' },
}
const DIA_MS = 24 * 60 * 60 * 1000
const paraData = valor => {
  const data = valor instanceof Date ? valor : new Date(valor)
  return Number.isNaN(data.getTime()) ? null : data
}
export const DIAS_TESTE = 3

/** Teste grátis de conta nova. Só vale como primeira assinatura da conta. */
export function novoTeste(agora = new Date(), dias = DIAS_TESTE) {
  return { plano: 'teste', status: 'ativa', expiraEm: new Date(agora.getTime() + dias * DIA_MS), atualizadoEm: agora, pedidos: [] }
}

/** Cópia curta para o KV, lida pelo Worker da IA: null quando não há acesso. */
export function acessoParaKv(assinatura, agora = new Date()) {
  if (assinatura?.status !== 'ativa' || !['teste', 'pro'].includes(assinatura.plano)) return null
  const expira = assinatura.expiraEm ? paraData(assinatura.expiraEm) : null
  if (expira && expira <= agora) return null
  return { plano: assinatura.plano, expiraEm: expira ? expira.toISOString() : null }
}
const PEDIDOS_GUARDADOS = 24

// Referência gravada no pedido do Mercado Pago: identifica pessoa e período sem
// depender de nada guardado do nosso lado.
export function criarReferencia(periodo, uid, sufixo) {
  if (!PERIODOS[periodo] || !/^[A-Za-z0-9]{1,128}$/.test(uid) || !/^[a-z0-9]{8,32}$/.test(sufixo)) throw new Error('referência inválida')
  return `akr-${periodo}-${uid}-${sufixo}`
}

export function lerReferencia(referencia) {
  const partes = /^akr-(mensal|semestral|anual)-([A-Za-z0-9]{1,128})-([a-z0-9]{8,32})$/.exec(String(referencia || ''))
  return partes ? { periodo: partes[1], uid: partes[2] } : null
}


/**
 * Assinatura depois de um pagamento aprovado. O tempo comprado soma ao que
 * ainda falta; pedido já aplicado devolve null (aviso repetido não dá dias a mais).
 */
export function aplicarPagamento(atual, { id, periodo, valor, pagoEm }, agora = new Date()) {
  const pedidos = Array.isArray(atual?.pedidos) ? atual.pedidos : []
  if (pedidos.some(pedido => pedido.id === id)) return null
  const { dias } = PERIODOS[periodo]
  const vigente = atual?.status === 'ativa' ? paraData(atual.expiraEm) : null
  const inicio = vigente && vigente > agora ? vigente : agora
  return {
    plano: 'pro',
    status: 'ativa',
    expiraEm: new Date(inicio.getTime() + dias * DIA_MS),
    atualizadoEm: agora,
    pedidos: [{ id, periodo, dias, valor, pagoEm: paraData(pagoEm) || agora, estornado: false }, ...pedidos].slice(0, PEDIDOS_GUARDADOS),
  }
}

/** Estorno: tira os dias daquele pedido. null se ele não existe ou já foi estornado. */
export function aplicarEstorno(atual, id, agora = new Date()) {
  const pedidos = Array.isArray(atual?.pedidos) ? atual.pedidos : []
  const pedido = pedidos.find(item => item.id === id)
  if (!pedido || pedido.estornado) return null
  const expiraEm = new Date((paraData(atual.expiraEm)?.getTime() || agora.getTime()) - pedido.dias * DIA_MS)
  return {
    ...atual,
    status: expiraEm > agora ? 'ativa' : 'expirada',
    expiraEm,
    atualizadoEm: agora,
    pedidos: pedidos.map(item => (item.id === id ? { ...item, estornado: true } : item)),
  }
}
