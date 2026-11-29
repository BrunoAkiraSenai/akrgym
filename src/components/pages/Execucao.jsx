import { useState, useEffect, useCallback, useRef } from 'react'
import {
  collection, getDocs, query, orderBy, limit, doc, getDoc, setDoc, serverTimestamp,
} from 'firebase/firestore'
import { useUser } from '../../context/UserContext'
import { db } from '../../firebase'
import { METAS_DIARIAS } from '../../config/dieta'
import { exercicioUsaRegraAgachamento, exercicioPreenchido, encontrarExercicioAnterior, encontrarNomeExercicioExistente, ordenarRotinas, prepareSession, primeiroExercicioPendente, reconciliarRascunho, routineFingerprint, recordedExercise, createReplacementExercise } from '../../utils/workoutSession'

// Sessões recentes de todas as divisões: a referência de um exercício é o
// último treino dele, não importa em qual divisão foi feito.
const LIMITE_HISTORICO = 200
const SALVAMENTO_ESPERA_MS = 6000

// Descansos dos exercícios ficam guardados enquanto o treino está aberto.
function limparDescansos(uid) {
  try {
    const prefixo = `descanso_estado_${uid}_`
    Object.keys(sessionStorage).filter(chave => chave.startsWith(prefixo)).forEach(chave => sessionStorage.removeItem(chave))
  } catch { /* Sem armazenamento, nada a limpar. */ }
}
import ConfirmModal from '../ConfirmModal'
import DescansoTimer from '../DescansoTimer'
import {
  Play, Check, CheckCircle, Loader, ChevronLeft, ChevronRight, X,
  ArrowLeftRight, Flame, Info, RefreshCw, Search, Zap, SkipForward, Dumbbell, List, Target,
} from 'lucide-react'

// Modo foco (um exercício por vez) é o padrão; a escolha fica no aparelho.
const MODO_TREINO_KEY = 'akrgym-treino-modo'
function lerModoTreino() {
  try { return localStorage.getItem(MODO_TREINO_KEY) === 'lista' ? 'lista' : 'foco' } catch { return 'foco' }
}

export default function Execucao({ onFinish, onIrParaConfig, activeTab, rotinaInicial = null, onRotinaInicialUsada }) {
  const user = useUser()
  const STORAGE_KEY = `rascunho_treino_${user.uid}`
  const [modo, setModoState] = useState(lerModoTreino)
  const [atual, setAtual] = useState(0)
  // Contador por exercício: cada "Série feita" soma 1 e recomeça o descanso dele.
  const [sinaisDescanso, setSinaisDescanso] = useState({})
  const setModo = novo => {
    setModoState(novo)
    try { localStorage.setItem(MODO_TREINO_KEY, novo) } catch { /* Vale só nesta tela. */ }
  }
  const [step, setStep] = useState('select')
  const [rotinaKey, setRotinaKey] = useState(null)
  const [topSetData, setTopSetData] = useState([])
  const [historicoTreino, setHistoricoTreino] = useState([])
  const [historicoGlobal, setHistoricoGlobal] = useState([])
  const [historicoGlobalCarregado, setHistoricoGlobalCarregado] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loadingHistorico, setLoadingHistorico] = useState(false)
  const [erro, setErro] = useState(null)
  const [recuperado, setRecuperado] = useState(false)
  const [sucesso, setSucesso] = useState(null)
  const [treinosState, setTreinosState] = useState(null)
  const [filtroBusca, setFiltroBusca] = useState('')
  const [trocaAberta, setTrocaAberta] = useState(null)
  const [buscaTroca, setBuscaTroca] = useState('')
  const [exercicioSelecionado, setExercicioSelecionado] = useState('')
  const [moduloCatalogo, setModuloCatalogo] = useState(null)
  const [carregandoCatalogo, setCarregandoCatalogo] = useState(false)
  const [erroTroca, setErroTroca] = useState(null)
  const [showConfirm, setShowConfirm] = useState(false)
  const sessionId = useRef(null)
  const saveLock = useRef(false)
  const historyRequest = useRef(0)
  const catalogRequest = useRef(0)
  useEffect(() => () => { ++historyRequest.current; ++catalogRequest.current }, [])
  const isPrimeiroRender = useRef(true)

  const carregarTreinos = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'users', user.uid, 'config', 'data'))
      if (snap.exists()) {
        const treinosData = snap.data().treinos
        if (treinosData && Object.keys(treinosData).length > 0) {
          setTreinosState(treinosData)
        } else {
          setTreinosState({})
        }
      } else {
        await setDoc(doc(db, 'users', user.uid, 'config', 'data'), {
          treinos: {},
          refeicoes: [],
          metas: METAS_DIARIAS,
          onboardingConcluido: true,
        })
        setTreinosState({})
      }
    } catch (err) {
      console.error('Erro ao carregar treinos:', err)
      setErro('Erro ao carregar treinos. Verifique sua conexão.')
    }
  }, [user.uid])

  // Carrega treinos na montagem
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { carregarTreinos() }, [carregarTreinos])

  // Recarrega sempre que a aba Treinar for reativada (ex: depois de criar treino em Config)
  useEffect(() => {
    if (isPrimeiroRender.current) {
      isPrimeiroRender.current = false
      return
    }
    setStep('select')
    setRotinaKey(null)
    setTopSetData([])
    carregarTreinos()
  }, [activeTab, carregarTreinos])

  const buscarHistoricoRecente = useCallback(async () => {
    const snap = await getDocs(query(collection(db, 'users', user.uid, 'historico_treinos'), orderBy('data', 'desc'), limit(LIMITE_HISTORICO)))
    return snap.docs.map(item => item.data())
  }, [user.uid])

  // Restaura um rascunho persistido ao entrar na sessão. Se o plano mudou
  // nesse meio-tempo, o rascunho é ajustado em vez de descartado.
  useEffect(() => {
    if (!treinosState) return
    let draft
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      draft = JSON.parse(raw)
    } catch {
      return // Rascunho ilegível não interrompe a sessão atual.
    }
    if (!draft?.rotinaKey || !draft?.topSetData?.length) return
    const rotinaRascunho = treinosState[draft.rotinaKey]
    const ajustado = reconciliarRascunho(draft, rotinaRascunho)
    if (!ajustado) {
      try { localStorage.removeItem(STORAGE_KEY) } catch { /* Nada a apagar. */ }
      return
    }
    // Mantém o ID da sessão para que finalizar depois de recarregar não duplique o treino.
    if (typeof draft.sessionId === 'string' && draft.sessionId) sessionId.current = draft.sessionId
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRotinaKey(draft.rotinaKey)
    setTopSetData(ajustado.topSetData)
    setAtual(primeiroExercicioPendente(ajustado.topSetData))
    setStep('active')
    setRecuperado(true)
    if (ajustado.alterado) {
      setSucesso(`O plano mudou durante o treino. O que você já tinha preenchido foi mantido${ajustado.removidos.length ? `; ${ajustado.removidos.join(', ')} saiu do plano e ficou fora deste treino` : ''}.`)
    }
    // Exercícios que entraram no plano agora precisam da referência do histórico.
    if (ajustado.novosIds.length) {
      buscarHistoricoRecente().then(historico => {
        const referencias = new Map(prepareSession(rotinaRascunho, historico).map(ex => [ex.id, ex]))
        setTopSetData(atual => atual.map(ex => (ajustado.novosIds.includes(ex.id) && referencias.has(ex.id)
          ? { ...ex, ref: referencias.get(ex.id).ref, repsAnterior: referencias.get(ex.id).repsAnterior }
          : ex)))
      }).catch(() => { /* Fica a carga base do plano. */ })
    }
  }, [treinosState, STORAGE_KEY, buscarHistoricoRecente])

  const keys = ordenarRotinas(treinosState).map(([key]) => key)
  const exerciciosSalvos = [
    ...Object.values(treinosState || {}).flatMap(treino => treino.exercicios || []).map(ex => ex.nome),
    ...historicoTreino.flatMap(sessao => (sessao.exercicios || []).map(ex => ex.nome)),
    ...historicoGlobal.flatMap(sessao => (sessao.exercicios || []).map(ex => ex.nome)),
  ]
  const resultadosTroca = moduloCatalogo && buscaTroca.trim()
    ? moduloCatalogo.buscarExercicios(buscaTroca, exerciciosSalvos)
    : []

  // Rascunho pronto para gravar; null quando não há treino em andamento.
  const rascunhoPendente = useRef(null)
  const gravarRascunho = useCallback(() => {
    const dados = rascunhoPendente.current
    if (!dados) return true
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(dados)); return true }
    catch { return false }
  }, [STORAGE_KEY])

  useEffect(() => {
    rascunhoPendente.current = step === 'active' && rotinaKey && topSetData.length > 0
      ? { rotinaKey, topSetData, sessionId: sessionId.current, fingerprint: routineFingerprint(treinosState?.[rotinaKey]) }
      : null
    const timer = setTimeout(() => {
      if (!gravarRascunho()) setErro('Não foi possível guardar o rascunho neste navegador. Não feche a aba antes de finalizar.')
    }, 500)
    return () => clearTimeout(timer)
  }, [rotinaKey, topSetData, step, treinosState, gravarRascunho])

  // Trocar de aba logo depois de digitar não pode perder o último número.
  useEffect(() => () => { gravarRascunho() }, [gravarRascunho])

  const iniciarTreino = useCallback(async (key) => {
    if (loadingHistorico) return
    if (!treinosState?.[key]) {
      setErro('Rotina não encontrada.')
      return
    }
    const protocolo = treinosState[key]
    const request = ++historyRequest.current
    sessionId.current = crypto.randomUUID()
    setTopSetData([])
    setHistoricoTreino([])
    setHistoricoGlobal([])
    setHistoricoGlobalCarregado(false)
    setRotinaKey(key)
    setStep('active')
    setAtual(0)
    setSinaisDescanso({})
    setTrocaAberta(null)
    setBuscaTroca('')
    setErroTroca(null)
    setLoadingHistorico(true)
    setRecuperado(false)
    setErro(null); setSucesso(null)
    try {
      const historico = await buscarHistoricoRecente()
      if (request !== historyRequest.current) return
      setHistoricoTreino(historico)
      // O mesmo histórico serve para a troca de exercício: evita uma segunda leitura.
      setHistoricoGlobal(historico)
      setHistoricoGlobalCarregado(true)
      setTopSetData(prepareSession(protocolo, historico))
    } catch {
      if (request !== historyRequest.current) return
      setHistoricoTreino([])
      setErro('Histórico indisponível. As referências abaixo são as cargas do plano, não da última sessão.')
      setTopSetData(prepareSession(protocolo))
    }
    setLoadingHistorico(false)
  }, [buscarHistoricoRecente, loadingHistorico, treinosState])

  // Veio da Home com a divisão sugerida: começa direto. Treino em andamento
  // (rascunho) tem prioridade e continua de onde parou.
  const rotinaInicialTratada = useRef(null)
  useEffect(() => {
    if (!rotinaInicial || !treinosState || rotinaInicialTratada.current === rotinaInicial) return
    rotinaInicialTratada.current = rotinaInicial
    onRotinaInicialUsada?.()
    let temRascunho = false
    try { temRascunho = Boolean(localStorage.getItem(STORAGE_KEY)) } catch { /* Sem armazenamento, sem rascunho. */ }
    if (!temRascunho && treinosState[rotinaInicial]) iniciarTreino(rotinaInicial)
  }, [rotinaInicial, treinosState, STORAGE_KEY, iniciarTreino, onRotinaInicialUsada])

  const marcarSerieFeita = exIdx => setSinaisDescanso(prev => ({ ...prev, [exIdx]: (prev[exIdx] || 0) + 1 }))

  const atualizar = (exIdx, campo, valor) => {
    setTopSetData(prev => prev.map((ex, i) => i === exIdx ? { ...ex, [campo]: valor, pulado: false } : { ...ex }))
  }

  const alternarPulo = (exIdx) => {
    setTopSetData(prev => prev.map((ex, i) => i === exIdx ? { ...ex, pulado: !ex.pulado } : { ...ex }))
  }

  const abrirTroca = async (exIdx) => {
    setTrocaAberta(exIdx)
    setBuscaTroca('')
    setExercicioSelecionado('')
    setErroTroca(null)
    setErro(null)
    const request = ++catalogRequest.current
    setCarregandoCatalogo(true)
    try {
      const tarefas = []
      if (!moduloCatalogo) {
        tarefas.push(import('../../config/catalogoExercicios.js')
          .then(modulo => ({ tipo: 'catalogo', valor: modulo }))
          .catch(erro => ({ tipo: 'catalogo', erro })))
      }
      if (!historicoGlobalCarregado) {
        tarefas.push(buscarHistoricoRecente()
          .then(valor => ({ tipo: 'historico', valor }))
          .catch(erro => ({ tipo: 'historico', erro })))
      }
      const resultados = await Promise.all(tarefas)
      if (request !== catalogRequest.current) return
      for (const resultado of resultados) {
        if (resultado.erro) {
          if (resultado.tipo === 'catalogo') setErroTroca('Não foi possível carregar a lista de exercícios. Tente novamente.')
          continue
        }
        if (resultado.tipo === 'catalogo') setModuloCatalogo(resultado.valor)
        if (resultado.tipo === 'historico') {
          setHistoricoGlobal(resultado.valor)
          setHistoricoGlobalCarregado(true)
        }
      }
    } catch {
      if (request === catalogRequest.current) setErroTroca('Não foi possível carregar a lista de exercícios. Tente novamente.')
    } finally {
      if (request === catalogRequest.current) setCarregandoCatalogo(false)
    }
  }

  const fecharTroca = () => {
    ++catalogRequest.current
    setTrocaAberta(null)
    setBuscaTroca('')
    setExercicioSelecionado('')
    setCarregandoCatalogo(false)
    setErroTroca(null)
  }

  const substituirExercicio = (exIdx, novoNome) => {
    const nomeBruto = String(novoNome || '')
    if (nomeBruto && !/^[A-Za-zÀ-ÖØ-öø-ÿ]/.test(nomeBruto)) {
      setErroTroca('O nome não pode começar com números ou caracteres especiais.')
      return
    }
    const nome = nomeBruto.trim()
    const atual = topSetData[exIdx]
    if (!atual || !nome) return
    if (nome.toLocaleLowerCase('pt-BR') === atual.nome.toLocaleLowerCase('pt-BR')) {
      setErroTroca('Escolha um exercício diferente do atual.')
      return
    }
    const exerciciosExistentes = [
      ...(moduloCatalogo?.CATALOGO_EXERCICIOS || []).map(ex => ex.nome),
      ...exerciciosSalvos,
    ]
    const nomeReconhecido = encontrarNomeExercicioExistente(nome, exerciciosExistentes)
    if (!nomeReconhecido) {
      setErroTroca('Esse exercício não está nos seus treinos salvos. Confira o nome ou adicione-o em Configurar.')
      return
    }
    const token = crypto.randomUUID()
    const anterior = encontrarExercicioAnterior([...historicoGlobal, ...historicoTreino], nomeReconhecido)
    const associacaoJaUsada = anterior?.id && topSetData.some((ex, index) => index !== exIdx && ex.id === anterior.id)
    const substituto = createReplacementExercise(atual, nomeReconhecido, token, anterior, !associacaoJaUsada)
    setTopSetData(prev => prev.map((ex, i) => i === exIdx ? substituto : ex))
    fecharTroca()
    setSucesso(`${substituto.nome} entrou no lugar de ${substituto.substituidoDe} nesta sessão.`)
  }

  const finalizarTreino = async () => {
    setShowConfirm(true)
  }

  const confirmarFinalizar = async () => {
    if (saveLock.current) return
    setShowConfirm(false)
    const container = document.querySelector('.treino-container')
    if (container) {
      container.classList.add('card-complete-glow')
      setTimeout(() => container.classList.remove('card-complete-glow'), 400)
    }
    setSaving(true); setErro(null); setSucesso(null)
    const exerciciosPendentes = topSetData.filter(ex => !ex.pulado && !exercicioPreenchido(ex))
    const exerciciosConcluidos = topSetData.filter(ex => !ex.pulado && exercicioPreenchido(ex))
    if (exerciciosConcluidos.length === 0) {
      setErro('Registre pelo menos um exercício ou volte a fazer um exercício pulado.')
      setSaving(false)
      return
    }
    if (exerciciosPendentes.length > 0) {
      setErro('Informe carga de 0 a 1000 kg e repetições inteiras de 1 a 1000 nos exercícios não pulados.')
      setSaving(false)
      return
    }
    saveLock.current = true
    try {
      sessionId.current ||= crypto.randomUUID()
      const target = doc(db, 'users', user.uid, 'historico_treinos', sessionId.current)
        const record = {
          rotina_id: rotinaKey,
          rotina_nome: treinosState[rotinaKey]?.nome || rotinaKey,
          data: new Date(),
          createdAt: serverTimestamp(),
          exercicios: exerciciosConcluidos.map(recordedExercise),
          exercicios_pulados: topSetData.filter(ex => ex.pulado).map(ex => ex.nome),
        }
        const substituicoes = exerciciosConcluidos.filter(ex => ex.substituidoDe).map(ex => ({
          original: ex.substituidoDe,
          substituto: ex.nome,
        }))
        if (substituicoes.length > 0) record.exercicios_substituidos = substituicoes
      // Sem internet a gravação fica na fila do aparelho (cache persistente do
      // Firestore) e sobe sozinha quando a conexão voltar.
      const gravacao = setDoc(target, record)
      const resultado = await Promise.race([
        gravacao.then(() => 'enviado'),
        new Promise(resolve => setTimeout(() => resolve('na-fila'), SALVAMENTO_ESPERA_MS)),
      ]).catch(async erro => {
        // Mesmo ID de sessão já gravado antes (ex.: confirmação perdida e nova tentativa).
        if (erro?.code === 'permission-denied' && (await getDoc(target).catch(() => null))?.exists()) return 'enviado'
        throw erro
      })
      gravacao.catch(() => { /* Falha posterior: o Firestore desfaz a gravação local. */ })
      rascunhoPendente.current = null
      try { localStorage.removeItem(STORAGE_KEY) } catch { /* Remote record is safe. */ }
      limparDescansos(user.uid)
      setSucesso(resultado === 'na-fila'
        ? 'Treino salvo no aparelho. Ele será enviado assim que a conexão voltar.'
        : 'Treino finalizado com sucesso!')
      setStep('select'); setTopSetData([]); setRotinaKey(null); setTrocaAberta(null); setBuscaTroca(''); setErroTroca(null)
      setSaving(false)
      saveLock.current = false
      onFinish()
    } catch (err) {
      console.error('Erro ao salvar treino:', err)
      saveLock.current = false
      setErro('Erro ao salvar treino. Tente novamente; esta sessão não será duplicada.')
      setSaving(false)
    }
  }

  if (step === 'select') {
    return (
      <div className="treino-select flex flex-col gap-3 pt-2 pb-4">
        <header className="treino-page-header">
          <div><p className="home-kicker">Sessão de hoje</p><h1 className="text-2xl font-bold tracking-tight text-white">Qual treino você vai fazer?</h1><p>Escolha uma divisão para começar a registrar.</p></div>
          <div className="treino-header-mark" aria-hidden="true"><Play size={18} fill="currentColor" /></div>
        </header>
        <DescansoTimer storageKey={`descanso_rapido_${user.uid}`} chaveEstado={`descanso_estado_rapido_${user.uid}`} />
        {erro && (
          <div className="exec-feedback exec-feedback-error" role="alert">{erro}</div>
        )}
        {keys.length === 0 ? (
          <div className="treino-empty card-premium">
            <Dumbbell size={28} aria-hidden="true" />
            <strong>Nenhum treino configurado</strong>
            <span>Crie uma divisão em Configurações para começar a registrar suas séries.</span>
            {onIrParaConfig && <button type="button" onClick={onIrParaConfig} className="btn-primary mt-2 px-4 py-2.5 text-xs">Configurar treino</button>}
          </div>
        ) : keys.map(key => {
          const r = treinosState[key]
          return (
            <button
              key={key}
              type="button"
              onClick={() => iniciarTreino(key)}
              disabled={loadingHistorico}
              className="treino-routine-card card-premium"
            >
              <span className="treino-routine-index">{String(keys.indexOf(key) + 1).padStart(2, '0')}</span>
              <span className="treino-routine-copy"><strong>{r?.nome || key}</strong><small>{r?.exercicios?.length || 0} {(r?.exercicios?.length || 0) === 1 ? 'exercício' : 'exercícios'}</small></span>
              <span className="treino-routine-action">Começar <ChevronRight size={17} /></span>
            </button>
          )
        })}
      </div>
    )
  }

  const rotina = treinosState?.[rotinaKey]
  const exerciciosPreenchidos = topSetData.filter(ex => !ex.pulado && exercicioPreenchido(ex)).length
  const exerciciosPulados = topSetData.filter(ex => ex.pulado).length
  const exerciciosSubstituidos = topSetData.filter(ex => ex.substituidoDe).length
  const exerciciosPendentes = topSetData.filter(ex => !ex.pulado && !exercicioPreenchido(ex)).length
  const podeFinalizar = topSetData.length > 0 && exerciciosPreenchidos > 0 && exerciciosPendentes === 0

  return (
    <div className="treino-container flex flex-col gap-3 pt-1 pb-4">
      <div className="treino-active-header">
          <button type="button" onClick={() => { setStep('select'); setRotinaKey(null); setErro(null); setRecuperado(false); setSucesso(null); setTrocaAberta(null); setBuscaTroca(''); setErroTroca(null) }}
          className="treino-back-button" aria-label="Voltar para escolher o treino">
          <ChevronLeft size={22} />
        </button>
        <div className="min-w-0"><p className="home-kicker">Treino em andamento</p><h1 className="truncate text-xl font-bold tracking-tight text-white">{rotina?.nome}</h1></div>
        <span className="treino-progress-badge">{exerciciosPreenchidos}/{topSetData.length}</span>
      </div>

      {modo === 'lista' && (
        <div className="exec-modo">
          <button type="button" className="exec-modo-toggle" onClick={() => setModo('foco')}>
            <Target size={14} aria-hidden="true" /> Modo foco
          </button>
        </div>
      )}

      {/* No modo foco o único cronômetro é o do exercício (com "Série feita"). */}
      {modo === 'lista' && <DescansoTimer storageKey={`descanso_rapido_${user.uid}`} chaveEstado={`descanso_estado_rapido_${user.uid}`} />}

      {recuperado && (
        <div className="exec-feedback exec-feedback-info">
          <span><CheckCircle size={14} /> Rascunho recuperado</span>
          <button type="button" onClick={() => {
            rascunhoPendente.current = null
            try { localStorage.removeItem(STORAGE_KEY) } catch { /* Sem armazenamento, não há rascunho para apagar. */ }
            sessionId.current = null
            setRecuperado(false)
            setStep('select')
            setRotinaKey(null)
            setTopSetData([])
            setErro(null); setSucesso(null); setTrocaAberta(null); setBuscaTroca(''); setErroTroca(null)
          }} className="exec-discard-button">Descartar</button>
        </div>
      )}

      {erro && (
        <div className="exec-feedback exec-feedback-error" role="alert">
          <span className="flex-1">{erro}</span>
          <button type="button" onClick={() => setErro(null)} aria-label="Fechar aviso" className="exec-close-button">
            <X size={14} />
          </button>
        </div>
      )}

      {sucesso && (
        <div className="exec-feedback exec-feedback-success">
          <CheckCircle size={14} /> {sucesso}
        </div>
      )}

      {loadingHistorico ? (
        <div className="space-y-2"><div className="skeleton skeleton-card" /><div className="skeleton skeleton-card" /></div>
      ) : topSetData.length === 0 ? (
        <p className="text-neutral-600 text-center py-4 text-sm">Nenhum exercício.</p>
      ) : (() => {
        const exercicios = topSetData.map((ex, originalIndex) => ({ ex, originalIndex })).filter(({ ex }) => !filtroBusca || ex.nome.toLowerCase().includes(filtroBusca.toLowerCase()))
        const busca = (
        <div className="exec-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" aria-label="Buscar exercício" placeholder="Buscar exercício" value={filtroBusca}
            onChange={e => setFiltroBusca(e.target.value)}
            className="w-full" />
          {filtroBusca && <button type="button" onClick={() => setFiltroBusca('')} aria-label="Limpar busca"><X size={14} /></button>}
        </div>)
        const cardDe = ({ ex, originalIndex }) => {
          // A regra acompanha o nome do exercício, não a posição em que ele foi criado.
          const isAgachamento = exercicioUsaRegraAgachamento(ex)
          const refKg = Number(ex.ref) > 0 ? Number(ex.ref) : null
          const aqPeso = refKg && ex.tem_aquecimento && !isAgachamento ? Math.round(refKg * 0.6) : null
          const prepPeso = refKg ? Math.round(refKg * 0.85) : null
          const cargaHoje = Number(String(ex.carga).replace(',', '.'))
          const backoffPeso = cargaHoje > 0
            ? (isAgachamento ? Math.round(cargaHoje * 0.9) : Math.round(cargaHoje * 0.85))
            : null

          return (
            <div key={`${originalIndex}-${ex.nome}`} className={`exec-exercise-card card-premium${ex.pulado ? ' is-skipped' : ''}`}>
              <div className="flex items-center justify-between">
                <h2 className="text-white font-semibold text-sm tracking-tight">{ex.nome}</h2>
                {ex.meta_reps && <span className="text-neutral-500 text-[11px] font-mono">meta {ex.meta_reps}</span>}
              </div>

              {ex.substituidoDe && (
                <div className="exec-substitution-note">
                  <ArrowLeftRight size={13} aria-hidden="true" />
                  <span>Substitui <strong>{ex.substituidoDe}</strong> somente neste treino</span>
                </div>
              )}

              <div className="exec-exercise-actions">
                <button type="button"
                  // eslint-disable-next-line react-hooks/refs
                  onClick={() => trocaAberta === originalIndex ? fecharTroca() : abrirTroca(originalIndex)}
                  className={`exec-replace-button${trocaAberta === originalIndex ? ' is-open' : ''}`} aria-expanded={trocaAberta === originalIndex}>
                  <ArrowLeftRight size={14} /> Trocar exercício
                </button>
                <button type="button" onClick={() => alternarPulo(originalIndex)} className={`exec-skip-button${ex.pulado ? ' is-skipped' : ''}`}>
                  {ex.pulado ? <><RefreshCw size={14} /> Fazer exercício</> : <><SkipForward size={14} /> Pular exercício</>}
                </button>
              </div>

              {trocaAberta === originalIndex && (
                <div className="exec-replace-panel">
                  <div className="exec-replace-heading">
                    <div><strong>Trocar exercício</strong><span>A alteração vale apenas para esta sessão.</span></div>
                    <button type="button" onClick={fecharTroca} aria-label="Fechar troca de exercício"><X size={14} /></button>
                  </div>
                  <label className="exec-replace-field">
                    <span>Pesquise e selecione um exercício</span>
                    <input autoFocus type="text" placeholder="Ex.: Supino inclinado" value={buscaTroca}
                      aria-invalid={Boolean(erroTroca)}
                      onChange={e => {
                        const value = e.target.value
                        if (!value || /^[A-Za-zÀ-ÖØ-öø-ÿ]/.test(value)) {
                          setBuscaTroca(value)
                          setExercicioSelecionado('')
                          setErroTroca(null)
                        } else {
                          setErroTroca('O nome não pode começar com números ou caracteres especiais.')
                        }
                      }}
                      onKeyDown={e => {
                        if (e.key !== 'Enter') return
                        e.preventDefault()
                        // eslint-disable-next-line react-hooks/refs
                        if (exercicioSelecionado) substituirExercicio(originalIndex, exercicioSelecionado)
                        else if (resultadosTroca[0]) setExercicioSelecionado(resultadosTroca[0].nome)
                      }} />
                    {erroTroca && <small className="exec-replace-error" role="alert">{erroTroca}</small>}
                  </label>
                  <div className="exec-replace-results" role="listbox" aria-label="Exercícios encontrados">
                    {carregandoCatalogo ? (
                      <p className="exec-replace-empty" role="status">Carregando exercícios…</p>
                    ) : !buscaTroca.trim() ? (
                      <p className="exec-replace-empty">Digite o nome para ver exercícios e variações.</p>
                    ) : resultadosTroca.length === 0 ? (
                      <p className="exec-replace-empty">Nenhum exercício encontrado. Tente outro nome.</p>
                    ) : resultadosTroca.map(opcao => (
                      <button key={`${opcao.grupo}:${opcao.nome}`} type="button" role="option"
                        aria-selected={exercicioSelecionado === opcao.nome}
                        className={`exec-replace-option${exercicioSelecionado === opcao.nome ? ' is-selected' : ''}`}
                        onClick={() => { setExercicioSelecionado(opcao.nome); setErroTroca(null) }}>
                        <span><strong>{opcao.nome}</strong><small>{opcao.grupo}</small></span>
                        {exercicioSelecionado === opcao.nome && <CheckCircle size={16} aria-hidden="true" />}
                      </button>
                    ))}
                  </div>
                  {exercicioSelecionado && <p className="exec-replace-selection">Selecionado: <strong>{exercicioSelecionado}</strong></p>}
                  <div className="exec-replace-actions">
                    <button type="button" className="exec-replace-cancel" onClick={fecharTroca}>Cancelar</button>
                    <button type="button" className="exec-replace-custom" disabled={!exercicioSelecionado || Boolean(erroTroca)} onClick={() => substituirExercicio(originalIndex, exercicioSelecionado)}>
                      Trocar exercício
                    </button>
                  </div>
                </div>
              )}

              {ex.pulado ? (
                <div className="exec-skipped-state">
                  <SkipForward size={17} />
                  <div><strong>Exercício pulado</strong><span>Ele não será registrado neste treino. Você pode desfazer acima.</span></div>
                </div>
              ) : <>

              <div className="flex items-center gap-2 text-emerald-400/80 text-[11px] font-mono bg-emerald-500/5 rounded-xl px-3 py-2 border border-emerald-500/10">
                <Flame size={12} className="shrink-0" />
                {refKg ? (
                  <span>Referência: <strong className="text-emerald-300">{refKg}kg</strong>
                    {ex.repsAnterior ? ` · últ. ${ex.repsAnterior} reps` : ''}
                  </span>
                ) : <span>Sem referência ainda. A carga de hoje vira a referência do próximo treino.</span>}
              </div>

              {ex.nota && (
                <div className="flex items-start gap-1.5 text-orange-400/80 text-[11px] bg-orange-500/5 rounded-xl px-3 py-2 border border-orange-500/10">
                  <Info size={12} className="shrink-0 mt-0.5" />
                  <span>{ex.nota}</span>
                </div>
              )}

              <div className="exec-rest-row">
                <DescansoTimer defaultSeconds={ex.descanso_segundos} chaveEstado={`descanso_estado_${user.uid}_${rotinaKey}_${ex.id || originalIndex}`} label="Descanso" exerciseName={ex.nome} compact sinalInicio={sinaisDescanso[originalIndex] || 0} />
                <button type="button" className="exec-set-done" onClick={() => marcarSerieFeita(originalIndex)}>
                  <Check size={15} strokeWidth={2.5} aria-hidden="true" /> Série feita
                </button>
              </div>

              <div className="bg-black/30 rounded-xl p-3 space-y-1.5 border border-white/5">
                <div className="section-label mb-1.5">Protocolo</div>

                {ex.tem_aquecimento && (
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-neutral-500 font-mono flex items-center gap-1.5">
                      <RefreshCw size={11} className="text-blue-400/70" /> Aquec.
                    </span>
                    <span className="text-neutral-400 font-mono">
                      {isAgachamento ? 'Barra Olímpica × 10' : aqPeso ? `${aqPeso}kg × 10` : 'Carga leve × 10'}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-neutral-500 font-mono flex items-center gap-1.5">
                    <Zap size={11} className="text-yellow-400/70" /> Preparatória
                  </span>
                  <span className="text-neutral-400 font-mono">{prepPeso ? `${prepPeso}kg × 6` : 'Carga moderada × 6'}</span>
                </div>

                <div className="border-t border-white/5 pt-2 mt-2">
                  <div className="flex items-center justify-between text-[12px] mb-2">
                    <span className="text-emerald-400 font-semibold flex items-center gap-1.5 tracking-tight">
                      <Flame size={13} /> TOP SET
                    </span>
                    {refKg && <span className="text-neutral-500 text-[11px] font-mono">superar {refKg}kg</span>}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="exec-field">
                      <span>Carga (kg)</span>
                      <input
                      // Texto com teclado decimal: o numérico do iPhone não tem vírgula (22,5 kg).
                      type="text" inputMode="decimal" autoComplete="off" placeholder="kg"
                      value={ex.carga}
                      onChange={e => { if (/^\d{0,4}([.,]\d{0,2})?$/.test(e.target.value)) atualizar(originalIndex, 'carga', e.target.value) }}
                      />
                    </label>
                    <label className="exec-field">
                      <span>Repetições</span>
                      <input
                      type="number" inputMode="numeric" placeholder="reps"
                      value={ex.reps}
                      onChange={e => atualizar(originalIndex, 'reps', e.target.value)}
                      />
                    </label>
                  </div>
                </div>

                {backoffPeso && (
                  <div className="flex items-center justify-between text-[12px] pt-1.5 border-t border-white/5">
                    <span className="text-neutral-500 font-mono flex items-center gap-1.5">
                      <RefreshCw size={11} className="text-purple-400/70" /> Back-Off
                    </span>
                    <span className="text-purple-300/80 font-mono font-semibold">
                      {isAgachamento ? `-10%: ${backoffPeso}kg × 6-8` : `${backoffPeso}kg × 8-10`}
                    </span>
                  </div>
                )}
              </div>
              </>}
            </div>
          )
        }
        if (modo === 'lista') return (
          <div className="flex flex-col gap-2">
            {busca}
            {exercicios.map(cardDe)}
          </div>
        )
        // Modo foco: um exercício por vez, com a trilha de progresso para pular entre eles.
        const indice = Math.min(atual, topSetData.length - 1)
        const exAtual = topSetData[indice]
        const atualResolvido = exAtual.pulado || exercicioPreenchido(exAtual)
        const irPara = i => {
          setAtual(i)
          fecharTroca()
          const reduzir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          document.querySelector('.exec-foco')?.scrollIntoView({ block: 'start', behavior: reduzir ? 'auto' : 'smooth' })
        }
        return (
          <div className="exec-foco">
            <nav className="exec-foco-trilha" aria-label="Exercícios do treino">
              <div className="exec-foco-cabeca">
                <span className="exec-foco-posicao">Exercício {indice + 1} de {topSetData.length}</span>
                <button type="button" className="exec-modo-toggle" onClick={() => setModo('lista')}>
                  <List size={14} aria-hidden="true" /> Ver lista
                </button>
              </div>
              <ol>
                {topSetData.map((item, i) => {
                  const estado = item.pulado ? 'pulado' : exercicioPreenchido(item) ? 'feito' : 'pendente'
                  return (
                    <li key={`${i}-${item.nome}`}>
                      <button type="button" onClick={() => irPara(i)} data-estado={estado}
                        aria-current={i === indice ? 'step' : undefined}
                        aria-label={`${i + 1}. ${item.nome}: ${estado === 'feito' ? 'preenchido' : estado === 'pulado' ? 'pulado' : 'a fazer'}`}>
                        {estado === 'feito' ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : estado === 'pulado' ? <SkipForward size={12} aria-hidden="true" /> : i + 1}
                      </button>
                    </li>
                  )
                })}
              </ol>
            </nav>
            {cardDe({ ex: exAtual, originalIndex: indice })}
            <div className="exec-foco-nav">
              <button type="button" className="btn-secondary" onClick={() => irPara(indice - 1)} disabled={indice === 0}>
                <ChevronLeft size={16} aria-hidden="true" /> Anterior
              </button>
              <button type="button" className={atualResolvido ? 'btn-primary' : 'btn-secondary'} onClick={() => irPara(indice + 1)} disabled={indice >= topSetData.length - 1}>
                Próximo <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        )
      })()}

      <div className="treino-footer">
        <div className="treino-footer-status"><span>{exerciciosPreenchidos} de {topSetData.length} exercícios preenchidos{exerciciosPulados > 0 ? ` · ${exerciciosPulados} pulado${exerciciosPulados === 1 ? '' : 's'}` : ''}{exerciciosSubstituidos > 0 ? ` · ${exerciciosSubstituidos} trocado${exerciciosSubstituidos === 1 ? '' : 's'}` : ''}</span><strong>{podeFinalizar ? 'Tudo pronto' : exerciciosPulados > 0 ? 'Preencha os demais ou pule outros exercícios' : 'Preencha os dois campos de cada exercício'}</strong></div>
        <button
          type="button"
          onClick={finalizarTreino}
          disabled={!podeFinalizar || saving}
          className="btn-primary w-full text-base py-4 flex items-center justify-center gap-2">
          {saving ? <><Loader size={19} className="animate-spin" /> Salvando...</>
          : <><CheckCircle size={19} /> Finalizar treino</>}
        </button>
      </div>

      <ConfirmModal
        isOpen={showConfirm}
        title="Finalizar treino?"
        message="Os dados serão salvos no histórico. Exercícios pulados não serão registrados. Deseja continuar?"
        onConfirm={confirmarFinalizar}
        onCancel={() => setShowConfirm(false)}
      />
    </div>
  )
}
