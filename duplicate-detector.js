(function (global) {
  const TRACKING_PARAMETER = /^(utm_.+|fbclid|gclid|dclid|mc_cid|mc_eid|igshid|_ga)$/i;
  const SIMILARITY_THRESHOLD = 0.82;
  const WORD_SIMILARITY_THRESHOLD = 0.62;
  const MIN_SHARED_WORDS = 5;
  const MIN_TITLE_LENGTH = 18;
  // Para unir dos grupos, al menos esta proporción de sus pares debe ser similar; evita cadenas A~B~C~D sin relación.
  const MIN_LINKED_PAIR_SHARE = 0.5;
  // Solo los fragmentos presentes en pocas entradas generan pares candidatos; un límite fijo mantiene el coste casi lineal.
  const MAX_CANDIDATE_GRAM_FREQUENCY = 20;
  const SIMILARITY_LEVELS = {
    // Misma noticia con un titular casi igual.
    'very-similar': { similarityThreshold: 0.5, weightCommonFragments: true, maxTimeDifferenceHours: 48, avoidChains: true },
    'quite-similar': { similarityThreshold: 0.42, weightCommonFragments: true, maxTimeDifferenceHours: 48, avoidChains: true },
    // Misma noticia contada con otras palabras.
    'somewhat-similar': { similarityThreshold: 0.35, weightCommonFragments: true, maxTimeDifferenceHours: 48, avoidChains: true },
    'slightly-similar': { similarityThreshold: 0.3, weightCommonFragments: true, maxTimeDifferenceHours: 48, avoidChains: true },
    // Noticias del mismo tema, aunque se publiquen con días de diferencia.
    related: { similarityThreshold: 0.3, weightCommonFragments: true, avoidChains: true }
  };
  const STOP_WORDS = new Set([
    'about', 'after', 'amid', 'and', 'are', 'before', 'but', 'for', 'from', 'has', 'have', 'into', 'its', 'not', 'over', 'says', 'the', 'their', 'there', 'they', 'this', 'was', 'were', 'who', 'with',
    'a', 'al', 'algo', 'ante', 'bajo', 'cada', 'casi', 'como', 'con', 'contra', 'cual', 'cuando', 'de', 'del', 'desde', 'donde', 'durante', 'e', 'el', 'ella', 'ellas', 'ellos', 'en', 'entre', 'era', 'es', 'esa', 'esas', 'ese', 'eso', 'esos', 'esta', 'estaba', 'estaban', 'este', 'esto', 'estos', 'fue', 'fueron', 'ha', 'han', 'hasta', 'hay', 'la', 'las', 'le', 'les', 'lo', 'los', 'mas', 'más', 'me', 'mi', 'mis', 'ni', 'nos', 'o', 'otra', 'otras', 'otro', 'otros', 'para', 'pero', 'por', 'porque', 'que', 'quien', 'se', 'sin', 'sobre', 'su', 'sus', 'te', 'tras', 'tu', 'tus', 'un', 'una', 'unas', 'uno', 'unos', 'y', 'ya'
  ]);

  function normalizeThreshold(value, fallback) {
    const threshold = Number(value);
    return Number.isFinite(threshold) ? Math.min(1, Math.max(0, threshold)) : fallback;
  }

  function getWordSimilarityThreshold(similarityThreshold) {
    if (similarityThreshold <= SIMILARITY_THRESHOLD) {
      return 0.45 + ((similarityThreshold - 0.65) / (SIMILARITY_THRESHOLD - 0.65)) * (WORD_SIMILARITY_THRESHOLD - 0.45);
    }
    return WORD_SIMILARITY_THRESHOLD + ((similarityThreshold - SIMILARITY_THRESHOLD) / (0.98 - SIMILARITY_THRESHOLD)) * (0.98 - WORD_SIMILARITY_THRESHOLD);
  }

  function normalizeUrl(value) {
    try {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol)) return '';
      url.hash = '';
      for (const key of [...url.searchParams.keys()]) {
        if (TRACKING_PARAMETER.test(key)) url.searchParams.delete(key);
      }
      url.searchParams.sort();
      url.pathname = url.pathname.replace(/\/+$/, '') || '/';
      return url.href;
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

  function getTrigrams(value) {
    const characters = Array.from(value);
    const grams = new Set();
    for (let index = 0; index <= characters.length - 3; index += 1) {
      grams.add(characters.slice(index, index + 3).join(''));
    }
    return grams;
  }

  function diceSimilarity(leftGrams, rightGrams, getWeight = () => 1) {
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
    const characterSimilarity = diceSimilarity(getTrigrams(leftTitle), getTrigrams(rightTitle));
    const leftWords = getMeaningfulWords(leftTitle);
    const rightWords = getMeaningfulWords(rightTitle);
    return Math.max(characterSimilarity, diceSimilarity(leftWords, rightWords));
  }

  function getMeaningfulWords(title) {
    return new Set(title.split(' ').filter((word) => word.length >= 4 && !STOP_WORDS.has(word)));
  }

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

  function groupEntries(entries, groupingOptions = {}) {
    const options = { ...SIMILARITY_LEVELS[groupingOptions.level], ...groupingOptions };
    const titleSimilarityThreshold = normalizeThreshold(options.similarityThreshold, SIMILARITY_THRESHOLD);
    // Las versiones de una misma noticia se publican casi a la vez; más separadas suelen ser otra entrega de una serie.
    const maxTimeDifferenceMs = Number(options.maxTimeDifferenceHours) > 0 ? options.maxTimeDifferenceHours * 60 * 60 * 1000 : Infinity;
    const wordSimilarityThreshold = getWordSimilarityThreshold(titleSimilarityThreshold);
    const parent = entries.map((_, index) => index);
    const find = (index) => {
      while (parent[index] !== index) {
        parent[index] = parent[parent[index]];
        index = parent[index];
      }
      return index;
    };
    const union = (left, right) => {
      const leftRoot = find(left);
      const rightRoot = find(right);
      if (leftRoot !== rightRoot) parent[rightRoot] = leftRoot;
    };
    const titleKeys = entries.map(({ item }) => normalizeTitle(item.title));
    const entryOrder = new Map(entries.map((entry, index) => [entry, index]));
    const exactMatches = new Map();

    entries.forEach(({ item }, index) => {
      const normalizedUrl = normalizeUrl(item.url);
      const titleKey = titleKeys[index].length >= MIN_TITLE_LENGTH ? `title:${titleKeys[index]}` : '';
      const keys = [normalizedUrl && `url:${normalizedUrl}`, titleKey];
      for (const key of keys) {
        if (!key) continue;
        if (exactMatches.has(key)) union(index, exactMatches.get(key));
        else exactMatches.set(key, index);
      }
    });

    const titleGrams = titleKeys.map((title) => title.length >= MIN_TITLE_LENGTH ? getTrigrams(title) : new Set());
    const titleWords = titleKeys.map(getMeaningfulWords);
    const postings = new Map();
    titleGrams.forEach((grams, index) => {
      for (const gram of grams) {
        if (!postings.has(gram)) postings.set(gram, []);
        postings.get(gram).push(index);
      }
    });
    const wordFrequencies = new Map();
    for (const words of titleWords) {
      for (const word of words) wordFrequencies.set(word, (wordFrequencies.get(word) || 0) + 1);
    }
    const gramFrequencies = new Map([...postings].map(([gram, indexes]) => [gram, indexes.length]));
    const commonFrequency = Math.max(4, Math.ceil(entries.length * 0.05));
    const gramWeight = options.weightCommonFragments ? getRarityWeight(gramFrequencies, commonFrequency) : undefined;
    const wordWeight = options.weightCommonFragments ? getRarityWeight(wordFrequencies, commonFrequency) : undefined;
    const timestamps = entries.map(({ item }) => getTimestamp(item.date));
    const maxCommonGramFrequency = MAX_CANDIDATE_GRAM_FREQUENCY;
    const weightOfGram = gramWeight || (() => 1);
    const weightOfWord = wordWeight || (() => 1);
    const gramTotals = titleGrams.map((grams) => [...grams].reduce((total, gram) => total + weightOfGram(gram), 0));
    const wordTotals = titleWords.map((words) => [...words].reduce((total, word) => total + weightOfWord(word), 0));
    // Peso de los fragmentos demasiado frecuentes para generar candidatos; acota lo que dos títulos pueden compartir además de lo contado.
    const frequentGramTotals = titleGrams.map((grams) => [...grams]
      .filter((gram) => postings.get(gram).length > maxCommonGramFrequency)
      .reduce((total, gram) => total + weightOfGram(gram), 0));
    // Clave numérica izquierda * n + derecha, con izquierda < derecha; acumula el peso compartido de fragmentos poco frecuentes.
    const sharedRareWeights = new Map();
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
      if (Number.isFinite(timestamps[left]) && Number.isFinite(timestamps[right]) &&
        Math.abs(timestamps[left] - timestamps[right]) > maxTimeDifferenceMs) continue;
      const gramTotal = gramTotals[left] + gramTotals[right];
      const maxCharacterSimilarity = gramTotal ? (2 * (sharedRareWeight + Math.min(frequentGramTotals[left], frequentGramTotals[right]))) / gramTotal : 0;
      const canMatchWords = Math.min(titleWords[left].size, titleWords[right].size) >= MIN_SHARED_WORDS;
      if (maxCharacterSimilarity < titleSimilarityThreshold && !canMatchWords) continue;
      const characterSimilarity = getSharedWeight(titleGrams[left], titleGrams[right], weightOfGram) * 2 / gramTotal;
      let wordSimilarity = 0;
      let sharedWords = 0;
      if (canMatchWords) {
        const [smaller, larger] = titleWords[left].size <= titleWords[right].size ? [titleWords[left], titleWords[right]] : [titleWords[right], titleWords[left]];
        let sharedWordWeight = 0;
        for (const word of smaller) {
          if (!larger.has(word)) continue;
          sharedWords += 1;
          sharedWordWeight += weightOfWord(word);
        }
        wordSimilarity = (2 * sharedWordWeight) / (wordTotals[left] + wordTotals[right]);
      }
      if (characterSimilarity < titleSimilarityThreshold && !(wordSimilarity >= wordSimilarityThreshold && sharedWords >= MIN_SHARED_WORDS)) continue;
      similarPairs.push({ left, right, key, similarity: Math.max(characterSimilarity, wordSimilarity) });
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
      for (const leftIndex of leftMembers) {
        for (const rightIndex of rightMembers) {
          if (isLinked(leftIndex, rightIndex)) linkedPairs += 1;
        }
      }
      if (options.avoidChains && linkedPairs < MIN_LINKED_PAIR_SHARE * leftMembers.length * rightMembers.length) continue;
      union(leftRoot, rightRoot);
      members.set(leftRoot, leftMembers.concat(rightMembers));
      members.delete(rightRoot);
    }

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
  }

  global.RssDuplicateDetector = { groupEntries, getTitleSimilarity, SIMILARITY_LEVELS };
})(globalThis);
