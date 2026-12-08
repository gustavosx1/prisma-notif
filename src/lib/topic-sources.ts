export type TopicSource = { name: string; articleCount: number | null };

/** Accept the sources collection returned by the administrative coverage API. */
export function readTopicSources(payload: unknown): TopicSource[] {
  const rows = Array.isArray(payload) ? payload : payload && typeof payload === "object" ? (payload as Record<string, unknown>).sources : undefined;
  if (!Array.isArray(rows)) throw new Error("A API não retornou a lista de veículos deste tópico.");

  const sources = new Map<string, TopicSource>();
  for (const raw of rows) {
    const row = raw && typeof raw === "object" ? raw as Record<string, unknown> : null;
    const name = typeof raw === "string" ? raw.trim() : typeof row?.name === "string" ? row.name.trim() : "";
    if (!name) throw new Error("A API retornou um veículo sem nome.");
    const rawCount = row?.article_count;
    const count = typeof rawCount === "number" || typeof rawCount === "string" && rawCount.trim() ? Number(rawCount) : NaN;
    const articleCount = Number.isSafeInteger(count) && count >= 0 ? count : null;
    const key = name.toLocaleLowerCase("pt-BR");
    const existing = sources.get(key);
    // Duplicate source rows must not create duplicate outlets or inflate coverage.
    sources.set(key, { name: existing?.name ?? name, articleCount: existing?.articleCount == null ? articleCount : articleCount == null ? existing.articleCount : Math.max(existing.articleCount, articleCount) });
  }
  return [...sources.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}