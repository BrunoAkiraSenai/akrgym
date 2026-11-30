// Estimativa de calorias e macros (adultos). Usado pela página pública
// /calculadora, pelo cadastro inicial e por Configurar → Dieta.

export const NIVEIS_ATIVIDADE = [
  { chave: 'sedentario', fator: 1.2, nome: 'Sedentário', detalhe: 'quase sem exercício' },
  { chave: 'leve', fator: 1.375, nome: 'Leve', detalhe: '1 a 3 dias/semana' },
  { chave: 'moderado', fator: 1.55, nome: 'Moderado', detalhe: '3 a 5 dias/semana' },
  { chave: 'intenso', fator: 1.725, nome: 'Intenso', detalhe: '6 a 7 dias/semana' },
]

export const OBJETIVOS = [
  { chave: 'perder', ajuste: -0.2, proteinaPorKg: 2.0, nome: 'Perder gordura' },
  { chave: 'manter', ajuste: 0, proteinaPorKg: 1.6, nome: 'Manter o peso' },
  { chave: 'ganhar', ajuste: 0.1, proteinaPorKg: 1.6, nome: 'Ganhar massa' },
]

export const LIMITES = {
  idade: { min: 18, max: 100, nome: 'Idade', unidade: 'anos' },
  peso: { min: 35, max: 300, nome: 'Peso', unidade: 'kg' },
  altura: { min: 130, max: 230, nome: 'Altura', unidade: 'cm' },
}

// Margem conservadora do app: a calculadora não propõe déficit abaixo disto.
// É convenção usual de calculadoras, não um limite clínico confirmado em fonte.
export const PISO_KCAL = { mulher: 1200, homem: 1500 }
const FRACAO_GORDURA = 0.25
const FIBRAS_PADRAO = 30
// Metas calculadas na página pública, esperando confirmação dentro do app.
export const CHAVE_METAS_CALCULADAS = 'akrgym-metas-calculadas'

const numero = valor => {
  const texto = String(valor ?? '').trim().replace(',', '.')
  return /^\d+(\.\d+)?$/.test(texto) ? Number(texto) : NaN
}
const arredondar = (valor, passo) => Math.round(valor / passo) * passo

// Mifflin-St Jeor (1990).
export function gastoEmRepouso({ sexo, idade, peso, altura }) {
  return 10 * peso + 6.25 * altura - 5 * idade + (sexo === 'homem' ? 5 : -161)
}

// Devolve { erro, campo } quando falta algo; senão o resultado completo.
export function calcularMetas(entrada = {}) {
  const sexo = entrada.sexo
  if (sexo !== 'homem' && sexo !== 'mulher') return { erro: 'Escolha o sexo usado na fórmula.', campo: 'sexo' }
  const valores = {}
  for (const [campo, { min, max, nome, unidade }] of Object.entries(LIMITES)) {
    let valor = numero(entrada[campo])
    // Altura digitada em metros (1,75) vira centímetros.
    if (campo === 'altura' && valor > 1 && valor < 2.5) valor = Math.round(valor * 100)
    if (campo === 'idade' && valor < min) return { erro: 'A calculadora é para maiores de 18 anos.', campo }
    if (!(valor >= min && valor <= max)) return { erro: `${nome}: informe um valor entre ${min} e ${max} ${unidade}.`, campo }
    valores[campo] = valor
  }
  const atividade = NIVEIS_ATIVIDADE.find(item => item.chave === entrada.atividade)
  if (!atividade) return { erro: 'Escolha o nível de atividade.', campo: 'atividade' }
  const objetivo = OBJETIVOS.find(item => item.chave === entrada.objetivo)
  if (!objetivo) return { erro: 'Escolha o objetivo.', campo: 'objetivo' }

  const repouso = gastoEmRepouso({ sexo, ...valores })
  const gasto = repouso * atividade.fator
  const alvo = gasto * (1 + objetivo.ajuste)
  const piso = PISO_KCAL[sexo]
  // O piso nunca sobe a meta acima do que a pessoa gasta.
  const limitado = alvo < piso
  const kcal = arredondar(limitado ? Math.min(piso, Math.max(alvo, gasto)) : alvo, 10)

  const gorduras = Math.round(kcal * FRACAO_GORDURA / 9)
  // Proteína por quilo, sem passar do que cabe nas calorias.
  const proteinas = Math.min(Math.round(valores.peso * objetivo.proteinaPorKg), Math.floor((kcal - gorduras * 9) / 4))
  const carboidratos = Math.max(0, Math.round((kcal - proteinas * 4 - gorduras * 9) / 4))

  return {
    repouso: arredondar(repouso, 10),
    gasto: arredondar(gasto, 10),
    limitadoPeloPiso: limitado,
    metas: { kcal, proteinas, carboidratos, gorduras, fibras: FIBRAS_PADRAO },
  }
}

// Só aceita de volta o que a própria calculadora grava.
export function lerMetasCalculadas(texto) {
  try {
    const { metas } = JSON.parse(texto)
    const campos = ['kcal', 'proteinas', 'carboidratos', 'gorduras', 'fibras']
    if (!campos.every(campo => Number.isInteger(metas?.[campo]) && metas[campo] >= 0 && metas[campo] <= 20000)) return null
    return Object.fromEntries(campos.map(campo => [campo, metas[campo]]))
  } catch {
    return null
  }
}
