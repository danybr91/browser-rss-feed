import type { RSSPreferences } from "../models/preferences";

export type ActionShortcut = NonNullable<RSSPreferences["entryActionShortcut"]>;

export function normalizeActionShortcut(value: unknown, legacyTrigger: unknown): ActionShortcut {
  if (value && typeof value === "object") {
    const shortcut = value as Record<string, unknown>;
    const modifiers = Array.isArray(shortcut.modifiers)
      ? [...new Set(shortcut.modifiers.filter((modifier): modifier is string => ["ctrlOrMeta", "shift", "alt"].includes(String(modifier))))]
      : [];
    if (shortcut.type === "none") return { type: "none" };
    if (shortcut.type === "key" && typeof shortcut.key === "string" && shortcut.key.length > 0 && shortcut.key.length <= 32) {
      return { type: "key", key: shortcut.key, modifiers };
    }
    if (shortcut.type === "mouse" && Number.isInteger(shortcut.button) && Number(shortcut.button) >= 0 && Number(shortcut.button) <= 4) {
      return { type: "mouse", button: Number(shortcut.button), modifiers };
    }
  }

  const legacy: Record<string, ActionShortcut> = {
    none: { type: "none" },
    middle: { type: "mouse", button: 1, modifiers: [] },
    extra: { type: "mouse", button: 3, modifiers: [] },
    "ctrl-click": { type: "mouse", button: 0, modifiers: ["ctrlOrMeta"] },
    "shift-click": { type: "mouse", button: 0, modifiers: ["shift"] },
    "alt-click": { type: "mouse", button: 0, modifiers: ["alt"] }
  };
  return legacy[String(legacyTrigger)] || { type: "mouse", button: 0, modifiers: ["ctrlOrMeta"] };
}
