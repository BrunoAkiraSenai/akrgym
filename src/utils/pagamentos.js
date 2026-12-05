import { getToken } from 'firebase/app-check'
import { auth, appCheck } from '../firebase'

// Preços só para mostrar: quem decide o valor cobrado é o servidor
// (cloudflare-worker/pagamentos/src/assinatura.js). Do mais vantajoso ao mais caro.
export const PERIODOS_PRO = [
  { id: 'anual', preco: 'R$ 89,90', duracao: '12 meses', porMes: 'R$ 7,49 por mês', economia: 'Economize R$ 29,98', destaque: 'Melhor preço' },
  { id: 'semestral', preco: 'R$ 54,90', duracao: '6 meses', porMes: 'R$ 9,15 por mês', economia: 'Economize R$ 5,04' },
  { id: 'mensal', preco: 'R$ 9,99', duracao: '30 dias', porMes: 'Renove quando quiser' },
]

const URL_TESTE = 'https://akrgym-pagamentos-staging.akrgym-analisar-refeicao-worker.workers.dev'
const URL_PRODUCAO = 'https://akrgym-pagamentos.akrgym-analisar-refeicao-worker.workers.dev'

function urlPagamentos() {
  const configurada = String(import.meta.env.VITE_PAGAMENTOS_URL || '').trim().replace(/\/$/, '')
  return configurada || (import.meta.env.DEV ? URL_TESTE : URL_PRODUCAO)
}

async function chamar(caminho, corpo) {
  const usuario = auth.currentUser
  if (!usuario || usuario.isAnonymous) return { _erro: 'Crie uma conta para continuar.' }
  if (!appCheck) return { _erro: 'A proteção do app ainda não está configurada neste ambiente.' }
  try {
    const [idToken, appCheckToken] = await Promise.all([usuario.getIdToken(), getToken(appCheck, false)])
    const resposta = await fetch(`${urlPagamentos()}${caminho}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}`, 'X-Firebase-AppCheck': appCheckToken.token },
      body: JSON.stringify(corpo),
    })
    const dados = await resposta.json().catch(() => ({}))
    return resposta.ok ? dados : { _erro: dados._erro || 'Não foi possível concluir agora. Tente de novo.' }
  } catch {
    return { _erro: 'Sem conexão. Verifique a internet e tente de novo.' }
  }
}

/** Pede o Pix do período. Devolve { qrCode, qrCodeBase64, link, expiraEm } ou { _erro }. */
export async function gerarPix(periodo) {
  const resposta = await chamar('/cobrancas', { periodo, maiorDeIdade: true })
  if (!resposta._erro && !resposta.qrCode) return { _erro: 'Não foi possível gerar o Pix agora.' }
  return resposta
}
