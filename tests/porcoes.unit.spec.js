import test from 'node:test'
import assert from 'node:assert/strict'
import { ajustarRefeicoes } from '../src/utils/porcoes.js'

const plano = [
  { id: 'cafe', nome: 'Café', alimentos: ['3 Ovos', '1 fatia Pão Integral', '30g Aveia', 'Salada'], kcal: 500, proteinas: 30, carboidratos: 50, gorduras: 20, fibras: 4 },
  { id: 'almoco', nome: 'Almoço', alimentos: ['150g Frango', '1 Banana'], kcal: 500, proteinas: 40, carboidratos: 40, gorduras: 10, fibras: 4 },
]

test('aumenta as porções até a meta', () => {
  const [cafe, almoco] = ajustarRefeicoes(plano, 1500)
  assert.equal(cafe.kcal + almoco.kcal, 1500)
  assert.deepEqual(cafe.alimentos, ['5 Ovos', '2 fatias Pão Integral', '45g Aveia', 'Salada'])
  assert.deepEqual(almoco.alimentos, ['225g Frango', '2 Bananas'])
  assert.equal(almoco.proteinas, 60)
})

test('diminui sem zerar nenhum item e não altera o original', () => {
  const [cafe] = ajustarRefeicoes(plano, 300)
  assert.equal(cafe.alimentos[1], '1 fatia Pão Integral')
  assert.equal(cafe.kcal, 250) // limitado à metade
  assert.equal(plano[0].kcal, 500)
})

test('diferença pequena ou sem meta mantém o plano', () => {
  assert.deepEqual(ajustarRefeicoes(plano, 1020), plano)
  assert.deepEqual(ajustarRefeicoes(plano, 0), plano)
  assert.deepEqual(ajustarRefeicoes([], 2000), [])
})
