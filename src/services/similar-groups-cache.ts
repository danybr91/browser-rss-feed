/*
 * Agrupación de similares reutilizable entre el lector y el proceso de fondo.
 * Se guarda con una huella de lo que influye en los grupos para saber si sigue siendo válida.
 */
import { DEFAULT_SIMILARITY_LEVEL, normalizeSimilarityThresholdPercent } from "../models/similarity-level";
import { RssEntryGrouping } from "./entry-grouping";
import type { RSSFeed } from "../models/feed";
import type { RSSFeedItem } from "../models/feed-item";
import type { RSSPreferences } from "../models/preferences";

export interface SimilarGroupsCache {
  signature: string;
  groups: string[][];
}

type SimilarityLevel = RSSPreferences["similarityLevel"];
type FeedEntry = { feed: RSSFeed; item: RSSFeedItem };

export function getSimilarEntryKey(entry: FeedEntry): string {
  return `${entry.feed.id}\u0000${entry.item.id}`;
}

export function getFeedEntries(feeds: RSSFeed[]): FeedEntry[] {
  return feeds.flatMap((feed) => (feed.items || []).map((item) => ({ feed, item })));
}

// Huella de las entradas, sus títulos, URLs y fechas y el nivel; el estado de lectura no altera los grupos y no cuenta.
// Dos FNV-1a de 32 bits con semillas distintas evitan guardar textos de cientos de KB con un riesgo de colisión despreciable.
export function getSimilarGroupsSignature(entries: FeedEntry[], level: SimilarityLevel, percent?: number, excludedWords: string[] = []): string {
  const text = [level, normalizeSimilarityThresholdPercent(percent, level || DEFAULT_SIMILARITY_LEVEL), JSON.stringify(excludedWords), ...entries.map((entry) => `${getSimilarEntryKey(entry)}\u0000${entry.item.title}\u0000${entry.item.url}\u0000${entry.item.date}`)].join("\u0001");
  let first = 0x811c9dc5;
  let second = 0x01000193;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x5bd1e995);
  }
  return `${text.length}:${(first >>> 0).toString(16)}:${(second >>> 0).toString(16)}`;
}

export function computeSimilarGroups(entries: FeedEntry[], level: SimilarityLevel, percent?: number, excludedWords: string[] = [], signature = getSimilarGroupsSignature(entries, level, percent, excludedWords)): SimilarGroupsCache {
  return { signature, groups: RssEntryGrouping.groupEntries(entries, { level, excludedWords, similarityThreshold: normalizeSimilarityThresholdPercent(percent, level || DEFAULT_SIMILARITY_LEVEL) / 100 }).map((group) => group.map(getSimilarEntryKey)) };
}
