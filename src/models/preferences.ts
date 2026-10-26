export interface RSSPreferences {
  selectedTags?: string[];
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
  similarityLevel?: "related" | "slightly-similar" | "somewhat-similar" | "very-similar" | "identical";
  [key: string]: any;
}
