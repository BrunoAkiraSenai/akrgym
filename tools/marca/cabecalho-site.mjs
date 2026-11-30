// Põe o mesmo cabeçalho e rodapé em todas as páginas públicas.
//   node tools/marca/cabecalho-site.mjs
// Troca o bloco <header class="seo-topo">…</header> (ou o antigo
// <header class="seo-shell seo-header">) e o <footer …seo-footer…>.
import { readFileSync, writeFileSync } from 'node:fs'

const PAGINAS = {
  'index.html': '/', 'calculadora.html': '/calculadora', 'public/treinos.html': '/treinos', 'public/dieta.html': '/dieta',
  'public/progresso.html': '/progresso', 'public/sobre.html': '/sobre', 'public/ajuda.html': '/ajuda',
  'public/termos.html': '/termos', 'public/privacidade.html': '/privacidade', 'public/404.html': null,
}
const MENU = [
  ['/treinos', 'treino', 'Treinos'], ['/dieta', 'dieta', 'Dieta'], ['/progresso', 'evolucao', 'Evolução'],
  ['/calculadora', 'calculadora', 'Calculadora'], ['/sobre', 'sobre', 'Sobre'], ['/ajuda', 'ajuda', 'Ajuda'],
]
const icone = (id, classe = '') => `<svg class="seo-ico${classe}" aria-hidden="true"><use href="/marca/icones.svg#${id}"/></svg>`
const marca = (atual) => `<a class="seo-brand" href="/"${atual === '/' ? ' aria-current="page"' : ''}><img src="/marca/ak.svg" alt="" width="44" height="24"><span>Akr<b>Gym</b></span></a>`

function cabecalho(atual) {
  const itens = MENU.map(([href, id, nome]) => `<a href="${href}"${href === atual ? ' aria-current="page"' : ''}>${icone(id)}${nome}</a>`).join('')
  return `<header class="seo-topo">
      <div class="seo-shell seo-header">
        ${marca(atual)}
        <nav class="seo-nav" aria-label="Conteúdo do AkrGym">${itens}</nav>
        <a class="seo-button seo-cta" href="/app">${icone('celular')}Abrir app${icone('seta')}</a>
      </div>
    </header>`
}

function rodape(atual, observacao) {
  return `<footer class="seo-rodape">
      <div class="seo-shell seo-footer">
        ${marca(atual)}
        <nav aria-label="Links do rodapé"><a href="/app">Abrir aplicativo</a><a href="/treinos">Treinos</a><a href="/dieta">Dieta</a><a href="/progresso">Evolução</a><a href="/sobre">Sobre</a><a href="/ajuda">Ajuda</a><a href="/termos">Termos</a><a href="/privacidade">Privacidade</a></nav>
        <p class="seo-lema">Evolua sem limites</p>
      </div>${observacao ? `\n      <p class="seo-shell seo-fonte">${observacao}</p>` : ''}
    </footer>`
}

for (const [arquivo, atual] of Object.entries(PAGINAS)) {
  let html = readFileSync(arquivo, 'utf8')
  const antes = html
  html = html.replace(/<header class="(?:seo-topo|seo-shell seo-header)">[\s\S]*?<\/header>/, cabecalho(atual))
  // A fonte da tabela TACO fica no rodapé da página inicial.
  const observacao = /Valores nutricionais: TACO[^<]*/.exec(html)?.[0].replace(/^.*?(Valores nutricionais)/, '$1') || ''
  html = html.replace(/<footer class="(?:seo-rodape|seo-shell seo-footer)"[\s\S]*?<\/footer>/, rodape(atual, observacao))
  if (html === antes) console.log('sem cabeçalho/rodapé conhecido:', arquivo)
  writeFileSync(arquivo, html)
}
console.log('ok')
