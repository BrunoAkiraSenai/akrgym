// Duas formas de poupar a cota gratuita da IA, que é uma só para o app inteiro:
// reaproveitar a análise de um texto repetido e esperar um pouco no horário de pico.

const VALIDADE_MS = 30 * 24 * 60 * 60 * 1000
const MAXIMO_GUARDADO = 60
// Mude quando o cálculo mudar, para não devolver números antigos.
const VERSAO = 1

export const chaveCacheIA = uid => `akrgym-ia-cache-${uid}`
const normalizar = texto => String(texto || '').trim().toLowerCase().replace(/\s+/g, ' ')

function lerLista(armazenamento, uid) {
  try {
    const dados = JSON.parse(armazenamento.getItem(chaveCacheIA(uid)))
    return dados?.versao === VERSAO && Array.isArray(dados.itens) ? dados.itens : []
  } catch {
    return []
  }
}

// Fica só neste aparelho e separado por conta: ninguém vê a refeição de outra pessoa.
export function lerAnalise(uid, texto, { armazenamento = globalThis.localStorage, agora = Date.now() } = {}) {
  const chave = normalizar(texto)
  const item = lerLista(armazenamento, uid).find(guardado => guardado.texto === chave)
  return item && agora - item.em < VALIDADE_MS ? item.resultado : null
}

export function guardarAnalise(uid, texto, resultado, { armazenamento = globalThis.localStorage, agora = Date.now() } = {}) {
  const chave = normalizar(texto)
  const outros = lerLista(armazenamento, uid).filter(item => item.texto !== chave && agora - item.em < VALIDADE_MS)
  const itens = [{ texto: chave, em: agora, resultado }, ...outros].slice(0, MAXIMO_GUARDADO)
  try { armazenamento.setItem(chaveCacheIA(uid), JSON.stringify({ versao: VERSAO, itens })) } catch { /* Sem espaço, só não reaproveita. */ }
}

// O sorteio espalha as novas tentativas: quem foi recusado junto não volta junto.
export const ESPERAS_PICO_MS = [8_000, 16_000]

/** Repete a chamada enquanto o servidor responder que há gente demais (`pico`). */
export async function comEsperaNoPico(chamar, { esperas = ESPERAS_PICO_MS, aguardar = ms => new Promise(r => setTimeout(r, ms)), sorteio = Math.random, aoEsperar } = {}) {
  let resposta = await chamar()
  for (const base of esperas) {
    if (!resposta?.pico) break
    aoEsperar?.()
    await aguardar(Math.round(base * (1 + sorteio() / 2)))
    resposta = await chamar()
  }
  return resposta
}
