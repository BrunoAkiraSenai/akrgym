import { useState, useEffect, useCallback, useRef } from 'react'
import { addDoc, collection, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { db } from '../firebase'
import { useUser } from '../context/UserContext'
import PROTOCOLO_BASE from '../config/protocolo'
import { REFEICOES, METAS_DIARIAS } from '../config/dieta'
import { TREINOS_FEMININOS, DIETAS_FEMININAS } from '../config/perfilFeminino'
import { Dumbbell, Sparkles, Zap, Check, Loader, Apple, Lock, UserRound } from 'lucide-react'
import CalculadoraMetas from './CalculadoraMetas'
import { CHAVE_METAS_CALCULADAS, lerMetasCalculadas } from '../utils/calculadoras'
import { ajustarRefeicoes } from '../utils/porcoes'

const OBJETIVO_DO_PLANO = { perder: 'perder_peso', ganhar: 'ganhar_massa', manter: 'manter_saude' }

// Data dos Termos e da Privacidade em vigor; mude junto com as páginas.
const VERSAO_TERMOS = '2026-11-29'
const aceiteAgora = () => ({ versao: VERSAO_TERMOS, em: new Date().toISOString(), saude: true, transferenciaInternacional: true })

const lerMetasDoSite = () => {
  try { return lerMetasCalculadas(localStorage.getItem(CHAVE_METAS_CALCULADAS)) } catch { return null }
}

const TEMPLATES = {
  experiencia: {
    iniciante: {
      treinos: {
        upper_a: { nome: 'Upper A', exercicios: [
          { nome: 'Supino Reto Máquina', base_top: 0, meta_reps: '10-12', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Remada Curvada Barra', base_top: 0, meta_reps: '10-12', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Desenvolvimento Halter', base_top: 0, meta_reps: '10-12', tem_aquecimento: false, carga: '', reps: '' },
        ]},
        lower: { nome: 'Lower', exercicios: [
          { nome: 'Agachamento', base_top: 0, meta_reps: '10-12', tem_aquecimento: true, IsAgachamento: true, carga: '', reps: '' },
          { nome: 'Stiff', base_top: 0, meta_reps: '10-12', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Panturrilha', base_top: 0, meta_reps: '12-15', tem_aquecimento: false, carga: '', reps: '' },
        ]},
        upper_b: { nome: 'Upper B', exercicios: [
          { nome: 'Puxada Aberta', base_top: 0, meta_reps: '10-12', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Supino Inclinado Halter', base_top: 0, meta_reps: '10-12', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Tríceps Polia', base_top: 0, meta_reps: '10-12', tem_aquecimento: false, carga: '', reps: '' },
        ]},
      },
    },
    intermediario: {
      treinos: {
        upper_a: { nome: 'Upper A', exercicios: [
          { nome: 'Supino Reto Máquina', base_top: 0, meta_reps: '8-10', tem_aquecimento: true, carga: '', reps: '' },
          { nome: 'Remada Curvada Barra', base_top: 0, meta_reps: '8-10', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Desenvolvimento Halter', base_top: 0, meta_reps: '8-10', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Crucifixo', base_top: 0, meta_reps: '10-12', tem_aquecimento: false, carga: '', reps: '' },
        ]},
        lower: { nome: 'Lower', exercicios: [
          { nome: 'Agachamento', base_top: 0, meta_reps: '8-10', tem_aquecimento: true, IsAgachamento: true, carga: '', reps: '' },
          { nome: 'Stiff', base_top: 0, meta_reps: '8-10', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Extensora', base_top: 0, meta_reps: '10-12', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Panturrilha', base_top: 0, meta_reps: '12-15', tem_aquecimento: false, carga: '', reps: '' },
        ]},
        upper_b: { nome: 'Upper B', exercicios: [
          { nome: 'Puxada Aberta', base_top: 0, meta_reps: '8-10', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Supino Inclinado Halter', base_top: 0, meta_reps: '8-10', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Tríceps Polia', base_top: 0, meta_reps: '8-10', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Rosca Direta', base_top: 0, meta_reps: '10-12', tem_aquecimento: false, carga: '', reps: '' },
        ]},
      },
    },
    avancado: {
      treinos: {
        upper_a: { nome: 'Upper A', exercicios: [
          { nome: 'Supino Reto Máquina', base_top: 0, meta_reps: '6-8', tem_aquecimento: true, carga: '', reps: '' },
          { nome: 'Remada Curvada Barra', base_top: 0, meta_reps: '6-8', tem_aquecimento: true, carga: '', reps: '' },
          { nome: 'Desenvolvimento Halter', base_top: 0, meta_reps: '6-8', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Crucifixo', base_top: 0, meta_reps: '8-10', tem_aquecimento: false, carga: '', reps: '' },
        ]},
        lower: { nome: 'Lower', exercicios: [
          { nome: 'Agachamento', base_top: 0, meta_reps: '6-8', tem_aquecimento: true, IsAgachamento: true, carga: '', reps: '' },
          { nome: 'Terra', base_top: 0, meta_reps: '6-8', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Stiff', base_top: 0, meta_reps: '8-10', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Panturrilha', base_top: 0, meta_reps: '12-15', tem_aquecimento: false, carga: '', reps: '' },
        ]},
        upper_b: { nome: 'Upper B', exercicios: [
          { nome: 'Puxada Aberta', base_top: 0, meta_reps: '6-8', tem_aquecimento: true, carga: '', reps: '' },
          { nome: 'Supino Inclinado Halter', base_top: 0, meta_reps: '6-8', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Rosca Direta', base_top: 0, meta_reps: '8-10', tem_aquecimento: false, carga: '', reps: '' },
          { nome: 'Tríceps Corda', base_top: 0, meta_reps: '8-10', tem_aquecimento: false, carga: '', reps: '' },
        ]},
      },
    },
  },
  objetivo: {
    perder_peso: {
      metas: { kcal: 1700, proteinas: 170, carboidratos: 128, gorduras: 57, fibras: 30 },
      refeicoes: [
        { id: 'cafe', nome: 'Café da Manhã', horario: '08:00', alimentos: ['3 Ovos', '1 fatia Pão Integral'], kcal: 300, proteinas: 24, carboidratos: 20, gorduras: 14, fibras: 2 },
        { id: 'almoco', nome: 'Almoço', horario: '12:30', alimentos: ['150g Frango', '100g Arroz', 'Salada'], kcal: 450, proteinas: 48, carboidratos: 40, gorduras: 8, fibras: 4 },
        { id: 'lanche', nome: 'Lanche', horario: '16:00', alimentos: ['1 Whey', '1 Banana'], kcal: 250, proteinas: 30, carboidratos: 30, gorduras: 3, fibras: 3 },
        { id: 'jantar', nome: 'Jantar', horario: '20:00', alimentos: ['200g Peixe', 'Legumes'], kcal: 350, proteinas: 45, carboidratos: 20, gorduras: 10, fibras: 4 },
      ],
    },
    ganhar_massa: {
      metas: { kcal: 2500, proteinas: 219, carboidratos: 281, gorduras: 56, fibras: 30 },
      refeicoes: [
        { id: 'cafe', nome: 'Café da Manhã', horario: '08:00', alimentos: ['4 Ovos', '2 fatias Pão Integral', '30g Aveia'], kcal: 520, proteinas: 35, carboidratos: 50, gorduras: 18, fibras: 5 },
        { id: 'almoco', nome: 'Almoço', horario: '12:30', alimentos: ['200g Frango', '200g Arroz', '100g Feijão'], kcal: 650, proteinas: 60, carboidratos: 75, gorduras: 8, fibras: 7 },
        { id: 'lanche', nome: 'Pré-Treino', horario: '16:30', alimentos: ['150g Frango', '150g Arroz', '10g Azeite'], kcal: 480, proteinas: 40, carboidratos: 45, gorduras: 14, fibras: 1 },
        { id: 'jantar', nome: 'Jantar', horario: '20:30', alimentos: ['200g Patinho', '250g Arroz'], kcal: 650, proteinas: 55, carboidratos: 85, gorduras: 10, fibras: 2 },
      ],
    },
    manter_saude: {
      metas: { kcal: 2000, proteinas: 150, carboidratos: 200, gorduras: 67, fibras: 30 },
      refeicoes: [
        { id: 'cafe', nome: 'Café da Manhã', horario: '08:30', alimentos: ['3 Ovos', '2 fatias Pão Integral', '30g Aveia'], kcal: 460, proteinas: 29, carboidratos: 42, gorduras: 19, fibras: 5 },
        { id: 'almoco', nome: 'Almoço', horario: '12:30', alimentos: ['150g Frango', '150g Arroz', '100g Feijão', 'Salada'], kcal: 490, proteinas: 55, carboidratos: 56, gorduras: 4, fibras: 8 },
        { id: 'lanche', nome: 'Pré-Treino', horario: '16:30', alimentos: ['100g Frango', '150g Arroz', '10g Azeite'], kcal: 430, proteinas: 35, carboidratos: 42, gorduras: 13, fibras: 1 },
        { id: 'jantar', nome: 'Jantar', horario: '20:30', alimentos: ['150g Patinho', '200g Arroz', '400g Melancia'], kcal: 590, proteinas: 46, carboidratos: 86, gorduras: 7, fibras: 7 },
      ],
    },
  },
}

export default function OnboardingWizard({ onComplete }) {
  const user = useUser()
  const [etapa, setEtapa] = useState('corpo')
  const [perfilGenero, setPerfilGenero] = useState(null)
  const [experience, setExperience] = useState(null)
  const [objetivo, setObjetivo] = useState(null)
  // Metas calculadas pelo corpo da pessoa; null usa as do plano sugerido.
  const [metasProprias, setMetasProprias] = useState(null)
  // Sexo, objetivo e (só se marcado) o peso informados no primeiro passo.
  const [sobre, setSobre] = useState(null)
  const [metasDoSite] = useState(lerMetasDoSite)
  const [aceito, setAceito] = useState(false)
  const [aceitoExterior, setAceitoExterior] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState(null)
  const [verificando, setVerificando] = useState(true)
  const aceitesRef = useRef(null)

  const verificarPrimeiroAcesso = useCallback(async () => {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 10000)
    try {
      const snap = await getDoc(doc(db, 'users', user.uid, 'config', 'data'))
      clearTimeout(timeoutId)
      const data = snap.data() || {}
      if (data.onboardingConcluido === true) {
        onComplete()
        return
      }
      const temTreinos = data.treinos && Object.keys(data.treinos).length > 0
      if (temTreinos) {
        onComplete()
        return
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        setErro('Tempo limite excedido. Verifique sua conexão.')
      } else {
        setErro('Erro ao carregar configurações. Recarregue a página.')
      }
      console.error('Erro ao verificar onboarding:', err)
    }
    setVerificando(false)
  }, [user.uid, onComplete])

  // A verificação consulta o estado externo antes de liberar o fluxo de onboarding.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { verificarPrimeiroAcesso() }, [verificarPrimeiroAcesso])

  // Com as metas da pessoa, as refeições sugeridas acompanham as calorias dela.
  const refeicoesPara = lista => (metasProprias ? ajustarRefeicoes(lista, metasProprias.kcal) : lista)

  const concluir = async () => {
    if (sobre?.guardarPeso) {
      try {
        await addDoc(collection(db, 'users', user.uid, 'historico_corporal'), { data: new Date(), peso: sobre.peso, createdAt: serverTimestamp() })
      } catch (err) {
        console.error('Peso não registrado:', err) // O plano já foi salvo; o peso pode ser anotado em Evolução.
      }
    }
    try { localStorage.removeItem(CHAVE_METAS_CALCULADAS) } catch { /* Sem armazenamento, nada a apagar. */ }
    onComplete()
  }

  const salvarOpcaoC = async () => {
    setSalvando(true)
    setErro(null)
    try {
      const treinosLimpos = {}
      for (const [chave, treino] of Object.entries(PROTOCOLO_BASE)) {
        treinosLimpos[chave] = {
          ...treino,
          exercicios: treino.exercicios.map(ex => ({
            ...ex,
            base_top: 0,
            meta_reps: ex.meta_reps || '',
            tem_aquecimento: ex.tem_aquecimento || false,
          })),
        }
      }
      const refeicoesLimpas = refeicoesPara(REFEICOES).map(ref => ({
        ...ref,
        alimentos: ref.alimentos ? [...ref.alimentos] : [],
      }))
      await setDoc(doc(db, 'users', user.uid, 'config', 'data'), {
        onboardingConcluido: true,
        aceite: aceiteAgora(),
        treinos: treinosLimpos,
        refeicoes: refeicoesLimpas,
        metas: metasProprias || METAS_DIARIAS,
      })
      await concluir()
    } catch (err) {
      console.error('Erro ao salvar template Akr:', err)
      setErro('Erro ao copiar template. Tente novamente ou escolha outra opção.')
    }
    setSalvando(false)
  }

  const salvarOpcaoA = async () => {
    setSalvando(true)
    setErro(null)
    try {
      const nivel = perfilGenero === 'mulher' ? TREINOS_FEMININOS[experience] : TEMPLATES.experiencia[experience]
      const obj = perfilGenero === 'mulher' ? DIETAS_FEMININAS[objetivo] : TEMPLATES.objetivo[objetivo]
      await setDoc(doc(db, 'users', user.uid, 'config', 'data'), {
        treinos: nivel.treinos,
        refeicoes: refeicoesPara(obj.refeicoes),
        metas: metasProprias || obj.metas,
        perfilGenero,
        onboardingConcluido: true,
        aceite: aceiteAgora(),
      })
      await concluir()
    } catch {
      setErro('Erro ao salvar plano. Tente novamente.')
    }
    setSalvando(false)
  }

  const salvarOpcaoB = async () => {
    setSalvando(true)
    setErro(null)
    try {
      // Limpa tudo — salva apenas a flag
      await setDoc(doc(db, 'users', user.uid, 'config', 'data'), {
        onboardingConcluido: true,
        aceite: aceiteAgora(),
        treinos: {},
        refeicoes: [],
        metas: metasProprias || METAS_DIARIAS,
      })
      await concluir()
    } catch {
      setErro('Erro ao salvar. Tente novamente.')
    }
    setSalvando(false)
  }

  if (verificando) {
    return (
      <div className="flex flex-col gap-3 px-4 py-8 max-w-md mx-auto">
        <div className="skeleton skeleton-circle mx-auto mb-4" />
        <div className="skeleton skeleton-title mx-auto" />
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
      </div>
    )
  }

  const irParaOpcoes = (metas, dados) => {
    // Dados de saúde só com consentimento: nada segue sem o aceite.
    if (!aceito || !aceitoExterior) { setErro('Para continuar, marque as duas caixas de aceite abaixo.'); aceitesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return }
    setErro(null)
    setMetasProprias(metas)
    setSobre(dados)
    setEtapa('opcoes')
  }
  // Quem já informou sexo e objetivo não responde de novo no plano recomendado.
  const abrirRecomendado = () => {
    if (!sobre) { setEtapa('perfil'); return }
    setPerfilGenero(sobre.sexo)
    setObjetivo(OBJETIVO_DO_PLANO[sobre.objetivo])
    setEtapa('experiencia')
  }

  if (etapa === 'corpo') {
    return (
      <div className="onb-tela">
        <header className="onb-topo">
          <img className="onb-logo" src="/marca/ak.svg" width="67" height="36" alt="" />
          <div className="min-w-0">
            <h1>Bem-vindo ao <span>AkrGym</span>!</h1>
            <p>Conte sobre você para as metas serem do seu tamanho.</p>
          </div>
        </header>

        {metasDoSite && (
          <button type="button" onClick={() => irParaOpcoes(metasDoSite, null)} className="btn-secondary calc-botao">Usar as {metasDoSite.kcal} kcal que calculei no site</button>
        )}

        <section className="card-premium onb-cartao" aria-labelledby="onb-dados">
          <div className="onb-secao">
            <span className="onb-icone onb-icone-p" aria-hidden="true"><UserRound size={20} /></span>
            <div>
              <h2 id="onb-dados">Seus dados</h2>
              <p>Para calcular suas calorias e macros</p>
            </div>
          </div>
          <CalculadoraMetas oferecerGuardarPeso textoUsar="Continuar com estas metas" onUsar={irParaOpcoes}
            dica="Sexo, idade, peso e altura entram na fórmula das calorias; com elas montamos um plano do seu tamanho." />
        </section>

        <section className="onb-aceites" ref={aceitesRef} aria-label="Aceites para continuar">
          {erro && <p className="onb-erro" role="alert">{erro}</p>}
          <label className="onb-aceite">
            <input type="checkbox" checked={aceito} onChange={e => { setAceito(e.target.checked); setErro(null) }} />
            <span>Tenho 18 anos ou mais, aceito os <a className="link-termos" href="/termos" target="_blank" rel="noopener">Termos de Uso</a> e a <a className="link-termos" href="/privacidade" target="_blank" rel="noopener">Política de Privacidade</a> e autorizo o uso dos meus dados de saúde, inclusive o envio do texto das refeições à IA, para o app funcionar.</span>
          </label>
          <label className="onb-aceite">
            <input type="checkbox" checked={aceitoExterior} onChange={e => { setAceitoExterior(e.target.checked); setErro(null) }} />
            <span>Concordo que meus dados sejam guardados e processados em servidores fora do Brasil (Google, Cloudflare e Mercado Pago).</span>
          </label>
        </section>

        <p className="onb-nota"><Lock size={14} aria-hidden="true" /> Idade e altura não são salvas. O peso só é guardado se você marcar a opção.</p>
        <button type="button" onClick={() => irParaOpcoes(null, null)} className="onb-pular">Pular por agora</button>
      </div>
    )
  }

  if (etapa === 'opcoes') {
    return (
      <div className="flex flex-col gap-4 px-4 py-8 max-w-md mx-auto">
        <div className="text-center mb-2">
          <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto mb-3">
            <Dumbbell size={28} className="text-emerald-400" />
          </div>
          <h1 className="text-xl font-bold text-white tracking-tight">Agora, seu plano</h1>
          <p className="text-neutral-400 text-sm mt-1">{metasProprias ? `Sua meta: ${metasProprias.kcal.toLocaleString('pt-BR')} kcal por dia` : 'Você pode calcular suas metas depois em Configurar'}</p>
          <button type="button" onClick={() => setEtapa('corpo')} disabled={salvando} className="text-neutral-400 hover:text-white text-xs py-2">← Voltar</button>
        </div>

        {erro && <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-3 text-red-400 text-xs" role="alert">{erro}</div>}

        <button type="button" onClick={abrirRecomendado} disabled={salvando}
          className="card-premium p-5 text-left hover:border-emerald-500/30 transition active:scale-[0.97] disabled:opacity-40">
          <div className="flex items-start gap-3">
            <Sparkles size={22} className="text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <span className="text-white font-semibold text-sm">Plano Recomendado</span>
              <p className="text-neutral-500 text-xs mt-0.5">Responda algumas perguntas e eu crio o plano ideal para você</p>
            </div>
          </div>
        </button>

        <button type="button" onClick={salvarOpcaoB} disabled={salvando}
          className="card-premium p-5 text-left hover:border-emerald-500/30 transition active:scale-[0.97] disabled:opacity-40">
          <div className="flex items-start gap-3">
            <Zap size={22} className="text-neutral-400 shrink-0 mt-0.5" />
            <div>
              <span className="text-white font-semibold text-sm">Começar do Zero</span>
              <p className="text-neutral-500 text-xs mt-0.5">Vou configurar tudo manualmente depois</p>
            </div>
          </div>
        </button>

        <button type="button" onClick={salvarOpcaoC} disabled={salvando}
          className="card-premium p-5 text-left hover:border-emerald-500/30 transition active:scale-[0.97] disabled:opacity-40">
          <div className="flex items-start gap-3">
            <Apple size={22} className="text-cyan-400 shrink-0 mt-0.5" />
            <div>
              <span className="text-white font-semibold text-sm">Treino e Dieta do Akr</span>
              <p className="text-neutral-500 text-xs mt-0.5">Usar a estrutura pronta do criador do app (sem dados pessoais)</p>
            </div>
          </div>
        </button>
      </div>
    )
  }

  if (etapa === 'perfil') {
    const perfis = [
      { key: 'mulher', label: 'Mulher', desc: 'Sugestão inicial com mais ênfase em glúteos e membros inferiores.' },
      { key: 'homem', label: 'Homem', desc: 'Sugestão inicial equilibrada para força e hipertrofia.' },
      { key: 'nao_informar', label: 'Prefiro não informar', desc: 'Usar uma sugestão neutra e ajustar tudo depois.' },
    ]

    return (
      <div className="flex flex-col gap-3 px-4 py-8 max-w-md mx-auto">
        <button type="button" onClick={() => setEtapa('opcoes')} className="text-neutral-500 hover:text-white text-xs self-start mb-2">← Voltar</button>
        <h2 className="text-white font-bold text-lg">Como você se identifica?</h2>
        <p className="text-neutral-400 text-xs mb-1">Usamos esta resposta apenas para escolher uma sugestão inicial de treino e dieta.</p>
        {perfis.map(perfil => (
          <button type="button" key={perfil.key} onClick={() => { setPerfilGenero(perfil.key); setEtapa('experiencia') }} aria-pressed={perfilGenero === perfil.key}
            className={`card-premium p-4 text-left transition active:scale-[0.97] ${perfilGenero === perfil.key ? 'border-emerald-500/40' : ''}`}>
            <span className="text-white font-semibold text-sm">{perfil.label}</span>
            <p className="text-neutral-500 text-xs mt-0.5">{perfil.desc}</p>
          </button>
        ))}
        <p className="text-neutral-600 text-[11px] leading-relaxed mt-1">As metas são um ponto de partida. Ajuste cargas, porções e restrições no app ou com um profissional.</p>
      </div>
    )
  }

  if (etapa === 'experiencia') {
    return (
      <div className="flex flex-col gap-3 px-4 py-8 max-w-md mx-auto">
        <button type="button" onClick={() => setEtapa(sobre ? 'opcoes' : 'perfil')} className="text-neutral-500 hover:text-white text-xs self-start mb-2">← Voltar</button>
        <h2 className="text-white font-bold text-lg">Qual seu nível?</h2>
        <p className="text-neutral-400 text-xs mb-1">Isso define a quantidade e complexidade dos exercícios</p>
        {['iniciante', 'intermediario', 'avancado'].map(nivel => (
          <button type="button" key={nivel} onClick={() => { setExperience(nivel); setEtapa(sobre ? 'revisao' : 'objetivo') }}
            className={`card-premium p-4 text-left transition active:scale-[0.97] ${experience === nivel ? 'border-emerald-500/40' : ''}`}>
            <span className="text-white font-semibold text-sm capitalize">{nivel}</span>
            <p className="text-neutral-500 text-xs mt-0.5">
              {nivel === 'iniciante' ? '3 exercícios por treino' : nivel === 'intermediario' ? '4 exercícios por treino' : '4 exercícios avançados por treino'}
            </p>
          </button>
        ))}
      </div>
    )
  }

  if (etapa === 'objetivo') {
    return (
      <div className="flex flex-col gap-3 px-4 py-8 max-w-md mx-auto">
        <button type="button" onClick={() => setEtapa('experiencia')} className="text-neutral-500 hover:text-white text-xs self-start mb-2">← Voltar</button>
        <h2 className="text-white font-bold text-lg">Qual seu objetivo?</h2>
        <p className="text-neutral-400 text-xs mb-1">Isso define as metas calóricas e a dieta</p>
        {[
          { key: 'perder_peso', label: 'Perder Peso', desc: 'Déficit calórico para emagrecimento' },
          { key: 'ganhar_massa', label: 'Ganhar Massa Muscular', desc: 'Superávit calórico controlado' },
          { key: 'manter_saude', label: 'Manter Saúde', desc: 'Equilíbrio entre treino e alimentação' },
        ].map(obj => (
          <button type="button" key={obj.key} onClick={() => { setObjetivo(obj.key); setEtapa('revisao') }}
            className={`card-premium p-4 text-left transition active:scale-[0.97] ${objetivo === obj.key ? 'border-emerald-500/40' : ''}`}>
            <span className="text-white font-semibold text-sm">{obj.label}</span>
            <p className="text-neutral-500 text-xs mt-0.5">{obj.desc}</p>
          </button>
        ))}
      </div>
    )
  }

  if (etapa === 'revisao') {
    const nivelLabel = { iniciante: 'Iniciante', intermediario: 'Intermediário', avancado: 'Avançado' }
    const objLabel = { perder_peso: 'Perder Peso', ganhar_massa: 'Ganhar Massa', manter_saude: 'Manter Saúde' }
    const perfilLabel = { mulher: 'Mulher', homem: 'Homem', nao_informar: 'Prefiro não informar' }
    const objData = perfilGenero === 'mulher' ? DIETAS_FEMININAS[objetivo] : TEMPLATES.objetivo[objetivo]
    const nivelNome = perfilGenero === 'mulher' ? TREINOS_FEMININOS[experience] : TEMPLATES.experiencia[experience]
    const totalExercicios = Object.values(nivelNome.treinos).reduce((s, t) => s + (t.exercicios?.length || 0), 0)
    return (
      <div className="flex flex-col gap-3 px-4 py-8 max-w-md mx-auto">
        <button type="button" onClick={() => setEtapa(sobre ? 'experiencia' : 'objetivo')} className="text-neutral-500 hover:text-white text-xs self-start mb-2">← Voltar</button>
        <h2 className="text-white font-bold text-lg">Revisão do Plano</h2>
        <div className="card-premium p-4 space-y-2">
          <div className="flex justify-between text-xs"><span className="text-neutral-400">Nível</span><span className="text-white font-medium">{nivelLabel[experience]}</span></div>
          <div className="flex justify-between text-xs"><span className="text-neutral-400">Perfil</span><span className="text-white font-medium">{perfilLabel[perfilGenero]}</span></div>
          <div className="flex justify-between text-xs"><span className="text-neutral-400">Objetivo</span><span className="text-white font-medium">{objLabel[objetivo]}</span></div>
          <div className="flex justify-between text-xs"><span className="text-neutral-400">Treinos</span><span className="text-white font-medium">{Object.keys(nivelNome.treinos).length} divisões</span></div>
          <div className="flex justify-between text-xs"><span className="text-neutral-400">Exercícios</span><span className="text-white font-medium">{totalExercicios} no total</span></div>
          <div className="flex justify-between text-xs"><span className="text-neutral-400">Refeições</span><span className="text-white font-medium">{objData.refeicoes.length} por dia</span></div>
          <div className="flex justify-between text-xs"><span className="text-neutral-400">Meta calórica</span><span className="text-white font-medium">{(metasProprias || objData.metas).kcal} kcal/dia</span></div>
        </div>
        {metasProprias && <p className="text-neutral-400 text-[11px] leading-relaxed">As porções foram ajustadas para cerca de {refeicoesPara(objData.refeicoes).reduce((soma, r) => soma + r.kcal, 0)} kcal. São aproximadas: confira em Configurar.</p>}
        <button type="button" onClick={salvarOpcaoA} disabled={salvando}
          className="btn-primary w-full py-4 flex items-center justify-center gap-2 mt-2">
          {salvando ? <><Loader size={18} className="animate-spin" /> Salvando...</> : <><Check size={18} /> Confirmar Plano</>}
        </button>
      </div>
    )
  }

  return null
}
