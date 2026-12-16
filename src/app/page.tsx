"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import prismaLogo from "../../assets/logo.png";
import gustaPhoto from "../../assets/foto-gusta.png";
import type { Session } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { readTopicSources } from "@/lib/topic-sources";
import { createSummaryCopy } from "@/lib/summary-copy";
import { TopicCoverage } from "./topic-coverage";

type SpectrumCounts = { left: number; center: number; right: number };
type Topic = { id: string; title: string; summary: string; publishedAt: string | null; articleCount: number; spectrumCounts: SpectrumCounts | null };
type TopicCacheEntry = { topics: Topic[]; page: number; totalPages: number; total: number; cachedAt: number };
type ImageEntityType = "public_figure" | "institution" | "topic";
type ImageAsset = { id: string; displayName: string; imageUrl: string; entityKey: string; attribution: string | null; licenseName: string };
type ImageCacheEntry = { assets: ImageAsset[]; cachedAt: number };
type DispatchStatus = { id: string; state: string; accepted: number | null; rejected: number | null; receipts: string | null; error: string | null };
type DispatchRequest = { topicId: string; title: string; body: string; idempotencyKey: string };
type CampaignAudience = "registered_non_premium";
type CampaignAudienceCounts = { nonPremium: number; premium: number; total: number };
type CampaignRequest = { title: string; body: string; audiences: CampaignAudience[]; idempotencyKey: string };
type Theme = "light" | "dark";
type AdminAccess = "checking" | "allowed" | "denied" | "error";
class ApiRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiRequestError";
  }
}
const PAGE_SIZE = 25;
const SUMMARY_PREVIEW_LIMIT = 100;
const IMAGE_CACHE_TTL_MS = 2 * 60 * 1000;
const TOPIC_CACHE_TTL_MS = 2 * 60 * 1000;
const TOPIC_CACHE_STORAGE_PREFIX = "prisma-notif:topics:v1:";
const SUMMARY_COPY_FOOTER = "♦️Via Prisma News - Baixe agora no link da bio";
const MAX_TOPIC_HASHTAGS = 4;
const HASHTAG_STOP_WORDS = new Set([
  "a", "ao", "aos", "as", "com", "como", "da", "das", "de", "do", "dos", "e", "em", "entre", "mais", "mas", "na", "nas", "no", "nos", "o", "os", "ou", "para", "pela", "pelas", "pelo", "pelos", "por", "que", "se", "sem", "sob", "sobre", "um", "uma", "umas", "uns",
  "agora", "ainda", "apos", "ate", "contra", "depois", "durante", "este", "esta", "isso", "isto", "ja", "mesmo", "muito", "nao", "novo", "nova", "porque", "qual", "quando", "seu", "sua", "seus", "suas", "tambem", "todo", "toda", "todos", "todas", "vai", "vem",
]);
const HASHTAG_HEADLINE_VERBS = new Set([
  "abre", "abrem", "abriu", "acaba", "acabam", "acabou", "acusa", "acusam", "acusou", "afirma", "afirmam", "afirmou", "anuncia", "anunciam", "anunciou", "anunciaram", "aponta", "apontam", "apontou", "apresenta", "apresentam", "apresentou", "aprova", "aprovam", "aprovou", "atinge", "atingem", "atingiu", "aumenta", "aumentam", "aumentou", "avalia", "avaliam", "avaliou", "cai", "caem", "caiu", "chama", "chamam", "chamou", "cobra", "cobram", "cobrou", "começa", "começam", "começou", "confirma", "confirmam", "confirmou", "consegue", "conseguem", "conseguiu", "defende", "defendem", "defendeu", "deixa", "deixam", "deixou", "demite", "demitem", "demitiu", "diz", "dizem", "disse", "divulga", "divulgam", "divulgou", "deve", "devem", "é", "era", "eram", "está", "estão", "faz", "fazem", "fecha", "fecham", "fechou", "fica", "ficam", "ficou", "ganha", "ganham", "ganhou", "impede", "impedem", "impediu", "inicia", "iniciam", "iniciou", "lança", "lançam", "lançou", "leva", "levam", "levou", "libera", "liberam", "liberou", "mantém", "mantêm", "marca", "marcam", "marcou", "muda", "mudam", "mudou", "nega", "negam", "negou", "oferece", "oferecem", "ofereceu", "pede", "pedem", "pediu", "perde", "perdem", "perdeu", "pode", "podem", "prevê", "preveem", "previu", "propõe", "propõem", "propôs", "recebe", "recebem", "recebeu", "reduz", "reduzem", "reduziu", "registra", "registram", "registrou", "rejeita", "rejeitam", "rejeitou", "revela", "revelam", "revelou", "sanciona", "sancionam", "sancionou", "será", "serão", "são", "tem", "têm", "terá", "terão", "torna", "tornam", "tornou", "traz", "trazem", "trouxe", "vem", "vêm", "volta", "voltam", "voltou",
].map((word) => word.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR")));
const HASHTAG_INTRODUCTIONS = new Set(["apos", "antes", "depois", "durante", "em", "no", "na", "nos", "nas", "segundo", "conforme"]);
const TITLE_LIMIT = Number(process.env.NEXT_PUBLIC_NOTIFICATION_TITLE_LIMIT ?? 120);
const BODY_LIMIT = Number(process.env.NEXT_PUBLIC_NOTIFICATION_BODY_LIMIT ?? 240);
const TERMINAL_STATES = new Set(["sent", "failed"]);
const IMAGE_CATEGORIES: { id: ImageEntityType; label: string }[] = [
  { id: "public_figure", label: "Figuras públicas" },
  { id: "institution", label: "Instituições" },
  { id: "topic", label: "Temas" },
];
const SPECTRUM_SEGMENTS = [
  { key: "left", label: "Esquerda", color: "#dc2626" },
  { key: "center", label: "Centro", color: "#8b95a5" },
  { key: "right", label: "Direita", color: "#2563eb" },
] as const;
function createTopicHashtags(title: string, summary: string): string {
  const normalizeWord = (word: string) => word.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
  const titleWords = title.match(/[\p{L}\p{N}]+/gu) ?? [];
  const firstClause = title.split(/[,;:]/, 2);
  const firstClauseLead = normalizeWord(firstClause[0].match(/[\p{L}\p{N}]+/u)?.[0] ?? "");
  const topicTitleWords = firstClause.length > 1 && HASHTAG_INTRODUCTIONS.has(firstClauseLead)
    ? firstClause[1].match(/[\p{L}\p{N}]+/gu) ?? []
    : titleWords;
  const predicateIndex = topicTitleWords.findIndex((word) => HASHTAG_HEADLINE_VERBS.has(normalizeWord(word)));
  const subjectWords = predicateIndex > 0 ? topicTitleWords.slice(0, predicateIndex) : [];
  const remainingTitleWords = titleWords.filter((word) => !HASHTAG_HEADLINE_VERBS.has(normalizeWord(word)));
  const words = [...subjectWords, ...remainingTitleWords, ...(summary.match(/[\p{L}\p{N}]+/gu) ?? [])];
  const seen = new Set<string>();
  const hashtags: string[] = [];

  for (const word of words) {
    const normalized = normalizeWord(word);
    if (normalized.length < 3 || HASHTAG_STOP_WORDS.has(normalized) || HASHTAG_INTRODUCTIONS.has(normalized) || HASHTAG_HEADLINE_VERBS.has(normalized) || seen.has(normalized)) continue;
    seen.add(normalized);
    hashtags.push(`#${word.toLocaleLowerCase("pt-BR")}`);
    if (hashtags.length === MAX_TOPIC_HASHTAGS) break;
  }

  return hashtags.length ? hashtags.join(" ") : "#noticias";
}
function readNonNegativeCount(value: unknown): number {
  const count = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : 0;
  return Number.isFinite(count) && count > 0 ? count : 0;
}
function readSpectrumCounts(spectrum: unknown, blindspot: unknown): SpectrumCounts | null {
  if (spectrum && typeof spectrum === "object" && !Array.isArray(spectrum)) {
    const counts = spectrum as Record<string, unknown>;
    const keys = ["left", "center_left", "center", "center_right", "right"];
    if (keys.some((key) => key in counts)) {
      return {
        left: readNonNegativeCount(counts.left) + readNonNegativeCount(counts.center_left),
        center: readNonNegativeCount(counts.center),
        right: readNonNegativeCount(counts.center_right) + readNonNegativeCount(counts.right),
      };
    }
  }
  if (blindspot && typeof blindspot === "object" && !Array.isArray(blindspot)) {
    const counts = blindspot as Record<string, unknown>;
    if (["left", "center", "right"].some((key) => key in counts)) {
      return { left: readNonNegativeCount(counts.left), center: readNonNegativeCount(counts.center), right: readNonNegativeCount(counts.right) };
    }
  }
  return null;
}
function TopicSummary({ summary }: { summary: string }) {
  const [expanded, setExpanded] = useState(false);
  const characters = Array.from(summary);
  const hasMore = characters.length > SUMMARY_PREVIEW_LIMIT;
  const preview = hasMore ? `${characters.slice(0, SUMMARY_PREVIEW_LIMIT - 1).join("").trimEnd()}…` : summary;

  return <>
    <p className="topic-summary">{expanded || !hasMore ? summary : preview}</p>
    {hasMore && <button type="button" className="topic-summary-more" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{expanded ? "Ler menos" : "Ler mais..."}</button>}
  </>;
}
function SpectrumRuler({ title, counts }: { title: string; counts: SpectrumCounts }) {
  const [exportState, setExportState] = useState<"idle" | "saved" | "error">("idle");
  const total = counts.left + counts.center + counts.right;
  if (!total) return null;

  async function exportPng() {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 280;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas indisponível");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#202a28";
      context.font = "600 32px Arial, sans-serif";
      context.fillText("Régua de espectro", 64, 62);
      context.fillStyle = "#58645e";
      context.font = "24px Arial, sans-serif";
      const maxTitleWidth = canvas.width - 128;
      let titleLine = "";
      let titleY = 104;
      for (const word of title.split(/\s+/)) {
        const candidate = titleLine ? `${titleLine} ${word}` : word;
        if (titleLine && context.measureText(candidate).width > maxTitleWidth) {
          context.fillText(titleLine, 64, titleY);
          titleY += 30;
          titleLine = word;
          if (titleY > 134) break;
        } else {
          titleLine = candidate;
        }
      }
      if (titleLine && titleY <= 134) context.fillText(titleLine, 64, titleY);

      const barX = 64;
      const barY = 150;
      const barWidth = canvas.width - 128;
      const barHeight = 28;
      context.save();
      context.beginPath();
      context.roundRect(barX, barY, barWidth, barHeight, barHeight / 2);
      context.clip();
      let currentX = barX;
      for (const segment of SPECTRUM_SEGMENTS) {
        const width = (counts[segment.key] / total) * barWidth;
        if (width > 0) {
          context.fillStyle = segment.color;
          context.fillRect(currentX, barY, width, barHeight);
        }
        currentX += width;
      }
      context.restore();

      const colWidth = barWidth / SPECTRUM_SEGMENTS.length;
      context.font = "600 21px Arial, sans-serif";
      SPECTRUM_SEGMENTS.forEach((segment, index) => {
        const x = barX + index * colWidth;
        context.fillStyle = segment.color;
        context.beginPath();
        context.arc(x + 8, 220, 7, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = "#202a28";
        context.fillText(`${segment.label}: ${counts[segment.key]}`, x + 25, 227);
      });

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Não foi possível gerar a imagem");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeTitle = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "topico";
      link.href = url;
      link.download = `regua-espectro-${safeTitle}.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportState("saved");
      window.setTimeout(() => setExportState("idle"), 1800);
    } catch {
      setExportState("error");
      window.setTimeout(() => setExportState("idle"), 2500);
    }
  }

  return <section className="spectrum-ruler" aria-label={`Espectro da cobertura: ${total} artigos`}>
    <div className="spectrum-track" role="img" aria-label={SPECTRUM_SEGMENTS.map((segment) => `${segment.label}: ${counts[segment.key]}`).join(", ")}>
      {SPECTRUM_SEGMENTS.map((segment) => counts[segment.key] > 0 && <span key={segment.key} className="spectrum-track-segment" style={{ flexGrow: counts[segment.key], backgroundColor: segment.color }} />)}
    </div>
    <div className="spectrum-labels">{SPECTRUM_SEGMENTS.map((segment) => <span key={segment.key} className="spectrum-label"><i style={{ backgroundColor: segment.color }} />{segment.label} · {counts[segment.key]}</span>)}</div>
    <button type="button" className="spectrum-export" onClick={() => void exportPng()} aria-label={`Exportar régua de espectro de ${title} como PNG`}>
      {exportState === "saved" ? "PNG salvo" : exportState === "error" ? "Falha ao exportar" : "↓ Exportar PNG"}
    </button>
  </section>;
}
const MOTIVATIONAL_QUOTES = [
  "Cada grande conquista começa com a decisão de tentar.",
  "Seu trabalho de hoje constrói as oportunidades de amanhã.",
  "Consistência transforma pequenos passos em grandes resultados.",
  "Confie no processo: progresso também é vitória.",
  "Você é capaz de mais do que imagina.",
  "Grandes ideias ganham força quando colocadas em prática.",
  "Aprender no caminho também faz parte da chegada.",
  "Um passo de cada vez ainda é avanço.",
  "Seu esforço de hoje é o orgulho de amanhã.",
  "Continue: a próxima tentativa pode mudar tudo.",
];
const TITLE_SUGGESTIONS = [
  "🔎 Saiba mais",
  "📰 Veja onde divergem",
  "📊 Compare os espectros",
  "🔎 Descubra os contrastes",
  "🗞️ O que divide opiniões",
  "🎙️ Ouça os dois lados",
  "📊 Quem vê diferente?",
  "📰 Entenda o contraste",
  "🔎 Explore os espectros",
  "🗞️ Visões em perspectiva",
  "📑 O debate, em foco",
  "📌 Veja o que muda agora",
  "💡 O que você precisa saber",
  "📰 Acompanhe essa história",
  "🔎 Entenda os fatos",
];
const PROMO_TITLE_SUGGESTIONS = [
  "🎁 Conheça o Prisma Premium",
  "✨ Experimente o Premium",
  "📰 Leia com mais contexto",
  "🔎 Descubra o Prisma Premium",
  "📚 Acesse sua experiência completa",
];
const PROMO_COUPONS = ["KREPE", "MUNDI"] as const;
const PROMO_BODY_TEMPLATES = [
  { label: "KREPE + MUNDI", body: "Use o cupom KREPE ou MUNDI e ganhe 7 dias grátis de assinatura Prisma Premium." },
  { label: "Cupom KREPE", body: "Ative 7 dias grátis de assinatura Prisma Premium com o cupom KREPE." },
  { label: "Cupom MUNDI", body: "Ative 7 dias grátis de assinatura Prisma Premium com o cupom MUNDI." },
];

function apiBaseUrl() { return (process.env.NEXT_PUBLIC_SPECTRUM_API_URL ?? "").replace(/\/$/, ""); }
function numberOrNull(value: unknown) { const number = Number(value); return Number.isFinite(number) ? number : null; }
function readTopicPage(payload: Record<string, unknown>, requestedPage: number) {
  const meta = (payload.pagination ?? payload.meta ?? {}) as Record<string, unknown>;
  const rows = [payload.topics, payload.items, payload.results, payload.data].find(Array.isArray) as unknown[] | undefined;
  const topics: Topic[] = (rows ?? []).map((raw) => {
    const row = raw as Record<string, unknown>;
    return { id: String(row.id ?? row.topic_id ?? ""), title: String(row.canonical_title ?? row.title ?? "Sem título"), summary: String(row.summary ?? row.short_summary ?? row.description ?? ""), publishedAt: (row.created_at ?? row.createdAt ?? row.published_at ?? row.publishedAt ?? row.date ?? null) as string | null, articleCount: Number(row.article_count ?? row.articles_count ?? row.articleCount ?? 0), spectrumCounts: readSpectrumCounts(row.spectrum_counts ?? row.spectrumCounts, row.blindspot) };
  }).filter((topic) => topic.id);
  const total = Number(meta.total ?? meta.total_items ?? payload.total ?? topics.length);
  const pageSize = Number(meta.page_size ?? meta.per_page ?? payload.page_size ?? PAGE_SIZE);
  return { topics, page: Number(meta.page ?? payload.page ?? requestedPage), totalPages: Number(meta.total_pages ?? meta.pages ?? payload.total_pages ?? Math.max(1, Math.ceil(total / pageSize))), total };
}
function topicCacheKey(userId: string, page: number, search: string) {
  return `${TOPIC_CACHE_STORAGE_PREFIX}${encodeURIComponent(userId)}:${page}:${encodeURIComponent(search)}`;
}
function readTopicCache(userId: string, page: number, search: string): TopicCacheEntry | null {
  if (typeof window === "undefined") return null;
  const key = topicCacheKey(userId, page, search);
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const entry = JSON.parse(raw) as TopicCacheEntry;
    if (!Array.isArray(entry.topics) || !Number.isFinite(entry.cachedAt) || Date.now() - entry.cachedAt >= TOPIC_CACHE_TTL_MS) {
      window.sessionStorage.removeItem(key);
      return null;
    }
    return entry;
  } catch {
    try { window.sessionStorage.removeItem(key); } catch { /* storage indisponível */ }
    return null;
  }
}
function writeTopicCache(userId: string, page: number, search: string, result: Omit<TopicCacheEntry, "cachedAt">) {
  if (typeof window === "undefined") return;
  const key = topicCacheKey(userId, page, search);
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ ...result, cachedAt: Date.now() } satisfies TopicCacheEntry));
  } catch {
    // O cache é opcional; a tela continua usando os dados em memória.
  }
}
function clearTopicCache(userId?: string) {
  if (typeof window === "undefined") return;
  try {
    const keys = Array.from({ length: window.sessionStorage.length }, (_, index) => window.sessionStorage.key(index)).filter((key): key is string => key !== null && key.startsWith(TOPIC_CACHE_STORAGE_PREFIX) && (!userId || key.startsWith(`${TOPIC_CACHE_STORAGE_PREFIX}${encodeURIComponent(userId)}:`)));
    keys.forEach((key) => window.sessionStorage.removeItem(key));
  } catch {
    // O cache é opcional; falhas de storage não devem afetar o logout.
  }
}
function readImageAssets(payload: unknown): ImageAsset[] {
  function findRows(value: unknown, depth = 0): unknown[] {
    if (Array.isArray(value)) return value;
    if (!value || typeof value !== "object" || depth >= 3) return [];
    const object = value as Record<string, unknown>;
    for (const key of ["assets", "images", "items", "results", "data"]) {
      const candidate = object[key];
      if (Array.isArray(candidate)) return candidate;
      const nested = findRows(candidate, depth + 1);
      if (nested.length) return nested;
    }
    return [];
  }
  return findRows(payload).map((raw) => {
    const row = raw as Record<string, unknown>;
    return {
      id: String(row.id ?? row.entity_key ?? row.image_url ?? row.imageUrl ?? ""),
      displayName: String(row.display_name ?? row.displayName ?? row.entity_key ?? row.name ?? "Imagem sem nome"),
      imageUrl: String(row.image_url ?? row.imageUrl ?? ""),
      entityKey: String(row.entity_key ?? row.entityKey ?? ""),
      attribution: row.attribution ? String(row.attribution) : null,
      licenseName: String(row.license_name ?? row.licenseName ?? "Licença não informada"),
    };
  }).filter((asset) => asset.imageUrl);
}
function readDispatchStatus(payload: Record<string, unknown>): DispatchStatus {
  const receipts = payload.receipts_status ?? payload.receipt_status ?? payload.receipts;
  return { id: String(payload.campaign_id ?? payload.dispatch_id ?? payload.id ?? ""), state: String(payload.state ?? payload.status ?? "queued").toLowerCase(), accepted: numberOrNull(payload.accepted_count ?? payload.accepted), rejected: numberOrNull(payload.rejected_count ?? payload.rejected), receipts: typeof receipts === "string" ? receipts : receipts && typeof receipts === "object" ? String((receipts as Record<string, unknown>).status ?? "processing") : null, error: payload.error ? String(payload.error) : null };
}
function readCampaignAudienceCounts(payload: unknown): CampaignAudienceCounts {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("A API não retornou as contagens de usuários.");
  const counts = payload as Record<string, unknown>;
  const readCount = (value: unknown) => typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  const nonPremium = readCount(counts.non_premium_count);
  const premium = readCount(counts.premium_count);
  const total = nonPremium + premium;
  if (!Number.isSafeInteger(nonPremium) || nonPremium < 0 || !Number.isSafeInteger(premium) || premium < 0 || !Number.isSafeInteger(total)) {
    throw new Error("A API retornou contagens inválidas de usuários.");
  }
  return { nonPremium, premium, total };
}
async function apiFetch(path: string, session: Session, init: RequestInit = {}, forbiddenMessage = "Acesso não autorizado. Esta conta não está habilitada para o painel.") {
  const base = apiBaseUrl();
  if (!base) throw new Error("Configure NEXT_PUBLIC_SPECTRUM_API_URL para conectar à API.");
  const response = await fetch(`${base}${path}`, { ...init, headers: { Authorization: `Bearer ${session.access_token}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers }, cache: "no-store" });
  if (response.status === 401) {
    await getSupabaseBrowserClient().auth.signOut();
    throw new Error("Sessão expirada. Entre novamente para continuar.");
  }
  if (response.status === 403) throw new Error(forbiddenMessage);
  if (!response.ok) {
    let detail = `A API respondeu com HTTP ${response.status}.`;
    try { const error = await response.json() as Record<string, unknown>; detail = String(error.detail ?? error.message ?? detail); } catch { /* resposta sem JSON */ }
    throw new ApiRequestError(detail, response.status);
  }
  return response;
}
function formatDate(value: string | null) {
  if (!value) return "Data não informada";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const elapsed = Math.abs(Date.now() - date.getTime());
  const minutes = Math.max(1, Math.floor(elapsed / 60_000));
  const amount = minutes < 60 ? minutes : minutes < 1_440 ? Math.floor(minutes / 60) : Math.floor(minutes / 1_440);
  const unit: Intl.RelativeTimeFormatUnit = minutes < 60 ? "minute" : minutes < 1_440 ? "hour" : "day";
  const relativeAmount = date.getTime() > Date.now() ? amount : -amount;
  return new Intl.RelativeTimeFormat("pt-BR", { numeric: "always" }).format(relativeAmount, unit);
}
function Icon({ name, size = 18 }: { name: "spark" | "search" | "arrow" | "bell" | "logout" | "close" | "check" | "refresh" | "copy" | "sun" | "moon" | "plus"; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  const paths = {
    spark: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" /><path d="m19 14 1 2.5 2.5 1-2.5 1L19 21l-1-2.5-2.5-1 2.5-1 1-2.5Z" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>,
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    logout: <><path d="M10 17l5-5-5-5" /><path d="M15 12H3" /><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></>,
    refresh: <><path d="M20 7v5h-5" /><path d="M4 17v-5h5" /><path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3" /></>,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></>,
    moon: <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z" />,
    plus: <><path d="M12 5v14M5 12h14" /></>,
  };
  return <svg {...common}>{paths[name]}</svg>;
}
function Brand() { return <div className="brand"><Image src={prismaLogo} alt="" width={40} height={40} priority className="brand-logo-image" /><span>prisma<span className="brand-light">news</span><small>NOTIFICATION STUDIO</small></span></div>; }

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [adminAccess, setAdminAccess] = useState<AdminAccess>("checking");
  const [adminCheckAttempt, setAdminCheckAttempt] = useState(0);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [theme, setTheme] = useState<Theme>("light");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [authError, setAuthError] = useState(""); const [authBusy, setAuthBusy] = useState(false);
  const [topics, setTopics] = useState<Topic[]>([]); const [page, setPage] = useState(1); const [totalPages, setTotalPages] = useState(1); const [totalTopics, setTotalTopics] = useState(0);
  const [copiedTopicField, setCopiedTopicField] = useState<string | null>(null); const [copyTopicError, setCopyTopicError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<"notifications" | "images">("notifications");
  const [imageCategory, setImageCategory] = useState<ImageEntityType>("public_figure");
  const [imageSearch, setImageSearch] = useState("");
  const [imageRefresh, setImageRefresh] = useState(0);
  const [imageAssets, setImageAssets] = useState<ImageAsset[]>([]); const [loadingImages, setLoadingImages] = useState(false); const [imagesError, setImagesError] = useState(""); const [copiedImageId, setCopiedImageId] = useState<string | null>(null);
  const [query, setQuery] = useState(""); const [activeQuery, setActiveQuery] = useState(""); const [loadingTopics, setLoadingTopics] = useState(false); const [topicsError, setTopicsError] = useState("");
  const [selected, setSelected] = useState<Topic | null>(null); const [editedTitle, setEditedTitle] = useState(""); const [editedBody, setEditedBody] = useState("");
  const [dispatchRequest, setDispatchRequest] = useState<DispatchRequest | null>(null); const [dispatchBusy, setDispatchBusy] = useState(false); const [dispatchStatus, setDispatchStatus] = useState<DispatchStatus | null>(null); const [dispatchError, setDispatchError] = useState(""); const [checkingStatus, setCheckingStatus] = useState(false);
  const [showCampaignComposer, setShowCampaignComposer] = useState(false); const [campaignTitle, setCampaignTitle] = useState(PROMO_TITLE_SUGGESTIONS[0]); const [campaignBody, setCampaignBody] = useState(PROMO_BODY_TEMPLATES[0].body); const [campaignRequest, setCampaignRequest] = useState<CampaignRequest | null>(null); const [isCampaignDispatch, setIsCampaignDispatch] = useState(false);
  const [campaignAudienceCounts, setCampaignAudienceCounts] = useState<CampaignAudienceCounts | null>(null); const [loadingCampaignAudienceCounts, setLoadingCampaignAudienceCounts] = useState(false); const [campaignAudienceCountsError, setCampaignAudienceCountsError] = useState("");
  const currentSession = useRef<Session | null>(null); const statusAbort = useRef<AbortController | null>(null); const audienceCountAbort = useRef<AbortController | null>(null);
  const imageCache = useRef(new Map<string, ImageCacheEntry>()); const lastImageRefresh = useRef(imageRefresh);
  const lastSummaryOpening = useRef<string | null>(null);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("prisma-notif:theme");
    if (savedTheme === "dark") {
      const frame = window.requestAnimationFrame(() => setTheme("dark"));
      return () => window.cancelAnimationFrame(frame);
    }
  }, []);
  useEffect(() => {
    window.localStorage.setItem("prisma-notif:theme", theme);
  }, [theme]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setQuoteIndex((index) => (index + 1) % MOTIVATIONAL_QUOTES.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    const initializeAuth = async () => {
      try {
        const supabase = getSupabaseBrowserClient();
        const { data } = await supabase.auth.getSession();
        if (!active) return;
        setSession(data.session);
        currentSession.current = data.session;
        setAdminAccess("checking");
        setAuthReady(true);
        const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
          if (!active) return;
          const previousUserId = currentSession.current?.user.id;
          const nextUserId = nextSession?.user.id;
          setSession(nextSession); currentSession.current = nextSession;
          if (previousUserId !== nextUserId) {
            setAdminAccess("checking");
            if (!nextSession) { audienceCountAbort.current?.abort(); audienceCountAbort.current = null; clearTopicCache(); setTopics([]); setSelected(null); setDispatchStatus(null); setDispatchRequest(null); setShowCampaignComposer(false); setCampaignRequest(null); setIsCampaignDispatch(false); imageCache.current.clear(); setImageAssets([]); }
          }
        });
        unsubscribe = () => listener.subscription.unsubscribe();
      } catch (error) {
        if (active) {
          setAuthError(error instanceof Error ? error.message : "Não foi possível inicializar o login.");
          setAuthReady(true);
        }
      }
    };
    void initializeAuth();
    return () => { active = false; unsubscribe(); };
  }, []);

  const adminCheckUserId = session?.user.id;
  useEffect(() => {
    if (!adminCheckUserId) return;
    let active = true;
    const checkAdmin = async () => {
      try {
        const { data, error } = await getSupabaseBrowserClient().rpc("is_current_user_admin");
        if (error) throw error;
        if (active) setAdminAccess(data === true ? "allowed" : "denied");
      } catch {
        if (active) setAdminAccess("error");
      }
    };
    const timer = setTimeout(() => { void checkAdmin(); }, 0);
    return () => { active = false; clearTimeout(timer); };
  }, [adminCheckUserId, adminCheckAttempt]);

  const fetchTopics = useCallback(async (targetPage: number, search: string, activeSession: Session, forceRefresh = false) => {
    const cached = readTopicCache(activeSession.user.id, targetPage, search);
    if (cached) {
      setTopics((current) => targetPage > 1 ? [...current, ...cached.topics.filter((topic) => !current.some((item) => item.id === topic.id))] : cached.topics); setPage(cached.page); setTotalPages(cached.totalPages); setTotalTopics(cached.total);
      setLoadingTopics(false); setTopicsError("");
      if (!forceRefresh) return;
    } else {
      if (targetPage === 1) { setTopics([]); setTotalPages(1); setTotalTopics(0); }
      setLoadingTopics(true);
    }
    setTopicsError("");
    try {
      const params = new URLSearchParams({ page: String(targetPage), page_size: String(PAGE_SIZE), search });
      const response = await apiFetch(`/notifications/admin/topics?${params}`, activeSession);
      const result = readTopicPage(await response.json() as Record<string, unknown>, targetPage);
      setTopics((current) => targetPage > 1 ? [...current, ...result.topics.filter((topic) => !current.some((item) => item.id === topic.id))] : result.topics); setPage(result.page); setTotalPages(result.totalPages); setTotalTopics(result.total);
      writeTopicCache(activeSession.user.id, targetPage, search, result);
    } catch (error) { setTopicsError(error instanceof Error ? error.message : "Não foi possível carregar os tópicos."); }
    finally { setLoadingTopics(false); }
  }, []);
  useEffect(() => {
    if (!session || adminAccess !== "allowed") return;
    const timer = setTimeout(() => { void fetchTopics(page, activeQuery, session); }, 0);
    return () => clearTimeout(timer);
  }, [session, adminAccess, page, activeQuery, fetchTopics]);

  useEffect(() => {
    if (!session || adminAccess !== "allowed" || activeSection !== "images") return;
    let active = true;
    const cacheKey = `${session.user.id}:${imageCategory}`;
    const cached = imageCache.current.get(cacheKey);
    const forceRefresh = imageRefresh !== lastImageRefresh.current;
    lastImageRefresh.current = imageRefresh;
    setImageAssets(cached?.assets ?? []);
    if (cached && !forceRefresh && Date.now() - cached.cachedAt < IMAGE_CACHE_TTL_MS) {
      setImagesError("");
      setLoadingImages(false);
      return () => { active = false; };
    }
    const loadImages = async () => {
      setLoadingImages(true); setImagesError("");
      try {
        const params = new URLSearchParams({ entity_type: imageCategory });
        const response = await apiFetch(`/notifications/admin/images?${params}`, session);
        const payload = await response.json() as Record<string, unknown>;
        if (active) {
          const assets = readImageAssets(payload);
          imageCache.current.set(cacheKey, { assets, cachedAt: Date.now() });
          setImageAssets(assets);
        }
      } catch (error) {
        if (active) setImagesError(error instanceof Error ? error.message : "Não foi possível carregar as imagens.");
      } finally {
        if (active) setLoadingImages(false);
      }
    };
    void loadImages();
    return () => { active = false; };
  }, [session, adminAccess, activeSection, imageCategory, imageRefresh]);

  useEffect(() => {
    if (!session || adminAccess !== "allowed" || !dispatchStatus?.id || TERMINAL_STATES.has(dispatchStatus.state)) return;
    let cancelled = false; const controller = new AbortController(); statusAbort.current = controller;
    const poll = async () => {
      try {
        const activeSession = currentSession.current; if (!activeSession) return;
        const statusPath = isCampaignDispatch ? `/notifications/admin/campaigns/${encodeURIComponent(dispatchStatus.id)}` : `/notifications/admin/dispatches/${encodeURIComponent(dispatchStatus.id)}`;
        const response = await apiFetch(statusPath, activeSession, { signal: controller.signal });
        const next = readDispatchStatus(await response.json() as Record<string, unknown>); if (!cancelled) setDispatchStatus(next);
      } catch (error) { if (!cancelled && !controller.signal.aborted) setDispatchError(error instanceof Error ? error.message : "Não foi possível consultar o envio."); }
      finally { if (!cancelled) setCheckingStatus(false); }
    };
    const initialPoll = setTimeout(() => { setCheckingStatus(true); void poll(); }, 0);
    const timer = setInterval(() => { setCheckingStatus(true); void poll(); }, 3000);
    return () => { cancelled = true; clearTimeout(initialPoll); clearInterval(timer); controller.abort(); if (statusAbort.current === controller) statusAbort.current = null; };
  }, [session, adminAccess, dispatchStatus?.id, dispatchStatus?.state, isCampaignDispatch]);

  const selectedTopic = useMemo(() => topics.find((topic) => topic.id === selected?.id) ?? selected, [topics, selected]);
  const filteredImageAssets = useMemo(() => {
    const search = imageSearch.trim().toLocaleLowerCase("pt-BR");
    if (!search) return imageAssets;
    return imageAssets.filter((asset) => [asset.displayName, asset.entityKey, asset.attribution, asset.licenseName].some((value) => value?.toLocaleLowerCase("pt-BR").includes(search)));
  }, [imageAssets, imageSearch]);
  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setAuthError(""); setAuthBusy(true);
    try { const { error } = await getSupabaseBrowserClient().auth.signInWithPassword({ email: email.trim(), password }); if (error) throw error; setPassword(""); }
    catch (error) { setAuthError(error instanceof Error ? error.message : "Não foi possível entrar."); } finally { setAuthBusy(false); }
  }
  async function handleLogout() { await getSupabaseBrowserClient().auth.signOut(); setAuthError(""); }
  function handleSearch(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setPage(1); setActiveQuery(query.trim()); }
  function chooseTopic(topic: Topic) { setSelected(topic); setShowCampaignComposer(false); setIsCampaignDispatch(false); setEditedTitle(TITLE_SUGGESTIONS[0].slice(0, TITLE_LIMIT)); setEditedBody(topic.title); setDispatchStatus(null); setDispatchRequest(null); setDispatchError(""); }
  function closeReview() { setSelected(null); setDispatchRequest(null); setDispatchStatus(null); setDispatchError(""); setIsCampaignDispatch(false); statusAbort.current?.abort(); }
  async function loadCampaignAudienceCount() {
    const activeSession = currentSession.current;
    if (!activeSession) return;
    audienceCountAbort.current?.abort();
    const controller = new AbortController();
    audienceCountAbort.current = controller;
    setCampaignAudienceCounts(null); setLoadingCampaignAudienceCounts(true); setCampaignAudienceCountsError("");
    try {
      const response = await apiFetch("/countnp", activeSession, { signal: controller.signal });
      const counts = readCampaignAudienceCounts(await response.json() as unknown);
      if (audienceCountAbort.current === controller) setCampaignAudienceCounts(counts);
    } catch (error) {
      if (audienceCountAbort.current === controller && !controller.signal.aborted) setCampaignAudienceCountsError(error instanceof Error ? error.message : "Não foi possível carregar as contagens.");
    } finally {
      if (audienceCountAbort.current === controller) { audienceCountAbort.current = null; setLoadingCampaignAudienceCounts(false); }
    }
  }
  async function submitDispatch(request: DispatchRequest) {
    const activeSession = currentSession.current; if (!activeSession || dispatchBusy) return;
    setDispatchBusy(true); setDispatchError(""); setDispatchRequest(request); setIsCampaignDispatch(false);
    try {
      const response = await apiFetch("/notifications/admin/dispatches", activeSession, { method: "POST", headers: { "Idempotency-Key": request.idempotencyKey }, body: JSON.stringify({ topic_id: request.topicId, title: request.title, body: request.body }) });
      const status = readDispatchStatus(await response.json() as Record<string, unknown>);
      if (!status.id) throw new Error("A API aceitou a solicitação, mas não retornou dispatch_id.");
      setDispatchStatus(status);
    } catch (error) { setDispatchError(error instanceof Error ? error.message : "Falha ao solicitar o envio."); }
    finally { setDispatchBusy(false); }
  }
  function beginDispatch() {
    if (!selectedTopic || dispatchBusy || !editedTitle.trim() || !editedBody.trim()) return;
    void submitDispatch({ topicId: selectedTopic.id, title: editedTitle.trim(), body: editedBody.trim(), idempotencyKey: crypto.randomUUID() });
  }
  function openCampaignComposer() {
    setCampaignTitle(PROMO_TITLE_SUGGESTIONS[0].slice(0, TITLE_LIMIT)); setCampaignBody(PROMO_BODY_TEMPLATES[0].body); setCampaignRequest(null); setDispatchStatus(null); setDispatchError(""); setIsCampaignDispatch(true); setShowCampaignComposer(true); void loadCampaignAudienceCount();
  }
  function closeCampaignComposer() {
    if (dispatchBusy) return;
    audienceCountAbort.current?.abort(); audienceCountAbort.current = null;
    setShowCampaignComposer(false); setCampaignRequest(null); setDispatchStatus(null); setDispatchError(""); statusAbort.current?.abort();
  }
  async function submitCampaign(request: CampaignRequest) {
    const activeSession = currentSession.current;
    if (!activeSession || dispatchBusy) return;
    setDispatchBusy(true); setDispatchError(""); setCampaignRequest(request); setIsCampaignDispatch(true);
    try {
      const response = await apiFetch("/notifications/admin/campaigns", activeSession, { method: "POST", headers: { "Idempotency-Key": request.idempotencyKey }, body: JSON.stringify({ title: request.title, body: request.body, audiences: request.audiences }) });
      const status = readDispatchStatus(await response.json() as Record<string, unknown>);
      if (!status.id) throw new Error("A API aceitou a campanha, mas não retornou campaign_id.");
      setDispatchStatus(status);
    } catch (error) {
      setDispatchError(error instanceof Error ? error.message : "Falha ao solicitar a campanha.");
      if (error instanceof ApiRequestError && error.status === 422) setCampaignRequest(null);
    }
    finally { setDispatchBusy(false); }
  }
  function beginCampaign() {
    if (dispatchBusy || !campaignTitle.trim() || !campaignBody.trim() || campaignBody.length > BODY_LIMIT) return;
    void submitCampaign({ title: campaignTitle.trim(), body: campaignBody.trim(), audiences: ["registered_non_premium"], idempotencyKey: crypto.randomUUID() });
  }
  async function copyImageUrl(asset: ImageAsset) {
    try {
      await navigator.clipboard.writeText(asset.imageUrl);
      setCopiedImageId(asset.id);
      window.setTimeout(() => setCopiedImageId((current) => current === asset.id ? null : current), 1800);
    } catch {
      setImagesError("Não foi possível copiar o link. Verifique as permissões da área de transferência do navegador.");
    }
  }
  async function copyTopicField(topic: Topic, field: "title" | "summary") {
    let value = topic.title;
    if (field === "summary") {
      const copy = createSummaryCopy(topic.summary, SUMMARY_COPY_FOOTER, createTopicHashtags(topic.title, topic.summary), lastSummaryOpening.current);
      lastSummaryOpening.current = copy.opening;
      value = copy.text;
    }
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      const copiedKey = `${topic.id}:${field}`;
      setCopiedTopicField(copiedKey);
      setCopyTopicError(null);
      window.setTimeout(() => setCopiedTopicField((current) => current === copiedKey ? null : current), 1800);
    } catch {
      setCopyTopicError(`${topic.id}:${field}`);
      window.setTimeout(() => setCopyTopicError((current) => current === `${topic.id}:${field}` ? null : current), 3000);
    }
  }

  if (!authReady) return <main className="boot-screen" aria-label="Carregando painel"><span className="loader" /><span>Preparando seu espaço seguro…</span></main>;
  if (!session) return (
    <main className="login-layout">
      <section className="login-aside"><div className="login-aside-inner"><Brand /><div className="login-message"><span className="eyebrow"><span className="live-dot" /> CENTRAL DE DISTRIBUIÇÃO</span><h1>Uma boa história merece chegar <em>mais longe.</em></h1><p>Um espaço reservado para a equipe editorial transformar os assuntos mais importantes em conversas.</p></div><div className="aside-foot"><span>PRISMA NEWS</span><span>•</span><span>COMUNICAÇÃO COM INTENÇÃO</span></div></div><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit orbit-three" /></section>
      <section className="login-panel"><div className="login-card"><div className="login-icon"><Icon name="spark" size={24} /></div><p className="eyebrow muted">ÁREA RESTRITA</p><h2>Boas-vindas.</h2><p className="login-subtitle">Entre com a conta administrativa provisionada pela equipe.</p><form onSubmit={handleLogin} className="login-form"><label htmlFor="email">E-mail</label><input id="email" autoComplete="username" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="voce@prismanews.com" required /><label htmlFor="password">Senha</label><input id="password" autoComplete="current-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Sua senha" required />{authError && <p className="inline-error" role="alert">{authError}</p>}<button className="button button-primary login-submit" disabled={authBusy} type="submit">{authBusy ? <><span className="small-spinner" /> Entrando…</> : <>Entrar no painel <Icon name="arrow" /></>}</button></form><p className="login-note"><span className="lock-dot" /> Acesso somente por processo interno. Não há criação de conta.</p></div><div className="login-panel-foot">© {new Date().getFullYear()} Prisma News <span>•</span> Uso interno</div></section>
    </main>
  );

  if (adminAccess === "checking") return <main className="boot-screen" aria-live="polite"><span className="loader" /><span>Verificando acesso administrativo…</span></main>;
  if (adminAccess !== "allowed") return (
    <main className="boot-screen access-denied" role="alert">
      <div className="access-denied-card"><span className="login-icon"><Icon name="close" size={24} /></span><p className="eyebrow muted">ACESSO RESTRITO</p><h1>{adminAccess === "denied" ? "Acesso não autorizado" : "Não foi possível verificar o acesso"}</h1><p>{adminAccess === "denied" ? "Esta conta não está marcada como administradora no perfil Prisma News." : "A verificação de perfil falhou. Tente novamente ou fale com a equipe responsável."}</p><div className="access-actions"><button className="button button-secondary" onClick={() => { setAdminAccess("checking"); setAdminCheckAttempt((attempt) => attempt + 1); }}>Tentar novamente</button><button className="button button-primary" onClick={handleLogout}>Sair</button></div></div>
    </main>
  );

  return (
    <main className="dashboard-shell" data-theme={theme}>
      <aside className="sidebar"><Brand /><div className="sidebar-label">WORKSPACE</div><button className={`workspace-nav ${activeSection === "notifications" ? "nav-active" : ""}`} onClick={() => setActiveSection("notifications")}><span className="nav-icon"><Icon name="bell" /></span>Notificações</button><button className={`workspace-nav ${activeSection === "images" ? "nav-active" : ""}`} onClick={() => setActiveSection("images")}><span className="nav-icon">▧</span>Imagens</button><div className="sidebar-bottom"><div className="sidebar-tip" aria-label="Mensagem motivacional"><span className="tip-kicker"><i /> UMA IDEIA PARA HOJE</span><span className="tip-quote-mark" aria-hidden="true">“</span><p key={quoteIndex} className="tip-quote">{MOTIVATIONAL_QUOTES[quoteIndex]}</p><div className="tip-progress" aria-label={`Frase ${quoteIndex + 1} de ${MOTIVATIONAL_QUOTES.length}`}>{MOTIVATIONAL_QUOTES.map((quote, index) => <span key={quote} className={index === quoteIndex ? "tip-progress-active" : ""} />)}</div></div><div className="profile"><div className="avatar">{session.user.email?.trim().toLowerCase() === "gustavosantos.kng@gmail.com" ? <Image src={gustaPhoto} alt="Foto de Gustavo" width={32} height={32} className="profile-photo" /> : (session.user.email?.[0] ?? "P").toUpperCase()}</div><div className="profile-data"><strong>{session.user.email}</strong><span>Administrador</span></div><button className="icon-button logout-button" title="Sair" aria-label="Sair" onClick={handleLogout}><Icon name="logout" /></button></div></div></aside>
      <section className="main-content" id="topics"><header className="topbar"><div className="breadcrumb">Prisma News <span>/</span> <strong>{activeSection === "images" ? "Imagens" : "Notificações"}</strong></div><div className="mobile-sections"><button className={activeSection === "notifications" ? "mobile-section-active" : ""} onClick={() => setActiveSection("notifications")}>Notificações</button><button className={activeSection === "images" ? "mobile-section-active" : ""} onClick={() => setActiveSection("images")}>Imagens</button></div><button className="mobile-logout" onClick={handleLogout}><Icon name="logout" /> Sair</button><div className="topbar-tag"><span className="live-dot" /> AMBIENTE SEGURO</div></header>
        <div className="page-content">{activeSection === "images" ? <section className="images-page"><div className="page-heading"><div><p className="eyebrow muted">BIBLIOTECA EDITORIAL</p><h1>Imagens</h1><p className="page-intro">Catálogo curado de imagens com origem e direitos revisados.</p></div><div className="published-count"><span className="count-icon">▧</span><div><strong>{filteredImageAssets.length}</strong><span>{imageSearch.trim() ? "resultados" : "nesta categoria"}</span></div></div></div>
<label className="image-search" htmlFor="image-catalog-search"><Icon name="search" /><input id="image-catalog-search" type="search" placeholder="Buscar por nome, entidade ou licença…" value={imageSearch} onChange={(event) => setImageSearch(event.target.value)} /><span className="image-search-count">{filteredImageAssets.length} de {imageAssets.length}</span>{imageSearch && <button type="button" className="image-search-clear" onClick={() => setImageSearch("")} aria-label="Limpar busca">Limpar</button>}</label>
<div className="image-category-tabs" role="tablist" aria-label="Categorias de imagens">{IMAGE_CATEGORIES.map((category) => <button key={category.id} type="button" role="tab" aria-selected={imageCategory === category.id} className={imageCategory === category.id ? "image-category-active" : ""} onClick={() => setImageCategory(category.id)}>{category.label}</button>)}</div>{imagesError && <div className="error-banner" role="alert"><span>{imagesError}</span><button className="text-button" onClick={() => setImageRefresh((value) => value + 1)}>Tentar novamente</button></div>}{loadingImages && imageAssets.length === 0 ? <div className="topic-loading" aria-live="polite"><span className="loader" /><span>Carregando catálogo…</span></div> : imagesError && imageAssets.length === 0 ? null : imageAssets.length === 0 ? <div className="empty-state"><span className="empty-icon">▧</span><h3>Nenhuma imagem nesta categoria</h3><p>Imagens ativas do catálogo aparecerão aqui.</p></div> : filteredImageAssets.length === 0 ? <div className="empty-state"><span className="empty-icon"><Icon name="search" size={25} /></span><h3>Nenhuma imagem encontrada</h3><p>Tente outro termo ou limpe a busca para ver todas as imagens.</p><button type="button" className="button button-secondary" onClick={() => setImageSearch("")}>Limpar busca</button></div> : <div className="image-grid">{filteredImageAssets.map((asset) => (
<article className="image-asset-card" key={asset.id}><div className="image-preview"><Image src={asset.imageUrl} alt={asset.displayName} fill unoptimized sizes="(max-width: 700px) 100vw, (max-width: 1100px) 50vw, 33vw" referrerPolicy="no-referrer" /></div><div className="image-asset-info"><h2>{asset.displayName}</h2><p>{asset.attribution || asset.licenseName}</p><button className="button button-secondary copy-image-button" onClick={() => void copyImageUrl(asset)}>{copiedImageId === asset.id ? "Link copiado" : "Copiar link da imagem"}</button></div></article>))}
          </div>}
          <footer className="page-footer"><span>Prisma News <span>•</span> Painel interno</span><span>Uso de imagens conforme licença e atribuição cadastradas.</span></footer>
        </section> : <>
          <div className="section-heading"><div><h2>Assuntos em destaque</h2><p>Conteúdos revisados e prontos para compartilhar.</p></div><form className="search-form" onSubmit={handleSearch}><Icon name="search" /><input aria-label="Buscar pautas" placeholder="Buscar pautas…" value={query} onChange={(event) => setQuery(event.target.value)} /><button type="submit">Buscar</button></form></div>
          {topicsError && <div className="error-banner" role="alert"><span>{topicsError}</span><button className="text-button" onClick={() => session && void fetchTopics(page, activeQuery, session, true)}>Tentar novamente</button></div>}
          {loadingTopics && topics.length === 0 ? <div className="topic-loading" aria-live="polite"><span className="loader" /><span>Buscando pautas publicadas…</span></div> : topics.length === 0 ? <div className="empty-state"><span className="empty-icon"><Icon name="search" size={25} /></span><h3>{activeQuery ? "Nenhuma pauta encontrada" : "Ainda não há pautas por aqui"}</h3><p>{activeQuery ? "Tente ajustar sua busca ou limpe o campo." : "Pautas elegíveis aparecerão aqui quando forem publicadas."}</p>{activeQuery && <button className="button button-secondary" onClick={() => { setQuery(""); setActiveQuery(""); setPage(1); }}>Limpar busca</button>}</div> : <div className="topic-list">{topics.map((topic) => <article className="topic-card" key={topic.id}><div className="topic-date"><span className="date-mark" /><span>{formatDate(topic.publishedAt)}</span></div><h3>{topic.title}</h3><TopicSummary summary={topic.summary || "Sem resumo disponível."} />{topic.spectrumCounts && <SpectrumRuler title={topic.title} counts={topic.spectrumCounts} />}<div className="topic-card-actions"><div className="topic-copy-actions"><button type="button" className="topic-copy-button" onClick={() => void copyTopicField(topic, "title")} aria-label={copiedTopicField === `${topic.id}:title` ? "Título copiado" : `Copiar título: ${topic.title}`} title="Copiar título"><Icon name={copiedTopicField === `${topic.id}:title` ? "check" : "copy"} size={14} /><span>título</span></button><button type="button" className="topic-copy-button" onClick={() => void copyTopicField(topic, "summary")} disabled={!topic.summary} aria-label={copiedTopicField === `${topic.id}:summary` ? "Sumário copiado" : `Copiar sumário: ${topic.title}`} title="Copiar sumário"><Icon name={copiedTopicField === `${topic.id}:summary` ? "check" : "copy"} size={14} /><span>sumário</span></button></div>{copyTopicError?.startsWith(`${topic.id}:`) && <span className="topic-copy-error" role="status">Falha ao copiar</span>}
            <TopicCoverage key={`${session.user.id}:${topic.id}`} articleCount={topic.articleCount} title={topic.title} loadSources={async (signal) => {
              const activeSession = currentSession.current;
              if (!activeSession) throw new Error("Sessão expirada. Entre novamente para continuar.");
              const response = await apiFetch(`/feed/topics/${encodeURIComponent(topic.id)}`, activeSession, { signal }, "Não foi possível acessar a cobertura. O detalhe do feed exige uma assinatura ativa, mesmo para contas administradoras.");
              return readTopicSources(await response.json());
            }}>
              <button className="button button-select" onClick={() => chooseTopic(topic)}>Selecionar <Icon name="arrow" size={16} /></button>
            </TopicCoverage>
          </div></article>)}</div>}
          {topics.length > 0 && page < totalPages && <div className="load-more-wrap"><button type="button" className="button button-secondary load-more-button" onClick={() => setPage((current) => current + 1)} disabled={loadingTopics}>{loadingTopics ? <><span className="small-spinner" /> Carregando…</> : <>Carregar mais <Icon name="arrow" /></>}</button><span>{topics.length} de {totalTopics} assuntos</span></div>}
          <footer className="page-footer"><span>Prisma News <span>•</span> Painel interno</span><span>Seleção editorial, distribuição responsável.</span></footer></>}
        </div>
      </section>
      {selectedTopic && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !dispatchBusy) closeReview(); }}><section className="review-modal" role="dialog" aria-modal="true" aria-labelledby="review-title"><header className="modal-header"><div><p className="eyebrow muted">REVISÃO DE ENVIO</p><h2 id="review-title">Tudo pronto para compartilhar?</h2></div><button className="icon-button close-button" aria-label="Fechar" onClick={closeReview} disabled={dispatchBusy}><Icon name="close" /></button></header>
        {!dispatchStatus ? <><div className="review-topic"><span className="review-badge"><Icon name="spark" size={15} /> PAUTA SELECIONADA</span><h3>{selectedTopic.title}</h3><p>{selectedTopic.summary || "Sem resumo disponível."}</p><div className="review-meta"><span>{formatDate(selectedTopic.publishedAt)}</span><span>•</span><span>{selectedTopic.articleCount} {selectedTopic.articleCount === 1 ? "artigo" : "artigos"}</span></div></div>
          <div className="edit-fields"><label htmlFor="push-title">Título da notificação <span>{editedTitle.length}/{TITLE_LIMIT}</span></label><input id="push-title" maxLength={TITLE_LIMIT} readOnly={Boolean(dispatchRequest)} value={editedTitle} onChange={(event) => setEditedTitle(event.target.value)} /><div className="title-suggestions" aria-label="Sugestões de título">{TITLE_SUGGESTIONS.map((suggestion) => <button className={`suggestion-chip ${editedTitle === suggestion.slice(0, TITLE_LIMIT) ? "suggestion-selected" : ""}`} type="button" key={suggestion} disabled={Boolean(dispatchRequest)} onClick={() => setEditedTitle(suggestion.slice(0, TITLE_LIMIT))}>{suggestion}</button>)}</div><label htmlFor="push-body">Título da matéria — texto da notificação <span>{editedBody.length}/{BODY_LIMIT}</span></label><textarea id="push-body" rows={2} maxLength={BODY_LIMIT} readOnly value={editedBody} aria-describedby="push-body-note" /><span id="push-body-note" className="field-note">Preenchido automaticamente com o título completo da matéria selecionada.</span>{editedBody.length > BODY_LIMIT && <p className="inline-error" role="alert">O título da matéria excede o limite atual de {BODY_LIMIT} caracteres do corpo. Ajuste NEXT_PUBLIC_NOTIFICATION_BODY_LIMIT ao limite aceito pela API antes de enviar.</p>}</div>
          <div className="audience-note"><span className="audience-icon"><Icon name="bell" size={17} /></span><div><strong>Audiência: todos os dispositivos ativos</strong><p>O envio alcança todos os tokens de dispositivo ativos registrados no app. Não há segmentação por pessoa ou status Premium.</p></div></div><div className="image-note"><span>✳</span><p>A imagem é escolhida automaticamente: a IA sugere até três sujeitos centrais e o sistema usa a primeira correspondência ativa do catálogo.</p></div>
          {dispatchError && <div className="inline-error dispatch-error" role="alert"><span>{dispatchError}</span>{dispatchRequest && <button className="text-button" disabled={dispatchBusy} onClick={() => void submitDispatch(dispatchRequest)}>Repetir a mesma solicitação</button>}</div>}
          <div className="modal-actions"><button className="button button-secondary" onClick={closeReview} disabled={dispatchBusy}>Cancelar</button><button className="button button-primary" onClick={beginDispatch} disabled={dispatchBusy || Boolean(dispatchRequest) || !editedTitle.trim() || !editedBody.trim() || editedBody.length > BODY_LIMIT}>{dispatchBusy ? <><span className="small-spinner" /> Solicitando…</> : <>Confirmar envio <Icon name="arrow" /></>}</button></div>
        </> : <div className="dispatch-result"><div className={`status-illustration status-${dispatchStatus.state}`}><Icon name={TERMINAL_STATES.has(dispatchStatus.state) ? dispatchStatus.state === "sent" ? "check" : "close" : "refresh"} size={25} /></div><p className="eyebrow muted">ACOMPANHAMENTO DO ENVIO</p><h3>{dispatchStatus.state === "queued" ? "Na fila para envio" : dispatchStatus.state === "sending" ? "Envio em andamento" : dispatchStatus.state === "sent" ? "Envio concluído" : dispatchStatus.state === "failed" ? "Não foi possível concluir" : `Estado: ${dispatchStatus.state}`}</h3><p className="result-topic">{selectedTopic.title}</p><div className="status-track"><span className={dispatchStatus.state !== "failed" ? "step-done" : "step-failed"}><i />Solicitação recebida</span><span className={["sending", "sent"].includes(dispatchStatus.state) ? "step-done" : dispatchStatus.state === "failed" ? "step-failed" : ""}><i />Processamento</span><span className={dispatchStatus.state === "sent" ? "step-done" : dispatchStatus.state === "failed" ? "step-failed" : ""}><i />Envio ao Expo</span></div><div className="count-grid"><div><strong>{dispatchStatus.accepted ?? "—"}</strong><span>Aceitos pelo Expo</span></div><div><strong>{dispatchStatus.rejected ?? "—"}</strong><span>Rejeitados</span></div><div><strong>{dispatchStatus.receipts ?? (checkingStatus ? "Consultando" : "Pendente")}</strong><span>Estado dos receipts</span></div></div>{dispatchStatus.error && <p className="inline-error" role="alert">{dispatchStatus.error}</p>}<p className="delivery-disclaimer">Aceitação pelo Expo não confirma que a notificação foi exibida no aparelho.</p>{dispatchError && <div className="inline-error" role="alert">{dispatchError}</div>}{!TERMINAL_STATES.has(dispatchStatus.state) && <p className="polling-note"><span className="small-spinner" /> Atualização automática a cada 3 segundos</p>}<div className="modal-actions result-actions"><button className="button button-secondary" onClick={() => { if (session) void fetchTopics(page, activeQuery, session, true); }}>Atualizar pautas</button><button className="button button-primary" onClick={closeReview}>Concluir</button></div></div>}
      </section></div>}
      {showCampaignComposer && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !dispatchBusy) closeCampaignComposer(); }}><section className="review-modal campaign-modal" role="dialog" aria-modal="true" aria-labelledby="campaign-title"><header className="modal-header"><div><p className="eyebrow muted">CAMPANHA PROMOCIONAL</p><h2 id="campaign-title">Criar notificação</h2></div><button className="icon-button close-button" aria-label="Fechar" onClick={closeCampaignComposer} disabled={dispatchBusy}><Icon name="close" /></button></header>
        {!dispatchStatus ? <>
          <p className="campaign-intro">Personalize a mensagem para usuários cadastrados sem Prisma Premium ativo.</p>
          <div className="edit-fields"><label htmlFor="campaign-title-field">Título <span>{campaignTitle.length}/{TITLE_LIMIT}</span></label><input id="campaign-title-field" maxLength={TITLE_LIMIT} readOnly={Boolean(campaignRequest)} value={campaignTitle} onChange={(event) => setCampaignTitle(event.target.value)} /><div className="title-suggestions" aria-label="Títulos sugeridos para campanha">{PROMO_TITLE_SUGGESTIONS.map((suggestion) => <button className={`suggestion-chip ${campaignTitle === suggestion.slice(0, TITLE_LIMIT) ? "suggestion-selected" : ""}`} type="button" key={suggestion} disabled={Boolean(campaignRequest)} onClick={() => setCampaignTitle(suggestion.slice(0, TITLE_LIMIT))}>{suggestion}</button>)}</div><label htmlFor="campaign-body">Descrição da promoção <span>{campaignBody.length}/{BODY_LIMIT}</span></label><textarea id="campaign-body" rows={3} maxLength={BODY_LIMIT} readOnly={Boolean(campaignRequest)} value={campaignBody} onChange={(event) => setCampaignBody(event.target.value)} /><div className="promo-templates" aria-label="Templates promocionais">{PROMO_BODY_TEMPLATES.map((template) => <button type="button" className="button button-secondary" key={template.label} disabled={Boolean(campaignRequest)} onClick={() => setCampaignBody(template.body)}>{template.label}</button>)}</div></div>
          <section className="campaign-notification-preview" aria-label="Prévia da notificação e dos cupons">
            <span className="campaign-preview-label">PRÉVIA DA NOTIFICAÇÃO</span>
            <strong className="campaign-preview-title">{campaignTitle || "Título da notificação"}</strong>
            <p className="campaign-preview-body">{campaignBody || "Descrição da promoção"}</p>
            <div className="campaign-preview-coupons" aria-label="Cupons disponíveis, cada um com 7 dias grátis">
              {PROMO_COUPONS.map((coupon) => <div className="campaign-preview-coupon" key={coupon}><strong>{coupon}</strong><span>7 dias grátis de Prisma Premium</span></div>)}
            </div>
          </section>
          <div className="campaign-audiences campaign-audience-fixed"><p>Enviar para</p><div><strong>Usuários cadastrados sem Prisma Premium</strong><span>Somente contas registradas sem assinatura Premium ativa.</span></div><div className="campaign-audience-count" aria-live="polite">{loadingCampaignAudienceCounts ? <span><i className="small-spinner" /> Carregando contagens de usuários…</span> : campaignAudienceCountsError ? <><span className="campaign-audience-count-error" role="alert">{campaignAudienceCountsError}</span><button type="button" className="text-button" onClick={() => void loadCampaignAudienceCount()}>Tentar novamente</button></> : campaignAudienceCounts ? <div className="campaign-audience-stats"><div><strong>{campaignAudienceCounts.nonPremium.toLocaleString("pt-BR")}</strong><span>Sem Premium</span></div><div><strong>{campaignAudienceCounts.premium.toLocaleString("pt-BR")}</strong><span>Com Premium</span></div><div><strong>{campaignAudienceCounts.total.toLocaleString("pt-BR")}</strong><span>Total cadastrado</span></div></div> : null}</div></div>
          <div className="audience-note"><span className="audience-icon"><Icon name="bell" size={17} /></span><div><strong>Audiência verificada no servidor</strong><p>A API selecionará apenas contas sem Premium ativo; o painel não envia nem acessa dados de destinatários.</p></div></div>
          {dispatchError && <div className="inline-error dispatch-error" role="alert"><span>{dispatchError}</span>{campaignRequest && <button className="text-button" disabled={dispatchBusy} onClick={() => void submitCampaign(campaignRequest)}>Repetir a mesma solicitação</button>}</div>}
          <div className="modal-actions"><button className="button button-secondary" onClick={closeCampaignComposer} disabled={dispatchBusy}>Cancelar</button><button className="button button-primary" onClick={beginCampaign} disabled={dispatchBusy || Boolean(campaignRequest) || !campaignTitle.trim() || !campaignBody.trim() || campaignBody.length > BODY_LIMIT}>{dispatchBusy ? <><span className="small-spinner" /> Solicitando…</> : <>Revisar e enviar <Icon name="arrow" /></>}</button></div>
        </> : <div className="dispatch-result"><div className={`status-illustration status-${dispatchStatus.state}`}><Icon name={TERMINAL_STATES.has(dispatchStatus.state) ? dispatchStatus.state === "sent" ? "check" : "close" : "refresh"} size={25} /></div><p className="eyebrow muted">ACOMPANHAMENTO DA CAMPANHA</p><h3>{dispatchStatus.state === "queued" ? "Na fila para envio" : dispatchStatus.state === "sending" ? "Envio em andamento" : dispatchStatus.state === "sent" ? "Envio concluído" : dispatchStatus.state === "failed" ? "Não foi possível concluir" : `Estado: ${dispatchStatus.state}`}</h3><p className="result-topic">{campaignTitle}</p><div className="count-grid"><div><strong>{dispatchStatus.accepted ?? "—"}</strong><span>Aceitos pelo Expo</span></div><div><strong>{dispatchStatus.rejected ?? "—"}</strong><span>Rejeitados</span></div><div><strong>{dispatchStatus.receipts ?? (checkingStatus ? "Consultando" : "Pendente")}</strong><span>Estado dos receipts</span></div></div>{dispatchStatus.error && <p className="inline-error" role="alert">{dispatchStatus.error}</p>}<p className="delivery-disclaimer">Aceitação pelo Expo não confirma que a notificação foi exibida no aparelho.</p>{dispatchError && <div className="inline-error" role="alert">{dispatchError}</div>}{!TERMINAL_STATES.has(dispatchStatus.state) && <p className="polling-note"><span className="small-spinner" /> Atualização automática a cada 3 segundos</p>}<div className="modal-actions result-actions"><button className="button button-secondary" onClick={closeCampaignComposer}>Fechar</button></div></div>}
      </section></div>}
      {activeSection === "notifications" && <button type="button" className="floating-campaign-button" onClick={openCampaignComposer} aria-label="Criar notificação promocional" title="Criar notificação promocional"><Icon name="plus" size={25} /></button>}
      <button type="button" className="theme-toggle-floating" onClick={() => setTheme((current) => current === "light" ? "dark" : "light")} aria-label={theme === "light" ? "Ativar tema escuro" : "Ativar tema claro"} aria-pressed={theme === "dark"}><Icon name={theme === "light" ? "moon" : "sun"} /><span>{theme === "light" ? "Tema escuro" : "Tema claro"}</span></button>
    </main>
  );
}
