# Plano: pagamento do plano Pro com Pix

Data: 2026-11-29. Estado: **proposta, aguardando decisões de Bruno**. Nada implementado.
Fontes lidas por um agente de pesquisa; parte só pelo trecho da busca. Conferir taxas no painel antes de ligar.

**Preço em vigor (2026-12-01): R$ 9,99 por 30 dias, R$ 54,90 por 6 meses e R$ 89,90 por 12 meses, sem teste grátis (garantia de 7 dias)**, com o Gemini no plano gratuito por enquanto. A tabela abaixo foi calculada com R$ 14,90.

## Restrições

- Vendedor é pessoa física. **Pix Automático (renovação sozinha) exige CNPJ ativo há 6 meses** (Res. BCB 482/2025, não lida no texto oficial).
  Com Pix, o Pro é um passe: paga, vale 30 dias ou 12 meses, renova pagando de novo.
- Decreto 7.962/2013: o site precisa mostrar nome, CPF, endereço físico e eletrônico, preço, condições e como se arrepender (CDC art. 49, 7 dias).
- No Pix, o pagador vê o nome do recebedor e, pela regra geral, o CPF mascarado.
- MEI não aceita atividade de software hoje. Imposto: ver com contador, inclusive a mudança de 2027.

## Provedor (líquido por venda no Pix)

| Provedor | Taxa | R$ 14,90 | R$ 119,90 | Observação |
|---|---|---|---|---|
| Mercado Pago | 0,99% | 14,75 | 118,71 | Webhook assinado (HMAC). **Recomendado** |
| Asaas | R$ 2,15 (1,08 por 3 meses) | 12,75 | 117,75 | Exige CPF do comprador |
| Stripe | 1,19% | 14,72 | 118,47 | Aparece "Ebanx" para o pagador |
| InfinitePay | 0 | 14,90 | 119,90 | Webhook sem assinatura, sem sandbox |
| Efí | 1,19% (não confirmado para CPF) | 14,72 | 118,47 | Exige certificado mTLS |
| Kiwify | 8,99% + R$ 2,49 | 11,07 | 106,63 | Tem Pix Automático |

Risco do Mercado Pago a conferir **antes**: os termos tratariam conta CPF com fim comercial como PJ e permitem retenção por suspeita
(página bloqueou a leitura): https://www.mercadopago.com.br/ajuda/termos-e-condicoes_300

## Fluxo

1. Tela de planos no app → "Assinar" (só conta real, 18+, aceite dos Termos).
2. Worker novo (`pagamentos`) confere o login e o App Check, define o preço **no servidor** e cria a cobrança:
   `POST https://api.mercadopago.com/v1/orders` com `X-Idempotency-Key` e `external_reference` (uid, plano, pedido).
3. App mostra QR e copia e cola; confirma sozinho quando o plano chegar (já escuta `users/{uid}/conta/assinatura`).
4. Webhook: conferir `x-signature` (HMAC-SHA256), **consultar a cobrança na API** (status, valor, referência) e só então gravar
   `{plano: 'pro', status: 'ativa', expiraEm}`. Cada pagamento é registrado uma vez; aviso repetido não soma dias.
5. Renovação antes de vencer soma a partir de `expiraEm`. Estorno tira o plano.
6. Aviso no app 5 dias antes de vencer.

O app já tem `src/utils/planos.js` com `status` e `expiraEm`, e as regras do Firestore já impedem o app de gravar a assinatura.
O limite diário no Worker da IA precisa passar a depender do plano.

Segredos (token do Mercado Pago, assinatura do webhook, conta de serviço) são cadastrados por Bruno com `wrangler secret put`.

## Etapas

1. Modo de teste: Worker, webhook, tela de planos, limite por plano, testes.
2. Termos, Privacidade, página de preços com dados do vendedor, aceite no cadastro.
3. Gemini no plano pago e alerta de gasto.
4. Compra real de valor baixo, reembolso real, conferir o nome que aparece.
5. Abrir para o público.

## Não verificado

Consulta e estorno na API Orders; retenções e valor mínimo; texto da resolução do Pix Automático; formato exato do `x-signature`.
