import type { SimilarityLevel } from "./similarity-level";

export interface RSSPreferences {
  categoryActionShortcut?: { type: "none" } | { type: "key"; key: string; modifiers: string[] } | { type: "mouse"; button: number; modifiers: string[] };
  entryActionShortcut?: { type: "none" } | { type: "key"; key: string; modifiers: string[] } | { type: "mouse"; button: number; modifiers: string[] };
  selectedTags?: string[];
  categoryOrder?: string[];
  categorySpecialAction?: "select-only" | "toggle-notifications" | "mark-read" | "mark-unshown-read";
  entrySpecialAction?: "open-tab" | "toggle-favorite" | "toggle-read" | "mark-following-read" | "mark-following-unread" | "mark-similars-read" | "mark-similars-unread";
  badgeTags?: string[];
  entryOrder?: "asc" | "desc";
  entrySearch?: string;
  entryDateRange?: "12h" | "1d" | "3d" | "7d" | "all";
  entryDateFormat?: "short" | "long" | "iso";
  mediaDisplay?: "media" | "text";
  refreshIntervalMinutes?: number;
  unreadOnly?: boolean;
  similarOnly?: boolean;
  showCategoriesInList?: boolean;
  scaleCategoriesByUnread?: boolean;
  allowMultipleCategories?: boolean;
  groupSimilarEntries?: boolean;
  similarityLevel?: SimilarityLevel;
  similarityThresholdPercent?: number;
  similarityWindowHours?: number;
  similarityExcludedWords?: string[];
  similarityTitleSuffixes?: string[];
  [key: string]: any;
}
