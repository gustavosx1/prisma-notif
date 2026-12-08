# Veículos que cobriram um tópico

O frontend usa `GET /notifications/admin/topics/{topic_id}/sources`, com `Authorization: Bearer <access token>`, somente ao expandir “x artigos”. Este é um contrato novo proposto pelo painel: a implementação/disponibilidade da rota não pôde ser confirmada na API externa e não está incluída neste repositório.

## Contrato necessário na API Spectrum

- Reaproveitar a autenticação JWT e o guard administrativo dos demais endpoints de notificações. Não consultar tabelas privilegiadas diretamente no navegador.
- Validar o tópico e aplicar as mesmas regras de visibilidade da listagem administrativa.
- Buscar todos os artigos vinculados ao tópico, agrupar pelo identificador canônico do veículo e retornar a lista completa, sem paginação. Não inferir veículos a partir das contagens de espectro.
- Responder HTTP 200 com `{ "sources": [{ "name": "Agência Brasil", "article_count": 2 }, { "name": "Reuters", "article_count": 1 }] }`.
- `name` é obrigatório, não vazio. `article_count` é opcional; quando presente, deve ser inteiro não negativo. O contador geral de artigos permanece independente do número de veículos.
- Tópico sem veículos: `{ "sources": [] }`. Tópico inexistente/inacessível: 404. Sessão inválida: 401. Conta sem permissão: 403. Manter a configuração CORS do painel.
- Não retornar tokens, dados de destinatários ou credenciais de coleta.

O painel ordena a lista por nome e remove nomes repetidos sem somar contagens duplicadas. Erros de rede/HTTP e respostas inválidas exibem uma opção de nova tentativa; não são apresentados como lista vazia. Recolher e reabrir após sucesso não dispara nova consulta; desmontar o card cancela uma consulta pendente.

## Validação local

Testes do parser: `node --test src/lib/topic-sources.test.mjs` (Node.js com suporte nativo a TypeScript). Também executar lint, verificação TypeScript e build. Na integração, verificar que não há chamada antes da expansão, que a lista é navegável pelo teclado e que abrir a cobertura não seleciona um tópico nem dispara notificações.

Validação desta implementação: três testes automatizados do parser, lint, TypeScript e build aprovados. No navegador, com autenticação e API simuladas, foram verificados expansão por teclado, ordenação/deduplicação, recolhimento, reabertura sem nova consulta, seleção independente, estado vazio, erro HTTP com nova tentativa, tema escuro e viewport mobile de 390 px sem overflow horizontal. A integração com dados reais permanece pendente da disponibilidade do endpoint externo. O build sinalizou uma vulnerabilidade conhecida na versão instalada do Next.js; recomenda-se atualizar a dependência em uma alteração dedicada.