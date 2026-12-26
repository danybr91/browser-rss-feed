import type { RSSFeed } from "./feed";
import type { FeedExclusion } from "./feed";
import type { RSSFeedItem } from "./feed-item";
import type { RSSPreferences } from "./preferences";
import type { SimilarGroupsCache } from "../services/similar-groups-cache";

export interface PendingFeedLink {
  url: string;
  title?: string;
}

export interface FeedDraft {
  id: string;
  title: string;
  url: string;
  tags: string;
  exclusions?: FeedExclusion[];
  scrollTop: number;
}

export interface ExtensionData {
  feeds: RSSFeed[];
  favorites: RSSFeedItem[];
  preferences: RSSPreferences;
  pendingFeedLink: PendingFeedLink;
  feedDraft: FeedDraft;
  selectedEntry: { feedId: string; itemId: string };
  lastUpdated: number;
  lastRefreshNewCount: number;
  dismissedFeedErrors: string[];
  importNotice: string;
  similarGroupsCache: SimilarGroupsCache;
  dataNoticeAccepted: boolean;
  lastSettingsPage: "source-list" | "general-settings" | "experimental-settings" | "backup-settings";
}

export type ExtensionDataKey = keyof ExtensionData;
export type ExtensionDataUpdate = Partial<ExtensionData>;
export type ExtensionDataRead<K extends ExtensionDataKey> = Partial<Pick<ExtensionData, K>>;
