(function (global) {
  const TRACKING_PARAMETER = /^(utm_.+|fbclid|gclid|dclid|mc_cid|mc_eid|igshid|_ga)$/i;
  const SIMILARITY_THRESHOLD = 0.82;
  const WORD_SIMILARITY_THRESHOLD = 0.62;
  const MIN_SHARED_WORDS = 5;
  const MIN_TITLE_LENGTH = 18;
  const STOP_WORDS = new Set([
    'about', 'after', 'amid', 'and', 'are', 'before', 'but', 'for', 'from', 'has', 'have', 'into', 'its', 'not', 'over', 'says', 'the', 'their', 'there', 'they', 'this', 'was', 'were', 'who', 'with',
    'como', 'con', 'contra', 'desde', 'donde', 'entre', 'hasta', 'para', 'pero', 'porque', 'sobre', 'tras', 'unos', 'unas'
  ]);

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

  function diceSimilarity(leftGrams, rightGrams) {
    if (!leftGrams.size || !rightGrams.size) return 0;
    let shared = 0;
    for (const gram of leftGrams) {
      if (rightGrams.has(gram)) shared += 1;
    }
    return (2 * shared) / (leftGrams.size + rightGrams.size);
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

  function getEntryWords(entry) {
    const description = String(entry.item.description || '').replace(/<[^>]*>/g, ' ');
    const title = normalizeTitle(entry.item.title);
    return { title: getMeaningfulWords(title), all: getMeaningfulWords(`${title} ${normalizeTitle(description)}`) };
  }

  function findRelatedEntries(reference, entries) {
    const duplicateGroup = groupEntries(entries).find((group) => group.some((entry) =>
      entry.feed.id === reference.feed.id && entry.item.id === reference.item.id)) || [];
    const duplicateKeys = new Set(duplicateGroup.map(({ feed, item }) => `${feed.id}:${item.id}`));
    const documents = entries.map((entry) => getEntryWords(entry));
    const documentFrequency = new Map();
    for (const document of documents) {
      for (const word of document.all) documentFrequency.set(word, (documentFrequency.get(word) || 0) + 1);
    }
    const referenceIndex = entries.findIndex((entry) =>
      entry.feed.id === reference.feed.id && entry.item.id === reference.item.id);
    if (referenceIndex < 0) return [];
    const referenceWords = documents[referenceIndex];
    const idf = (word) => Math.log((entries.length + 1) / ((documentFrequency.get(word) || 0) + 1)) + 1;
    const weight = (word, document) => idf(word) * (document.title.has(word) ? 2 : 1);
    const referenceWeight = [...referenceWords.all].reduce((sum, word) => sum + weight(word, referenceWords), 0);

    return entries.map((entry, index) => {
      const key = `${entry.feed.id}:${entry.item.id}`;
      if (index === referenceIndex || duplicateKeys.has(key)) return null;
      const words = documents[index];
      const shared = [...referenceWords.all].filter((word) => words.all.has(word));
      if (shared.length < 2 || !shared.some((word) => referenceWords.title.has(word) || words.title.has(word))) return null;
      const sharedWeight = shared.reduce((sum, word) => sum + Math.min(weight(word, referenceWords), weight(word, words)), 0);
      const candidateWeight = [...words.all].reduce((sum, word) => sum + weight(word, words), 0);
      const similarity = (2 * sharedWeight) / (referenceWeight + candidateWeight);
      return similarity >= 0.16 ? { entry, similarity, index } : null;
    }).filter(Boolean).sort((left, right) => {
      if (right.similarity !== left.similarity) return right.similarity - left.similarity;
      const leftDate = getTimestamp(left.entry.item.date);
      const rightDate = getTimestamp(right.entry.item.date);
      if (Number.isFinite(leftDate) && Number.isFinite(rightDate) && leftDate !== rightDate) return rightDate - leftDate;
      return left.index - right.index;
    }).map(({ entry }) => entry);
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

  function groupEntries(entries) {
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
    const maxCommonGramFrequency = Math.max(20, entries.length * 0.08);
    const candidatePairs = new Set();
    for (const indexes of postings.values()) {
      if (indexes.length > maxCommonGramFrequency) continue;
      for (let left = 0; left < indexes.length; left += 1) {
        for (let right = left + 1; right < indexes.length; right += 1) {
          candidatePairs.add(`${indexes[left]}:${indexes[right]}`);
        }
      }
    }

    const similarPairs = [...candidatePairs].map((pair) => {
      const [left, right] = pair.split(':').map(Number);
      const sharedWords = [...titleWords[left]].filter((word) => titleWords[right].has(word)).length;
      const characterSimilarity = diceSimilarity(titleGrams[left], titleGrams[right]);
      const wordSimilarity = diceSimilarity(titleWords[left], titleWords[right]);
      return {
        left,
        right,
        characterSimilarity,
        wordSimilarity,
        sharedWords,
        similarity: Math.max(characterSimilarity, wordSimilarity)
      };
    }).filter(({ characterSimilarity, wordSimilarity, sharedWords }) =>
      characterSimilarity >= SIMILARITY_THRESHOLD ||
      (wordSimilarity >= WORD_SIMILARITY_THRESHOLD && sharedWords >= MIN_SHARED_WORDS))
      .sort((left, right) => right.similarity - left.similarity);
    for (const { left, right } of similarPairs) union(left, right);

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

  global.RssDuplicateDetector = { groupEntries, findRelatedEntries, getTitleSimilarity };
})(globalThis);
