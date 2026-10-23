/*
 * Gestiona la navegación entre las secciones de ajustes.
 */
// Navegación y estado de la sección de ajustes.

$("settings").onclick = async () => {
  await browser.storage.local.remove("feedDraft");
  showingFavorites = false;
  $("reader").hidden = true; $("manager").hidden = false; showManagerPage("source-list"); renderFeedList();
};
$("open-reader-tab").onclick = async () => {
  const favoritesParameter = showingFavorites ? "&favorites=1" : "";
  try {
    await browser.tabs.create({ url: browser.runtime.getURL("src/main.html") + "?reader=1" + favoritesParameter });
  } catch (error) {
    showNotification(`No se pudo abrir el lector en una pestaña: ${error instanceof Error ? error.message : String(error)}`);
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
  if (showingFavorites) {
    await returnFromFavorites();
    return;
  }
  if (currentManagerPage === "source-form") {
    if (contextFeedAdd) {
      const { suspendedFeedDraft } = await browser.storage.local.get("suspendedFeedDraft");
      if (suspendedFeedDraft) await browser.storage.local.set({ feedDraft: suspendedFeedDraft });
      else await browser.storage.local.remove("feedDraft");
      await browser.storage.local.remove(["pendingFeedLink", "suspendedFeedDraft"]);
      contextFeedAdd = false;
      await load();
      return;
    }
    await browser.storage.local.remove("feedDraft");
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
  await browser.storage.local.remove("feedDraft");
  $("manager").hidden = true; $("reader").hidden = false; render();
  updateReaderHeader();
};
$("add-feed").onclick = async () => {
  showingFavorites = false;
  await clearSelectedEntry();
  $("reader").hidden = true;
  $("manager").hidden = false;
  $("feed-form").reset(); $("feed-id").value = "";
  showManagerPage("source-form");
  renderTagSuggestions();
  persistFeedDraft({ managerVisible: true, page: "source-form" });
};
