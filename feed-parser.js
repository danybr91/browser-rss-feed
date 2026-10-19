function parseFeedItem(node, fallbackTitle = "") {
  const text = (selector) => node.querySelector(selector)?.textContent?.trim() || "";
  const link = node.querySelector("link[rel='alternate']")?.getAttribute("href") ||
    node.querySelector("link")?.getAttribute("href") || text("link");
  const id = text("guid") || text("id") || link;
  const description = node.getElementsByTagNameNS("*", "encoded")[0]?.textContent?.trim() ||
    text("description") || text("summary") || text("content");
  return {
    id,
    title: text("title") || fallbackTitle,
    url: link,
    date: text("pubDate") || text("published") || text("updated"),
    description
  };
}

function isHttpUrl(value) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
