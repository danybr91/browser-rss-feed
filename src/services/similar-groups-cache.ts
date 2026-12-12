/*
 * Agrupación de similares reutilizable entre el lector y el proceso de fondo.
 * Se guarda con una huella de lo que influye en los grupos para saber si sigue siendo válida.
 */
import { DEFAULT_SIMILARITY_LEVEL, getEffectiveSimilarityThreshold, getEffectiveWindowHours } from "../models/similarity-level";
import { RssEntryGrouping } from "./entry-grouping";
import type { RSSFeed } from "../models/feed";
import type { RSSFeedItem } from "../models/feed-item";
import type { RSSPreferences } from "../models/preferences";

export interface SimilarGroupsCache {
  signature: string;
  groups: string[][];
}

/** Preferencias que influyen en los grupos. */
export interface GroupingSettings {
  level: RSSPreferences["similarityLevel"];
  percent?: number;
  windowHours?: number;
  excludedWords: string[];
  titleSuffixes?: string[];
}

type FeedEntry = { feed: RSSFeed; item: RSSFeedItem };

export function getSimilarEntryKey(entry: FeedEntry): string {
  return `${entry.feed.id}\u0000${entry.item.id}`;
}

export function getFeedEntries(feeds: RSSFeed[]): FeedEntry[] {
  return feeds.flatMap((feed) => (feed.items || []).map((item) => ({ feed, item })));
}

export function getGroupingSettings(preferences: RSSPreferences): GroupingSettings {
  return {
    level: preferences.similarityLevel || DEFAULT_SIMILARITY_LEVEL,
    percent: preferences.similarityThresholdPercent,
    windowHours: preferences.similarityWindowHours,
    excludedWords: Array.isArray(preferences.similarityExcludedWords) ? preferences.similarityExcludedWords.filter((word) => typeof word === "string") : [],
    titleSuffixes: Array.isArray(preferences.similarityTitleSuffixes) ? preferences.similarityTitleSuffixes.filter((suffix) => typeof suffix === "string") : []
  };
}

/** Reglas efectivas para el agrupador: cada nivel solo recibe los ajustes del usuario que le afectan. */
function getGroupingOptions({ level = DEFAULT_SIMILARITY_LEVEL, percent, windowHours, excludedWords = [], titleSuffixes = [] }: GroupingSettings) {
  return {
    level,
    excludedWords,
    titleSuffixes,
    similarityThreshold: getEffectiveSimilarityThreshold(level, percent),
    maxTimeDifferenceHours: getEffectiveWindowHours(level, windowHours)
  };
}

// Huella de las entradas (títulos, URLs, fechas y categorías) y de las reglas efectivas; el estado de lectura no altera los grupos.
// Dos FNV-1a de 32 bits con semillas distintas evitan guardar textos de cientos de KB con un riesgo de colisión despreciable.
export function getSimilarGroupsSignature(entries: FeedEntry[], settings: GroupingSettings): string {
  const text = [JSON.stringify(getGroupingOptions(settings)), ...entries.map((entry) => `${getSimilarEntryKey(entry)}\u0000${entry.item.title}\u0000${entry.item.url}\u0000${entry.item.date}\u0000${(entry.item.categories || []).join("\u0002")}`)].join("\u0001");
  let first = 0x811c9dc5;
  let second = 0x01000193;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x5bd1e995);
  }
  return `${text.length}:${(first >>> 0).toString(16)}:${(second >>> 0).toString(16)}`;
}

export function computeSimilarGroups(entries: FeedEntry[], settings: GroupingSettings, signature = getSimilarGroupsSignature(entries, settings)): SimilarGroupsCache {
  return { signature, groups: RssEntryGrouping.groupEntries(entries, getGroupingOptions(settings)).map((group) => group.map(getSimilarEntryKey)) };
}
