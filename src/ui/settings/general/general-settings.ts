/*
 * Guarda las preferencias generales.
 */
import { appState } from "../../app-state";
import { $, getAvailableTags, refreshReader, save } from "../../shared-context";
import type { RSSPreferences } from "../../../models/preferences";
import { initializeShortcutCapture, type ShortcutKey } from "./action-shortcut";

$("scale-categories-by-unread").onchange = async () => {
  appState.preferences.scaleCategoriesByUnread = $("scale-categories-by-unread").checked;
  await save();
  refreshReader();
};

$("allow-multiple-categories").onchange = async () => {
  const availableTags = getAvailableTags();
  const selection = appState.selectedTags.filter((tag) => availableTags.includes(tag));
  const allowMultiple = $("allow-multiple-categories").checked;
  appState.preferences.allowMultipleCategories = allowMultiple;
  appState.selectedTags = allowMultiple
    ? selection.length ? selection : availableTags
    : selection.length === availableTags.length ? [] : selection.slice(0, 1);
  appState.preferences.selectedTags = appState.selectedTags;
  await save();
  refreshReader();
};

$("category-special-action").onchange = async () => {
  const action = $("category-special-action").value;
  appState.preferences.categorySpecialAction = ["select-only", "toggle-notifications", "mark-read", "mark-unshown-read"].includes(action)
    ? action as NonNullable<RSSPreferences["categorySpecialAction"]>
    : "mark-read";
  await save();
};

for (const key of ["categoryActionShortcut", "entryActionShortcut"] as ShortcutKey[]) {
  initializeShortcutCapture(key, async (shortcutKey, shortcut) => {
    appState.preferences[shortcutKey] = shortcut;
    await save();
  });
}


$("refresh-interval").onchange = async () => {
  const input = $("refresh-interval");
  const interval = Number(input.value);
  if (!Number.isSafeInteger(interval) || interval < 1) {
    input.value = String(appState.preferences.refreshIntervalMinutes);
    return;
  }
  appState.preferences.refreshIntervalMinutes = interval;
  await save();
};
$("media-display").onchange = async () => {
  appState.preferences.mediaDisplay = $("media-display").value === "text" ? "text" : "media";
  await save();
  refreshReader();
};
$("show-categories-in-list").onchange = async () => {
  appState.preferences.showCategoriesInList = $("show-categories-in-list").checked;
  await save();
  refreshReader();
};
$("entry-date-format").onchange = async () => {
  appState.preferences.entryDateFormat = ["short", "long", "iso"].includes($("entry-date-format").value)
    ? $("entry-date-format").value as RSSPreferences["entryDateFormat"]
    : "short";
  await save();
  refreshReader();
};
$("entry-special-action").onchange = async () => {
  const action = $("entry-special-action").value;
  appState.preferences.entrySpecialAction = ["open-tab", "toggle-favorite", "toggle-read", "mark-following-read", "mark-following-unread", "mark-similars-read", "mark-similars-unread"].includes(action)
    ? action as NonNullable<RSSPreferences["entrySpecialAction"]>
    : "mark-similars-read";
  await save();
};
