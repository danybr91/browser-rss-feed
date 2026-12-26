import type { RSSFeedItem } from "./feed-item";

export type ExclusionField = "title" | "description" | "url" | "categories";

export interface FeedExclusion {
  type: "text" | "regex";
  value: string;
  fields: ExclusionField[];
}

export interface RSSFeed {
  id: string;
  title?: string;
  url?: string;
  tags?: string[];
  exclusions?: FeedExclusion[];
  visits?: number;
  items?: RSSFeedItem[];
  initialized?: boolean;
  error?: string;
  notify?: boolean;
  [key: string]: any;
}
