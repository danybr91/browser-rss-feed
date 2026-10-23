type RSSRefreshResult = {
  feeds: RSSFeed[];
  lastUpdated: number;
  lastRefreshNewCount: number;
};

type RSSRefreshDependencies = {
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

type RSSRefreshService = {
  isRefreshing: () => boolean;
  refresh: () => Promise<void>;
  refreshAndSchedule: () => Promise<void>;
};

type RSSRefreshServiceApi = {
  create: (dependencies: RSSRefreshDependencies) => RSSRefreshService;
  getBadgeTags: (feeds: RSSFeed[], preferences: RSSPreferences) => Set<string>;
  getRefreshIntervalMinutes: (preferences: RSSPreferences) => number;
  getUnreadCount: (feeds: RSSFeed[], preferences: RSSPreferences) => number;
};
