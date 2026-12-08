export type TopicSource = { id: string; name: string; articleCount: number };

const ARTICLE_GROUPS = ["articles_left", "articles_center_left", "articles_center", "articles_center_right", "articles_right"] as const;

/** Aggregate outlets from the complete, authenticated /feed/topics/{id} detail. */
export function readTopicSources(payload: unknown): TopicSource[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("A API não retornou o detalhe deste tópico.");
  const detail = payload as Record<string, unknown>;
  if ("paywall" in detail) throw new Error("A API retornou apenas uma prévia. Consulte o detalhe completo para ver os veículos.");
  if (!ARTICLE_GROUPS.every((group) => Array.isArray(detail[group]))) throw new Error("A API não retornou todos os grupos de artigos deste tópico.");

  const sources = new Map<string, TopicSource>();
  const seenArticles = new Set<string>();
  for (const group of ARTICLE_GROUPS) {
    for (const raw of detail[group] as unknown[]) {
      const article = raw && typeof raw === "object" ? raw as Record<string, unknown> : null;
      const outlet = article?.outlet && typeof article.outlet === "object" ? article.outlet as Record<string, unknown> : null;
      const articleId = typeof article?.id === "string" ? article.id.trim() : "";
      const id = typeof outlet?.id === "string" ? outlet.id.trim() : "";
      const name = typeof outlet?.name === "string" ? outlet.name.trim() : "";
      if (!articleId || !id || !name) throw new Error("A API retornou um artigo sem identificação ou veículo válido.");
      if (seenArticles.has(articleId)) continue;
      seenArticles.add(articleId);
      const existing = sources.get(id);
      sources.set(id, { id, name: existing?.name ?? name, articleCount: (existing?.articleCount ?? 0) + 1 });
    }
  }
  return [...sources.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id));
}