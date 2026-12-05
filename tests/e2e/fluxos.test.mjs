// Fluxos principais rodando no app real (laboratório com Firebase falso).
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { abrirApp, fecharNavegador, lerDoc, listarDocs, navegar, LAB_URL, UID } from './lab.mjs'

after(fecharNavegador)

const hojeId = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10) }

test('login com e-mail e senha abre a Home', async () => {
  const { page, contexto, erros } = await abrirApp({ scene: 'login' })
  await page.getByLabel('E-mail').first().fill('teste@example.invalid')
  await page.getByLabel('Senha').first().fill('senha-errada')
  await page.locator('form button[type="submit"]').first().click()
  await page.getByRole('alert').first().waitFor()
  await page.getByLabel('Senha').first().fill('senha-do-laboratorio')
  await page.locator('form button[type="submit"]').first().click()
  await page.locator('.home-start-card').waitFor({ timeout: 15000 })
  assert.deepEqual(erros, [])
  await contexto.close()
})

test('registrar alimento com a IA soma no diário de hoje', async () => {
  const { page, contexto, erros } = await abrirApp()
  await navegar(page, 'Dieta')
  const antes = (await lerDoc(page, `users/${UID}/diario_dieta/${hojeId()}`))?.extras_globais?.length ?? 0
  await page.locator('textarea[aria-labelledby="diet-ai-title"]').fill('230g de arroz e 150g de fraldinha crua')
  await page.getByRole('button', { name: 'Analisar com IA' }).click()
  // A análise abre o formulário para revisar antes de salvar.
  const salvar = page.getByRole('button', { name: /^(Adicionar|Salvar|Registrar)/ }).last()
  await salvar.waitFor({ timeout: 15000 })
  await salvar.click()
  await page.waitForFunction(([caminho, n]) => (window.__labDocs.get(caminho)?.extras_globais?.length ?? 0) > n, [`users/${UID}/diario_dieta/${hojeId()}`, antes], { timeout: 10000 })
  const dia = await lerDoc(page, `users/${UID}/diario_dieta/${hojeId()}`)
  const novo = dia.extras_globais.at(-1)
  assert.equal(Math.round(novo.kcal), 660)
  assert.equal(Math.round(novo.proteinas), 32)
  assert.deepEqual(erros, [])
  await contexto.close()
})

test('treino completo pelo modo foco grava no histórico e a Home sugere a próxima divisão', async () => {
  const { page, contexto, erros } = await abrirApp()
  await page.locator('.home-start-card strong', { hasText: /^Hoje: / }).waitFor({ timeout: 15000 })
  const sugestao = await page.locator('.home-start-card strong').textContent()
  assert.match(sugestao, /^Hoje: /)
  const divisao = sugestao.replace(/^Hoje: /, '').trim()
  const antes = (await listarDocs(page, `users/${UID}/historico_treinos/`)).length
  await page.locator('.home-start-card').click()
  await page.locator('.exec-foco').waitFor()
  assert.equal((await page.locator('.treino-active-header h1').textContent()).trim(), divisao)
  // Primeiro exercício: carga e repetições, "Série feita" liga o descanso.
  await page.getByLabel('Carga (kg)').fill('40')
  await page.getByLabel('Repetições').fill('8')
  await page.getByRole('button', { name: 'Série feita' }).click()
  await page.locator('.exec-exercise-card .rest-timer-trigger strong', { hasText: /^\d\d:\d\d$/ }).waitFor()
  // Os demais ficam pulados.
  const total = await page.locator('.exec-foco-trilha ol button').count()
  for (let i = 1; i < total; i++) {
    await page.getByRole('button', { name: /^Próximo/ }).click()
    await page.getByRole('button', { name: 'Pular exercício' }).click()
  }
  await page.getByRole('button', { name: 'Finalizar treino' }).click()
  await page.getByRole('button', { name: 'Confirmar' }).click()
  await page.locator('.home-start-card', { hasText: 'Próximo treino' }).waitFor({ timeout: 15000 })
  const depois = await listarDocs(page, `users/${UID}/historico_treinos/`)
  assert.equal(depois.length, antes + 1)
  const sessoes = await Promise.all(depois.map(caminho => lerDoc(page, caminho)))
  const nova = sessoes.find(s => s.exercicios_pulados?.length === total - 1)
  assert.ok(nova, 'a sessão nova foi gravada')
  assert.equal(nova.exercicios.length, 1)
  assert.equal(nova.exercicios[0].carga_top, 40)
  assert.deepEqual(erros, [])
  await contexto.close()
})

test('visitante não usa a IA e vê o convite para criar conta', async () => {
  const { page, contexto } = await abrirApp({ scene: 'anonymous' })
  await navegar(page, 'Dieta')
  await page.getByRole('button', { name: 'Criar conta ou entrar' }).first().waitFor()
  await page.locator('textarea[aria-labelledby="diet-ai-title"]').fill('uma banana')
  assert.equal(await page.getByRole('button', { name: 'Analisar com IA' }).isDisabled(), true)
  await contexto.close()
})

test('excluir conta apaga os dados e volta para o login', async () => {
  const { page, contexto, erros } = await abrirApp()
  await navegar(page, 'Configurar')
  await page.getByRole('tab', { name: 'Conta' }).click()
  await page.getByRole('button', { name: 'Excluir conta' }).click()
  const confirmar = page.getByRole('button', { name: 'Excluir tudo para sempre' })
  assert.equal(await confirmar.isDisabled(), true)
  await page.locator('#confirmar-exclusao').fill('excluir')
  await confirmar.click()
  await page.getByLabel('E-mail').first().waitFor({ timeout: 15000 })
  const restantes = await listarDocs(page, `users/${UID}/`)
  assert.deepEqual(restantes, [])
  assert.deepEqual(erros, [])
  await contexto.close()
})

test('calculadora nas Configurações troca as metas da dieta', async () => {
  const { page, contexto, erros } = await abrirApp()
  await navegar(page, 'Configurar')
  await page.getByRole('tab', { name: 'Dieta' }).click()
  await page.getByRole('button', { name: 'Calcular minhas metas' }).click()
  const form = page.locator('.calc-form')
  await form.getByLabel('Sexo', { exact: true }).selectOption('homem')
  await form.getByLabel('Idade (anos)').fill('25')
  await form.getByLabel('Peso (kg)').fill('80')
  await form.getByLabel('Altura (cm)').fill('180')
  await form.getByLabel('Atividade').selectOption('moderado')
  await form.getByRole('button', { name: 'Calcular' }).click()
  await form.getByRole('button', { name: 'Usar estas metas' }).click()
  await page.waitForFunction(caminho => window.__labDocs.get(caminho)?.metas?.kcal === 2800, `users/${UID}/config/data`, { timeout: 10000 })
  assert.deepEqual(erros, [])
  await contexto.close()
})

test('metas da página pública só valem depois de confirmar no app', async () => {
  const { page, contexto, erros } = await abrirApp()
  await page.goto(`${LAB_URL}/calculadora.html`)
  await page.getByLabel('Sexo (para a fórmula)').selectOption('mulher')
  await page.getByLabel('Idade', { exact: true }).fill('30')
  await page.getByLabel('Peso (kg)').fill('62,5')
  await page.getByLabel('Altura (cm)').fill('165')
  await page.getByRole('button', { name: 'Calcular' }).click()
  const kcal = Number((await page.locator('#kcal').textContent()).replace('.', ''))
  await page.getByRole('link', { name: 'Usar no meu diário' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click()
  await page.waitForFunction(([caminho, valor]) => window.__labDocs.get(caminho)?.metas?.kcal === valor, [`users/${UID}/config/data`, kcal], { timeout: 10000 })
  assert.equal(await page.evaluate(() => localStorage.getItem('akrgym-metas-calculadas')), null)
  assert.deepEqual(erros, [])
  await contexto.close()
})

async function informarMedidas(page) {
  const form = page.locator('.calc-form')
  await form.getByLabel('Sexo', { exact: true }).selectOption('homem')
  await form.getByLabel('Idade (anos)').fill('25')
  await form.getByLabel('Peso (kg)').fill('80')
  await form.getByLabel('Altura (cm)').fill('180')
  await form.getByRole('button', { name: 'Calcular' }).click()
  await page.getByRole('checkbox', { name: /aceito os Termos/ }).check()
  await page.getByRole('checkbox', { name: /fora do Brasil/ }).check()
  return form
}
const configDe = page => page.waitForFunction(caminho => window.__labDocs.get(caminho)?.onboardingConcluido === true, `users/${UID}/config/data`, { timeout: 10000 })

test('cadastro: medidas primeiro, plano recomendado com porções ajustadas e peso guardado se marcado', async () => {
  const { page, contexto, erros } = await abrirApp({ scene: 'novo' })
  const pesosAntes = (await listarDocs(page, `users/${UID}/historico_corporal/`)).length
  const form = await informarMedidas(page)
  await form.getByLabel('Guardar meu peso de hoje na aba Evolução').check()
  await form.getByRole('button', { name: 'Continuar com estas metas' }).click()
  for (const nome of [/Plano Recomendado/, /iniciante/i]) await page.getByRole('button', { name: nome }).click()
  await page.getByRole('button', { name: 'Confirmar Plano' }).click()
  await configDe(page)
  const config = await lerDoc(page, `users/${UID}/config/data`)
  assert.equal(config.metas.kcal, 2480)
  assert.ok(Math.abs(config.refeicoes.reduce((s, r) => s + r.kcal, 0) - 2480) <= 5)
  assert.equal('peso' in config, false)
  assert.equal(config.aceite.versao, '2026-11-29')
  await page.waitForFunction(([prefixo, n]) => [...window.__labDocs.keys()].filter(k => k.startsWith(prefixo)).length === n + 1, [`users/${UID}/historico_corporal/`, pesosAntes], { timeout: 10000 })
  assert.deepEqual(erros, [])
  await contexto.close()
})

test('cadastro: começar do zero também usa as metas e não guarda o peso', async () => {
  const { page, contexto, erros } = await abrirApp({ scene: 'novo' })
  const pesosAntes = (await listarDocs(page, `users/${UID}/historico_corporal/`)).length
  await (await informarMedidas(page)).getByRole('button', { name: 'Continuar com estas metas' }).click()
  await page.getByRole('button', { name: /Começar do Zero/ }).click()
  await configDe(page)
  assert.equal((await lerDoc(page, `users/${UID}/config/data`)).metas.kcal, 2480)
  assert.equal((await listarDocs(page, `users/${UID}/historico_corporal/`)).length, pesosAntes)
  assert.deepEqual(erros, [])
  await contexto.close()
})

test('cadastro: dá para pular as medidas', async () => {
  const { page, contexto, erros } = await abrirApp({ scene: 'novo' })
  await page.getByRole('button', { name: 'Pular por agora' }).click()
  await page.getByRole('alert').filter({ hasText: 'aceite' }).waitFor()
  await page.getByRole('checkbox', { name: /aceito os Termos/ }).check()
  await page.getByRole('checkbox', { name: /fora do Brasil/ }).check()
  await page.getByRole('button', { name: 'Pular por agora' }).click()
  for (const nome of [/Plano Recomendado/, /Prefiro não informar/, /iniciante/i, /^Manter Saúde/]) await page.getByRole('button', { name: nome }).click()
  await page.getByRole('button', { name: 'Confirmar Plano' }).click()
  await configDe(page)
  assert.equal((await lerDoc(page, `users/${UID}/config/data`)).metas.kcal, 2000)
  assert.deepEqual(erros, [])
  await contexto.close()
})

test('sem assinatura: só a tela de assinar, com baixar e excluir dados', async () => {
  const { page, contexto, erros } = await abrirApp({ scene: 'sem-acesso' })
  await page.getByRole('heading', { name: 'Seu acesso terminou' }).waitFor({ timeout: 15000 })
  assert.equal(await page.locator('nav.aether-nav').count(), 0)
  await page.getByRole('button', { name: 'Baixar meus dados' }).waitFor()
  await page.getByRole('button', { name: 'Excluir conta' }).waitFor()
  await page.getByText('R$ 89,90 por 12 meses, pago por Pix').waitFor()
  assert.deepEqual(erros, [])
  await contexto.close()
})

test('conta nova vê os planos, sem teste grátis, com o anual escolhido e a garantia à vista', async () => {
  const { page, contexto, erros } = await abrirApp({ scene: 'sem-assinatura' })
  await page.getByRole('heading', { name: 'Escolha seu plano' }).waitFor({ timeout: 15000 })
  assert.equal(await page.getByRole('radio', { name: /12 meses/ }).isChecked(), true)
  await page.getByText('R$ 7,49 por mês').waitFor()
  await page.getByText('Garantia de 7 dias').waitFor()
  assert.equal(await page.locator('nav.aether-nav').count(), 0)
  assert.equal(await lerDoc(page, `users/${UID}/conta/assinatura`), null)
  assert.deepEqual(erros, [])
  await contexto.close()
})
