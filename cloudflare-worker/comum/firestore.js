// Firestore pela API REST, com a conta de serviço do projeto (segredo
// FIREBASE_SERVICE_ACCOUNT, o JSON inteiro). A conta de serviço passa por cima
// das regras: é assim que só o servidor grava a assinatura.

const ESCOPO = 'https://www.googleapis.com/auth/datastore'
const URL_TOKEN = 'https://oauth2.googleapis.com/token'
let tokenEmCache = null

const base64Url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const textoBase64Url = texto => base64Url(new TextEncoder().encode(texto))

function chavePrivada(pem) {
  const corpo = String(pem).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const bytes = Uint8Array.from(atob(corpo), c => c.charCodeAt(0))
  return crypto.subtle.importKey('pkcs8', bytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
}

function contaDeServico(env) {
  let conta
  try { conta = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT || '') } catch { conta = null }
  if (!conta?.client_email || !conta?.private_key) throw new Error('FIREBASE_SERVICE_ACCOUNT ausente ou inválida')
  return conta
}

async function tokenDeAcesso(env, fetcher = fetch) {
  const agora = Math.floor(Date.now() / 1000)
  if (tokenEmCache && tokenEmCache.expira - 60 > agora) return tokenEmCache.valor
  const conta = contaDeServico(env)
  const cabecalho = textoBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const corpo = textoBase64Url(JSON.stringify({ iss: conta.client_email, scope: ESCOPO, aud: URL_TOKEN, iat: agora, exp: agora + 3600 }))
  const assinatura = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await chavePrivada(conta.private_key), new TextEncoder().encode(`${cabecalho}.${corpo}`))
  const resposta = await fetcher(URL_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${cabecalho}.${corpo}.${base64Url(assinatura)}` }),
  })
  if (!resposta.ok) throw new Error(`token do Google recusado (${resposta.status})`)
  const dados = await resposta.json()
  tokenEmCache = { valor: dados.access_token, expira: agora + Number(dados.expires_in || 3600) }
  return tokenEmCache.valor
}

// ===== Conversão entre valores do JavaScript e do Firestore =====
export function paraFirestore(valor) {
  if (valor === null || valor === undefined) return { nullValue: null }
  if (valor instanceof Date) return { timestampValue: valor.toISOString() }
  if (typeof valor === 'boolean') return { booleanValue: valor }
  if (typeof valor === 'number') return Number.isInteger(valor) ? { integerValue: String(valor) } : { doubleValue: valor }
  if (typeof valor === 'string') return { stringValue: valor }
  if (Array.isArray(valor)) return { arrayValue: { values: valor.map(paraFirestore) } }
  return { mapValue: { fields: Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, paraFirestore(v)])) } }
}

export function deFirestore(valor) {
  if (!valor || 'nullValue' in valor) return null
  if ('timestampValue' in valor) return new Date(valor.timestampValue)
  if ('booleanValue' in valor) return valor.booleanValue
  if ('integerValue' in valor) return Number(valor.integerValue)
  if ('doubleValue' in valor) return valor.doubleValue
  if ('stringValue' in valor) return valor.stringValue
  if ('arrayValue' in valor) return (valor.arrayValue.values || []).map(deFirestore)
  if ('mapValue' in valor) return Object.fromEntries(Object.entries(valor.mapValue.fields || {}).map(([k, v]) => [k, deFirestore(v)]))
  return null
}

const urlDocumento = (env, caminho) => `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID || 'akrgym'}/databases/(default)/documents/${caminho}`

/** { dados, atualizadoEm } ou null quando o documento não existe. */
export async function lerDocumento(env, caminho, fetcher = fetch) {
  const resposta = await fetcher(urlDocumento(env, caminho), { headers: { Authorization: `Bearer ${await tokenDeAcesso(env, fetcher)}` } })
  if (resposta.status === 404) return null
  if (!resposta.ok) throw new Error(`Firestore leitura ${resposta.status}`)
  const doc = await resposta.json()
  return { dados: deFirestore({ mapValue: { fields: doc.fields || {} } }), atualizadoEm: doc.updateTime }
}

/**
 * Substitui o documento só se ele não mudou desde a leitura (atualizadoEm) ou,
 * sem leitura anterior, só se ainda não existir. Devolve false em conflito.
 */
export async function gravarDocumento(env, caminho, dados, atualizadoEm, fetcher = fetch) {
  const condicao = atualizadoEm ? `currentDocument.updateTime=${encodeURIComponent(atualizadoEm)}` : 'currentDocument.exists=false'
  const resposta = await fetcher(`${urlDocumento(env, caminho)}?${condicao}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${await tokenDeAcesso(env, fetcher)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: paraFirestore(dados).mapValue.fields }),
  })
  if (resposta.ok) return true
  // Documento mudou ou passou a existir entre a leitura e a gravação.
  const erro = await resposta.json().catch(() => ({}))
  if (['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'ABORTED'].includes(erro?.error?.status)) return false
  throw new Error(`Firestore gravação ${resposta.status}`)
}
