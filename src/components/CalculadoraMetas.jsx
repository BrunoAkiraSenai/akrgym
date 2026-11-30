import { useState } from 'react'
import { calcularMetas, NIVEIS_ATIVIDADE, OBJETIVOS } from '../utils/calculadoras'

// Formulário curto de estimativa de metas. Peso, altura e idade ficam só nesta
// tela: o que é salvo são as metas que a pessoa decidir usar.
export default function CalculadoraMetas({ sexoInicial = '', objetivoInicial = 'manter', fixarObjetivo = false, textoUsar = 'Usar estas metas', oferecerGuardarPeso = false, onUsar }) {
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

  const campoNumero = (campo, rotulo, modo) => (
    <label className="calc-campo">
      <span>{rotulo}</span>
      <input type="text" inputMode={modo} autoComplete="off" value={dados[campo]} onChange={e => mudar(campo, e.target.value)}
        aria-invalid={resultado?.campo === campo || undefined} />
    </label>
  )

  return (
    <form className="calc-form" onSubmit={calcular} noValidate>
      <div className="calc-grade">
        <label className="calc-campo">
          <span>Sexo (para a fórmula)</span>
          <select value={dados.sexo} onChange={e => mudar('sexo', e.target.value)} aria-invalid={resultado?.campo === 'sexo' || undefined}>
            <option value="">Escolha</option>
            <option value="mulher">Mulher</option>
            <option value="homem">Homem</option>
          </select>
        </label>
        {campoNumero('idade', 'Idade', 'numeric')}
        {campoNumero('peso', 'Peso (kg)', 'decimal')}
        {campoNumero('altura', 'Altura (cm)', 'decimal')}
        <label className="calc-campo calc-largo">
          <span>Atividade</span>
          <select value={dados.atividade} onChange={e => mudar('atividade', e.target.value)}>
            {NIVEIS_ATIVIDADE.map(n => <option key={n.chave} value={n.chave}>{n.nome} ({n.detalhe})</option>)}
          </select>
        </label>
        {!fixarObjetivo && (
          <label className="calc-campo calc-largo">
            <span>Objetivo</span>
            <select value={dados.objetivo} onChange={e => mudar('objetivo', e.target.value)}>
              {OBJETIVOS.map(o => <option key={o.chave} value={o.chave}>{o.nome}</option>)}
            </select>
          </label>
        )}
      </div>

      <button type="submit" className="btn-secondary calc-botao">Calcular</button>

      {resultado?.erro && <p className="calc-erro" role="alert">{resultado.erro}</p>}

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
