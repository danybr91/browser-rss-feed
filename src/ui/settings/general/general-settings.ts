/*
 * Guarda las preferencias generales y configura el nivel de agrupación.
 */
// Preferencias generales y nivel de agrupación.
import { appState } from "../../app-state";
import { i18n } from "../../../services/localization";
import { $, DEFAULT_SIMILARITY_LEVEL, getAvailableTags, refreshReader, save, SIMILARITY_LEVELS } from "../../shared-context";
import { RssEntryGrouping } from "../../../services/entry-grouping";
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
$("group-similar-entries").onchange = async () => {
  appState.preferences.groupSimilarEntries = $("group-similar-entries").checked;
  updateThresholdDisplay();
  await save();
  refreshReader();
};
function getSimilarityLevelIndex() {
  return Math.max(0, SIMILARITY_LEVELS.findIndex((level) => level.id === appState.preferences.similarityLevel));
}

function updateThresholdDisplay() {
  const similarInput = $("similar-threshold");
  const index = Number(similarInput.value);
  const level = SIMILARITY_LEVELS[index] || SIMILARITY_LEVELS[getSimilarityLevelIndex()];
  const criteria = RssEntryGrouping.SIMILARITY_LEVELS[level.id];
  $("similar-threshold-value").value = level.label;
  similarInput.disabled = !appState.preferences.groupSimilarEntries;
  $("similarity-threshold-label").classList.toggle("is-disabled", !appState.preferences.groupSimilarEntries);
  $("similarity-threshold-control").classList.toggle("is-disabled", !appState.preferences.groupSimilarEntries);
  $("similarity-options-hint").textContent = appState.preferences.groupSimilarEntries
    ? i18n("groupingHintLevel", "La más reciente aparece primero; las demás se muestran como «{0}».", level.label)
    : i18n("groupingDisabled", "Las entradas se mostrarán por separado.");
  similarInput.setAttribute("aria-valuetext", level.label);
  $("similarity-threshold-fill").style.width = `${(index / (SIMILARITY_LEVELS.length - 1)) * 100}%`;
  const similarityRule = {
    related: i18n("similarityRelated", "Agrupa noticias que comparten una categoría del propio RSS. Si una entrada no trae categorías, solo se agrupa por enlace idéntico."),
    "slightly-similar": i18n("similarityBroad", "Busca versiones de una misma noticia con un criterio amplio; puede incluir coincidencias dudosas."),
    "somewhat-similar": i18n("similarityMedium", "Busca versiones de la misma noticia con un criterio intermedio. No agrupa dos enlaces de una fuente salvo que sean idénticos."),
    "very-similar": i18n("similarityStrong", "Agrupa versiones con titulares muy parecidos. No agrupa dos enlaces de una fuente salvo que sean idénticos."),
    identical: i18n("similarityIdentical", "Agrupa únicamente enlaces con el mismo dominio y ruta, aunque cambien los parámetros de la URL o la fecha.")
  }[level.id];
  const timeRule = criteria.urlOnly ? "" : criteria.maxTimeDifferenceHours
    ? i18n("timeLimit", "Hasta {0} horas entre publicaciones; si falta una fecha, se compara sin límite temporal. Los enlaces con el mismo dominio y ruta siempre se agrupan.", String(criteria.maxTimeDifferenceHours))
    : i18n("noTimeLimit", "Sin límite de tiempo entre publicaciones.");
  $("similarity-level-help").textContent = `${similarityRule} ${timeRule}`.trim();
}

async function saveThresholdSettings() {
  appState.preferences.similarityLevel = SIMILARITY_LEVELS[Number($("similar-threshold").value)]?.id as RSSPreferences["similarityLevel"] || DEFAULT_SIMILARITY_LEVEL;
  await save();
  refreshReader();
}

export { getSimilarityLevelIndex, updateThresholdDisplay };

$("similar-threshold").oninput = updateThresholdDisplay;
$("similar-threshold").onchange = saveThresholdSettings;
