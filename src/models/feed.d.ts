interface RSSFeed {
  id: string;
  title?: string;
  url?: string;
  tags?: string[];
  visits?: number;
  items?: RSSFeedItem[];
  initialized?: boolean;
  error?: string;
  notify?: boolean;
  [key: string]: any;
}
