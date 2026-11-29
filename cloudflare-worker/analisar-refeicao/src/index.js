import { criarIndice, resolverItens } from './nutricao.js'
import TACO from './taco.js'

const DEFAULT_PROJECT_ID = 'akrgym'
const DEFAULT_PROJECT_NUMBER = '272661727889'
const DEFAULT_APP_ID = '1:272661727889:web:532c4b51c35afa28d64d30'
// Principal: gemini-3.5-flash-lite (o 2.5-flash foi descontinuado e o 2.5-flash-lite
// responde 404 para esta chave). O formato do pedido muda por geração: ver corpoGemini.
const MODEL_NAME = 'gemini-3.5-flash-lite'
// Reserva para sobrecarga (503), falta de cota (429) ou modelo indisponível (404).
// Depois de 1/12/2026 o Google redireciona este nome para a família 3.5.
const FALLBACK_MODEL_NAME = 'gemini-2.5-flash'
const AUTH_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
const APP_CHECK_JWKS_URL = 'https://firebaseappcheck.googleapis.com/v1/jwks'
const MAX_TEXT_CHARS = 500
const MIN_TEXT_CHARS = 3
const MAX_BODY_BYTES = 8_192
const RATE_LIMIT_PER_MINUTE = 10
const RATE_BUCKET_TTL_MS = 10 * 60 * 1_000
const MAX_RATE_BUCKETS = 5_000
const REQUEST_TIMEOUT_MS = 45_000
const JWKS_TIMEOUT_MS = 8_000

const NON_FOOD_TERMS = [
  'cadeira', 'gamer', 'mesa', 'computador', 'notebook', 'celular', 'telefone',
  'teclado', 'mouse', 'monitor', 'televisao', 'sofa', 'cama', 'carro', 'moto',
  'academia', 'treino', 'exercicio',
]
const FOOD_CONTEXT_TERMS = [
  'arroz', 'feijao', 'frango', 'carne', 'peixe', 'banana', 'sal', 'pao', 'aveia',
  'ovo', 'leite', 'queijo', 'iogurte', 'fruta', 'legume', 'verdura', 'comida',
  'refeicao', 'almoco', 'jantar', 'cafe', 'bebida', 'suco', 'creme', 'milho',
  'brocolis', 'batata', 'azeite', 'macarrao', 'prato',
]

// A IA separa a descrição em itens; a conta é feita pelo Worker com a tabela
// TACO (nutricao.js). A estimativa da IA por item só vale quando o alimento
// não está na tabela.
const PROMPT = `Você é um assistente de nutrição de um diário alimentar usado no Brasil.
Separe a descrição em itens de comida ou bebida, brasileiros ou internacionais (exemplos: corn dog, costela barbecue, Bloomin' Onion, sushi, burrito).
Para cada item informe:
- "alimento": nome curto do alimento como na tabela TACO quando existir (ex.: "arroz tipo 1", "carne bovina fraldinha", "frango peito sem pele", "feijao carioca", "banana prata"); para pratos, marcas e itens de restaurante, o nome do prato.
- "estado": "cru", "cozido", "grelhado", "assado", "frito", "refogado", "torrado" ou "nenhum" (para o que não tem preparo, como pão, leite, queijo, iogurte, bebidas e pratos prontos).
- "estado_informado": true somente se a pessoa escreveu o estado (cru, crua, cozido, grelhado...). O estado escrito pela pessoa é obrigatório: "fraldinha cru" é "cru", nunca "cozido". Se ela não escreveu, escolha o estado em que o alimento costuma ser pesado e comido (arroz e feijão: cozido; carnes: grelhado ou cozido; frutas, verduras cruas, aveia e castanhas: cru) e use false.
- "gramas": o peso em gramas. Converta unidades, colheres, fatias e frações (1/3, 1,5 unidade) para gramas. Sem quantidade, use uma porção típica.
- "gramas_estimadas": false se a pessoa deu o peso em gramas ou ml; true se você converteu ou estimou.
- "kcal", "p", "c", "g", "fibras": sua estimativa para ESSA quantidade e ESSE estado (proteína, carboidrato, gordura e fibra em gramas). Use a TACO como referência para alimentos brasileiros e a USDA ou o fabricante para os demais.
Números soltos antes de um item são contagem de linha e devem ser ignorados. Alimento desconhecido, estrangeiro ou de marca NÃO é motivo para rejeitar: estime.
Use "valido": false somente quando o texto não descrever nada comestível (objetos, móveis, eletrônicos, exercícios, serviços, pessoas); nesse caso "itens" fica vazio. Nunca invente itens para entradas inválidas.`

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    valido: { type: 'BOOLEAN' },
    itens: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          alimento: { type: 'STRING' },
          estado: { type: 'STRING', enum: ['cru', 'cozido', 'grelhado', 'assado', 'frito', 'refogado', 'torrado', 'nenhum'] },
          estado_informado: { type: 'BOOLEAN' },
          gramas: { type: 'NUMBER' },
          gramas_estimadas: { type: 'BOOLEAN' },
          kcal: { type: 'NUMBER' },
          p: { type: 'NUMBER' },
          c: { type: 'NUMBER' },
          g: { type: 'NUMBER' },
          fibras: { type: 'NUMBER' },
        },
        required: ['alimento', 'estado', 'estado_informado', 'gramas', 'gramas_estimadas', 'kcal', 'p', 'c', 'g', 'fibras'],
      },
    },
  },
  required: ['valido', 'itens'],
}

const INDICE_TACO = criarIndice(TACO)

const FALLBACK_ERROR = 'Não foi possível analisar a refeição agora. Tente novamente em alguns minutos.'
const rateBuckets = new Map()
const jwksCache = new Map()

function getConfig(env) {
  return {
    projectId: String(env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID),
    projectNumber: String(env.FIREBASE_PROJECT_NUMBER || DEFAULT_PROJECT_NUMBER),
    appId: String(env.FIREBASE_APP_ID || DEFAULT_APP_ID),
  }
}

function base64UrlToBytes(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  const binary = atob(padded)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value)))
}

function parseJwt(token) {
  if (typeof token !== 'string' || token.length > 16_000) throw new Error('token inválido')
  const parts = token.split('.')
  if (parts.length !== 3) throw new Error('token inválido')
  const header = decodeJsonPart(parts[0])
  const payload = decodeJsonPart(parts[1])
  if (header.typ !== 'JWT' || header.alg !== 'RS256' || !header.kid) throw new Error('token inválido')
  return { header, payload, signingInput: new TextEncoder().encode(`${parts[0]}.${parts[1]}`), signature: base64UrlToBytes(parts[2]) }
}

async function loadJwks(url, forceRefresh = false) {
  const cached = jwksCache.get(url)
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) return cached.keys

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), JWKS_TIMEOUT_MS)
  let response
  try {
    response = await fetch(url, { cf: { cacheTtl: 21_600, cacheEverything: true }, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) throw new Error('chaves públicas indisponíveis')
  const body = await response.json()
  if (!Array.isArray(body.keys) || body.keys.length === 0) throw new Error('chaves públicas inválidas')
  jwksCache.set(url, { keys: body.keys, expiresAt: Date.now() + 6 * 60 * 60 * 1000 })
  return body.keys
}

async function verifyJwt(token, jwksUrl, claimsValidator) {
  const parsed = parseJwt(token)
  let keys = await loadJwks(jwksUrl)
  let jwk = keys.find((key) => key.kid === parsed.header.kid)
  if (!jwk) {
    keys = await loadJwks(jwksUrl, true)
    jwk = keys.find((key) => key.kid === parsed.header.kid)
  }
  if (!jwk) throw new Error('chave do token não encontrada')

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const validSignature = await crypto.subtle.verify(
    { name: 'RSASSA-PKCS1-v1_5' },
    cryptoKey,
    parsed.signature,
    parsed.signingInput,
  )
  if (!validSignature || !claimsValidator(parsed.payload)) throw new Error('token inválido')
  return parsed.payload
}

function isFresh(payload) {
  const now = Math.floor(Date.now() / 1000)
  return Number.isFinite(payload.exp) && payload.exp > now && (!payload.iat || payload.iat <= now + 300)
}

function verifyAuthToken(token, projectId) {
  return verifyJwt(token, AUTH_JWKS_URL, (payload) => (
    payload.aud === projectId
    && payload.iss === `https://securetoken.google.com/${projectId}`
    && typeof payload.sub === 'string'
    && payload.sub.length > 0
    && isFresh(payload)
  ))
}

export function contaAnonima(payload) {
  return payload?.firebase?.sign_in_provider === 'anonymous'
}

function verifyAppCheckToken(token, projectNumber, appId) {
  return verifyJwt(token, APP_CHECK_JWKS_URL, (payload) => (
    payload.iss === `https://firebaseappcheck.googleapis.com/${projectNumber}`
    && Array.isArray(payload.aud)
    && payload.aud.includes(`projects/${projectNumber}`)
    && payload.sub === appId
    && isFresh(payload)
  ))
}

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || 'https://akrgym.com,https://www.akrgym.com,https://akrgym.web.app,https://akrgym.firebaseapp.com')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
}

function getOrigin(request, env) {
  const origin = request.headers.get('Origin') || ''
  if (allowedOrigins(env).includes(origin)) return origin
  if (env.ALLOW_LOCAL_ORIGIN === 'true' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin
  return null
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin || 'null',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Firebase-AppCheck',
    'Access-Control-Max-Age': '3600',
    Vary: 'Origin',
  }
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  })
}

async function readBodyText(request) {
  const contentLength = Number(request.headers.get('Content-Length'))
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    const error = new Error('payload muito grande')
    error.code = 'PAYLOAD_TOO_LARGE'
    throw error
  }

  const reader = request.body?.getReader()
  if (!reader) return request.text()

  const chunks = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_BODY_BYTES) {
        await reader.cancel()
        const error = new Error('payload muito grande')
        error.code = 'PAYLOAD_TOO_LARGE'
        throw error
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(body)
}

function validateText(value) {
  if (typeof value !== 'string') return 'Descrição inválida.'
  const text = value.trim()
  if (text.length < MIN_TEXT_CHARS) return `Descrição muito curta (mínimo ${MIN_TEXT_CHARS} caracteres).`
  if (text.length > MAX_TEXT_CHARS) return `Descrição muito longa (máximo ${MAX_TEXT_CHARS} caracteres).`
  const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const hasFoodContext = FOOD_CONTEXT_TERMS.some((term) => normalized.includes(term))
  if (!hasFoodContext && NON_FOOD_TERMS.some((term) => new RegExp(`(^|[^a-z])${term}(?=[^a-z]|$)`).test(normalized))) {
    return 'Digite alimentos ou bebidas para calcular os macros.'
  }
  return null
}

function rateLimit(uid) {
  const now = Date.now()
  if (rateBuckets.size >= MAX_RATE_BUCKETS) {
    for (const [key, bucket] of rateBuckets) {
      if (!bucket.active && now - bucket.startedAt > RATE_BUCKET_TTL_MS) rateBuckets.delete(key)
      if (rateBuckets.size < MAX_RATE_BUCKETS) break
    }
  }
  if (rateBuckets.size >= MAX_RATE_BUCKETS && !rateBuckets.has(uid)) {
    return 'Serviço temporariamente ocupado. Tente novamente em instantes.'
  }
  const current = rateBuckets.get(uid) || { startedAt: now, count: 0, active: false }
  if (now - current.startedAt >= 60_000) {
    current.startedAt = now
    current.count = 0
  }
  if (current.active) return 'Já existe uma requisição em andamento para este usuário.'
  if (current.count >= RATE_LIMIT_PER_MINUTE) return 'Limite de requisições por minuto atingido.'
  current.count += 1
  current.active = true
  rateBuckets.set(uid, current)
  return null
}

function releaseRateLimit(uid) {
  const current = rateBuckets.get(uid)
  if (current) current.active = false
}

// Limite diário por pessoa, guardado no KV (USO_IA): vale entre todas as cópias
// do Worker, ao contrário do contador por minuto acima, que fica só na memória.
// O dia segue o horário de Brasília. Cada chamada ao Gemini conta, inclusive
// as recusadas, porque todas custam.
export const LIMITE_IA_DIA_PADRAO = 20

export function limiteIADia(env) {
  const valor = Number(env?.LIMITE_IA_DIA)
  return Number.isInteger(valor) && valor > 0 ? valor : LIMITE_IA_DIA_PADRAO
}

export function diaBrasilia(agora = new Date()) {
  // en-CA formata como AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora)
}

const chaveUsoDiario = (uid, agora) => `ia:${uid}:${diaBrasilia(agora)}`

export async function usoDiarioIA(kv, uid, agora = new Date()) {
  if (!kv) return null
  return Number(await kv.get(chaveUsoDiario(uid, agora))) || 0
}

export async function somarUsoDiarioIA(kv, uid, usados, agora = new Date()) {
  if (!kv) return
  // Some sozinho depois de 2 dias.
  await kv.put(chaveUsoDiario(uid, agora), String(usados + 1), { expirationTtl: 2 * 24 * 60 * 60 })
}

export function mensagemLimiteDiario(limite) {
  // O app já acrescenta "Se preferir, use Digitar valores".
  return `Você usou as ${limite} análises de IA de hoje. O limite renova à meia-noite.`
}

// Cada recusa tem um motivo próprio: a pessoa precisa saber se deve reescrever
// o texto, dividir a refeição ou só tentar de novo.
const MOTIVOS_RECUSA = {
  nao_alimento: 'Não reconheci alimentos nessa descrição. Revise o texto e tente novamente.',
  formato: 'A IA respondeu fora do formato esperado. Tente novamente em instantes.',
  limite: 'Essa descrição soma mais do que uma análise comporta. Divida em refeições menores e analise uma de cada vez.',
}

export function sanitizeModelResponse(raw, originalText, indice = INDICE_TACO) {
  const match = String(raw || '').match(/\{[\s\S]*\}/)
  if (!match) return { motivo: 'formato' }
  let parsed
  try {
    parsed = JSON.parse(match[0])
  } catch {
    return { motivo: 'formato' }
  }
  const { itens, totais, motivo } = resolverItens(parsed, indice)
  if (motivo) return { motivo }
  // Os totais continuam no formato antigo: o app publicado lê só eles.
  return { result: { nome: originalText, ...totais, itens, versao: 2 } }
}

// Texto colado de planilha chega com tabulações e quebras de linha; para o
// modelo, cada linha vira um item separado por ponto e vírgula.
function textoParaPrompt(text) {
  return text.replace(/\t+/g, ' ').replace(/\s*[\r\n]+\s*/g, '; ').replace(/ {2,}/g, ' ').replace(/"/g, "'").trim()
}

// Falhas passageiras do Gemini: sobrecarga (503 é a mais comum), erro interno e gateway.
const STATUS_TEMPORARIOS = new Set([500, 502, 503, 504])
const espera = ms => new Promise(resolve => setTimeout(resolve, ms))

// Tenta o modelo principal até 2 vezes (pausa curta entre elas) e, se ele seguir
// sobrecarregado ou sem cota, o modelo reserva uma vez. Erro do pedido (400,
// 403...) não se repete. Tudo dentro do mesmo prazo total de REQUEST_TIMEOUT_MS.
export async function callGemini(text, apiKey, { fetcher = fetch, aguardar = espera, modelos = [MODEL_NAME, MODEL_NAME, FALLBACK_MODEL_NAME], pausas = [700, 1200] } = {}) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  let ultimoErro
  // A falta de cota do principal explica melhor o que houve do que o erro do reserva.
  let semCota
  try {
    for (const [i, modelo] of modelos.entries()) {
      if (i > 0) {
        const anterior = ultimoErro?.status
        const mesmoModelo = modelo === modelos[i - 1]
        // Sem cota (429), modelo indisponível (404) ou pedido recusado por um modelo de outra
        // geração (400): repetir o mesmo não adianta; só outro modelo.
        const trocaModelo = anterior === 429 || anterior === 404 || anterior === 400
        if (trocaModelo && mesmoModelo) continue
        if (!trocaModelo && !STATUS_TEMPORARIOS.has(anterior) && !ultimoErro?.rede) break
        if (mesmoModelo) await aguardar(pausas[Math.min(i - 1, pausas.length - 1)])
      }
      try {
        return await chamarModelo(modelo, text, apiKey, controller.signal, fetcher)
      } catch (error) {
        if (error?.name === 'AbortError') throw error
        ultimoErro = error
        if (error?.status === 429) {
          // Cota do reserva esgotada não significa que a do principal acabou.
          if (modelo === modelos[0]) semCota ??= error
          else error.doDia = false
        }
        console.warn('analisarRefeicao tentativa falhou:', modelo, String(error?.message || error).slice(0, 80))
      }
    }
    throw semCota || ultimoErro
  } finally {
    clearTimeout(timeout)
  }
}

// Esquema no formato JSON Schema (tipos em minúsculas), pedido pelos modelos 3.x.
function paraJsonSchema(no) {
  if (Array.isArray(no)) return no.map(paraJsonSchema)
  if (!no || typeof no !== 'object') return no
  return Object.fromEntries(Object.entries(no).map(([k, v]) => [k, k === 'type' && typeof v === 'string' ? v.toLowerCase() : paraJsonSchema(v)]))
}

const ehGeracao2 = modelo => /^gemini-2\./.test(modelo)

// Corpo do pedido conforme a geração do modelo. 2.x: o formato de sempre.
// 3.x em diante (guia de migração do Google): sem temperature (ignorada e, no futuro, erro 400),
// raciocínio no mínimo com thinkingLevel e o esquema em responseJsonSchema.
export function corpoGemini(modelo, prompt) {
  const comum = {
    responseMimeType: 'application/json',
    // Cerca de 60 tokens por item; 30 itens cabem com folga. Nos 3.x inclui o raciocínio.
    maxOutputTokens: 2_400,
  }
  const generationConfig = ehGeracao2(modelo)
    ? { ...comum, responseSchema: RESPONSE_SCHEMA, temperature: 0.1, thinkingConfig: { thinkingBudget: 0 } }
    : { ...comum, responseJsonSchema: paraJsonSchema(RESPONSE_SCHEMA), thinkingConfig: { thinkingLevel: 'minimal' } }
  return { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }
}

// Junta o texto das partes da resposta, sem as de raciocínio (modelos 3.x podem enviá-las).
export function textoDaResposta(body) {
  const partes = body?.candidates?.[0]?.content?.parts || []
  const texto = partes.filter(p => !p?.thought && typeof p?.text === 'string').map(p => p.text).join('')
  return texto || undefined
}

// Lista de modelos, em ordem, pela variável GEMINI_MODELOS ("a,a,b"); sem ela, o padrão do código.
export function listaModelos(env) {
  const lista = String(env?.GEMINI_MODELOS || '').split(',').map(m => m.trim()).filter(m => /^gemini-[a-z0-9.-]+$/.test(m))
  return lista.length ? lista.slice(0, 4) : [MODEL_NAME, MODEL_NAME, FALLBACK_MODEL_NAME]
}

async function chamarModelo(modelo, text, apiKey, signal, fetcher) {
  let response
  try {
    response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(corpoGemini(modelo, `${PROMPT}\n\nRefeição: "${textoParaPrompt(text)}"`)),
      signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    // Falha de rede entre o Worker e o Google: vale tentar de novo.
    throw Object.assign(new Error('Gemini rede'), { rede: true })
  }
  if (!response.ok) {
    // No 429, o corpo diz se acabou a cota do dia ou só a do minuto.
    const detalhe = response.status === 429 ? await response.text?.().catch(() => '') : ''
    throw Object.assign(new Error(`Gemini HTTP ${response.status}`), { status: response.status, doDia: /PerDay/i.test(detalhe || '') })
  }
  return textoDaResposta(await response.json())
}

export default {
  async fetch(request, env) {
    const config = getConfig(env)
    const origin = getOrigin(request, env)
    if (request.method === 'OPTIONS') return new Response(null, { status: origin ? 204 : 403, headers: corsHeaders(origin) })
    if (!origin || request.method !== 'POST') return json({ _erro: 'Requisição não permitida.' }, origin ? 405 : 403, origin)

    const authMatch = /^Bearer\s+(.+)$/.exec(request.headers.get('Authorization') || '')
    const appCheckToken = request.headers.get('X-Firebase-AppCheck')
    if (!authMatch || !appCheckToken) return json({ _erro: 'Autenticação obrigatória.' }, 401, origin)

    let authPayload
    try {
      authPayload = await verifyAuthToken(authMatch[1], config.projectId)
      await verifyAppCheckToken(appCheckToken, config.projectNumber, config.appId)
    } catch {
      return json({ _erro: 'Sessão ou origem inválida.' }, 401, origin)
    }
    // A IA tem custo por análise: só conta de verdade usa (visitante anônimo não).
    if (contaAnonima(authPayload)) {
      return json({ _erro: 'Crie uma conta para usar a análise por IA.', _motivo: 'conta' }, 403, origin)
    }

    let body
    try {
      const contentType = request.headers.get('Content-Type') || ''
      if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
        return json({ _erro: 'Content-Type deve ser application/json.' }, 415, origin)
      }
      body = JSON.parse(await readBodyText(request))
    } catch (error) {
      if (error?.code === 'PAYLOAD_TOO_LARGE') return json({ _erro: 'Corpo da requisição muito grande.' }, 413, origin)
      return json({ _erro: 'Corpo da requisição inválido.' }, 400, origin)
    }
    if (!body || Object.keys(body).length !== 1 || !Object.prototype.hasOwnProperty.call(body, 'textoAlimentos')) {
      return json({ _erro: 'Campo "textoAlimentos" ausente ou inválido.' }, 400, origin)
    }
    const text = typeof body.textoAlimentos === 'string' ? body.textoAlimentos.trim() : ''
    const validationError = validateText(text)
    if (validationError) return json({ _erro: validationError }, 400, origin)
    if (!env.GEMINI_API_KEY) return json({ _erro: 'Serviço de IA temporariamente indisponível.' }, 503, origin)

    const rateError = rateLimit(authPayload.sub)
    if (rateError) return json({ _erro: rateError }, 429, origin)
    try {
      const limite = limiteIADia(env)
      let usados = null
      try {
        usados = await usoDiarioIA(env.USO_IA, authPayload.sub)
      } catch (error) {
        // KV fora do ar não derruba a análise; fica registrado no log.
        console.warn('analisarRefeicao uso diario indisponivel:', String(error?.message || error).slice(0, 120))
      }
      if (!env.USO_IA) console.warn('analisarRefeicao: KV USO_IA ausente, limite diario desligado')
      if (usados !== null && usados >= limite) {
        return json({ _erro: mensagemLimiteDiario(limite), _motivo: 'limite', _limite: limite }, 429, origin)
      }
      const resposta = await callGemini(text, env.GEMINI_API_KEY, { modelos: listaModelos(env) })
      // Só conta no limite do dia quando o Gemini respondeu; falha do Google não gasta análise.
      if (usados !== null) await somarUsoDiarioIA(env.USO_IA, authPayload.sub, usados).catch(() => {})
      const { result, motivo } = sanitizeModelResponse(resposta, text)
      if (!result) {
        // Só o motivo vai para o log; a descrição da refeição não é registrada.
        console.warn('analisarRefeicao recusado:', motivo)
        return json({ _erro: MOTIVOS_RECUSA[motivo], _motivo: motivo }, 422, origin)
      }
      return json(result, 200, origin)
    } catch (error) {
      const detalheErro = error?.name === 'AbortError'
        ? 'timeout'
        : String(error?.message || 'upstream').slice(0, 160)
      console.warn('analisarRefeicao erro:', detalheErro)
      if (error?.status === 429) {
        return error.doDia
          ? json({ _erro: 'As análises de IA de hoje se esgotaram para todo mundo. Tente amanhã.', _motivo: 'cota' }, 429, origin)
          : json({ _erro: 'Muita gente usando a IA agora. Tente de novo em 1 minuto.', _motivo: 'pico' }, 429, origin)
      }
      return json({ _erro: FALLBACK_ERROR }, error?.name === 'AbortError' ? 504 : 502, origin)
    } finally {
      releaseRateLimit(authPayload.sub)
    }
  },
}
