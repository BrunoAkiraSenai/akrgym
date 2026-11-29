# Plano: calculadoras, RIR, supersérie e código de barras

Data: 2026-11-29. Estado: **proposta, aguardando aprovação de Bruno**. Nada implementado.

## Regras de todas as fases

- Trabalho no `QA`, um commit por mudança. `PRD` só com ordem de Bruno.
- Campo novo é sempre **opcional**: treino, plano e diário antigos continuam funcionando.
- Pelo que foi lido em `firestore.rules`, nenhuma fase exige mudar as regras (itens dentro de listas não são validados). Isso também significa que o app precisa validar os valores novos.
- Fim de cada fase: lint, `test:unit`, `test:rules`, `test:e2e`, `check:production`, `build`, conferência na tela (celular e computador) e teste de Bruno.

## Ordem

| Fase | Entrega | Esforço |
|---|---|---|
| 0 | Correção da vírgula na carga | Muito baixo |
| 1 | Calculadoras no site e metas no app | Médio |
| 2 | RIR | Baixo |
| 3 | Supersérie | Médio a alto |
| 4 | Código de barras | Médio a alto |

## Fase 0: carga com vírgula

`src/components/pages/Execucao.jsx`: os campos de carga e repetições usam `inputMode="numeric"`. No iPhone esse teclado não tem vírgula, então 22,5 kg não pode ser digitado. Trocar a carga para `inputMode="decimal"` e testar com vírgula e ponto (campo `type="number"` pode descartar a vírgula conforme o idioma do aparelho; se descartar, usar `type="text"`, já que a validação aceita os dois).

## Fase 1: calculadoras

### Lógica (`src/utils/calculadoras.js`, funções puras com testes)

- Gasto em repouso: Mifflin-St Jeor. Homem `10*kg + 6,25*cm - 5*idade + 5`; mulher igual com `- 161`.
- Gasto total: repouso × fator de atividade (1,2 / 1,375 / 1,55 / 1,725). São os fatores usuais de calculadoras; **não foram confirmados em fonte primária**.
- Objetivo: perder gordura −20%, manter 0, ganhar massa +10% (proposta; decisão de Bruno).
- Proteína: 1,6 g/kg (manter/ganhar) e 2,0 g/kg (perder). Base: ISSN 2017 e Morton 2018.
- Gordura: 25% das calorias (dentro de 20–35%, IOM 2005). Carboidrato: o que sobra, nunca negativo.
- Fibra: manter o padrão atual do app (30 g).
- Segurança: recusar menores de 18; aviso para gestantes, lactantes, doença renal e transtorno alimentar; piso de calorias **com fonte a confirmar antes de publicar**.

### Páginas públicas

- `/calculadora-calorias`, `/calculadora-macros`, `/calculadora-proteina`: entradas novas no `vite.config.js`, texto em HTML (o Google lê sem depender de script) e cálculo em JS importando o módulo acima.
- Cada uma: título e descrição próprios, perguntas frequentes, fontes, aviso de estimativa, link entre elas.
- `public/sitemap.xml`, menu das páginas públicas, `index.html`, `scripts/gen-pwa-icons.cjs` (se reescrever o sitemap) e `tests/seo.unit.spec.js`.
- Mesmo script de redirecionamento dos endereços antigos.

### Fluxo para o app

- Botão "Usar no meu diário": guarda o resultado só no aparelho (`localStorage`, nada na URL) e abre `/app`.
- No app: mostra "metas atuais × calculadas" e só troca com confirmação.
- Configurar → Dieta: botão "Calcular minhas metas".
- Cadastro inicial (`OnboardingWizard.jsx`): hoje as metas são fixas (1700, 2000 ou 2500 kcal). Novo passo opcional com sexo, idade, peso, altura e atividade; "Pular" mantém o atual.
- Peso, altura e idade **não** vão para o Firestore.
- Ponto em aberto: as refeições prontas do cadastro somam os valores fixos. Com meta personalizada, avisar a diferença e não ajustar porções sozinho.

## Fase 2: RIR (repetições em reserva)

- O app registra só o top set, então o RIR é do top set.
- Tela do treino: botões opcionais `0 1 2 3 4+` abaixo de repetições, com explicação curta ("quantas você ainda conseguiria fazer").
- Dados: `rir` no rascunho e `rir_top` (inteiro 0–4) em `recordedExercise`. Vazio não grava nada.
- Próximo treino: referência mostra "últ. 8 reps, RIR 2".
- Evolução: RIR no histórico do exercício.
- Sugestão (texto, nunca muda a carga sozinha): bateu o topo da meta de repetições com RIR ≥ 2 → "pode subir a carga".
- Configurar → opção para esconder o RIR.
- Testes: rascunho antigo, exercício substituído, RIR vazio, exportação.

## Fase 3: supersérie

- Plano: campo opcional `superserie` (letra) no exercício. Configurar: "Juntar com o próximo" / "Separar". Grupos de 2 ou 3, sempre vizinhos.
- `workoutSession.js`: função que normaliza os grupos depois de mover, excluir ou duplicar (grupo de um só deixa de existir); `prepareSession`, `reconciliarRascunho` e substituição preservam o grupo.
- `routineFingerprint`: incluir o campo **só quando existir**. Se entrar sempre, todo treino em andamento mostraria "o plano mudou".
- Modo foco: selo "Supersérie A · 1 de 2". "Série feita" no primeiro vai para o próximo sem descanso; no último, começa o descanso e volta ao primeiro.
- Descanso: o grupo precisa de **um cronômetro só** (chave por grupo). Hoje ele é por exercício e sumiria ao trocar de cartão.
- Modo lista: moldura em volta do grupo. Exercício pulado sai do rodízio.
- `estimarDuracaoMinutos`: um descanso por rodada do grupo.

## Fase 4: código de barras

### Fonte de dados: Open Food Facts

- `GET https://world.openfoodfacts.org/api/v2/product/{codigo}?fields=code,product_name,brands,serving_size,nutriments`
- Chamada direto do navegador (CORS liberado no teste de 2026-11-29; a documentação não garante). Limite de 15 leituras por minuto por IP, ou seja, por pessoa. Passar pelo nosso Worker somaria o limite de todos.
- A documentação pede `User-Agent` identificando o app, e o navegador não permite alterar. Risco aceito, revisar se houver bloqueio.
- Licença ODbL: mostrar "Dados: Open Food Facts" com link na tela do produto. Guardar o alimento só no diário da própria pessoa; **não** criar catálogo compartilhado (interpretação nossa, não é parecer jurídico).
- Cerca de 38,8 mil produtos marcados como do Brasil, muitos sem tabela completa.

### Leitura

- `BarcodeDetector` nativo onde existir; no iPhone, biblioteca `barcode-detector` (MIT), carregada só ao abrir o leitor.
- O arquivo `.wasm` (cerca de 636 KB) servido pelo nosso site, não pelo CDN padrão; fora do pré-cache do app.
- Sempre há "Digitar o código". Alternativa por foto se a câmera falhar.
- Formatos: EAN-13, EAN-8, UPC-A, UPC-E.

### Fluxo

1. Dieta → "Código de barras" (ao lado da IA e do registro manual).
2. Ler → buscar → produto com valores por 100 g.
3. Informar gramas (ou porção, quando houver) → revisar no formulário atual → salvar como alimento extra.
4. Não achou ou dados incompletos: formulário manual com o nome preenchido; campo vazio nunca vira zero sem aviso.
5. Sem internet: avisar. Produtos já lidos ficam guardados no aparelho.

Funciona também para visitante e **não gasta** o limite de IA.

### Configuração

- `firebase.json`: `Permissions-Policy` de `camera=()` para `camera=(self)`.
- CSP (hoje só em modo relatório): incluir `openfoodfacts.org` e `'wasm-unsafe-eval'`.
- Fechar a câmera ao sair da tela.
- **Testar em iPhone real com o app instalado**: há falhas conhecidas do Safari (permissão pedida de novo, câmera congelando). O laboratório não cobre isso.

## Privacidade

Antes de publicar as fases 1 e 4, atualizar o rascunho em `docs/legal/`: cálculo feito no aparelho; uso da câmera sem guardar imagem; Open Food Facts recebe o código e o IP.

## Decisões de Bruno

1. Ajustes por objetivo (−20% / 0 / +10%).
2. Três páginas de calculadora (recomendado, melhor para o Google) ou uma só.
3. RIR visível por padrão (recomendado) ou desligado.
4. Supersérie de até 3 exercícios (recomendado) ou só 2.

## Não verificado

Fatores de atividade e piso de calorias em fonte primária; tamanho compactado do `.wasm`; comportamento da câmera em aparelhos reais; texto completo da ODbL.

## Fontes

- API: https://openfoodfacts.github.io/openfoodfacts-server/api/
- Termos: https://world.openfoodfacts.org/terms-of-use
- Leitor: https://github.com/Sec-ant/barcode-detector
- Suporte nos navegadores: https://caniuse.com/mdn-api_barcodedetector
- Proteína: https://pubmed.ncbi.nlm.nih.gov/28642676/ e https://pubmed.ncbi.nlm.nih.gov/28698222/
- Gordura: https://www.nationalacademies.org/read/10490/chapter/4
- RIR: https://pmc.ncbi.nlm.nih.gov/articles/PMC5877330
