/*
 * Dibuja la lista de fuentes y gestiona su edición y borrado.
 */
// Renderizado y acciones de la lista de fuentes.

function appendButtonIcon(button, iconName, label) {
  button.append(createIcon(iconName), document.createTextNode(label));
}

function renderFeedList() {
  const list = $("feed-list");
  list.replaceChildren();
  for (const feed of feeds) {
    const row = document.createElement("li");
    row.className = "feed-row";

    const name = document.createElement("span");
    name.className = "feed-name";
    name.textContent = feed.title;
    row.append(name);

    const edit = document.createElement("button");
    appendButtonIcon(edit, "pencil", "Editar");
    edit.onclick = () => editFeed(feed.id);
    row.append(edit);

    const remove = document.createElement("button");
    appendButtonIcon(remove, "trash", "Borrar");
    remove.onclick = () => deleteFeed(feed.id);
    row.append(remove);
    list.append(row);
  }
}

async function editFeed(feedId) {
  await clearSelectedEntry();
  const feed = feeds.find((item) => item.id === feedId);
  if (!feed) return;
  $("feed-id").value = feed.id;
  $("feed-title").value = feed.title;
  $("feed-url").value = feed.url;
  $("feed-tags").value = (feed.tags || []).join(", ");
  renderTagSuggestions();
  $("reader").hidden = true;
  $("manager").hidden = false;
  showManagerPage("source-form");
  persistFeedDraft({ managerVisible: true, page: "source-form" });
  window.scrollTo(0, 0);
}

async function deleteFeed(feedId) {
  if (!feeds.some((feed) => feed.id === feedId)) return;
  feeds = feeds.filter((feed) => feed.id !== feedId);
  const availableTags = new Set(getAvailableTags());
  selectedTags = selectedTags.filter((tag) => availableTags.has(tag));
  preferences.selectedTags = selectedTags;
  preferences.badgeTags = preferences.badgeTags.filter((tag) => availableTags.has(tag));
  renderTagSuggestions();
  await save();
  renderFeedList();
  render();
}
