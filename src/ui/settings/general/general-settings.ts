/*
 * Guarda las preferencias generales y configura el nivel de agrupación.
 */
// Preferencias generales y nivel de agrupación.
import { appState } from "../../app-state";
import { i18n } from "../../../services/localization";
import { $, DEFAULT_SIMILARITY_LEVEL, getAvailableTags, refreshReader, save, SIMILARITY_LEVEL_OPTIONS } from "../../shared-context";
import { getEffectiveWindowHours, levelUsesUserThreshold, MAX_SIMILARITY_WINDOW_HOURS, normalizeSimilarityThresholdPercent, normalizeSimilarityWindowHours, SIMILARITY_LEVELS as SIMILARITY_LEVEL_DEFINITIONS } from "../../../models/similarity-level";
import type { RSSPreferences } from "../../../models/preferences";
import { initializeShortcutCapture, type ShortcutKey } from "./action-shortcut";

const levelLabels = $("similarity-level-labels");
levelLabels.replaceChildren(...SIMILARITY_LEVEL_OPTIONS.map(({ label }, index) => {
  const span = document.createElement("span");
  span.textContent = label;
  if (index > 0 && index < SIMILARITY_LEVEL_OPTIONS.length - 1) {
    span.style.left = `${(index / (SIMILARITY_LEVEL_OPTIONS.length - 1)) * 100}%`;
  }
  return span;
}));
$("similar-threshold").setAttribute("max", String(SIMILARITY_LEVEL_OPTIONS.length - 1));
$("similar-threshold").value = String(getSimilarityLevelIndex());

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
$("group-similar-entries").onchange = async () => {
  appState.preferences.groupSimilarEntries = $("group-similar-entries").checked;
  updateThresholdDisplay();
  await save();
  refreshReader();
};
function getSimilarityLevelIndex() {
  return SIMILARITY_LEVEL_OPTIONS.findIndex((level) => level.id === (appState.preferences.similarityLevel || DEFAULT_SIMILARITY_LEVEL));
}

function updateThresholdDisplay() {
  const similarInput = $("similar-threshold");
  const index = Number(similarInput.value);
  const level = SIMILARITY_LEVEL_OPTIONS[index] || SIMILARITY_LEVEL_OPTIONS[getSimilarityLevelIndex()];
  const definition = SIMILARITY_LEVEL_DEFINITIONS[level.id];
  const criteria = definition.rules;
  $("similar-threshold-value").value = level.label;
  $("similarity-percent-setting").hidden = criteria.urlOnly;
  const usesPercent = levelUsesUserThreshold(level.id);
  $("similarity-percent-label").hidden = !usesPercent;
  $("similarity-percent-control").hidden = !usesPercent;
  $("similarity-percent-not-applicable").hidden = usesPercent;
  $("similarity-percent").disabled = !appState.preferences.groupSimilarEntries;
  $("similarity-excluded-words").disabled = !appState.preferences.groupSimilarEntries;
  $("similarity-percent").value = String(normalizeSimilarityThresholdPercent(appState.preferences.similarityThresholdPercent));
  $("similarity-percent-label").classList.toggle("is-disabled", !appState.preferences.groupSimilarEntries);
  $("similarity-percent-control").classList.toggle("is-disabled", !appState.preferences.groupSimilarEntries);
  updateSimilarityPercentDisplay();
  similarInput.disabled = !appState.preferences.groupSimilarEntries;
  $("similarity-threshold-label").classList.toggle("is-disabled", !appState.preferences.groupSimilarEntries);
  $("similarity-threshold-control").classList.toggle("is-disabled", !appState.preferences.groupSimilarEntries);
  $("similarity-options-hint").textContent = appState.preferences.groupSimilarEntries
    ? i18n("groupingHintLevel", "La más reciente aparece primero; las demás se muestran como «{0}».", level.label)
    : i18n("groupingDisabled", "Las entradas se mostrarán por separado.");
  similarInput.setAttribute("aria-valuetext", level.label);
  $("similarity-threshold-fill").style.width = `${(index / (SIMILARITY_LEVEL_OPTIONS.length - 1)) * 100}%`;
  const similarityRule = i18n(definition.descriptionKey, definition.description);
  const windowHours = getEffectiveWindowHours(level.id, appState.preferences.similarityWindowHours);
  $("similarity-window-setting").hidden = level.id !== "somewhat-similar";
  $("similarity-window").disabled = !appState.preferences.groupSimilarEntries;
  $("similarity-window").value = String(normalizeSimilarityWindowHours(appState.preferences.similarityWindowHours));
  const timeRule = criteria.urlOnly ? "" : windowHours
    ? i18n("timeLimit", "Hasta {0} horas entre publicaciones; si falta una fecha, se compara sin límite temporal. Los enlaces con el mismo dominio y ruta siempre se agrupan.", String(windowHours))
    : i18n("noTimeLimit", "Sin límite de tiempo entre publicaciones.");
  $("similarity-level-help").textContent = `${similarityRule} ${timeRule}`.trim();
}

async function saveThresholdSettings() {
  appState.preferences.similarityLevel = SIMILARITY_LEVEL_OPTIONS[Number($("similar-threshold").value)]?.id || DEFAULT_SIMILARITY_LEVEL;
  await save();
  refreshReader();
}

export { getSimilarityLevelIndex, updateThresholdDisplay };

$("similar-threshold").oninput = updateThresholdDisplay;
$("similar-threshold").onchange = saveThresholdSettings;

function updateSimilarityPercentDisplay() {
  const percent = $("similarity-percent").value;
  $("similarity-percent-value").value = `${percent}%`;
  $("similarity-percent-fill").style.width = `${percent}%`;
}

$("similarity-percent").oninput = updateSimilarityPercentDisplay;
$("similarity-percent").onchange = async () => {
  const input = $("similarity-percent");
  const percent = Number(input.value);
  if (!input.value || !Number.isInteger(percent) || percent < 0 || percent > 100) {
    updateThresholdDisplay();
    return;
  }
  appState.preferences.similarityThresholdPercent = percent;
  await save();
  refreshReader();
};

$("similarity-window").onchange = async () => {
  const input = $("similarity-window");
  const hours = Number(input.value);
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_SIMILARITY_WINDOW_HOURS) {
    updateThresholdDisplay();
    return;
  }
  appState.preferences.similarityWindowHours = hours;
  updateThresholdDisplay();
  await save();
  refreshReader();
};

$("similarity-excluded-words").onchange = async () => {
  const words = $("similarity-excluded-words").value.split(/[\s,]+/).filter(Boolean);
  appState.preferences.similarityExcludedWords = [...new Set(words)];
  $("similarity-excluded-words").value = appState.preferences.similarityExcludedWords.join(", ");
  await save();
  refreshReader();
};
