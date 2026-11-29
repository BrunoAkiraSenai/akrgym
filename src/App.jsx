import { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react'
import { onAuthStateChanged, signInAnonymously } from 'firebase/auth'
import { auth, db } from './firebase'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { METAS_DIARIAS } from './config/dieta'
import { UserContext } from './context/UserContext'
import { ContaContext } from './context/ContaContext'
import { useConta } from './utils/contaStore'
import OnboardingWizard from './components/OnboardingWizard'
import PageTransition from './components/PageTransition'
import StartupSplash from './components/StartupSplash'
import ErrorBoundary from './components/ErrorBoundary'
import Layout from './components/Layout'
import MetasDoSite from './components/MetasDoSite'
import SemAcesso from './components/conta/SemAcesso'
import { iniciarTeste } from './utils/pagamentos'

const Login = lazy(() => import('./components/pages/Login'))
const Home = lazy(() => import('./components/pages/Home'))
const Dieta = lazy(() => import('./components/pages/Dieta'))
const Execucao = lazy(() => import('./components/pages/Execucao'))
const Evolucao = lazy(() => import('./components/pages/Evolucao'))
const Configuracao = lazy(() => import('./components/pages/Configuracao'))

const USER_CONFIG = (uid) => doc(db, 'users', uid, 'config', 'data')

async function ensureUserConfig(uid) {
  const snap = await getDoc(USER_CONFIG(uid))
  if (snap.exists()) {
    const data = snap.data()
    const normalizado = {
      ...data,
      treinos: data.treinos || {},
      refeicoes: Array.isArray(data.refeicoes) ? data.refeicoes : [],
      metas: data.metas || METAS_DIARIAS,
    }
    const precisaAtualizar = !data.treinos || !Array.isArray(data.refeicoes) || !data.metas
    if (precisaAtualizar) await setDoc(USER_CONFIG(uid), normalizado)
    return
  }
  await setDoc(USER_CONFIG(uid), {
    onboardingConcluido: false,
    criadoEm: new Date().toISOString(),
    treinos: {},
    refeicoes: [],
    metas: METAS_DIARIAS,
  })
}

export default function App() {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [introConcluida, setIntroConcluida] = useState(false)
  const [activeTab, setActiveTab] = useState('home')
  const [initializing, setInitializing] = useState(true)
  const [abaInicialConfig, setAbaInicialConfig] = useState('treinos')
  // Divisão escolhida na Home ("Hoje: UPPER A"): o Treinar já abre nela.
  const [rotinaInicial, setRotinaInicial] = useState(null)
  const limparRotinaInicial = useCallback(() => setRotinaInicial(null), [])
  const [mostrarOnboarding, setMostrarOnboarding] = useState(true)
  // Muda quando algo grava a configuração por fora das telas, para elas recarregarem.
  const [versaoConfig, setVersaoConfig] = useState(0)
  const conta = useConta(user?.uid)
  // Visitante que tocou em "Criar conta": o login abre sem sair da sessão,
  // para o Login migrar os dados do visitante para a conta nova.
  const [visitanteEntrando, setVisitanteEntrando] = useState(false)
  // Conta sem assinatura nenhuma: pede ao servidor o teste grátis (uma vez por conta).
  const [teste, setTeste] = useState({ uid: null, estado: 'parado', erro: null })
  const precisaTeste = Boolean(user && !user.isAnonymous && conta.carregado && !conta.temAssinatura)
  useEffect(() => {
    if (!precisaTeste || teste.uid === user.uid) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTeste({ uid: user.uid, estado: 'pedindo', erro: null })
    iniciarTeste().then(resposta => setTeste({ uid: user.uid, estado: resposta._erro ? 'erro' : 'ok', erro: resposta._erro || null }))
  }, [precisaTeste, teste.uid, user])

  // Reseta o estado da UI quando o usuário muda (login/logout)
  const resetUIState = () => {
    setActiveTab('home')
    setAbaInicialConfig('treinos')
    setMostrarOnboarding(true)
    setVisitanteEntrando(false)
    setLoading(true)
    setInitializing(true)
  }

  const prevUidRef = useRef(null)

  // A abertura fica só enquanto o app carrega; se passar de 1,7 s, avisa que está conectando.
  useEffect(() => {
    const timer = window.setTimeout(() => setIntroConcluida(true), 1700)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    let cancelado = false
    let authSequence = 0
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (cancelado) return
      const sequence = ++authSequence
      const sessaoAtual = () => !cancelado && sequence === authSequence

      const newUid = u?.uid || null
      // Se o usuário mudou (logout ou troca de conta), reseta a UI
      if (newUid !== prevUidRef.current) {
        prevUidRef.current = newUid
        setUser(null)
        resetUIState()
      }

      if (u) {
        try { await ensureUserConfig(u.uid) }
        catch (e) {
          if (import.meta.env.DEV) console.warn('ensureUserConfig falhou:', e?.message)
        }
        if (!sessaoAtual()) return
        setUser(u)
        setLoading(false)
        setInitializing(false)
      } else {
        setUser(null)
        // Só tenta anônimo se realmente não houver sessão
        try {
          // A nova sessão é inicializada pelo próximo callback de Auth.
          await signInAnonymously(auth)
        } catch (err) {
          if (import.meta.env.DEV) console.warn('Login anônimo não disponível:', err.code)
        }
        if (sessaoAtual()) {
          setLoading(false)
          setInitializing(false)
        }
      }
    })
    return () => { cancelado = true; unsub() }
  }, [])

  if (loading || initializing) {
    return (
      <ErrorBoundary>
        <StartupSplash
          showWaiting={introConcluida}
        />
      </ErrorBoundary>
    )
  }

  if (!user || (user.isAnonymous && visitanteEntrando)) {
    return <ErrorBoundary><Suspense fallback={<div className="skeleton skeleton-card" />}><Login onVoltar={user ? () => setVisitanteEntrando(false) : undefined} /></Suspense></ErrorBoundary>
  }

  // Sem acesso ativo: só a tela de assinatura (com baixar e excluir dados).
  if (!user.isAnonymous) {
    const aguardandoTeste = !conta.carregado || (precisaTeste && teste.estado !== 'erro')
    if (aguardandoTeste) return <ErrorBoundary><StartupSplash showWaiting /></ErrorBoundary>
    if (!conta.plano.acesso) {
      return (
        <UserContext.Provider value={user}>
          <ContaContext.Provider value={{ ...conta, abrirLogin: () => setVisitanteEntrando(true) }}>
            <ErrorBoundary>
              {teste.erro && <p className="sem-acesso-aviso" role="alert">Não foi possível começar o teste grátis: {teste.erro} <button type="button" onClick={() => setTeste({ uid: null, estado: 'parado', erro: null })}>Tentar de novo</button></p>}
              <SemAcesso />
            </ErrorBoundary>
          </ContaContext.Provider>
        </UserContext.Provider>
      )
    }
  }

  const abrirConfiguracao = aba => { setAbaInicialConfig(aba); setActiveTab('configurar') }

  const renderPage = () => {
    const pageKey = `${user?.uid || 'guest'}:${versaoConfig}`
    switch (activeTab) {
      case 'home':
        return <Suspense key={pageKey} fallback={<div className="skeleton skeleton-card" />}><Home onStartWorkout={chave => { setRotinaInicial(typeof chave === 'string' ? chave : null); setActiveTab('treinar') }} onIrParaConfig={abrirConfiguracao} /></Suspense>
      case 'dieta':
        return <Suspense key={pageKey} fallback={<div className="skeleton skeleton-card" />}><Dieta onIrParaConfig={() => { setAbaInicialConfig('dieta'); setActiveTab('configurar') }} /></Suspense>
      case 'treinar':
        return <Suspense key={pageKey} fallback={<div className="skeleton skeleton-card" />}><Execucao onFinish={() => setActiveTab('home')} onIrParaConfig={() => { setAbaInicialConfig('treinos'); setActiveTab('configurar') }} activeTab={activeTab} rotinaInicial={rotinaInicial} onRotinaInicialUsada={limparRotinaInicial} /></Suspense>
      case 'evolucao':
        return <Suspense key={pageKey} fallback={<div className="skeleton skeleton-card" />}><Evolucao /></Suspense>
      case 'configurar':
        return <Suspense key={pageKey} fallback={<div className="skeleton skeleton-card" />}><Configuracao abaInicial={abaInicialConfig} /></Suspense>
      default:
        return <Suspense key={pageKey} fallback={<div className="skeleton skeleton-card" />}><Home onStartWorkout={chave => { setRotinaInicial(typeof chave === 'string' ? chave : null); setActiveTab('treinar') }} onIrParaConfig={abrirConfiguracao} /></Suspense>
    }
  }

  return (
    <UserContext.Provider value={user}>
      <ContaContext.Provider value={{ ...conta, abrirLogin: () => setVisitanteEntrando(true) }}>
      {mostrarOnboarding ? (
        <ErrorBoundary>
          <OnboardingWizard onComplete={() => setMostrarOnboarding(false)} />
        </ErrorBoundary>
      ) : (
        <Layout activeTab={activeTab} onTabChange={setActiveTab}>
          <ErrorBoundary>
            <PageTransition activeTab={activeTab}>
              {renderPage()}
            </PageTransition>
          </ErrorBoundary>
          <MetasDoSite onAplicadas={() => setVersaoConfig(v => v + 1)} />
        </Layout>
      )}
      </ContaContext.Provider>
    </UserContext.Provider>
  )
}
