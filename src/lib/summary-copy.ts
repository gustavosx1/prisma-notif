const OPENINGS = [
  "📰 A notícia não termina na manchete. Compare no Prisma News.",
  "🗞️ Uma notícia, diferentes perspectivas. Veja no Prisma News.",
  "📰 Vá além da manchete. Acesse o Prisma News.",
  "🗞️ Leia a notícia por outros ângulos no Prisma News.",
  "📰 Compare perspectivas no Prisma News.",
  "🗞️ Acompanhe a notícia no Prisma News. Baixe pelo link da bio.",
  "📰 Mais contexto para a notícia. Acesse o Prisma News.",
  "🗞️ Sua próxima leitura começa no Prisma News.",
];

export function createSummaryCopy(summary: string, footer: string, hashtags: string, previousOpening: string | null) {
  const choices = OPENINGS.filter((opening) => opening !== previousOpening);
  const opening = choices[Math.floor(Math.random() * choices.length)];
  return { opening, text: `${opening}\n\n${summary}\n\n${footer}\n\n${hashtags}` };
}
