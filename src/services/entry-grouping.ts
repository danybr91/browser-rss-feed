/*
 * Agrupación de entradas RSS/Atom
 *
 * La entrada más reciente encabeza cada grupo. Se utilizan título, URL, fecha y categorías RSS/Atom,
 * sin depender de diccionarios por idioma ni de las etiquetas configuradas en la extensión.
 *
 * Método
 * 1. URLs con mismo dominio y ruta se agrupan; se ignoran protocolo, query y fragmento. «Idénticas» termina aquí.
 * 2. Los títulos se normalizan y dividen en trigramas. Sørensen-Dice ponderado por frecuencia reduce el peso de
 *    fragmentos comunes; no requiere diccionarios ni listas de palabras por idioma.
 * 3. Para evitar comparar todas las entradas entre sí, solo generan pares los trigramas presentes en 20 entradas o menos.
 * 4. Los fragmentos frecuentes, como «Show HN» o «released», cuentan menos porque aportan poca información temática.
 * 5. «Similares» y «Equivalentes» limitan a 48 horas la diferencia entre fechas del grupo. Si falta una fecha,
 *    esa entrada se compara sin límite temporal. La identidad del enlace tiene prioridad sobre la fecha.
 * 6. Los pares se unen de más a menos parecidos (union-find). Dos grupos solo se unen si al menos la mitad de sus
 *    pares cruzados son similares, para evitar cadenas donde A~B y B~C pero A no se relaciona con C.
 *
 * Niveles
 * - «Relacionadas»: categorías RSS/Atom y dc:subject; no usa etiquetas de la extensión. Normaliza mayúsculas y tildes.
 *   Cada grupo mantiene una categoría común para evitar unir temas distintos mediante entradas con varias categorías.
 *   Sin categorías, solo puede agruparse por URL idéntica. Categorías distintas no se traducen ni se tratan como sinónimos.
 * - «Parecidas»: criterio amplio para versiones de una noticia; permite misma fuente y puede producir falsos positivos.
 * - «Similares» (predeterminado): criterio intermedio, máximo 48 horas; no agrupa URLs distintas de una misma fuente.
 * - «Equivalentes»: títulos más parecidos, máximo 48 horas; tampoco agrupa URLs distintas de una misma fuente.
 * - «Idénticas»: solo coincide dominio y ruta, ignorando parámetros.
 *
 * Rendimiento
 * Para n entradas y longitud media L, normalizar y extraer trigramas cuesta O(n·L). El límite de 20 entradas por
 * trigrama acota cada lista a 190 pares; generar candidatos es O(n·L) con una constante acotada y evaluar cada par
 * cuesta O(L). El tiempo observado crece casi linealmente con n, aunque el peor caso teórico sigue siendo O(n²·L).
 * Optimizaciones
 * - El límite de candidatos es fijo en 20. Antes era el 8 % de las entradas y crecía con n: con 774 entradas,
 *   el 68 % de todos los pares posibles eran candidatos.
 * - Se acumula el peso de los trigramas poco frecuentes compartidos para calcular una cota superior de similitud
 *   y descartar sin más cálculo los pares que no pueden llegar al umbral.
 * - Los pares se identifican con números en vez de cadenas, se precalcula el peso total de cada título y la
 *   intersección recorre siempre el conjunto más pequeño. En los conjuntos de prueba, los grupos no cambiaron.
 *
 * Medición con Node.js, titulares reales de 19 feeds en español e inglés:
 * entradas    versión anterior    algoritmo optimizado («Similares»)
 * 250         188 ms              144 ms
 * 500         645 ms              262 ms
 * 1000        2872 ms             468 ms
 *
 * Casos de prueba: node docs/scripts/prueba-niveles-similitud.js
 * Feeds reales en español e inglés: node docs/scripts/prueba-agrupamiento-en-vivo.js [nivel], por ejemplo «related».
 * Los benchmarks están en tests/benchmarks/.
 */
(function (global) {
  type GroupingEntry = {
    feed?: { id?: string; url?: string; title?: string; [key: string]: any };
    item: { date?: string; title?: string; url?: string; categories?: string[]; [key: string]: any };
  };
  type GroupingLevel = 'very-similar' | 'somewhat-similar' | 'slightly-similar' | 'related' | 'identical';
  type GroupingOptions = {
    level?: GroupingLevel;
    similarityThreshold?: number;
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
  const SIMILARITY_THRESHOLD = 0.82;
  const MIN_TITLE_LENGTH = 18;
  // Para unir dos grupos, al menos esta proporción de sus pares debe ser similar; evita cadenas A~B~C~D sin relación.
  const MIN_LINKED_PAIR_SHARE = 0.5;
  // Solo los fragmentos presentes en pocas entradas generan pares candidatos; un límite fijo mantiene el coste casi lineal.
  const MAX_CANDIDATE_GRAM_FREQUENCY = 20;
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

  // Los fragmentos presentes en muchas entradas («show hn», «released»…) apenas indican que dos títulos traten de lo mismo.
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

  (global as typeof globalThis & { RssEntryGrouping: typeof RssEntryGrouping }).RssEntryGrouping = { groupEntries, getTitleSimilarity, SIMILARITY_LEVELS };
})(globalThis);
