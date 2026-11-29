// Página pública /calculadora: sem React e sem Firebase, só o formulário.
import { calcularMetas, CHAVE_METAS_CALCULADAS, NIVEIS_ATIVIDADE, OBJETIVOS } from './utils/calculadoras.js'

const formulario = document.getElementById('calculadora')
const erro = document.getElementById('erro')
const resultado = document.getElementById('resultado')
const campos = formulario.elements
let metas = null

const opcao = (valor, texto) => Object.assign(document.createElement('option'), { value: valor, textContent: texto })
NIVEIS_ATIVIDADE.forEach(n => campos.atividade.append(opcao(n.chave, `${n.nome} (${n.detalhe})`)))
OBJETIVOS.forEach(o => campos.objetivo.append(opcao(o.chave, o.nome)))
campos.atividade.value = 'leve'
campos.objetivo.value = 'manter'

const esconder = () => {
  erro.hidden = true
  resultado.hidden = true
  for (const campo of campos) campo.removeAttribute?.('aria-invalid')
}
formulario.addEventListener('input', esconder)

formulario.addEventListener('submit', event => {
  event.preventDefault()
  esconder()
  const calculo = calcularMetas(Object.fromEntries(new FormData(formulario)))
  if (calculo.erro) {
    erro.textContent = calculo.erro
    erro.hidden = false
    campos[calculo.campo]?.setAttribute('aria-invalid', 'true')
    campos[calculo.campo]?.focus()
    return
  }
  metas = calculo.metas
  const escrever = (id, texto) => { document.getElementById(id).textContent = texto }
  escrever('kcal', metas.kcal.toLocaleString('pt-BR'))
  for (const campo of ['proteinas', 'carboidratos', 'gorduras', 'fibras']) escrever(campo, `${metas[campo]} g`)
  escrever('detalhe', `Seu gasto estimado é de ${calculo.gasto.toLocaleString('pt-BR')} kcal por dia (${calculo.repouso.toLocaleString('pt-BR')} em repouso).${calculo.limitadoPeloPiso ? ' A meta foi ajustada para não ficar baixa demais; para comer menos que isso, procure um profissional.' : ''}`)
  resultado.hidden = false
  resultado.scrollIntoView({ block: 'nearest' })
})

// As metas ficam só no aparelho; o app pede confirmação antes de usar.
document.getElementById('usar').addEventListener('click', () => {
  if (!metas) return
  try { localStorage.setItem(CHAVE_METAS_CALCULADAS, JSON.stringify({ metas })) } catch { /* Sem armazenamento, o app abre normalmente. */ }
})
