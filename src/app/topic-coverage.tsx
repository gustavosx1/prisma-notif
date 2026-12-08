"use client";

import { useId, useRef, useState, useEffect, type ReactNode } from "react";
import type { TopicSource } from "@/lib/topic-sources";

export function TopicCoverage({ articleCount, title, loadSources, children }: {
  articleCount: number;
  title: string;
  loadSources: (signal: AbortSignal) => Promise<TopicSource[]>;
  children: ReactNode;
}) {
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  const [sources, setSources] = useState<TopicSource[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => { request.current?.abort(); }, []);

  async function load() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const result = await loadSources(controller.signal);
      if (!controller.signal.aborted) setSources(result);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível carregar os veículos.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      if (request.current === controller) request.current = null;
    }
  }

  function toggle() {
    setExpanded(!expanded);
    if (!expanded && sources === null) void load();
  }

  return <>
    <div className="topic-footer">
      <button type="button" className="article-count coverage-toggle" aria-expanded={expanded} aria-controls={panelId} aria-label={`${articleCount} ${articleCount === 1 ? "artigo" : "artigos"}: ${expanded ? "ocultar" : "mostrar"} veículos que cobriram ${title}`} onClick={toggle}>
        <span className="article-dot" aria-hidden="true" />
        {articleCount} {articleCount === 1 ? "artigo" : "artigos"}
        <svg className="coverage-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {children}
    </div>
    <section id={panelId} className="topic-coverage" aria-label={`Veículos que cobriram ${title}`} hidden={!expanded} aria-busy={loading}>
      <h4>Veículos que cobriram</h4>
      {loading && <p className="coverage-status" role="status"><span className="small-spinner" /> Carregando veículos…</p>}
      {error && <div className="coverage-error" role="alert"><p>{error}</p><button type="button" className="text-button" onClick={() => void load()}>Tentar novamente</button></div>}
      {!loading && !error && sources?.length === 0 && <p className="coverage-status">Nenhum veículo informado para este tópico.</p>}
      {!loading && !error && sources && sources.length > 0 && <>
        <ul className="coverage-list">{sources.map((source) => <li key={source.id}><span>{source.name}</span><span className="coverage-source-count">{source.articleCount} {source.articleCount === 1 ? "artigo" : "artigos"}</span></li>)}</ul>
        <p className="coverage-status">Veículos dos artigos disponíveis no detalhe. As contagens podem diferir do total do tópico.</p>
      </>}
    </section>
  </>;
}