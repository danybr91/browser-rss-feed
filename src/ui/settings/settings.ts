/*
 * Gestiona la navegación entre las secciones de ajustes.
 */
// Navegación y estado de la sección de ajustes.
import { appState } from "../app-state";
import { dataRepository } from "../../services/data-repository";
import { i18n } from "../../services/localization";
import { $, clearSelectedEntry, navigateBack, pushCurrentView, renderTagSuggestions, showManagerPage, showNotification } from "../shared-context";
import { renderFeedList } from "./sources/list/list";
import { setExclusionRows } from "./sources/form/exclusions";


$("settings").onclick = async () => {
  const managerVisible = !$("manager").hidden;
  if (managerVisible && appState.currentManagerPage !== "source-form") {
    await navigateBack();
    return;
  }
  pushCurrentView();
  appState.showingFavorites = false;
  const { lastSettingsPage } = await dataRepository.read("lastSettingsPage");
  const page = lastSettingsPage === "general-settings" || lastSettingsPage === "experimental-settings" || lastSettingsPage === "backup-settings"
    ? lastSettingsPage
    : "source-list";
  $("reader").hidden = true; $("manager").hidden = false; showManagerPage(page);
  if (page === "source-list") renderFeedList();
};
$("open-reader-tab").onclick = async () => {
  const favoritesParameter = appState.showingFavorites ? "&favorites=1" : "";
  try {
    await browser.tabs.create({ url: browser.runtime.getURL("src/main.html") + "?reader=1" + favoritesParameter });
  } catch (error) {
    showNotification(`${i18n("browserTabOpenError", "No se pudo abrir el lector en una pestaña:")} ${error instanceof Error ? error.message : String(error)}`);
  }
};
document.querySelectorAll("[data-settings-page]").forEach((tab) => {
  tab.onclick = async () => {
    const page = tab.dataset.settingsPage as "source-list" | "general-settings" | "experimental-settings" | "backup-settings";
    showManagerPage(page);
    await dataRepository.write({ lastSettingsPage: page });
  };
  tab.onkeydown = (event) => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const tabs = [...document.querySelectorAll("[data-settings-page]")];
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const next = tabs[(tabs.indexOf(tab) + direction + tabs.length) % tabs.length];
    next.focus();
    next.click();
  };
});
$("panel-back").onclick = async () => {
  if (appState.showingFavorites) {
    await navigateBack();
    return;
  }
  if (appState.currentManagerPage === "source-form") {
    if ($("feed-id").value && !appState.viewNavigationStack.length) {
      await dataRepository.delete(["feedDraft", "pendingFeedLink"]);
      showManagerPage("source-list");
      renderFeedList();
    } else await navigateBack();
    return;
  }
  await navigateBack();
};
$("add-feed").onclick = async () => {
  if (!$("manager").hidden && appState.currentManagerPage === "source-form") {
    await navigateBack();
    return;
  }
  pushCurrentView();
  appState.showingFavorites = false;
  await clearSelectedEntry();
  $("reader").hidden = true;
  $("manager").hidden = false;
  $("feed-form").reset(); $("feed-id").value = "";
  setExclusionRows([]);
  showManagerPage("source-form");
  renderTagSuggestions();
};
