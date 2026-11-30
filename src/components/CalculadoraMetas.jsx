import { useState } from 'react'
import { Activity, CalendarDays, Calculator, ChevronDown, Lightbulb, Ruler, Target, VenusAndMars, Weight } from 'lucide-react'
import { calcularMetas, NIVEIS_ATIVIDADE, OBJETIVOS } from '../utils/calculadoras'

function Rotulo({ Icone, children }) {
  return <span className="calc-rotulo"><Icone size={15} aria-hidden="true" />{children}</span>
}

// Formulário curto de estimativa de metas. Peso, altura e idade ficam só nesta
// tela: o que é salvo são as metas que a pessoa decidir usar.
export default function CalculadoraMetas({ sexoInicial = '', objetivoInicial = 'manter', fixarObjetivo = false, textoUsar = 'Usar estas metas', oferecerGuardarPeso = false, dica = null, onUsar }) {
  const [dados, setDados] = useState({ sexo: sexoInicial, idade: '', peso: '', altura: '', atividade: 'leve', objetivo: objetivoInicial })
  const [resultado, setResultado] = useState(null)
  // Peso é dado de saúde: só é guardado se a pessoa marcar.
  const [guardarPeso, setGuardarPeso] = useState(false)

  const mudar = (campo, valor) => { setDados(atual => ({ ...atual, [campo]: valor })); setResultado(null) }
  const calcular = event => { event.preventDefault(); setResultado(calcularMetas(dados)) }
  const usar = () => onUsar(resultado.metas, {
    sexo: dados.sexo,
    objetivo: dados.objetivo,
    peso: Number(String(dados.peso).trim().replace(',', '.')),
    guardarPeso,
  })

  const campoNumero = (campo, Icone, rotulo, modo, exemplo, unidade) => (
    <label className="calc-campo">
      <Rotulo Icone={Icone}>{rotulo}</Rotulo>
      <span className="calc-entrada">
        <input type="text" inputMode={modo} autoComplete="off" placeholder={exemplo} aria-label={`${rotulo} (${unidade})`} value={dados[campo]} onChange={e => mudar(campo, e.target.value)}
          aria-invalid={resultado?.campo === campo || undefined} />
        <span className="calc-unidade" aria-hidden="true">{unidade}</span>
      </span>
    </label>
  )

  const campoLista = (campo, Icone, rotulo, opcoes, largo = false) => (
    <label className={`calc-campo${largo ? ' calc-largo' : ''}`}>
      <Rotulo Icone={Icone}>{rotulo}</Rotulo>
      <span className="calc-entrada calc-lista">
        <select aria-label={rotulo} value={dados[campo]} onChange={e => mudar(campo, e.target.value)} aria-invalid={resultado?.campo === campo || undefined}>
          {opcoes}
        </select>
        <ChevronDown size={18} className="calc-seta" aria-hidden="true" />
      </span>
    </label>
  )

  return (
    <form className="calc-form" onSubmit={calcular} noValidate>
      <div className="calc-grade">
        {campoLista('sexo', VenusAndMars, 'Sexo', <>
          <option value="">Escolha</option>
          <option value="mulher">Mulher</option>
          <option value="homem">Homem</option>
        </>)}
        {campoNumero('idade', CalendarDays, 'Idade', 'numeric', 'Ex: 28', 'anos')}
        {campoNumero('peso', Weight, 'Peso', 'decimal', 'Ex: 75', 'kg')}
        {campoNumero('altura', Ruler, 'Altura', 'decimal', 'Ex: 175', 'cm')}
        {campoLista('atividade', Activity, 'Atividade', NIVEIS_ATIVIDADE.map(n => <option key={n.chave} value={n.chave}>{n.nome} ({n.detalhe})</option>), true)}
        {!fixarObjetivo && campoLista('objetivo', Target, 'Objetivo', OBJETIVOS.map(o => <option key={o.chave} value={o.chave}>{o.nome}</option>), true)}
      </div>

      {dica && !resultado?.metas && <p className="calc-dica"><Lightbulb size={18} aria-hidden="true" /><span>{dica}</span></p>}

      {resultado?.erro && <p className="calc-erro" role="alert">{resultado.erro}</p>}

      {!resultado?.metas && (
        <button type="submit" className="btn-primary calc-botao calc-calcular"><Calculator size={19} aria-hidden="true" /> Calcular</button>
      )}

      {resultado?.metas && (
        <div className="calc-resultado" role="status">
          <strong>{resultado.metas.kcal.toLocaleString('pt-BR')} kcal por dia</strong>
          <span>Proteínas {resultado.metas.proteinas} g · Carboidratos {resultado.metas.carboidratos} g · Gorduras {resultado.metas.gorduras} g · Fibras {resultado.metas.fibras} g</span>
          <small>Seu gasto estimado é de {resultado.gasto.toLocaleString('pt-BR')} kcal.{resultado.limitadoPeloPiso ? ' A meta foi ajustada para não ficar baixa demais; para comer menos que isso, procure um profissional.' : ''}</small>
          <small>É uma estimativa. Gestantes, lactantes e quem tem doença renal ou transtorno alimentar devem seguir um profissional.</small>
          {oferecerGuardarPeso && (
            <label className="calc-marcar">
              <input type="checkbox" checked={guardarPeso} onChange={e => setGuardarPeso(e.target.checked)} />
              <span>Guardar meu peso de hoje na aba Evolução</span>
            </label>
          )}
          <button type="button" className="btn-primary calc-botao" onClick={usar}>{textoUsar}</button>
        </div>
      )}
    </form>
  )
}
