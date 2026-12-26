export interface RSSFeedMedia {
  url: string;
  kind: string;
  type?: string;
}

export interface RSSFeedItem {
  id: string;
  title?: string;
  description?: string;
  descriptionText?: string;
  date?: string;
  link?: string;
  url?: string;
  sourceTitle?: string;
  unread?: boolean;
  categories?: any[];
  media?: RSSFeedMedia[];
  [key: string]: any;
}
