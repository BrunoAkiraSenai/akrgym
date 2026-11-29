// Ajusta as refeições sugeridas para a meta de calorias da pessoa. É uma
// aproximação: as porções são arredondadas e ela pode corrigir em Configurar.
const FATOR_MINIMO = 0.5
const FATOR_MAXIMO = 2
const CONTAVEIS = { ovo: 'Ovo', fatia: 'fatia', fruta: 'fruta', banana: 'Banana' }

function ajustarAlimento(texto, fator) {
  const peso = /^(\d+)\s*(g|ml)\b(.*)$/i.exec(texto)
  if (peso) return `${Math.max(5, Math.round(peso[1] * fator / 5) * 5)}${peso[2]}${peso[3]}`
  const unidades = /^(\d+)\s+(\S+)(.*)$/.exec(texto)
  if (!unidades) return texto // "Salada", "Legumes": sem quantidade, nada a mudar.
  const quantidade = Math.max(1, Math.round(unidades[1] * fator))
  const base = CONTAVEIS[unidades[2].toLowerCase().replace(/s$/, '')]
  const palavra = base ? `${base}${quantidade > 1 ? 's' : ''}` : unidades[2]
  return `${quantidade} ${palavra}${unidades[3]}`
}

export function ajustarRefeicoes(refeicoes = [], metaKcal) {
  const soma = refeicoes.reduce((total, ref) => total + (Number(ref.kcal) || 0), 0)
  const pedido = soma > 0 && Number(metaKcal) > 0 ? metaKcal / soma : 1
  const fator = Math.min(FATOR_MAXIMO, Math.max(FATOR_MINIMO, pedido))
  return refeicoes.map(ref => ({
    ...ref,
    alimentos: (ref.alimentos || []).map(item => (Math.abs(fator - 1) < 0.05 ? item : ajustarAlimento(item, fator))),
    ...Object.fromEntries(['kcal', 'proteinas', 'carboidratos', 'gorduras', 'fibras']
      .map(campo => [campo, Math.round((Number(ref[campo]) || 0) * (Math.abs(fator - 1) < 0.05 ? 1 : fator))])),
  }))
}
