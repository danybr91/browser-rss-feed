function safeHttpUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function formatRelatedDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function appendRelatedEntry(entry) {
  const card = document.createElement("li");
  card.className = "related-entry";
  const url = safeHttpUrl(entry.item.url);
  const title = entry.item.title || "Entrada sin título";
  if (url) {
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = title;
    card.append(link);
  } else {
    const label = document.createElement("strong");
    label.textContent = title;
    card.append(label);
  }
  const metadata = [entry.item.sourceTitle || entry.feed.title, formatRelatedDate(entry.item.date)].filter(Boolean).join(" · ");
  if (metadata) {
    const meta = document.createElement("p");
    meta.className = "related-meta";
    meta.textContent = metadata;
    card.append(meta);
  }
  document.getElementById("related-list").append(card);
}

async function renderRelatedEntries(feedId, itemId) {
  const status = document.getElementById("related-status");
  try {
    const { feeds = [] } = await browser.storage.local.get("feeds");
    const source = feeds.find((feed) => feed.id === feedId);
    const reference = source?.items?.find((item) => item.id === itemId);
    if (!source || !reference) {
      status.textContent = "La entrada ya no está disponible.";
      return;
    }

    document.getElementById("related-reference-title").textContent = reference.title || "Entrada sin título";
    document.getElementById("related-reference-source").textContent = reference.sourceTitle || source.title;
    const entries = feeds.flatMap((feed) => (feed.items || []).map((item) => ({ feed, item })));
    const related = RssDuplicateDetector.findRelatedEntries({ feed: source, item: reference }, entries);
    if (!related.length) {
      status.textContent = "No se encontraron noticias distintas sobre este tema.";
      return;
    }
    status.textContent = `${related.length} ${related.length === 1 ? "entrada relacionada" : "entradas relacionadas"}.`;
    related.forEach(appendRelatedEntry);
  } catch (error) {
    status.textContent = `No se pudieron cargar las entradas relacionadas: ${error.message}`;
  }
}
