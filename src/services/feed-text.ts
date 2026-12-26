export function getFeedBodyText(description = ""): string {
  if (typeof DOMParser !== "undefined") {
    const body = new DOMParser().parseFromString(description, "text/html").body;
    body.querySelectorAll("script, style, noscript").forEach((element) => element.remove());
    return body.textContent.trim();
  }
  return description
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<[^>]*>/g, " ")
    .trim();
}
