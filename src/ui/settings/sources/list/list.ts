/*
 * Dibuja la lista de fuentes y gestiona su edición y borrado.
 */
// Renderizado y acciones de la lista de fuentes.
import { appState } from "../../../app-state";
import { i18n } from "../../../../services/localization";
import { $, clearSelectedEntry, createIcon, getAvailableTags, pushCurrentView, refreshReader, renderTagSuggestions, save, showManagerPage } from "../../../shared-context";
import { setExclusionRows } from "../form/exclusions";


function appendButtonIcon(button, iconName, label) {
  button.append(createIcon(iconName), document.createTextNode(label));
}

function renderFeedList() {
  const list = $("feed-list");
  list.replaceChildren();
  const search = $("source-search").value.trim().toLocaleLowerCase();
  const feeds = appState.feeds.filter((feed) =>
    `${feed.title} ${feed.url} ${(feed.tags || []).join(" ")}`.toLocaleLowerCase().includes(search)
  );
  if (!feeds.length && search) {
    const empty = document.createElement("li");
    empty.className = "feed-list-empty";
    empty.textContent = i18n("noMatchingSources", "No hay fuentes que coincidan con la búsqueda.");
    list.append(empty);
    return;
  }
  for (const feed of feeds) {
    const row = document.createElement("li");
    row.className = "feed-row";

    const name = document.createElement("span");
    name.className = "feed-name";
    name.textContent = feed.title;
    row.append(name);

    const edit = document.createElement("button");
    appendButtonIcon(edit, "pencil", i18n("edit", "Editar"));
    edit.onclick = () => editFeed(feed.id);
    row.append(edit);

    const remove = document.createElement("button");
    appendButtonIcon(remove, "trash", i18n("delete", "Borrar"));
    remove.onclick = () => deleteFeed(feed.id);
    row.append(remove);
    list.append(row);
  }
}

$("source-search").oninput = renderFeedList;

async function editFeed(feedId) {
  const feed = appState.feeds.find((item) => item.id === feedId);
  if (!feed) return;
  pushCurrentView();
  await clearSelectedEntry();
  $("feed-id").value = feed.id;
  $("feed-title").value = feed.title;
  $("feed-url").value = feed.url;
  $("feed-tags").value = (feed.tags || []).join(", ");
  setExclusionRows(feed.exclusions);
  renderTagSuggestions();
  $("reader").hidden = true;
  $("manager").hidden = false;
  showManagerPage("source-form");
  window.scrollTo(0, 0);
}

async function deleteFeed(feedId) {
  if (!appState.feeds.some((feed) => feed.id === feedId)) return;
  appState.feeds = appState.feeds.filter((feed) => feed.id !== feedId);
  const availableTags = new Set(getAvailableTags());
  appState.selectedTags = appState.selectedTags.filter((tag) => availableTags.has(tag));
  appState.preferences.selectedTags = appState.selectedTags;
  appState.preferences.badgeTags = appState.preferences.badgeTags.filter((tag) => availableTags.has(tag));
  renderTagSuggestions();
  await save();
  renderFeedList();
  refreshReader();
}

export { renderFeedList };
