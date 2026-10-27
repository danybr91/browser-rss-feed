/* Captura y presenta los atajos configurables para categorías y entradas. */
import { i18n } from "../../../services/localization";
import type { RSSPreferences } from "../../../models/preferences";

export type Shortcut = NonNullable<RSSPreferences["entryActionShortcut"]>;
export type ShortcutKey = "categoryActionShortcut" | "entryActionShortcut";

function getModifiers(event: KeyboardEvent | MouseEvent): string[] {
  const modifiers: string[] = [];
  if (event.ctrlKey || event.metaKey) modifiers.push("ctrlOrMeta");
  if (event.shiftKey) modifiers.push("shift");
  if (event.altKey) modifiers.push("alt");
  return modifiers;
}

function formatShortcut(shortcut: Shortcut | undefined): string {
  if (!shortcut || shortcut.type === "none") return i18n("shortcutNotSet", "Sin configurar");
  const modifierLabels: Record<string, string> = {
    ctrlOrMeta: i18n("modifierControl", "Ctrl/⌘"),
    shift: i18n("modifierShift", "Mayús"),
    alt: i18n("modifierAlt", "Alt")
  };
  const parts = shortcut.modifiers.map((modifier) => modifierLabels[modifier] || modifier);
  if (shortcut.type === "key") parts.push(shortcut.key.length === 1 ? shortcut.key.toLocaleUpperCase() : shortcut.key);
  else parts.push(i18n(`mouseButton${shortcut.button}`, ["Clic izquierdo", "Clic central", "Clic derecho", "Botón atrás", "Botón adelante"][shortcut.button] || "Botón del ratón"));
  return parts.join(" + ");
}

export function initializeShortcutCapture(
  key: ShortcutKey,
  onSave: (key: ShortcutKey, shortcut: Shortcut) => Promise<void>
): void {
  const button = document.getElementById(`${key}-capture`) as unknown as HTMLButtonElement;
  const clearButton = document.getElementById(`${key}-clear`) as unknown as HTMLButtonElement;
  const output = document.getElementById(`${key}-value`) as unknown as HTMLOutputElement;
  let cancelCapture: (() => void) | null = null;

  const render = (shortcut?: Shortcut) => {
    output.textContent = formatShortcut(shortcut);
  };
  button.addEventListener("click", () => {
    cancelCapture?.();
    button.textContent = i18n("pressShortcut", "Pulsa una tecla o combinación de ratón…");
    clearButton.setAttribute("aria-label", i18n("cancelShortcut", "Cancelar"));
    clearButton.title = i18n("cancelShortcut", "Cancelar");
    const finish = () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      cancelCapture = null;
      button.textContent = i18n("configureShortcut", "Configurar atajo");
      clearButton.setAttribute("aria-label", i18n("clearShortcut", "Borrar atajo"));
      clearButton.title = i18n("clearShortcut", "Borrar atajo");
    };
    const save = (shortcut: Shortcut) => {
      finish();
      render(shortcut);
      void onSave(key, shortcut);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        finish();
        return;
      }
      if (["Control", "Shift", "Alt", "Meta"].includes(event.key)) return;
      save({ type: "key", key: event.key, modifiers: getModifiers(event) });
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      if (event.target instanceof Node && clearButton.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      save({ type: "mouse", button: event.button, modifiers: getModifiers(event) });
    };
    cancelCapture = finish;
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
  });
  clearButton.addEventListener("click", async () => {
    if (cancelCapture) {
      cancelCapture();
      return;
    }
    render({ type: "none" });
    await onSave(key, { type: "none" });
  });

  render();
  button.textContent = i18n("configureShortcut", "Configurar atajo");
  button.dataset.renderShortcut = "true";
  button.addEventListener("render-shortcut", (event) => render((event as CustomEvent<Shortcut>).detail));
}

export function renderActionShortcut(key: ShortcutKey, shortcut: Shortcut | undefined): void {
  const button = document.getElementById(`${key}-capture`);
  button?.dispatchEvent(new CustomEvent("render-shortcut", { detail: shortcut }));
}
