import { useState } from 'react'
import { signOut } from 'firebase/auth'
import { Apple, Download, Dumbbell, Loader, LogOut, TrendingUp } from 'lucide-react'
import { auth } from '../../firebase'
import { useUser } from '../../context/UserContext'
import { useContaAtual } from '../../context/ContaContext'
import { baixarDados } from '../../utils/contaStore'
import AssinarPro from './AssinarPro'
import { ExcluirConta } from './ContaPlano'

// Tela de quem está sem assinatura ativa. Os dados continuam da pessoa: ela
// pode baixar ou excluir tudo sem pagar (LGPD).
export default function SemAcesso() {
  const user = useUser()
  const { plano, temAssinatura } = useContaAtual()
  const [baixando, setBaixando] = useState(false)
  const [erro, setErro] = useState(null)

  const baixar = async () => {
    setBaixando(true); setErro(null)
    try { await baixarDados(user.uid) } catch (err) { setErro(`Não foi possível baixar: ${err.message}`) }
    setBaixando(false)
  }

  return (
    <main className="sem-acesso">
      <header>
        <p className="home-kicker">AkrGym</p>
        <h1 className="text-2xl font-bold tracking-tight text-white">{temAssinatura ? 'Seu acesso terminou' : 'Escolha seu plano'}</h1>
        <p>{temAssinatura
          ? 'Seus treinos, sua dieta e suas medidas continuam guardados. Assine para voltar de onde parou.'
          : 'Treino, dieta e evolução num só lugar, em português.'}</p>
        {!temAssinatura && (
          <ul className="sem-acesso-lista">
            <li><Dumbbell size={16} aria-hidden="true" /> Treino com a carga da última vez à vista</li>
            <li><Apple size={16} aria-hidden="true" /> Escreva o que comeu: a IA separa os alimentos e a tabela TACO faz a conta</li>
            <li><TrendingUp size={16} aria-hidden="true" /> Gráficos de força, peso e medidas</li>
          </ul>
        )}
      </header>
      {plano.id === 'gratis' && <AssinarPro />}
      <section className="settings-plan card-premium sem-acesso-dados" aria-labelledby="seus-dados">
        <div className="min-w-0 flex-1">
          <h2 id="seus-dados" className="text-sm font-semibold text-white">Seus dados</h2>
          <p className="mt-1 text-xs leading-relaxed text-neutral-500">Mesmo sem assinatura você pode baixar uma cópia de tudo ou excluir a conta.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={baixar} disabled={baixando} className="settings-action settings-action-outline">
              {baixando ? <Loader size={14} className="animate-spin" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />} Baixar meus dados
            </button>
            <button type="button" onClick={() => signOut(auth)} className="settings-action settings-action-muted"><LogOut size={14} aria-hidden="true" /> Sair</button>
          </div>
          {erro && <p className="settings-delete-erro" role="alert">{erro}</p>}
        </div>
      </section>
      <ExcluirConta user={user} />
      <p className="sem-acesso-links"><a href="/termos" target="_blank" rel="noopener">Termos de Uso</a> · <a href="/privacidade" target="_blank" rel="noopener">Privacidade</a></p>
    </main>
  )
}
