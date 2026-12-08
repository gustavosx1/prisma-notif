# Veículos que cobriram um tópico

O frontend usa o endpoint existente `GET /feed/topics/{topic_id}`, com `Authorization: Bearer <JWT do Supabase>`, somente ao expandir “x artigos”. O prefixo real é `/feed`. A listagem administrativa continua usando `/notifications/admin/topics`; o endpoint proposto anteriormente `/notifications/admin/topics/{topic_id}/sources` não é utilizado nem necessário.

## Extração dos veículos

O detalhe retorna diretamente os grupos `articles_left`, `articles_center_left`, `articles_center`, `articles_center_right` e `articles_right`. Cada artigo contém `id` e `outlet: { id, name, political_score, outlet_logo }`.

- Reunir os cinco grupos, deduplicar artigos por `article.id`, agrupar veículos por `article.outlet.id` e ordenar por nome em português. Veículos diferentes com o mesmo nome continuam separados.
- Contar artigos únicos retornados por veículo, sem confundir o total de artigos do card com a quantidade de veículos.
- Não usar `blindspot`, contagens políticas ou `official_source.sources` para inferir veículos. Fontes oficiais são URLs, não veículos jornalísticos.
- O backend omite artigos sem veículo encontrado ou sem `political_score`; portanto, a cobertura disponível pode diferir de `article_count`. A interface informa essa limitação.
- Exigir os cinco grupos em formato de lista; artigos sem ID ou veículo válido produzem erro, não uma cobertura silenciosamente incompleta. Todos os grupos vazios resultam em estado vazio.
- Não usar `/feed/topicsfree/{topic_id}` como fallback. Essa rota limita artigos por grupo e não representa toda a cobertura. Payloads contendo `paywall` são recusados para evitar apresentar uma prévia como cobertura completa.

## Acesso e erros

O endpoint de detalhe exige JWT e **assinatura ativa**. A flag administrativa do painel não substitui essa exigência. HTTP 403 exibe uma mensagem específica sobre assinatura, sem deslogar a conta ou bloquear o painel. Se contas administrativas precisarem acessar a cobertura sem assinatura, essa permissão deve ser implementada explicitamente no backend; o frontend não contorna a autorização.

HTTP 401 mantém o comportamento de sessão expirada do painel. Demais erros HTTP, falhas de rede e respostas inválidas oferecem nova tentativa. Os handlers do backend podem retornar erro do PostgREST em vez de 404 para um ID inexistente; a interface não depende de um status específico para esse caso.

Recolher/reabrir após sucesso não dispara nova consulta; desmontar o card cancela uma consulta pendente. Nenhuma consulta ocorre antes da primeira abertura. O botão Selecionar permanece independente da expansão da cobertura.

## Validação local

Executar `node --test src/lib/topic-sources.test.mjs` com Node.js com suporte nativo a TypeScript, lint, verificação TypeScript e build.

O parser cobre os cinco grupos, ordenação, agrupamento por ID, veículos homônimos, artigos duplicados, variações de nome, grupos vazios, exclusão de fontes oficiais, respostas incompletas e rejeição de prévias públicas. A integração no navegador deve verificar a rota real com JWT, ausência de consulta antecipada, reabertura sem nova consulta, estados de vazio/erro, HTTP 403 específico, retry, teclado, tema escuro e mobile. Testes com API simulada não substituem a validação contra a API real com assinatura ativa.

Validação executada: oito testes do parser, lint, TypeScript e build aprovados. No navegador, com API simulada, foram conferidos `/feed/topics/{topic_id}` com Bearer JWT, ausência de carregamento antecipado, agrupamento dos cinco grupos, preservação de veículos homônimos, artigos repetidos, reabertura sem nova consulta, estado vazio, HTTP 403 com mensagem de assinatura e nova tentativa bem-sucedida. Nenhuma notificação real foi enviada. O build advertiu sobre uma vulnerabilidade conhecida na versão instalada do Next.js; recomenda-se atualização em alteração dedicada.