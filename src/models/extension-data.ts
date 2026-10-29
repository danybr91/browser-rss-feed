import type { RSSFeed } from "./feed";
import type { RSSFeedItem } from "./feed-item";
import type { RSSPreferences } from "./preferences";
import type { SimilarGroupsCache } from "../services/similar-groups-cache";

export interface FeedDraft {
  id?: string;
  title?: string;
  url?: string;
  tags?: string;
  scrollTop?: number;
  page?: string;
  contextAdd?: boolean;
  managerVisible?: boolean;
}

export interface ExtensionData {
  feeds: RSSFeed[];
  favorites: RSSFeedItem[];
  preferences: RSSPreferences;
  feedDraft: FeedDraft;
  suspendedFeedDraft: FeedDraft | null;
  pendingFeedLink: FeedDraft;
  selectedEntry: { feedId: string; itemId: string };
  lastUpdated: number;
  lastRefreshNewCount: number;
  dismissedFeedErrors: string[];
  importNotice: string;
  similarGroupsCache: SimilarGroupsCache;
  lastSettingsPage: "source-list" | "general-settings" | "backup-settings";
}

export type ExtensionDataKey = keyof ExtensionData;
export type ExtensionDataUpdate = Partial<ExtensionData>;
export type ExtensionDataRead<K extends ExtensionDataKey> = Partial<Pick<ExtensionData, K>>;
