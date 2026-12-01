import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Loader, QrCode, ShieldCheck } from 'lucide-react'
import { useContaAtual } from '../../context/ContaContext'
import { PERIODOS_PRO, gerarPix } from '../../utils/pagamentos'

const dataCurta = data => data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })

// Assinatura do Pro por Pix. O app nunca libera o plano sozinho: ele aparece
// quando o servidor confirma o pagamento e grava a assinatura.
export default function AssinarPro() {
  const { plano, expiraEm, ultimoPagamento } = useContaAtual()
  const [periodo, setPeriodo] = useState('anual')
  const [maior, setMaior] = useState(false)
  const [pix, setPix] = useState(null)
  const [gerando, setGerando] = useState(false)
  const [erro, setErro] = useState(null)
  const [copiado, setCopiado] = useState(false)
  const [confirmado, setConfirmado] = useState(false)
  // Validade no momento em que o Pix foi pedido.
  const expiraAoPedir = useRef(null)

  // Com o Pix na tela, a mudança da data de validade é o sinal de que o pagamento entrou.
  useEffect(() => {
    // A confirmação pode chegar antes de o QR aparecer; por isso a comparação é
    // com a validade de quando a pessoa pediu o Pix.
    if (pix && plano.id === 'pro' && (expiraEm?.getTime() ?? null) !== expiraAoPedir.current) {
      setConfirmado(true)
      setPix(null)
    }
  }, [expiraEm, plano.id, pix])

  const gerar = async () => {
    setGerando(true); setErro(null); setConfirmado(false)
    expiraAoPedir.current = expiraEm?.getTime() ?? null
    const resposta = await gerarPix(periodo)
    setGerando(false)
    if (resposta._erro) setErro(resposta._erro)
    else setPix(resposta)
  }

  const copiar = async () => {
    try { await navigator.clipboard.writeText(pix.qrCode); setCopiado(true); setTimeout(() => setCopiado(false), 2400) }
    catch { setErro('Não foi possível copiar. Selecione o código abaixo e copie.') }
  }

  const ehPro = plano.id === 'pro'
  const selecionado = PERIODOS_PRO.find(p => p.id === periodo)
  // Arrependimento (CDC art. 49): 7 dias do último pagamento.
  const [aberturaEm] = useState(() => Date.now())
  const podeReembolso = ultimoPagamento?.pagoEm && aberturaEm - ultimoPagamento.pagoEm.getTime() < 7 * 864e5
  const pedidoReembolso = podeReembolso && `mailto:akirafurumori@gmail.com?subject=${encodeURIComponent(`Reembolso AkrGym ${ultimoPagamento.id}`)}&body=${encodeURIComponent(`Quero desistir da compra ${ultimoPagamento.id}` + `, feita em ${dataCurta(ultimoPagamento.pagoEm)}, e receber o valor de volta.`)}`
  return (
    <section className="settings-plan card-premium pro-card" aria-labelledby="pro-heading">
      <div className="min-w-0 flex-1">
        <h2 id="pro-heading" className="text-sm font-semibold text-white">{ehPro ? 'Você é Pro' : plano.id === 'teste' ? 'Teste grátis' : 'AkrGym Pro'}</h2>
        <p className="mt-1 text-xs leading-relaxed text-neutral-500">
          {ehPro && expiraEm ? `Válido até ${dataCurta(expiraEm)}. Renovar agora soma ao tempo que falta.`
            : ehPro ? 'Acesso liberado sem data para acabar.'
            : plano.id === 'teste' && expiraEm ? `Seu teste vai até ${dataCurta(expiraEm)}. Assine antes para não perder o acesso: o tempo do teste soma ao Pro.`
            : 'Treino, dieta, evolução, amigos e até 30 análises de IA por dia.'}
        </p>
        {confirmado && <p className="pro-ok" role="status"><Check size={14} aria-hidden="true" /> Pagamento confirmado. Obrigado!</p>}

        {!pix ? (
          <>
            <div className="pro-opcoes" role="radiogroup" aria-label="Período">
              {PERIODOS_PRO.map(opcao => (
                <label key={opcao.id} className={`pro-opcao${periodo === opcao.id ? ' is-ativa' : ''}`}>
                  <input type="radio" name="periodo-pro" value={opcao.id} checked={periodo === opcao.id} onChange={() => setPeriodo(opcao.id)} />
                  <span className="pro-opcao-marca" aria-hidden="true" />
                  <span className="pro-opcao-texto">
                    <b>{opcao.duracao}</b>
                    <small>{opcao.porMes}{opcao.economia ? ` · ${opcao.economia}` : ''}</small>
                  </span>
                  <strong>{opcao.preco}</strong>
                  {opcao.destaque && <em className="pro-opcao-selo">{opcao.destaque}</em>}
                </label>
              ))}
            </div>
            <p className="pro-resumo">{selecionado.preco} por {selecionado.duracao}, pago por Pix. Sem renovação automática: você só paga de novo se quiser.</p>
            <p className="pro-garantia"><ShieldCheck size={15} aria-hidden="true" /> Garantia de 7 dias: se não gostar, devolvemos o valor.</p>
            <label className="calc-marcar">
              <input type="checkbox" checked={maior} onChange={e => setMaior(e.target.checked)} />
              <span>Tenho 18 anos ou mais e aceito os <a className="link-termos" href="/termos" target="_blank" rel="noopener">Termos</a> e a <a className="link-termos" href="/privacidade" target="_blank" rel="noopener">Privacidade</a></span>
            </label>
            <button type="button" className="settings-action settings-action-primary" disabled={!maior || gerando} onClick={gerar}>
              {gerando ? <><Loader size={14} className="animate-spin" aria-hidden="true" /> Gerando Pix...</> : <><QrCode size={14} aria-hidden="true" /> {ehPro ? 'Renovar com Pix' : 'Assinar com Pix'}</>}
            </button>
          </>
        ) : (
          <div className="pro-pix">
            {pix.qrCodeBase64 && <img src={`data:image/png;base64,${pix.qrCodeBase64}`} alt="QR Code do Pix" width="200" height="200" />}
            <p className="text-xs text-neutral-400">Pague {PERIODOS_PRO.find(p => p.id === pix.periodo)?.preco} no app do seu banco até {new Date(pix.expiraEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. Esta tela muda sozinha quando o pagamento entrar.</p>
            <button type="button" className="settings-action settings-action-primary" onClick={copiar}>
              {copiado ? <><Check size={14} aria-hidden="true" /> Copiado</> : <><Copy size={14} aria-hidden="true" /> Copiar código Pix</>}
            </button>
            <label className="sr-only" htmlFor="pix-copia-cola">Código Pix copia e cola</label>
            <textarea id="pix-copia-cola" className="pro-codigo" readOnly value={pix.qrCode} rows={3} onFocus={e => e.currentTarget.select()} />
            <p className="pro-espera" role="status"><Loader size={13} className="animate-spin" aria-hidden="true" /> Aguardando pagamento</p>
            <button type="button" className="settings-action settings-action-muted" onClick={() => setPix(null)}>Voltar</button>
          </div>
        )}
        {erro && <p className="settings-delete-erro" role="alert">{erro}</p>}
        {pedidoReembolso && !pix && <a className="settings-action settings-action-muted mt-2" href={pedidoReembolso}>Pedir reembolso</a>}
      </div>
    </section>
  )
}
