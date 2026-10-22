// Análisis de solicitudes RSS.
browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== "parse-rss-feed") return;
  try {
    sendResponse({ items: parseFeedItems(message.xmlText, message.feedUrl) });
  } catch (error) {
    sendResponse({ error: error.message });
  }
  return true;
});
