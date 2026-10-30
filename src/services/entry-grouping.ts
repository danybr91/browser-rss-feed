/**
 * Agrupación de entradas RSS/Atom
 *
 * La entrada más reciente encabeza cada grupo. La política activa se define en {@link SIMILARITY_LEVELS}.
 *
 * Método
 * 1. {@link normalizeUrl} compara dominio y ruta, sin protocolo, query ni fragmento. «Idénticas» usa exclusivamente este criterio;
 *    los demás niveles también pueden agrupar URLs coincidentes.
 * 2. Los títulos que cumplen {@link MIN_TITLE_LENGTH} se normalizan y dividen en trigramas; se comparan con Sørensen-Dice.
 * 3. Los trigramas presentes hasta {@link MAX_CANDIDATE_GRAM_FREQUENCY} entradas generan pares candidatos.
 * 4. {@link getRarityWeight} reduce la influencia de los fragmentos frecuentes en el conjunto.
 * 5. El umbral general está en {@link SIMILARITY_THRESHOLD}; los niveles pueden definir uno propio en {@link SIMILARITY_LEVELS}.
 * 6. El límite de fecha es opcional y se configura en {@link GroupingOptions}; cada nivel puede definirlo en {@link SIMILARITY_LEVELS}.
 *    Las entradas sin fecha válida
 *    no quedan descartadas por este límite; la unión considera el rango total del grupo.
 * 7. Los pares se unen de más a menos parecidos. Para evitar grupos unidos por cadenas débiles, la proporción mínima es
 *    {@link MIN_LINKED_PAIR_SHARE}.
 *
 * Niveles
 * Los valores de similitud, filtros por fuente y límites de fecha se mantienen en {@link SIMILARITY_LEVELS}.
 * «Relacionadas» agrupa por categorías del propio elemento RSS; «Idénticas» compara solo la URL normalizada.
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
 *
 * Casos de prueba: npm test
 * Diagnóstico con feeds reales: node scripts/test/prueba-agrupamiento-en-vivo.js [nivel], por ejemplo «related».
 * Los benchmarks están en tests/benchmarks/.
 */

type GroupingEntry = {
  feed?: { id?: string; url?: string; title?: string;[key: string]: any };
  item: { date?: string; title?: string; url?: string; categories?: string[];[key: string]: any };
};
type GroupingLevel = 'very-similar' | 'somewhat-similar' | 'slightly-similar' | 'related' | 'identical';
type GroupingOptions = {
  level?: GroupingLevel;
  /** Umbral propio para esta comparación; si falta, se usa el valor del nivel o {@link SIMILARITY_THRESHOLD}. */
  similarityThreshold?: number;
  /** Diferencia temporal máxima para unir entradas; los niveles la configuran en {@link SIMILARITY_LEVELS}. */
  maxTimeDifferenceHours?: number;
  [key: string]: any;
};
type SimilarityConfig = GroupingOptions & {
  urlOnly?: boolean;
  categoriesOnly?: boolean;
  differentFeedsOnly?: boolean;
  weightCommonFragments?: boolean;
  avoidChains?: boolean;
};

//#region Configuración y niveles de similitud
/** Umbral general cuando un nivel no define `similarityThreshold`. @see {@link SIMILARITY_LEVELS} */
const SIMILARITY_THRESHOLD = 0.82;
/** Longitud mínima del titular para usarlo en comparaciones por trigramas. @see {@link getTitleSimilarity} */
const MIN_TITLE_LENGTH = 18;
/** Fracción mínima de pares cruzados relacionados para unir dos grupos. @see {@link groupEntries} */
const MIN_LINKED_PAIR_SHARE = 0.5;
/** Frecuencia máxima de un trigrama para que genere pares candidatos. @see {@link groupEntries} */
const MAX_CANDIDATE_GRAM_FREQUENCY = 20;
/** Umbrales y reglas aplicados por cada nivel de agrupación. */
const SIMILARITY_LEVELS: Record<GroupingLevel, SimilarityConfig> = {
  // Misma noticia con un titular casi igual.
  'very-similar': { similarityThreshold: 0.5, weightCommonFragments: true, maxTimeDifferenceHours: 48, avoidChains: true, differentFeedsOnly: true },
  // Misma noticia contada con otras palabras.
  'somewhat-similar': { similarityThreshold: 0.35, weightCommonFragments: true, maxTimeDifferenceHours: 48, avoidChains: true, differentFeedsOnly: true },
  'slightly-similar': { similarityThreshold: 0.3, weightCommonFragments: true, avoidChains: true },
  // Noticias del mismo tema, aunque se publiquen con días de diferencia.
  related: { categoriesOnly: true },
  identical: { urlOnly: true }
};
//#endregion

export const RssEntryGrouping = { groupEntries, getTitleSimilarity, SIMILARITY_LEVELS };

//#region Normalización y comparación de títulos
function normalizeThreshold(value, fallback) {
  const threshold = Number(value);
  return Number.isFinite(threshold) ? Math.min(1, Math.max(0, threshold)) : fallback;
}

function normalizeUrl(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    // Los parámetros de consulta suelen ser rastreo o sesión; se comparan dominio y ruta.
    return url.hostname + url.pathname;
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

function groupEntries(entries: GroupingEntry[], groupingOptions: GroupingOptions = {}) {
  const options: SimilarityConfig = { ...(groupingOptions.level ? SIMILARITY_LEVELS[groupingOptions.level] : {}), ...groupingOptions };
  const titleSimilarityThreshold = normalizeThreshold(options.similarityThreshold, SIMILARITY_THRESHOLD);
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
  const titleKeys = entries.map(({ item }) => normalizeTitle(item.title));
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
  const sourceUrlKeys = entries.map(({ item }) => normalizeUrl(item.url));

  entries.forEach(({ item }, index) => {
    const normalizedUrl = normalizeUrl(item.url);
    const titleKey = !options.urlOnly && !options.categoriesOnly && titleKeys[index].length >= MIN_TITLE_LENGTH ? `title:${titleKeys[index]}` : '';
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
  if (options.urlOnly) return collectGroups();
  if (options.categoriesOnly) {
    const categoryGroups = new Map();
    const indexes = new Map(entries.map((entry, index) => [entry, index]));
    for (const group of collectGroups()) {
      const categories = new Set(group.flatMap(({ item }) => Array.isArray(item.categories) ? item.categories : [])
        .filter((category) => typeof category === 'string')
        .map(normalizeTitle).filter(Boolean));
      if (!categories.size) continue;
      const match = [...categories].map((category) => categoryGroups.get(category)).find(Boolean);
      if (!match) {
        const categoryGroup = { index: indexes.get(group[0]), categories };
        for (const category of categories) categoryGroups.set(category, categoryGroup);
        continue;
      }
      union(match.index, indexes.get(group[0]));
      // Conserva una categoría común al grupo entero para evitar cadenas entre temas distintos.
      for (const category of match.categories) {
        if (!categories.has(category)) {
          categoryGroups.delete(category);
          match.categories.delete(category);
        }
      }
    }
    return collectGroups();
  }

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
  const sharedRareWeights = new Map<number, number>();
  for (const [gram, indexes] of postings) {
    if (indexes.length > maxCommonGramFrequency) continue;
    const weight = weightOfGram(gram);
    for (let left = 0; left < indexes.length; left += 1) {
      const base = indexes[left] * entries.length;
      for (let right = left + 1; right < indexes.length; right += 1) {
        const key = base + indexes[right];
        sharedRareWeights.set(key, (sharedRareWeights.get(key) || 0) + weight);
      }
    }
  }

  const similarPairs = [];
  for (const [key, sharedRareWeight] of sharedRareWeights) {
    const left = Math.floor(key / entries.length);
    const right = key - left * entries.length;
    if (options.differentFeedsOnly && sourceKeys[left] !== null && sourceKeys[left] === sourceKeys[right]) continue;
    if (Number.isFinite(timestamps[left]) && Number.isFinite(timestamps[right]) &&
      Math.abs(timestamps[left] - timestamps[right]) > maxTimeDifferenceMs) continue;
    const gramTotal = gramTotals[left] + gramTotals[right];
    const maxCharacterSimilarity = gramTotal ? (2 * (sharedRareWeight + Math.min(frequentGramTotals[left], frequentGramTotals[right]))) / gramTotal : 0;
    if (maxCharacterSimilarity < titleSimilarityThreshold) continue;
    const characterSimilarity = getSharedWeight(titleGrams[left], titleGrams[right], weightOfGram) * 2 / gramTotal;
    if (characterSimilarity < titleSimilarityThreshold) continue;
    similarPairs.push({ left, right, key, similarity: characterSimilarity });
  }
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
  // Se une primero lo más parecido, y solo si los dos grupos están bien conectados entre sí.
  for (const { left, right } of similarPairs) {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot === rightRoot) continue;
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
  }

  return collectGroups();
}
//#endregion
