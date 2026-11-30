# Worker de pagamentos (Pix pelo Mercado Pago)

O app pede o Pix em `POST /cobrancas`. O Mercado Pago avisa em `POST /webhook`.
O Worker consulta o pedido na API e grava `users/{uid}/conta/assinatura` no Firestore,
além de `plano:{uid}` no KV `USO_IA`, que o Worker da IA lê para dar o limite do Pro.

Preço e duração ficam em `src/assinatura.js`. A venda só abre com `PAGAMENTOS_ATIVOS = "true"`.

## Configuração (feita por Bruno, sem colar valores no chat)

1. Mercado Pago → Suas integrações → Criar aplicação (pagamentos online, API de Orders).
2. Copie as **credenciais de teste** e cadastre o token no Worker de teste:
   `npx wrangler secret put MP_ACCESS_TOKEN --env staging`
3. Webhooks da aplicação, modo de teste: URL
   `https://akrgym-pagamentos-staging.akrgym-analisar-refeicao-worker.workers.dev/webhook`, evento **Order**.
   Copie a assinatura secreta: `npx wrangler secret put MP_WEBHOOK_SECRET --env staging`
4. Conta de serviço própria, só com o papel **Usuário do Cloud Datastore** (o JSON inteiro).
   No PowerShell o `<` não funciona, por isso o `cmd`:
   `cmd /c "npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --env staging < token\akrgym-pagamentos.json"`
   O teste (staging) usa o mesmo Firestore do site: o Pro de um Pix de teste vale para a conta usada no teste.
5. Publicar: `npx wrangler deploy --env staging`

Produção: os mesmos passos sem `--env staging`, com as credenciais de produção,
e só depois de Termos e Privacidade publicados.
