// Verificação de login (Firebase Auth) e de origem (App Check) usada pelos Workers.
// Só Web Crypto e fetch: nada de SDK.

const DEFAULT_PROJECT_ID = 'akrgym'
const DEFAULT_PROJECT_NUMBER = '272661727889'
const DEFAULT_APP_ID = '1:272661727889:web:532c4b51c35afa28d64d30'
const AUTH_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
const APP_CHECK_JWKS_URL = 'https://firebaseappcheck.googleapis.com/v1/jwks'
const JWKS_TIMEOUT_MS = 8_000
const ORIGENS_PADRAO = 'https://akrgym.com,https://www.akrgym.com,https://akrgym.web.app,https://akrgym.firebaseapp.com'

const jwksCache = new Map()

export function getConfig(env) {
  return {
    projectId: String(env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID),
    projectNumber: String(env.FIREBASE_PROJECT_NUMBER || DEFAULT_PROJECT_NUMBER),
    appId: String(env.FIREBASE_APP_ID || DEFAULT_APP_ID),
  }
}

export function base64UrlToBytes(value) {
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

  const cryptoKey = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  const validSignature = await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, cryptoKey, parsed.signature, parsed.signingInput)
  if (!validSignature || !claimsValidator(parsed.payload)) throw new Error('token inválido')
  return parsed.payload
}

function isFresh(payload) {
  const now = Math.floor(Date.now() / 1000)
  return Number.isFinite(payload.exp) && payload.exp > now && (!payload.iat || payload.iat <= now + 300)
}

export function verifyAuthToken(token, projectId) {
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

export function verifyAppCheckToken(token, projectNumber, appId) {
  return verifyJwt(token, APP_CHECK_JWKS_URL, (payload) => (
    payload.iss === `https://firebaseappcheck.googleapis.com/${projectNumber}`
    && Array.isArray(payload.aud)
    && payload.aud.includes(`projects/${projectNumber}`)
    && payload.sub === appId
    && isFresh(payload)
  ))
}

/** Confere o login e o App Check do pedido. Devolve o conteúdo do token ou lança. */
export async function verificarPedido(request, env) {
  const authMatch = /^Bearer\s+(.+)$/.exec(request.headers.get('Authorization') || '')
  const appCheckToken = request.headers.get('X-Firebase-AppCheck')
  if (!authMatch || !appCheckToken) throw Object.assign(new Error('Autenticação obrigatória.'), { status: 401 })
  const config = getConfig(env)
  try {
    const payload = await verifyAuthToken(authMatch[1], config.projectId)
    await verifyAppCheckToken(appCheckToken, config.projectNumber, config.appId)
    return payload
  } catch {
    throw Object.assign(new Error('Sessão ou origem inválida.'), { status: 401 })
  }
}

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || ORIGENS_PADRAO).split(',').map((origin) => origin.trim()).filter(Boolean)
}

export function getOrigin(request, env) {
  const origin = request.headers.get('Origin') || ''
  if (allowedOrigins(env).includes(origin)) return origin
  if (env.ALLOW_LOCAL_ORIGIN === 'true' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin
  return null
}
