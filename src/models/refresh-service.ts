import type { RSSFeed } from "./feed";
import type { RSSFeedItem } from "./feed-item";
import type { RSSPreferences } from "./preferences";

export type RSSRefreshResult = {
  feeds: RSSFeed[];
  lastUpdated: number;
  lastRefreshNewCount: number;
};

export type RSSRefreshDependencies = {
  getFeedsAndPreferences: () => Promise<{ feeds?: RSSFeed[]; preferences?: RSSPreferences }>;
  clearDismissedErrors: () => Promise<unknown>;
  fetchFeedItems: (feed: RSSFeed) => Promise<RSSFeedItem[]>;
  saveRefreshResult: (result: RSSRefreshResult) => Promise<unknown>;
  notifyRefreshing: () => void;
  notifyUpdated: () => void;
  notifyUpdatedCategories: (tags: string[]) => void;
  notifyRefreshFinished: () => void;
  scheduleNextRefresh: () => Promise<unknown>;
  reportRefreshError: (error: unknown) => void;
};

export type RSSRefreshServiceContract = {
  isRefreshing: () => boolean;
  refresh: () => Promise<void>;
  refreshAndSchedule: () => Promise<void>;
};

export type RSSRefreshServiceApi = {
  create: (dependencies: RSSRefreshDependencies) => RSSRefreshServiceContract;
  getBadgeTags: (feeds: RSSFeed[], preferences: RSSPreferences) => Set<string>;
  getRefreshIntervalMinutes: (preferences: RSSPreferences) => number;
  getUnreadCount: (feeds: RSSFeed[], preferences: RSSPreferences) => number;
};
