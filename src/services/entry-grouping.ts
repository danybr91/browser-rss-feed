/**
 * Agrupación de entradas RSS/Atom
 *
 * La entrada más reciente encabeza cada grupo. Cada nivel declara una configuración completa en {@link SIMILARITY_LEVELS};
 * {@link SimilarityRules} documenta todos sus parámetros. {@link groupEntries} requiere el nivel elegido por ajustes y no
 * establece un nivel predeterminado propio.
 *
 * Método
 * 1. {@link normalizeUrl} normaliza dominio y ruta (sin www., m., amp., /amp, /index.* ni barra final) y conserva solo
 *    los parámetros que identifican el artículo; ignora protocolo, rastreo y fragmento. Todos los niveles agrupan
 *    enlaces normalizados coincidentes antes de aplicar sus reglas; «Idénticas» solo usa este criterio.
 * 2. {@link removeSourceSuffixes} quita la coletilla de la fuente («… - EFE», «… | El País») y los titulares que cumplen
 *    {@link MIN_TITLE_LENGTH} se comparan de dos formas: Sørensen-Dice ponderado de trigramas de caracteres y de palabras
 *    significativas ({@link getMeaningfulWords}, con al menos {@link MIN_SHARED_WORDS} compartidas). Vale la mayor.
 * 3. Solo trigramas y palabras con frecuencia de hasta {@link MAX_CANDIDATE_GRAM_FREQUENCY} generan pares candidatos.
 * 4. {@link getRarityWeight} reduce la influencia de trigramas frecuentes cuando {@link SimilarityRules.weightCommonFragments}
 *    está activo.
 * 5. Los niveles que comparan titulares definen su umbral mediante {@link SimilarityRules.similarityThreshold}; en
 *    «Parecidas» y «Similares» lo sustituye el porcentaje del usuario. {@link DEFAULT_SIMILARITY_THRESHOLD} es el valor
 *    de reserva. Con {@link SimilarityRules.anchorTerms}, dos entradas también se relacionan si comparten
 *    {@link MIN_SHARED_ANCHORS} términos ancla ({@link getAnchorTerms}), o uno y un parecido de {@link RELATED_MIN_SIMILARITY};
 *    con {@link SimilarityRules.includeCategories}, si comparten una categoría RSS específica ({@link getSpecificCategories})
 *    que todo el grupo conserve.
 * 6. {@link SimilarityRules.maxTimeDifferenceHours} limita la distancia entre fechas cuando tiene un valor; `null` no
 *    impone límite. Las fechas ausentes no descartan pares y, al unir grupos, el límite se aplica a todo su rango.
 * 7. {@link SimilarityRules.differentFeedsOnly} restringe las coincidencias de título a fuentes distintas;
 *    {@link SimilarityRules.avoidChains} exige que suficientes pares entre dos grupos cumplan las reglas antes de unirlos.
 *    La proporción mínima es {@link MIN_LINKED_PAIR_SHARE}.
 *
 * Niveles
 * - «Relacionadas» ({@link SIMILARITY_LEVELS.related}): entradas que tienen que ver sin ser el mismo tema: términos
 *   ancla o categorías RSS específicas compartidas, además de todo lo que agrupa «Parecidas» con su valor por defecto.
 * - «Parecidas» ({@link SIMILARITY_LEVELS.slightly-similar}): el mismo tema con otro titular, según el porcentaje del
 *   usuario y sin límite de tiempo.
 * - «Similares» ({@link SIMILARITY_LEVELS.somewhat-similar}): el mismo criterio que «Parecidas», limitado a la ventana del
 *   usuario (48 horas por defecto) entre publicaciones.
 * - «Idénticas» ({@link SIMILARITY_LEVELS.identical}): criterio exacto de dominio y ruta; esos enlaces también se agrupan
 *   en los niveles menos estrictos.
 *
 * Las diferencias de cada nivel —umbral, tiempo, URL, categorías, fuente, ponderación y unión de grupos— se configuran
 * conjuntamente en {@link SIMILARITY_LEVELS}, sin reglas paralelas dispersas por el algoritmo.
 *
 * Rendimiento
 * Para n entradas y longitud media L, normalizar y extraer trigramas cuesta O(n·L). {@link MAX_CANDIDATE_GRAM_FREQUENCY}
 * limita cuántas entradas puede conectar cada trigrama; evaluar cada candidato depende de la longitud de sus títulos.
 * El peor caso teórico sigue siendo O(n²·L).
 * Optimizaciones
 * - El límite de frecuencia de candidatos es {@link MAX_CANDIDATE_GRAM_FREQUENCY}, independientemente del tamaño del feed.
 * - Se acumula el peso de los trigramas poco frecuentes compartidos para calcular una cota superior de similitud y
 *   descartar los pares que no pueden alcanzar el umbral configurado en {@link GroupingOptions} o {@link SIMILARITY_LEVELS}.
 * - Los pares se identifican con números en vez de cadenas, se precalcula el peso total de cada título y la
 *   intersección recorre siempre el conjunto más pequeño. En los conjuntos de prueba, los grupos no cambiaron.
 *
 * Medición con Node.js, titulares reales de 19 feeds en español e inglés:
 * entradas    versión anterior    algoritmo optimizado («Similares»)
 * 250         188 ms              144 ms
 * 500         645 ms              262 ms
 * 1000        2872 ms             468 ms
 * Con las señales añadidas después (palabras, coletillas, anclas), 833 titulares reales de 16 feeds tardan unos 150 ms en
 * «Parecidas», un 15 % más que antes con el mismo umbral; «Similares» tarda lo mismo al compartir ahora ese umbral.
 *
 * Calidad: scripts/test/prueba-metricas-agrupacion.js mide precisión, recall y F1 por nivel con fixtures etiquetados
 * y falla si algún nivel baja de los mínimos de cada fixture.
 *
 * Casos de prueba: npm test
 * Diagnóstico con feeds reales: node scripts/test/prueba-agrupamiento-en-vivo.js [nivel], por ejemplo «related».
 * Los benchmarks están en tests/benchmarks/.
 */

import { DEFAULT_SIMILARITY_THRESHOLD, SIMILARITY_LEVELS, type SimilarityLevel, type SimilarityRules } from "../models/similarity-level";

type GroupingEntry = {
  feed?: { id?: string; url?: string; title?: string;[key: string]: any };
  item: { date?: string; title?: string; url?: string; categories?: string[];[key: string]: any };
};
type GroupingOptions = Partial<SimilarityRules> & { level: SimilarityLevel; excludedWords?: string[] };

//#region Configuración y niveles de similitud
/** Longitud mínima del titular para usarlo en comparaciones por trigramas. @see {@link getTitleSimilarity} */
const MIN_TITLE_LENGTH = 18;
/** Fracción mínima de pares cruzados relacionados para unir dos grupos. @see {@link groupEntries} */
const MIN_LINKED_PAIR_SHARE = 0.5;
/** Frecuencia máxima de un trigrama o palabra para que genere pares candidatos. @see {@link groupEntries} */
const MAX_CANDIDATE_GRAM_FREQUENCY = 20;
/** Palabras significativas compartidas necesarias para que cuente la similitud por palabras. @see {@link findSimilarPairs} */
const MIN_SHARED_WORDS = 2;
/** Parecido mínimo de titulares que, con un solo término ancla compartido, basta para relacionar dos entradas. */
const RELATED_MIN_SIMILARITY = 0.3;
/** Proporción máxima de entradas con una categoría RSS para tratarla como específica; las genéricas («Noticias») no relacionan. */
const MAX_CATEGORY_SHARE = 0.1;
/** Términos ancla compartidos que relacionan dos entradas sin más condiciones. */
const MIN_SHARED_ANCHORS = 2;
/** Apariciones máximas de una palabra significativa en el conjunto para tratarla como ancla. */
const MAX_RARE_ANCHOR_FREQUENCY = 3;
/** Proporción de palabras con mayúscula a partir de la cual un titular se considera escrito en «Title Case». */
const TITLE_CASE_SHARE = 0.6;
/** Longitud mínima de una palabra significativa. @see {@link getMeaningfulWords} */
const MIN_WORD_LENGTH = 4;
/** Palabras frecuentes en español e inglés que no indican tema. */
const STOP_WORDS = new Set([
  'about', 'after', 'amid', 'before', 'from', 'have', 'into', 'over', 'says', 'their', 'there', 'they', 'this', 'that', 'what', 'when', 'were', 'will', 'with', 'your',
  'algo', 'ante', 'bajo', 'cada', 'casi', 'como', 'contra', 'cual', 'cuando', 'desde', 'donde', 'durante', 'ella', 'ellas', 'ellos', 'entre', 'esas', 'esos', 'esta', 'estaba', 'estaban', 'este', 'esto', 'estos', 'fueron', 'hasta', 'otra', 'otras', 'otro', 'otros', 'para', 'pero', 'porque', 'quien', 'sobre', 'tras', 'unas', 'unos'
]);
//#endregion

export const RssEntryGrouping = { groupEntries, getTitleSimilarity, normalizeUrl, removeSourceSuffixes, SIMILARITY_LEVELS };

//#region Normalización y comparación de títulos
function normalizeThreshold(value, fallback) {
  if (value === null || value === "") return fallback;
  const threshold = Number(value);
  return Number.isFinite(threshold) ? Math.min(1, Math.max(0, threshold)) : fallback;
}

/** Prefijos de subdominio que sirven la misma página en otra versión (escritorio, móvil, AMP). */
const URL_HOST_PREFIX = /^(?:www\d*|m|amp)\./;
/** Finales de ruta que no distinguen artículos. */
const URL_PATH_SUFFIX = /(?:\/amp|\/index\.(?:html?|php))?\/*$/;
/** Rutas genéricas cuyo artículo se identifica en la query. */
const GENERIC_URL_PATH = /^\/(?:index\.[a-z]+|article|articles|news|noticia|noticias)?$/i;
/** Parámetros de la query que identifican el artículo; el resto suele ser rastreo o sesión. */
const URL_ID_PARAMETERS = new Set(['id', 'p', 'art', 'article', 'story', 'noticia']);
const URL_TRACKING_PARAMETER = /^(?:utm_.+|fbclid|gclid|dclid|mc_[ce]id|igshid|_ga|ref|source|origin|cmpid|ocid)$/i;
const REDIRECTOR_HOSTS = new Set(['news.google.com']);

/**
 * Clave de enlace: dominio sin www./m./amp., ruta decodificada sin /amp, /index.* ni barra final, y solo los
 * parámetros que identifican el artículo. Los redirectores (Google News) usan el guid si es un enlace real.
 */
function normalizeUrl(value, guid?) {
  try {
    let url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    if (REDIRECTOR_HOSTS.has(url.hostname) && guid) {
      try {
        const alternative = new URL(guid);
        if (['http:', 'https:'].includes(alternative.protocol) && !REDIRECTOR_HOSTS.has(alternative.hostname)) url = alternative;
      } catch { }
    }
    const host = url.hostname.toLowerCase().replace(URL_HOST_PREFIX, '');
    let path = url.pathname;
    try {
      path = decodeURI(path);
    } catch { }
    path = path.replace(URL_PATH_SUFFIX, '') || '/';
    // Con parámetros identificadores se conservan solo esos; en rutas genéricas sin ellos, la query sin rastreo.
    const allParameters = [...url.searchParams];
    const idParameters = allParameters.filter(([key]) => URL_ID_PARAMETERS.has(key.toLowerCase()));
    const kept = idParameters.length ? idParameters
      : GENERIC_URL_PATH.test(path) ? allParameters.filter(([key]) => !URL_TRACKING_PARAMETER.test(key)) : [];
    const query = kept.map(([key, parameterValue]) => `${key.toLowerCase()}=${parameterValue}`).sort().join('&');
    return host + path + (query ? `?${query}` : '');
  } catch {
    return '';
  }
}

function normalizeTitle(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function getTrigrams(value): Set<string> {
  const characters = Array.from(value);
  const grams = new Set<string>();
  for (let index = 0; index <= characters.length - 3; index += 1) {
    grams.add(characters.slice(index, index + 3).join(''));
  }
  return grams;
}

function diceSimilarity(leftGrams, rightGrams, getWeight = (_gram: string) => 1) {
  if (!leftGrams.size || !rightGrams.size) return 0;
  let shared = 0;
  let total = 0;
  for (const gram of leftGrams) {
    const weight = getWeight(gram);
    total += weight;
    if (rightGrams.has(gram)) shared += weight;
  }
  for (const gram of rightGrams) total += getWeight(gram);
  return total ? (2 * shared) / total : 0;
}

function getSharedWeight(leftGrams, rightGrams, getWeight) {
  const [smaller, larger] = leftGrams.size <= rightGrams.size ? [leftGrams, rightGrams] : [rightGrams, leftGrams];
  let shared = 0;
  for (const gram of smaller) {
    if (larger.has(gram)) shared += getWeight(gram);
  }
  return shared;
}

/** Reduce el peso de fragmentos que aparecen con frecuencia en el conjunto. @see {@link groupEntries} */
function getRarityWeight(frequencies, commonFrequency) {
  return (token) => {
    const frequency = frequencies.get(token) || 1;
    return frequency <= commonFrequency ? 1 : commonFrequency / frequency;
  };
}

/** Palabras del titular normalizado que pueden indicar tema. @see {@link findSimilarPairs} */
function getMeaningfulWords(title: string): Set<string> {
  return new Set(title.split(' ').filter((word) => word.length >= MIN_WORD_LENGTH && !STOP_WORDS.has(word)));
}

/** Separadores con los que los agregadores añaden la fuente al final del titular. */
const SOURCE_SUFFIX_SEPARATOR = / [-|–—] /g;
/** Palabras como máximo de una coletilla de fuente; evita recortar frases del propio titular. */
const MAX_SOURCE_SUFFIX_WORDS = 6;
/** Proporción de entradas de una fuente que deben compartir el mismo final para tratarlo como coletilla. */
const MIN_REPEATED_SUFFIX_SHARE = 0.5;
const MIN_REPEATED_SUFFIX_ENTRIES = 3;

/** Finales candidatos a coletilla: el texto tras cada separador, del más largo al más corto. */
function getTitleSuffixes(title: string): string[] {
  return [...title.matchAll(SOURCE_SUFFIX_SEPARATOR)].map((match) => title.slice(match.index + match[0].length));
}

/**
 * Quita la coletilla de la fuente («… - EFE - Agencia de noticias», «… | El País»): el final más largo que contiene el
 * nombre de la fuente o que se repite en la mayoría de sus entradas. No recorta si el titular quedaría demasiado corto.
 */
function removeSourceSuffixes(entries: GroupingEntry[]): string[] {
  const sourceOf = ({ feed }: GroupingEntry) => feed?.id ?? feed?.url ?? feed?.title ?? '';
  const suffixCounts = new Map<string, Map<string, number>>();
  const entryCounts = new Map<string, number>();
  for (const entry of entries) {
    const source = sourceOf(entry);
    entryCounts.set(source, (entryCounts.get(source) || 0) + 1);
    if (!suffixCounts.has(source)) suffixCounts.set(source, new Map());
    const counts = suffixCounts.get(source);
    for (const suffix of new Set(getTitleSuffixes(String(entry.item.title || '')).map(normalizeTitle))) counts.set(suffix, (counts.get(suffix) || 0) + 1);
  }
  return entries.map((entry) => {
    const title = String(entry.item.title || '');
    const source = sourceOf(entry);
    const feedName = normalizeTitle(entry.feed?.title);
    const entryCount = entryCounts.get(source);
    const isSourceSuffix = (suffix: string) => {
      const normalized = normalizeTitle(suffix);
      if (!normalized || normalized.split(' ').length > MAX_SOURCE_SUFFIX_WORDS) return false;
      if (feedName && ` ${normalized} `.includes(` ${feedName} `)) return true;
      const repeated = suffixCounts.get(source).get(normalized) || 0;
      return entryCount >= MIN_REPEATED_SUFFIX_ENTRIES && repeated >= MIN_REPEATED_SUFFIX_SHARE * entryCount;
    };
    const suffix = getTitleSuffixes(title).find(isSourceSuffix);
    if (suffix === undefined) return title;
    const cleaned = title.slice(0, title.length - suffix.length).replace(/ [-|–—] $/, '');
    return normalizeTitle(cleaned).length >= MIN_TITLE_LENGTH ? cleaned : title;
  });
}

/**
 * Términos ancla de cada titular: nombres propios, cifras de tres o más dígitos que no son años y palabras significativas
 * poco frecuentes en el conjunto. Un nombre propio se reconoce por aparecer con mayúscula en mitad de algún titular;
 * después cuenta en cualquier posición, también al inicio. Los titulares en «Title Case» no aportan mayúsculas.
 */
function getAnchorTerms(titles: string[], titleKeys: string[], excluded: Set<string>): Set<string>[] {
  const tokenPattern = /[\p{L}\p{N}][\p{L}\p{N}'’.]*/gu;
  const isAnchorCandidate = (word: string) => word.length >= 3 && !STOP_WORDS.has(word) && !excluded.has(word);
  const properNouns = new Set<string>();
  for (const title of titles) {
    const tokens = [...title.matchAll(tokenPattern)];
    const longTokens = tokens.filter(([token]) => token.length >= MIN_WORD_LENGTH);
    if (longTokens.length && longTokens.filter(([token]) => /^\p{Lu}/u.test(token)).length >= TITLE_CASE_SHARE * longTokens.length) continue;
    for (const match of tokens) {
      if (!/^\p{Lu}/u.test(match[0])) continue;
      const before = title.slice(0, match.index).trimEnd();
      if (!before || /[.:;?!¿¡«"“‘'(|–—-]$/.test(before)) continue;
      for (const word of normalizeTitle(match[0]).split(' ')) if (isAnchorCandidate(word)) properNouns.add(word);
    }
  }
  const wordFrequencies = new Map<string, number>();
  for (const key of titleKeys) for (const word of getMeaningfulWords(key)) wordFrequencies.set(word, (wordFrequencies.get(word) || 0) + 1);
  return titleKeys.map((key) => new Set(key.split(' ').filter((word) => isAnchorCandidate(word) && (
    properNouns.has(word) ||
    (/^\d{3,}$/.test(word) && !/^(19|20)\d{2}$/.test(word)) ||
    (getMeaningfulWords(word).size > 0 && (wordFrequencies.get(word) || 0) <= MAX_RARE_ANCHOR_FREQUENCY)
  ))));
}

/** Categorías RSS específicas de cada entrada: las que no aparecen en más del {@link MAX_CATEGORY_SHARE} del conjunto. */
function getSpecificCategories(entries: GroupingEntry[]): Set<string>[] {
  const categories = entries.map(({ item }) => new Set((Array.isArray(item.categories) ? item.categories : [])
    .filter((category) => typeof category === 'string').map(normalizeTitle).filter(Boolean)));
  const counts = new Map<string, number>();
  for (const set of categories) for (const category of set) counts.set(category, (counts.get(category) || 0) + 1);
  const maxCount = Math.max(2, Math.ceil(MAX_CATEGORY_SHARE * entries.length));
  return categories.map((set) => new Set([...set].filter((category) => counts.get(category) <= maxCount)));
}

function getTitleSimilarity(left, right) {
  const leftTitle = normalizeTitle(left);
  const rightTitle = normalizeTitle(right);
  if (leftTitle.length < MIN_TITLE_LENGTH || rightTitle.length < MIN_TITLE_LENGTH) return 0;
  return diceSimilarity(getTrigrams(leftTitle), getTrigrams(rightTitle));
}
//#endregion

//#region Agrupación de entradas
function getTimestamp(value) {
  if (typeof value === 'number') return value < 1e12 ? value * 1000 : value;
  const date = String(value || '').trim();
  if (/^\d{10,13}$/.test(date)) {
    const numericDate = Number(date);
    return date.length === 10 ? numericDate * 1000 : numericDate;
  }
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) ? timestamp : NaN;
}

function groupEntries(entries: GroupingEntry[], groupingOptions: GroupingOptions) {
  const { level, excludedWords = [], ...overrides } = groupingOptions;
  const options: SimilarityRules = { ...SIMILARITY_LEVELS[level].rules, ...overrides };
  const titleSimilarityThreshold = normalizeThreshold(options.similarityThreshold, DEFAULT_SIMILARITY_THRESHOLD);
  // Las versiones de una misma noticia se publican casi a la vez; más separadas suelen ser otra entrega de una serie.
  const maxTimeDifferenceMs = Number(options.maxTimeDifferenceHours) > 0 ? options.maxTimeDifferenceHours * 60 * 60 * 1000 : Infinity;
  const timestamps = entries.map(({ item }) => getTimestamp(item.date));
  const firstDates = timestamps.map((date) => Number.isFinite(date) ? date : Infinity);
  const lastDates = timestamps.map((date) => Number.isFinite(date) ? date : -Infinity);
  const parent = entries.map((_, index) => index);
  const find = (index) => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  };
  const union = (left, right, limitTime = false) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot === rightRoot) return true;
    const firstDate = Math.min(firstDates[leftRoot], firstDates[rightRoot]);
    const lastDate = Math.max(lastDates[leftRoot], lastDates[rightRoot]);
    if (limitTime && lastDate - firstDate > maxTimeDifferenceMs) return false;
    parent[rightRoot] = leftRoot;
    firstDates[leftRoot] = firstDate;
    lastDates[leftRoot] = lastDate;
    return true;
  };
  const excluded = new Set(excludedWords.flatMap((word) => normalizeTitle(word).split(" ")).filter(Boolean));
  const titles = removeSourceSuffixes(entries);
  const titleKeys = titles.map((title) => normalizeTitle(title).split(" ").filter((word) => !excluded.has(word)).join(" "));
  const entryOrder = new Map<GroupingEntry, number>(entries.map((entry, index) => [entry, index]));
  const collectGroups = () => {
    const groups = new Map();
    entries.forEach((entry, index) => {
      const root = find(index);
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(entry);
    });
    return [...groups.values()].map((group) => group.sort((left, right) => {
      const leftDate = getTimestamp(left.item.date);
      const rightDate = getTimestamp(right.item.date);
      if (Number.isFinite(leftDate) && Number.isFinite(rightDate) && leftDate !== rightDate) return rightDate - leftDate;
      if (Number.isFinite(leftDate) !== Number.isFinite(rightDate)) return Number.isFinite(rightDate) ? 1 : -1;
      return entryOrder.get(left) - entryOrder.get(right);
    }));
  };
  const exactMatches = new Map<string, number | number[]>();
  const sourceKeys = entries.map(({ feed }) => feed.id ?? feed.url ?? feed.title ?? null);
  const sourceUrlKeys = entries.map(({ item }) => normalizeUrl(item.url, item.id));

  groupExactMatches(entries, options, titleKeys, exactMatches, sourceKeys, union);
  if (options.urlOnly) return collectGroups();

  const anchors = options.anchorTerms ? getAnchorTerms(titles, titleKeys, excluded) : null;
  const categories = options.includeCategories ? getSpecificCategories(entries) : null;
  const similarPairs = findSimilarPairs(entries, titleKeys, options, { sourceKeys, timestamps, maxTimeDifferenceMs, titleSimilarityThreshold, anchors, categories });
  similarPairs.sort((left, right) => right.similarity - left.similarity);
  const exactRoots = entries.map((_, index) => find(index));
  const similarPairKeys = new Set(similarPairs.map(({ key }) => key));
  const isLinked = (left, right) => exactRoots[left] === exactRoots[right] ||
    similarPairKeys.has(left < right ? left * entries.length + right : right * entries.length + left);
  const members = new Map();
  entries.forEach((_, index) => {
    const root = find(index);
    if (!members.has(root)) members.set(root, []);
    members.get(root).push(index);
  });
  // Categorías que comparten todos los miembros de cada grupo; un enlace debido solo a una categoría exige conservar alguna.
  const commonCategories = categories ? new Map(entries.map((_, index) => [find(index), new Set(categories[index])])) : null;
  mergeSimilarGroups(similarPairs, { find, members, options, sourceKeys, sourceUrlKeys, isLinked, union, commonCategories });

  return collectGroups();
}
//#endregion

function mergeSimilarGroups(similarPairs, { find, members, options, sourceKeys, sourceUrlKeys, isLinked, union, commonCategories }) {
  // Se une primero lo más parecido, y solo si los dos grupos están bien conectados entre sí.
  for (const { left, right, categoryOnly } of similarPairs) {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot === rightRoot) continue;
    const sharedCategories = commonCategories
      ? new Set([...commonCategories.get(leftRoot)].filter((category) => commonCategories.get(rightRoot).has(category)))
      : null;
    // Una entrada con dos categorías no debe unir en cadena dos temas distintos.
    if (categoryOnly && !sharedCategories?.size) continue;
    const leftMembers = members.get(leftRoot);
    const rightMembers = members.get(rightRoot);
    let linkedPairs = 0;
    let sameFeedConflict = false;
    for (const leftIndex of leftMembers) {
      for (const rightIndex of rightMembers) {
        if (options.differentFeedsOnly &&
          sourceKeys[leftIndex] !== null &&
          sourceKeys[leftIndex] === sourceKeys[rightIndex] &&
          sourceUrlKeys[leftIndex] !== sourceUrlKeys[rightIndex]) {
          sameFeedConflict = true;
          break;
        }
        if (isLinked(leftIndex, rightIndex)) linkedPairs += 1;
      }
      if (sameFeedConflict) break;
    }
    if (sameFeedConflict) continue;
    if (options.avoidChains && linkedPairs < MIN_LINKED_PAIR_SHARE * leftMembers.length * rightMembers.length) continue;
    if (!union(leftRoot, rightRoot, true)) continue;
    members.set(leftRoot, leftMembers.concat(rightMembers));
    members.delete(rightRoot);
    if (commonCategories) {
      commonCategories.set(leftRoot, sharedCategories);
      commonCategories.delete(rightRoot);
    }
  }

}


function groupExactMatches(entries: GroupingEntry[], options: SimilarityRules, titleKeys: string[], exactMatches: Map<string, number | number[]>, sourceKeys, union) {
    entries.forEach(({ item }, index) => {
      const normalizedUrl = normalizeUrl(item.url, item.id);
      const titleKey = !options.urlOnly && titleKeys[index].length >= MIN_TITLE_LENGTH ? `title:${titleKeys[index]}` : '';
      const keys = [normalizedUrl && `url:${normalizedUrl}`, titleKey];
      for (const key of keys) {
        if (!key) continue;
        if (key.startsWith('title:') && options.differentFeedsOnly) {
          const matches = exactMatches.get(key) as number[] | undefined || [];
          for (const match of matches) {
            if (sourceKeys[index] === null || sourceKeys[index] !== sourceKeys[match]) union(index, match, true);
          }
          matches.push(index);
          exactMatches.set(key, matches);
          continue;
        }
        if (!exactMatches.has(key) || !union(index, exactMatches.get(key) as number, key.startsWith('title:'))) exactMatches.set(key, index);
      }
    });
  }


function findSimilarPairs(entries: GroupingEntry[], titleKeys: string[], options: SimilarityRules, { sourceKeys, timestamps, maxTimeDifferenceMs, titleSimilarityThreshold, anchors, categories }) {
  const titleGrams: Set<string>[] = titleKeys.map((title) => title.length >= MIN_TITLE_LENGTH ? getTrigrams(title) : new Set<string>());
  const postings = new Map<string, number[]>();
  titleGrams.forEach((grams, index) => {
    for (const gram of grams) {
      if (!postings.has(gram)) postings.set(gram, []);
      postings.get(gram).push(index);
    }
  });
  const gramFrequencies = new Map<string, number>([...postings].map(([gram, indexes]) => [gram, indexes.length]));
  const commonFrequency = Math.max(4, Math.ceil(entries.length * 0.05));
  const gramWeight = options.weightCommonFragments ? getRarityWeight(gramFrequencies, commonFrequency) : undefined;
  const maxCommonGramFrequency = MAX_CANDIDATE_GRAM_FREQUENCY;
  const weightOfGram: (gram: string) => number = gramWeight || (() => 1);
  const gramTotals = titleGrams.map((grams) => [...grams].reduce<number>((total, gram) => total + weightOfGram(gram), 0));
  // Peso de los fragmentos demasiado frecuentes para generar candidatos; acota lo que dos títulos pueden compartir además de lo contado.
  const frequentGramTotals = titleGrams.map((grams) => [...grams]
    .filter((gram) => postings.get(gram).length > maxCommonGramFrequency)
    .reduce<number>((total, gram) => total + weightOfGram(gram), 0));
  // Clave numérica izquierda * n + derecha, con izquierda < derecha; acumula el peso compartido de fragmentos poco frecuentes.
  const sharedRareWeights = collectSharedRareWeights(postings, entries.length, maxCommonGramFrequency, weightOfGram);
  // Las palabras significativas detectan el mismo tema contado con otra redacción, que los trigramas penalizan.
  const titleWords = titleKeys.map((title) => title.length >= MIN_TITLE_LENGTH ? getMeaningfulWords(title) : new Set<string>());
  const wordPostings = new Map<string, number[]>();
  titleWords.forEach((words, index) => {
    for (const word of words) {
      if (!wordPostings.has(word)) wordPostings.set(word, []);
      wordPostings.get(word).push(index);
    }
  });
  const wordWeight = options.weightCommonFragments
    ? getRarityWeight(new Map([...wordPostings].map(([word, indexes]) => [word, indexes.length])), commonFrequency)
    : () => 1;
  const wordTotals = titleWords.map((words) => [...words].reduce<number>((total, word) => total + wordWeight(word), 0));
  const sharedWordCounts = collectSharedRareWeights(wordPostings, entries.length, maxCommonGramFrequency, () => 1);
  const sharedAnchorCounts = anchors ? collectSharedRareWeights(getPostings(anchors), entries.length, maxCommonGramFrequency, () => 1) : new Map<number, number>();
  // Una categoría RSS específica compartida relaciona por sí sola.
  const sharedCategoryCounts = categories ? collectSharedRareWeights(getPostings(categories), entries.length, maxCommonGramFrequency, () => 1) : new Map<number, number>();

  const similarPairs = [];
  for (const key of new Set([...sharedRareWeights.keys(), ...sharedWordCounts.keys(), ...sharedAnchorCounts.keys(), ...sharedCategoryCounts.keys()])) {
    const left = Math.floor(key / entries.length);
    const right = key - left * entries.length;
    if (options.differentFeedsOnly && sourceKeys[left] !== null && sourceKeys[left] === sourceKeys[right]) continue;
    if (Number.isFinite(timestamps[left]) && Number.isFinite(timestamps[right]) &&
      Math.abs(timestamps[left] - timestamps[right]) > maxTimeDifferenceMs) continue;
    const sharedAnchors = sharedAnchorCounts.get(key) || 0;
    // Con un ancla compartida basta un parecido menor; sin anclas hace falta el umbral de «mismo tema».
    const requiredSimilarity = sharedAnchors ? Math.min(titleSimilarityThreshold, RELATED_MIN_SIMILARITY) : titleSimilarityThreshold;
    let similarity = 0;
    const gramTotal = gramTotals[left] + gramTotals[right];
    const sharedRareWeight = sharedRareWeights.get(key) || 0;
    const maxCharacterSimilarity = gramTotal ? (2 * (sharedRareWeight + Math.min(frequentGramTotals[left], frequentGramTotals[right]))) / gramTotal : 0;
    if (maxCharacterSimilarity >= requiredSimilarity) {
      similarity = getSharedWeight(titleGrams[left], titleGrams[right], weightOfGram) * 2 / gramTotal;
    }
    if (similarity < titleSimilarityThreshold && (sharedWordCounts.get(key) || 0) >= MIN_SHARED_WORDS) {
      const wordTotal = wordTotals[left] + wordTotals[right];
      if (wordTotal) similarity = Math.max(similarity, getSharedWeight(titleWords[left], titleWords[right], wordWeight) * 2 / wordTotal);
    }
    const titleLinked = similarity >= requiredSimilarity || sharedAnchors >= MIN_SHARED_ANCHORS;
    if (!titleLinked && !sharedCategoryCounts.has(key)) continue;
    similarPairs.push({ left, right, key, similarity, categoryOnly: !titleLinked });
  }
  return similarPairs;
}

function getPostings(sets: Set<string>[]): Map<string, number[]> {
  const postings = new Map<string, number[]>();
  sets.forEach((values, index) => {
    for (const value of values) {
      if (!postings.has(value)) postings.set(value, []);
      postings.get(value).push(index);
    }
  });
  return postings;
}

function collectSharedRareWeights(postings: Map<string, number[]>, entryCount: number, maxCommonGramFrequency: number, weightOfGram: (gram: string) => number) {
  const sharedRareWeights = new Map<number, number>();
  for (const [gram, indexes] of postings) {
    if (indexes.length > maxCommonGramFrequency) continue;
    const weight = weightOfGram(gram);
    for (let left = 0; left < indexes.length; left += 1) {
      const base = indexes[left] * entryCount;
      for (let right = left + 1; right < indexes.length; right += 1) {
        const key = base + indexes[right];
        sharedRareWeights.set(key, (sharedRareWeights.get(key) || 0) + weight);
      }
    }
  }

  return sharedRareWeights;
}
