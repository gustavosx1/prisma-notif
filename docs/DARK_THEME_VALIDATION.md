# Revisão de contraste do modo escuro

## Escopo

As correções ficam restritas a `.dashboard-shell[data-theme="dark"]`, mantendo as cores do tema claro:

- Frase motivacional: texto, legenda, aspas e indicadores de progresso.
- Tópicos: título, resumo, data, ler mais, régua e exportação, cópia, seleção, lista de veículos, estado vazio, carregamento, erros e nova tentativa.
- Revisão editorial e campanha: cabeçalhos, resumo, metadados, labels, contadores, inputs, campo somente leitura, sugestões, notas de audiência/imagem, avisos e botões.
- Acompanhamento do envio: fila, etapas pendentes/concluídas/falhas, contagens, receipts, mensagens de erro, disclaimer e atualização automática.
- Controles: cores de borda, foco, hover, seleção, desabilitado e indicadores de carregamento; sem depender apenas de opacidade para comunicar indisponibilidade.

## Validação executada

No app compilado, com autenticação e API simuladas, foram inspecionadas as cores computadas de texto e fundo, considerando composição de fundos transparentes nos ancestrais. A razão de contraste foi calculada pela luminância relativa sRGB, com referência de 4,5:1 para texto normal e 3:1 para texto grande.

- Desktop 1440 × 1000: dashboard, cobertura expandida, erro de assinatura, revisão de envio normal, erro de solicitação, fila, falha, sucesso e composer promocional sem falhas de contraste textual nas amostras verificadas. A menor razão encontrada foi 5,39:1.
- Mobile 390 × 844: tópicos, revisão editorial e composer promocional sem falhas textuais nem overflow horizontal; menor razão encontrada de 5,73:1.
- Verificados clique e teclado na cobertura, reabertura em cache, hover em controle, botão desabilitado e alternância de tema. O card claro manteve fundo branco e título escuro após a alternância.
- Revisão visual do modal de envio e execução de lint, verificação TypeScript e build.

Os testes interceptaram todas as chamadas de envio usadas na validação. Nenhum push real foi disparado. A medição de texto não é uma certificação completa WCAG: ícones, percepção de cores, tecnologias assistivas e todos os possíveis dados reais requerem auditoria adicional.