import type { RSSFeed } from "./feed";
import type { RSSFeedItem } from "./feed-item";
import type { RSSPreferences } from "./preferences";

export interface RSSAppState {
  pageParameters: URLSearchParams;
  standaloneImport: boolean;
  standaloneReader: boolean;
  feeds: RSSFeed[];
  favorites: RSSFeedItem[];
  showingFavorites: boolean;
  preferences: RSSPreferences;
  currentManagerPage: string;
  selectedEntryId: string;
  selectedEntryFeedId: string;
  detailNavigationStack: any[];
  pendingDetailRestore: any;
  selectedTags: string[];
  categoryClickTimer: ReturnType<typeof setTimeout> | null;
  pendingCategoryTag: string;
  dismissedFeedErrors: Set<string>;
  notificationToast: HTMLDivElement;
  notificationMessage: HTMLSpanElement;
  notificationProgress: HTMLSpanElement;
  notificationTimer: ReturnType<typeof setTimeout> | 0;
  contextCategoryTag: string;
  contextFeedAdd: boolean;
  contextEntry: any;
}
