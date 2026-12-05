# Plano de melhora visual (app e site)

Data: 05/12/2026. Estado: **proposta, nada implementado.**

## 1. Ferramentas sugeridas

Nenhuma exige ou justifica trocar o código. O AkrGym é React + Tailwind (PWA).

| Ferramenta | Veredito |
|---|---|
| FlutterViz, ComposeFlow | Não: exigiriam reescrever em Flutter ou Kotlin. A licença do FlutterViz proíbe uso comercial. |
| App Creaty | Não: parado desde 2024. |
| NativeWind | Não: é para React Native. |
| Tamagui | Não: trocaria todo o sistema de estilos. |
| Penpot | Opcional, para desenhar telas antes de programar. Não toca no código. |
| OpenDesign | Opcional, para rascunhos. Consome tokens de IA. |

Bibliotecas: usar o que o React 19.3 e o CSS já oferecem (transições de tela). Base UI só se um modal precisar.
Manter os gráficos SVG e os ícones Lucide. Evitar vaul (sem manutenção) e Recharts (cerca de 177 KB).

## 2. O que a revisão encontrou

Telas vistas no laboratório, em tamanho de celular.

- **Treino em andamento:** os campos de carga e repetições ficam abaixo da dobra. "Trocar" e "Pular" ocupam o espaço antes deles; o rodapé e o menu cobrem o fim da tela.
- **Dieta:** registrar alimento, a ação principal, fica abaixo da dobra. O cabeçalho e a meta ocupam a primeira metade.
- **Início:** muitos cartões com o mesmo peso visual.
- **Texto pequeno:** rótulos de macros e legendas difíceis de ler. Há 60 tamanhos abaixo de 11 px no CSS e 41 nas telas.
- **Falta de padrão:** 57 valores de tamanho de fonte e 39 de arredondamento no CSS.
- **Planos:** o botão "Assinar com Pix" é estreito e, desativado, quase some.
- **Login:** os campos têm formato e cor diferentes do botão do Google.
- **Site:** a página inicial não mostra preço, garantia nem perguntas frequentes. Quem visita não sabe que é pago.
- **Gravação de treino no site:** aparecem "14 dias CAINDO" e "0 semanas".

Já está certo: movimento reduzido, áreas seguras do iPhone, menu inferior com 5 itens.

## 3. Fases

Cada fase é publicada separada, na ordem abaixo.

### Fase 1: site que vende
- Preço no topo ("a partir de R$ 7,49 por mês no plano anual; R$ 9,99 no mensal").
- Seção de preços com os três planos e a garantia de 7 dias, dizendo que não há teste grátis.
- Perguntas frequentes: cobrança, reembolso, instalação no iPhone e Android, privacidade, limites da IA.
- Gravação de treino refeita numa semana com treinos.
- Sem depoimentos ou números inventados.

### Referência do Akira (app OKOK, 05/12)
O Akira acha esse estilo "fácil de entender, profissional e bem feito". Princípios a seguir:
- Uma coisa por linha: ícone, texto grande (cerca de 17 px) e seta.
- Itens relacionados agrupados num cartão, separados por linha fina, sem borda colorida nem brilho.
- Um só estilo de ícone (contorno, mesma espessura) e uma só cor de destaque.
- Hierarquia simples: título grande, uma linha cinza de apoio, no máximo um cartão chamativo.
- Muito espaço vazio e pouco texto em maiúsculas.

### Fase 2: base visual (sem mudar layout)
- Menos enfeite: tirar brilhos, gradientes e bordas verdes da maioria dos cartões; rótulos em maiúsculas só onde ajudam.
- Configurar no formato de lista agrupada (como a referência).
- Escala única: 6 tamanhos de texto, mínimo de 12 px; 3 arredondamentos; espaçamento em múltiplos de 4.
- Números alinhados (algarismos tabulares) em carga, tempo e macros.
- Alvos de toque de pelo menos 44 px (48 no treino).
- Campos e botões iguais em todo o app, inclusive login e planos.

### Fase 3: treino em andamento
- Carga e repetições visíveis sem rolar; "Trocar" e "Pular" viram ações secundárias.
- Mostrar o anterior ao lado do campo; "Série feita" já inicia o descanso (conferir o comportamento atual).
- Manter a tela ligada durante o treino (Wake Lock).

### Fase 4: dieta e início
- Dieta: resumo compacto e registro de alimento no primeiro olhar.
- Início: uma ação principal (começar ou continuar treino) e cartões com hierarquia.
- Estados vazios com explicação e botão.

### Fase 5: acabamento
- Transições suaves entre telas, desligadas com movimento reduzido.

## 4. Regras para não dar problema

1. Uma fase por vez, na QA. Publicar só com pedido do Akira.
2. Captura de antes e depois de cada tela alterada.
3. Testes unitários, de tela (incluem contraste por tema) e lint antes de cada entrega.
4. Nenhuma dependência nova sem motivo concreto.
5. Todos os temas de cor continuam funcionando.
6. Não mexer em pagamentos, regras do banco ou dados junto com mudança visual.
7. Layout novo (fases 3 e 4): mostrar um rascunho antes de programar.
8. Testar no iPhone do Akira antes de publicar as fases 2 a 4.

## 5. Decisões do Akira

- Tema: **só escuro** (decidido em 05/12). Da referência, copiar a organização, não as cores.
- Botão "+" no meio do menu: **não** (decidido em 05/12).
- A ordem das fases serve?
- Preço aparece no topo do site? (proposta: sim)
- Enviar capturas de apps de que gosta (Hevy, MacroFactor, Fitia...). A pesquisa não conseguiu ver as telas deles.

## Fontes principais

- [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- [Apple: acessibilidade](https://developer.apple.com/design/human-interface-guidelines/accessibility)
- [NN/g: estados vazios](https://www.nngroup.com/articles/empty-state-interface-design/)
- [Hevy: registro de treino](https://www.hevyapp.com/features/track-workouts/) (fabricante)
- [Decreto 7.962 (comércio eletrônico)](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm)
- [React 19.3](https://react.dev/blog/2026/09/09/react-19-3)
