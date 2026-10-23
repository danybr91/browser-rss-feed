/* Declaraciones globales para el DOM y las APIs disponibles en los scripts clásicos. */

interface AppElement extends HTMLElement {
  value: string;
  checked: boolean;
  disabled: boolean;
  files: FileList | null;
  dateTime: string;
  options: HTMLOptionsCollection;
  selectedIndex: number;
  href: string;
  referrerPolicy: string;
  click(): void;
  reset(): void;
}

declare const browser: any;
declare function importScripts(...scripts: string[]): void;
declare const RSSRefreshService: RSSRefreshServiceApi;
declare const RSSFeedParser: (xmlText: string) => { feed: any };
declare const RssEntryGrouping: {
  groupEntries: (entries: any[], options?: any) => any[][];
  getTitleSimilarity: (left: string, right: string) => number;
  SIMILARITY_LEVELS: Record<string, any>;
};

interface Document {
  getElementById(elementId: string): AppElement | null;
  querySelector<E extends Element = AppElement>(selectors: string): E | null;
  querySelectorAll<E extends Element = AppElement>(selectors: string): NodeListOf<E>;
}

interface Element {
  querySelector<E extends Element = AppElement>(selectors: string): E | null;
  querySelectorAll<E extends Element = AppElement>(selectors: string): NodeListOf<E>;
}
