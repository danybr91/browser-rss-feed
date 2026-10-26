/*
 * Gestiona la navegación entre las secciones de ajustes.
 */
// Navegación y estado de la sección de ajustes.
import { appState } from "../app-state";
import { dataRepository } from "../../services/data-repository";
import { i18n } from "../../services/localization";
import { $, clearSelectedEntry, persistFeedDraft, renderTagSuggestions, returnFromFavorites, showManagerPage, showNotification, updateReaderHeader } from "../shared-context";
import { load, render } from "../reader/reader";
import { renderFeedList } from "./sources/list/list";


$("settings").onclick = async () => {
  const managerVisible = !$("manager").hidden;
  if (managerVisible && appState.currentManagerPage !== "source-form") {
    await dataRepository.delete("feedDraft");
    await returnFromFavorites();
    return;
  }
  await dataRepository.delete("feedDraft");
  appState.showingFavorites = false;
  $("reader").hidden = true; $("manager").hidden = false; showManagerPage("source-list"); renderFeedList();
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
  tab.onclick = () => showManagerPage(tab.dataset.settingsPage);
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
    await returnFromFavorites();
    return;
  }
  if (appState.currentManagerPage === "source-form") {
    if (appState.contextFeedAdd) {
      const { suspendedFeedDraft } = await dataRepository.read("suspendedFeedDraft");
      if (suspendedFeedDraft) await dataRepository.write({ feedDraft: suspendedFeedDraft });
      else await dataRepository.delete("feedDraft");
      await dataRepository.delete(["pendingFeedLink", "suspendedFeedDraft"]);
      appState.contextFeedAdd = false;
      await load();
      return;
    }
    await dataRepository.delete("feedDraft");
    if ($("feed-id").value) {
      showManagerPage("source-list");
      renderFeedList();
    } else {
      $("manager").hidden = true;
      $("reader").hidden = false;
      render();
      updateReaderHeader();
    }
    return;
  }
  await dataRepository.delete("feedDraft");
  $("manager").hidden = true; $("reader").hidden = false; render();
  updateReaderHeader();
};
$("add-feed").onclick = async () => {
  if (!$("manager").hidden && appState.currentManagerPage === "source-form") {
    await dataRepository.delete(["feedDraft", "pendingFeedLink", "suspendedFeedDraft"]);
    appState.contextFeedAdd = false;
    await returnFromFavorites();
    return;
  }
  appState.showingFavorites = false;
  await clearSelectedEntry();
  $("reader").hidden = true;
  $("manager").hidden = false;
  $("feed-form").reset(); $("feed-id").value = "";
  showManagerPage("source-form");
  renderTagSuggestions();
  persistFeedDraft({ managerVisible: true, page: "source-form" });
};
