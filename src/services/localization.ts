/* Traduce al inglés cuando hay catálogo; el texto fuente en español sirve de fallback. */
export function i18n(messageKey: string, fallbackText = messageKey, substitutions?: string | string[]): string {
  const locale = browser.i18n.getUILanguage().toLowerCase().split(/[-_]/)[0];
  const message = locale === "en" ? browser.i18n.getMessage(messageKey) : "";
  const values = Array.isArray(substitutions) ? substitutions : substitutions === undefined ? [] : [substitutions];
  return values.reduce((result, value, index) => result.replaceAll(`{${index}}`, value), message || fallbackText);
}

export function localizeDocument(root: ParentNode = document): void {
  if (root === document) {
    const locale = browser.i18n.getUILanguage();
    document.documentElement.lang = locale.toLowerCase().startsWith("en") ? locale : "es";
  }
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((element) => {
    element.textContent = i18n(element.dataset.i18n || "", element.textContent || "");
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-aria-label]").forEach((element) => {
    const fallbackText = element.getAttribute("aria-label") || "";
    element.setAttribute("aria-label", i18n(element.dataset.i18nAriaLabel || "", fallbackText));
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((element) => {
    element.title = i18n(element.dataset.i18nTitle || "", element.title);
  });
  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-i18n-placeholder]").forEach((element) => {
    element.placeholder = i18n(element.dataset.i18nPlaceholder || "", element.placeholder);
  });
}
