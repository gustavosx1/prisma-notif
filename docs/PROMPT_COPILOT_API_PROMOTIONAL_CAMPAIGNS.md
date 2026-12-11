# Prompt para Copilot — campanhas promocionais segmentadas do Notification Studio

Este documento descreve a integração do painel Notification Studio com a API Spectrum. O backend já informou que persiste `audiences` como lista, mas **recusa qualquer lista que inclua `anonymous_devices` com HTTP 422**, pois ainda não há classificação segura dos dispositivos sem conta. Portanto, o painel só deve solicitar `registered_non_premium`; não habilite nem tente contornar a restrição de dispositivos anônimos. A audiência atual de `POST /notifications/admin/dispatches` permanece fixa e inalterada.

---

Você está no repositório da API Spectrum do Prisma News. Implemente o suporte server-side a campanhas promocionais segmentadas, mantendo segurança, privacidade e compatibilidade com os endpoints administrativos existentes.

## Antes de alterar

1. Inspecione o framework, os endpoints de notificações atuais, o guard compartilhado de autenticação/admin, o modelo de usuários/perfis, a fonte de verdade de status Premium, os registros de dispositivos/tokens, o worker Expo, persistência de dispatch, idempotência, migrations, CORS e testes.
2. Leia os prompts e contratos já existentes no repositório; siga os nomes reais de tabelas/colunas, estados, arquitetura de filas e deploy. Não suponha que existe um campo ou tabela com determinado nome.
3. Reutilize a validação de Supabase access token e o guard server-side `public.user_profiles.is_admin IS TRUE` existente. Nunca aceite identidade, `is_admin`, plano, lista de destinatários ou tokens informados pelo cliente.
4. **Não altere** o comportamento/audiência do endpoint editorial `POST /notifications/admin/dispatches`. A nova segmentação deve ser exclusiva do endpoint de campanhas abaixo.
5. Não aplique migration destrutiva, não faça deploy/restart em produção e não altere dados reais sem plano e autorização.

## Contrato novo chamado pelo frontend

### Consultar contagem de usuários

`GET /countnp`

O painel chama esta rota de forma assíncrona ao abrir o detalhamento da campanha, sem bloquear o carregamento inicial da página. Proteger exatamente como as demais rotas administrativas de notificações: exigir e validar `Authorization: Bearer <Supabase access token>`, extrair a identidade validada e confirmar `public.user_profiles.is_admin IS TRUE` no servidor antes da consulta. Retornar `401` para token ausente/inválido e `403` para usuário sem acesso; falhas do guard devem falhar fechadas. Contar, na fonte oficial de usuários e status Premium, contas registradas distintas. Os grupos Premium e sem Premium devem ser mutuamente exclusivos e cobrir todas as contas cadastradas. Não aceitar filtros definidos pelo cliente nem retornar dados pessoais.

Resposta `200`:

```json
{
  "non_premium_count": 123,
  "premium_count": 45
}
```

O painel exibe os dois valores e calcula o total cadastrado pela soma. A contagem sem Premium representa contas, não destinatários garantidos: elegibilidade de dispositivos ativos, opt-outs e tokens é aplicada separadamente pelo envio da campanha. Respostas devem ser `Cache-Control: no-store`; autenticação/autorização seguem os requisitos administrativos abaixo.

### Criar campanha

`POST /notifications/admin/campaigns`

Headers obrigatórios:

- `Authorization: Bearer <Supabase access token>`
- `Content-Type: application/json`
- `Idempotency-Key: <chave UUID ou identificador opaco com tamanho limitado>`

Body JSON estrito, sem campos adicionais:

```json
{
  "title": "🎁 Conheça o Prisma Premium",
  "body": "Experimente 7 dias grátis com o cupom BLACKPRISMA e conheça o Prisma Premium.",
  "audiences": ["registered_non_premium"]
}
```

`audiences` é uma lista obrigatória, não vazia e sem duplicatas. **O painel envia somente `registered_non_premium`.** Embora o schema reconheça o valor `anonymous_devices`, o backend recusa requests que o incluam, inclusive em campanhas combinadas. Mantenha esse bloqueio até existir uma forma confiável de classificar dispositivos sem conta.

- `registered_non_premium`: contas registradas elegíveis cujo status Premium **não esteja ativo** no momento da validação. É a única audiência habilitada na interface.
- `anonymous_devices`: indisponível; a API responde HTTP 422 quando esse valor é incluído. Não incluir tokens de usuários identificados, nem inferir anonimato apenas pela falta de assinatura.

`title` e `body` devem ser strings não vazias, sem espaços apenas, e respeitar os limites de caracteres efetivamente usados pelo worker/app (atualmente configuráveis na interface por `NEXT_PUBLIC_NOTIFICATION_TITLE_LIMIT` e `NEXT_PUBLIC_NOTIFICATION_BODY_LIMIT`; confirmar os limites reais antes de fixá-los). Retornar erros de validação no formato usual da API, sem prosseguir com dispatch em payload inválido.

Resposta aceita: HTTP `202` e JSON com `campaign_id` (ou `dispatch_id`, se esse for o identificador canônico já usado pela API), `state` inicial e, quando disponíveis, contagens `accepted_count`/`rejected_count` ou seus aliases já suportados pelo frontend. O estado inicial esperado pelo painel é `queued`.

Exemplo recomendado:

```json
{
  "campaign_id": "<id opaco>",
  "state": "queued",
  "accepted_count": 0,
  "rejected_count": 0,
  "receipts_status": "pending"
}
```

### Consultar campanha

`GET /notifications/admin/campaigns/{campaign_id}`

Proteger com o mesmo guard admin. Retornar apenas identificador, estado (`queued`, `sending`, `sent` ou `failed`), contagens agregadas aceitas/rejeitadas, estado/resumo agregado de receipts e erro público sanitizado, sem tokens, IDs individuais, mapa de recipients, perfil ou dados Premium.

## Requisitos obrigatórios de autorização e seleção

- Validar o bearer token Supabase criptograficamente usando o mecanismo confiável existente e consultar autorização administrativa no servidor antes de qualquer operação ou leitura. Ausente/inválido/expirado: `401`; usuário válido não-admin: `403`; falha técnica de autorização: fail closed.
- Determinar audiência somente no servidor. Nunca aceite IDs de usuários, arrays de tokens, filtros SQL, plano Premium ou `is_premium` fornecidos no body/query/header.
- Inspecionar o schema e a semântica real de Premium, cancelamento, expiração, período de tolerância e associação de token/dispositivo. Definir elegibilidade coerente com a regra atual do app; não criar tabela paralela nem definir como Premium alguém por metadado não confiável.
- Revalidar audiência e elegibilidade imediatamente antes do envio no worker, se a fila introduzir atraso, para reduzir envio a pessoas que fizeram upgrade ou registraram conta depois da criação. Não armazenar snapshots inseguros de tokens em payloads acessíveis ao painel.
- `registered_non_premium`: derivar usuários registrados do banco e filtrar quem não tem Premium ativo segundo a regra oficial do app. Selecionar somente dispositivos ativos associados a esses usuários e respeitar preferências de push/opt-out existentes.
- `anonymous_devices`: audiência bloqueada. Retornar HTTP 422 se solicitada até que o schema e as regras de privacidade permitam classificação confiável; não enviar para todos os dispositivos como fallback.
- A rota administrativa `GET /countnp` pode retornar apenas as contagens agregadas solicitadas (`non_premium_count` e `premium_count`); os endpoints de campanha/status não devem expor contagens Premium nem dados individuais.
- Nunca alterar o endpoint broadcast editorial existente para entender `audiences` ou aceitar segmentação enviada pelo cliente.

## Durabilidade, idempotência e operação

- Reutilizar o mecanismo durável de dispatch/worker e o formato de payload Expo/navegação já empregado pelo app. Se a arquitetura atual não puder expressar a audiência, adicionar um tipo de dispatch explícito e persistido; o worker deve resolver destinatários a partir da fonte confiável no servidor.
- Exigir `Idempotency-Key`, salvar de forma concorrente-safe e vincular a chave ao admin/rota e payload normalizado. Mesma chave + mesmo payload retorna campanha original sem duplicar envio; mesma chave + payload diferente retorna `409`.
- Preservar enqueue confiável (transação/outbox ou padrão já existente), rate limit por admin, auditoria sem segredos e erros HTTP consistentes (`401`, `403`, `404`, `409`, `422`, `429`). Não registrar access token nem tokens Expo.
- Aplicar CORS por allowlist exata existente, incluindo apenas domínios já aprovados do painel e localhost quando necessário. Permitir métodos/headers necessários; CORS não substitui autenticação.
- Status de aceitação do Expo não deve afirmar que a notificação foi exibida no aparelho.

## Testes exigidos

Use testes isolados com banco/serviços mockados ou fixtures, sem chamar Supabase/Expo de produção:

1. Sem bearer, inválido/expirado, projeto/issuer inesperado: `401`, sem enqueue.
2. Token válido sem `is_admin=true`, perfil ausente, flag false/NULL, erro/timeout do guard: `403` ou erro seguro fail-closed, sem enqueue.
3. Admin válido: payload com `registered_non_premium` aceito e status agregado consultável; payload contendo `anonymous_devices`, sozinho ou combinado, responde 422 sem enqueue.
4. Audiência inválida/campo adicional/título ou corpo vazio/excedendo limite: `422`, sem enqueue.
5. Não-admin não pode consultar status nem criar campanha.
6. `registered_non_premium` exclui Premium ativo, usuários sem dispositivo elegível, opt-outs e tokens inválidos; qualquer payload que inclua `anonymous_devices` é recusado por inteiro com 422, sem envio parcial ou fallback.
7. Upgrade para Premium, criação de conta ou opt-out ocorrido após criar dispatch mas antes do worker: revalidação impede envio incompatível, conforme regra do produto.
8. Repetição concorrente idempotente envia uma vez; chave igual com payload diferente dá `409`.
9. Auditoria/response/logs não contêm tokens, lista de destinatários, credenciais ou dados pessoais não necessários.
10. Worker mantém payload de navegação compatível com o app, receipts agregados, rate limit e CORS aprovado/rejeitado.

Execute os testes, lint, typecheck e build disponíveis. Se o schema real não permitir classificar uma das audiências com segurança, não invente uma regra nem faça envio amplo: documente os campos/decisões de produto que faltam e mantenha essa audiência bloqueada.

## Entrega

Informe arquivos alterados, rotas/contratos, modelos de dados e fonte real de status Premium/associação de dispositivo, testes executados, variáveis privadas apenas se realmente necessárias e limitações pendentes. Não declare produção pronta sem validar o guard, a segmentação em ambos os públicos, idempotência concorrente e o worker.
