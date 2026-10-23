/*
 * Responde a las solicitudes del proceso de fondo y analiza feeds RSS/Atom.
 */
// Análisis de solicitudes RSS.
import { parseFeedItems } from "../services/feed-parser";

browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== "parse-rss-feed") return;
  try {
    sendResponse({ items: parseFeedItems(message.xmlText, message.feedUrl) });
  } catch (error) {
    sendResponse({ error: error instanceof Error ? error.message : String(error) });
  }
  return true;
});
