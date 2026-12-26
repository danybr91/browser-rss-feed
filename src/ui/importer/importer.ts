/* Abre el importador y exporta la configuración desde los ajustes. */
import { appState } from "../app-state";
import { i18n } from "../../services/localization";
import { $, DEFAULT_SIMILARITY_LEVEL, normalizeSimilarityLevel, openImporter } from "../shared-context";
import { load, render, setRefreshing } from "../reader/reader";

$("import-file-button").onclick = openImporter;

function download(name, content, type) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

$("export-json").onclick = () => {
  const feedSettings = appState.feeds.map(({ id, title, url, tags, exclusions }) => ({ id, title, url, tags, exclusions }));
  const preferences = {
    ...appState.preferences,
    badgeTags: Array.isArray(appState.preferences.badgeTags) ? [...appState.preferences.badgeTags] : [],
    entryDateFormat: ["short", "long", "iso"].includes(appState.preferences.entryDateFormat) ? appState.preferences.entryDateFormat : "short",
    similarityLevel: normalizeSimilarityLevel(appState.preferences.similarityLevel, DEFAULT_SIMILARITY_LEVEL)
  };
  const availableCategories = [...new Set(appState.feeds.flatMap((feed) => feed.tags || []))];
  const savedCategoryOrder = Array.isArray(preferences.categoryOrder)
    ? preferences.categoryOrder.filter((tag) => availableCategories.includes(tag))
    : [];
  const categories = [...savedCategoryOrder, ...availableCategories.filter((tag) => !savedCategoryOrder.includes(tag))];
  delete preferences.categoryOrder;
  const filters = {};
  for (const key of ["selectedTags", "unreadOnly", "similarOnly", "entryOrder", "entrySearch", "entryDateRange"]) {
    if (key in preferences) {
      filters[key] = preferences[key];
      delete preferences[key];
    }
  }
  download("feeds.json", JSON.stringify({ version: 1, feeds: feedSettings, categories, preferences, filters, favorites: appState.favorites }, null, 2), "application/json");
};

browser.runtime.onMessage.addListener(async (message) => {
  if (message.type === "refreshing") {
    setRefreshing(true);
    appState.dismissedFeedErrors.clear();
    render();
  } else if (message.type === "updated" || message.type === "imported") load();
  else if (message.type === "refresh-finished") {
    await load();
    setRefreshing(false);
  }
});
