/* Traduce al inglés cuando hay catálogo; el texto fuente en español sirve de fallback. */
export function getUILanguage(): string {
  try {
    const extensionLocale = typeof browser !== "undefined" ? browser.i18n?.getUILanguage?.() : "";
    return extensionLocale || globalThis.navigator?.language || "es";
  } catch {
    return "es";
  }
}

export function i18n(messageKey: string, fallbackText = messageKey, substitutions?: string | string[]): string {
  const locale = getUILanguage().toLowerCase().split(/[-_]/)[0];
  let message = "";
  try {
    if (locale === "en") message = browser.i18n?.getMessage?.(messageKey) || "";
  } catch { }
  const values = Array.isArray(substitutions) ? substitutions : substitutions === undefined ? [] : [substitutions];
  return values.reduce((result, value, index) => result.replaceAll(`{${index}}`, value), message || fallbackText);
}

export function localizeDocument(root: ParentNode = document): void {
  if (root === document) {
    const locale = getUILanguage();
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
