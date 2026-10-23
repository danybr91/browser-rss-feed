/*
 * Guarda las preferencias generales y configura el nivel de agrupación.
 */
// Preferencias generales y nivel de agrupación.

$("refresh-interval").onchange = async () => {
  const input = $("refresh-interval");
  const interval = Number(input.value);
  if (!Number.isSafeInteger(interval) || interval < 1) {
    input.value = String(preferences.refreshIntervalMinutes);
    return;
  }
  preferences.refreshIntervalMinutes = interval;
  await save();
};
$("media-display").onchange = async () => {
  preferences.mediaDisplay = $("media-display").value === "text" ? "text" : "media";
  await save();
  render();
};
$("show-categories-in-list").onchange = async () => {
  preferences.showCategoriesInList = $("show-categories-in-list").checked;
  await save();
  render();
};
$("scale-categories-by-unread").onchange = async () => {
  preferences.scaleCategoriesByUnread = $("scale-categories-by-unread").checked;
  await save();
  render();
};
$("entry-date-format").onchange = async () => {
  preferences.entryDateFormat = ["short", "long", "iso"].includes($("entry-date-format").value)
    ? $("entry-date-format").value as RSSPreferences["entryDateFormat"]
    : "short";
  await save();
  render();
};
$("group-similar-entries").onchange = async () => {
  preferences.groupSimilarEntries = $("group-similar-entries").checked;
  updateThresholdDisplay();
  await save();
  render();
};
function getSimilarityLevelIndex() {
  return Math.max(0, SIMILARITY_LEVELS.findIndex((level) => level.id === preferences.similarityLevel));
}

function updateThresholdDisplay() {
  const similarInput = $("similar-threshold");
  const index = Number(similarInput.value);
  const level = SIMILARITY_LEVELS[index] || SIMILARITY_LEVELS[getSimilarityLevelIndex()];
  const criteria = RssEntryGrouping.SIMILARITY_LEVELS[level.id];
  $("similar-threshold-value").value = level.label;
  similarInput.disabled = !preferences.groupSimilarEntries;
  $("similarity-threshold-label").classList.toggle("is-disabled", !preferences.groupSimilarEntries);
  $("similarity-threshold-control").classList.toggle("is-disabled", !preferences.groupSimilarEntries);
  $("similarity-options-hint").textContent = preferences.groupSimilarEntries
    ? `La más reciente aparece primero; las demás se muestran como «${level.label}».`
    : "Las entradas se mostrarán por separado.";
  similarInput.setAttribute("aria-valuetext", level.label);
  $("similarity-threshold-fill").style.width = `${(index / (SIMILARITY_LEVELS.length - 1)) * 100}%`;
  const similarityRule = {
    related: "Agrupa noticias que comparten una categoría del propio RSS. Si una entrada no trae categorías, solo se agrupa por enlace idéntico.",
    "slightly-similar": "Busca versiones de una misma noticia con un criterio amplio; puede incluir coincidencias dudosas.",
    "somewhat-similar": "Busca versiones de la misma noticia con un criterio intermedio. No agrupa dos enlaces de una fuente salvo que sean idénticos.",
    "very-similar": "Agrupa versiones con titulares muy parecidos. No agrupa dos enlaces de una fuente salvo que sean idénticos.",
    identical: "Agrupa únicamente enlaces con el mismo dominio y ruta, aunque cambien los parámetros de la URL o la fecha."
  }[level.id];
  const timeRule = criteria.urlOnly ? "" : criteria.maxTimeDifferenceHours
    ? `Hasta ${criteria.maxTimeDifferenceHours} horas entre publicaciones; si falta una fecha, se compara sin límite temporal. Los enlaces con el mismo dominio y ruta siempre se agrupan.`
    : "Sin límite de tiempo entre publicaciones.";
  $("similarity-level-help").textContent = `${similarityRule} ${timeRule}`.trim();
}

async function saveThresholdSettings() {
  preferences.similarityLevel = SIMILARITY_LEVELS[Number($("similar-threshold").value)]?.id as RSSPreferences["similarityLevel"] || DEFAULT_SIMILARITY_LEVEL;
  await save();
  render();
}

$("similar-threshold").oninput = updateThresholdDisplay;
$("similar-threshold").onchange = saveThresholdSettings;
