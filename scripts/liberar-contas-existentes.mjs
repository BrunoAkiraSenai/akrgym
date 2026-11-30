// Uma vez, antes de ligar a cobrança: dá dias grátis às contas que já existem
// e deixa a conta do dono como Pro sem vencimento.
//
//   node scripts/liberar-contas-existentes.mjs --chave=token\conta-admin.json --dono=email@exemplo.com
//   (sem --aplicar só mostra o que faria; --so-dono mexe apenas na conta do dono)
//
// Grava users/{uid}/conta/assinatura no Firestore e gera o arquivo do KV
// (plano:{uid}) para `wrangler kv bulk put`. Conta que já tem assinatura fica
// como está, menos a do dono.
import { initializeApp, cert } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { readFileSync, writeFileSync } from 'fs'

const DIAS = 5
const DIA_MS = 24 * 60 * 60 * 1000
const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const [k, ...v] = a.replace(/^--/, '').split('=')
  return [k, v.length ? v.join('=') : true]
}))
if (!args.chave || !args.dono) {
  console.error('Uso: --chave=<json da conta de serviço> --dono=<email do dono> [--kv=<saída.json>] [--aplicar]')
  process.exit(1)
}
const aplicar = args.aplicar === true
const soDono = args['so-dono'] === true
const saidaKv = args.kv || 'kv-planos.json'

initializeApp({ credential: cert(JSON.parse(readFileSync(args.chave, 'utf8'))) })
const db = getFirestore()
const agora = new Date()
const expira = new Date(agora.getTime() + DIAS * DIA_MS)

const contas = []
let pagina
do {
  const lista = await getAuth().listUsers(1000, pagina)
  contas.push(...lista.users.filter(u => u.providerData.length > 0))
  pagina = lista.pageToken
} while (pagina)

const dono = contas.find(u => u.email?.toLowerCase() === String(args.dono).toLowerCase())
if (!dono) { console.error('Conta do dono não encontrada.'); process.exit(1) }

const kv = []
const resumo = { teste: 0, jaTinham: 0, dono: dono.uid }
for (const conta of soDono ? [dono] : contas) {
  const ref = db.doc(`users/${conta.uid}/conta/assinatura`)
  const atual = await ref.get()
  if (conta.uid === dono.uid) {
    const pedidos = atual.exists && Array.isArray(atual.data().pedidos) ? atual.data().pedidos : []
    // Sem o campo expiraEm (null seria recusado pelas regras): Pro sem vencimento.
    if (aplicar) await ref.set({ plano: 'pro', status: 'ativa', atualizadoEm: agora, pedidos })
    kv.push({ key: `plano:${conta.uid}`, value: JSON.stringify({ plano: 'pro', expiraEm: null }) })
    continue
  }
  if (atual.exists) { resumo.jaTinham++; continue }
  if (aplicar) await ref.create({ plano: 'teste', status: 'ativa', expiraEm: expira, atualizadoEm: agora, pedidos: [] })
  kv.push({ key: `plano:${conta.uid}`, value: JSON.stringify({ plano: 'teste', expiraEm: expira.toISOString() }), expiration: Math.floor(expira.getTime() / 1000) })
  resumo.teste++
}

writeFileSync(saidaKv, JSON.stringify(kv, null, 2))
console.log(JSON.stringify({ aplicado: aplicar, contas: contas.length, ...resumo, expiraEm: expira.toISOString(), arquivoKv: saidaKv }, null, 2))
