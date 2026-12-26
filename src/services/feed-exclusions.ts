import type { ExclusionField, FeedExclusion, RSSFeed } from "../models/feed";
import type { RSSFeedItem } from "../models/feed-item";
import { getFeedBodyText } from "./feed-text";

export const EXCLUSION_FIELDS: ExclusionField[] = ["title", "description", "url", "categories"];

export function normalizeExclusions(value: unknown): FeedExclusion[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((rule) => {
    if (!rule || !["text", "regex"].includes(rule.type) || typeof rule.value !== "string" || !rule.value.trim()) return [];
    const fields = EXCLUSION_FIELDS.filter((field) => Array.isArray(rule.fields) && rule.fields.includes(field));
    if (!fields.length) return [];
    if (rule.type === "regex") {
      try { new RegExp(rule.value, "i"); } catch { return []; }
    }
    return [{ type: rule.type, value: rule.value, fields }];
  });
}

export function isExcluded(item: RSSFeedItem, rules: FeedExclusion[] = []): boolean {
  return rules.some((rule) => {
    if (!rule.value || !Array.isArray(rule.fields)) return false;
    let matches: (text: string) => boolean;
    if (rule.type === "regex") {
      try {
        const expression = new RegExp(rule.value, "i");
        matches = (text) => expression.test(text);
      } catch { return false; }
    } else {
      const query = rule.value.toLocaleLowerCase();
      matches = (text) => text.toLocaleLowerCase().includes(query);
    }
    return rule.fields.some((field) => {
      if (field === "categories") return (item.categories || []).some((category) => matches(String(category)));
      const value = field === "url" ? item.url || item.link
        : field === "description" ? item.descriptionText ?? getFeedBodyText(item.description)
          : item[field];
      return typeof value === "string" && matches(value);
    });
  });
}

export function getVisibleFeedItems(feed: RSSFeed): RSSFeedItem[] {
  return (feed.items || []).filter((item) => !isExcluded(item, feed.exclusions));
}
