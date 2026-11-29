import { getToken } from 'firebase/app-check'
import { auth, appCheck } from '../firebase'

// Preços só para mostrar: quem decide o valor cobrado é o servidor.
export const PERIODOS_PRO = [
  { id: 'mensal', preco: 'R$ 14,90', duracao: '30 dias', detalhe: 'Renove quando quiser' },
  { id: 'anual', preco: 'R$ 119,90', duracao: '12 meses', detalhe: 'Sai por R$ 9,99 ao mês' },
]

const URL_TESTE = 'https://akrgym-pagamentos-staging.akrgym-analisar-refeicao-worker.workers.dev'
const URL_PRODUCAO = 'https://akrgym-pagamentos.akrgym-analisar-refeicao-worker.workers.dev'

// No site publicado a assinatura só aparece quando for ligada no build.
export const pagamentosVisiveis = () => import.meta.env.DEV || import.meta.env.VITE_PAGAMENTOS === 'true'

function urlPagamentos() {
  const configurada = String(import.meta.env.VITE_PAGAMENTOS_URL || '').trim().replace(/\/$/, '')
  return configurada || (import.meta.env.DEV ? URL_TESTE : URL_PRODUCAO)
}

/** Pede o Pix do período. Devolve { qrCode, qrCodeBase64, link, expiraEm } ou { _erro }. */
export async function gerarPix(periodo) {
  const usuario = auth.currentUser
  if (!usuario || usuario.isAnonymous) return { _erro: 'Crie uma conta para assinar.' }
  if (!appCheck) return { _erro: 'A proteção do app ainda não está configurada neste ambiente.' }
  try {
    const [idToken, appCheckToken] = await Promise.all([usuario.getIdToken(), getToken(appCheck, false)])
    const resposta = await fetch(`${urlPagamentos()}/cobrancas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}`, 'X-Firebase-AppCheck': appCheckToken.token },
      body: JSON.stringify({ periodo, maiorDeIdade: true }),
    })
    const corpo = await resposta.json().catch(() => ({}))
    if (!resposta.ok || !corpo.qrCode) return { _erro: corpo._erro || 'Não foi possível gerar o Pix agora.' }
    return corpo
  } catch {
    return { _erro: 'Sem conexão com o pagamento. Verifique a internet e tente de novo.' }
  }
}
