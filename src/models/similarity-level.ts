/** Niveles disponibles, su presentación y todas las reglas que aplica el agrupador. */
export type SimilarityRules = {
  similarityThreshold: number | null;
  maxTimeDifferenceHours: number | null;
  urlOnly: boolean;
  includeCategories: boolean;
  /** Relaciona entradas que comparten términos ancla (nombres propios, cifras, palabras raras) aunque no sean el mismo tema. */
  anchorTerms: boolean;
  differentFeedsOnly: boolean;
  weightCommonFragments: boolean;
  avoidChains: boolean;
};

export const DEFAULT_SIMILARITY_THRESHOLD = 0.82;

type SimilarityLevelDefinition = {
  labelKey: string;
  label: string;
  descriptionKey: string;
  description: string;
  legacyThresholdMinimum?: number;
  rules: SimilarityRules;
};

/** Ordenados de más permisivo a más estricto; las reglas inferiores conservan los enlaces idénticos. */
export const SIMILARITY_LEVELS = {
  related: {
    labelKey: "related",
    label: "Relacionadas",
    descriptionKey: "similarityRelated",
    description: "Agrupa noticias distintas que comparten protagonistas, lugares, cifras o categorías RSS específicas.",
    legacyThresholdMinimum: 0,
    rules: {
      similarityThreshold: 0.5,
      maxTimeDifferenceHours: null,
      urlOnly: false,
      includeCategories: true,
      anchorTerms: true,
      differentFeedsOnly: false,
      weightCommonFragments: true,
      avoidChains: true
    }
  },
  "slightly-similar": {
    labelKey: "somewhatSimilar",
    label: "Parecidas",
    descriptionKey: "similarityBroad",
    description: "Agrupa la misma noticia contada con otros titulares, con un criterio permisivo y sin límite de tiempo.",
    legacyThresholdMinimum: 30,
    rules: {
      similarityThreshold: 0.48,
      maxTimeDifferenceHours: null,
      urlOnly: false,
      includeCategories: false,
      anchorTerms: false,
      differentFeedsOnly: false,
      weightCommonFragments: true,
      avoidChains: true
    }
  },
  "somewhat-similar": {
    labelKey: "similar",
    label: "Similares",
    descriptionKey: "similarityMedium",
    description: "Agrupa la misma noticia con un criterio más estricto, solo dentro de la ventana temporal elegida.",
    legacyThresholdMinimum: 35,
    rules: {
      similarityThreshold: 0.5,
      maxTimeDifferenceHours: 48,
      urlOnly: false,
      includeCategories: false,
      anchorTerms: false,
      differentFeedsOnly: false,
      weightCommonFragments: true,
      avoidChains: true
    }
  },
  identical: {
    labelKey: "identical",
    label: "Idénticas",
    descriptionKey: "similarityIdentical",
    description: "Agrupa solo los enlaces que coinciden en dominio y ruta; ignora protocolo, parámetros y fragmento.",
    legacyThresholdMinimum: undefined,
    rules: {
      similarityThreshold: null,
      maxTimeDifferenceHours: null,
      urlOnly: true,
      includeCategories: false,
      anchorTerms: false,
      differentFeedsOnly: false,
      weightCommonFragments: false,
      avoidChains: false
    }
  }
} satisfies Record<string, SimilarityLevelDefinition>;

export type SimilarityLevel = keyof typeof SIMILARITY_LEVELS;
export const DEFAULT_SIMILARITY_LEVEL = "somewhat-similar" satisfies SimilarityLevel;

const LEGACY_SIMILARITY_LEVELS: Record<string, SimilarityLevel> = {
  "quite-similar": "somewhat-similar",
  "very-similar": "somewhat-similar"
};

export function normalizeSimilarityLevel(value: unknown, fallback: SimilarityLevel): SimilarityLevel {
  const legacyLevel = LEGACY_SIMILARITY_LEVELS[String(value)];
  if (legacyLevel) return legacyLevel;
  return Object.hasOwn(SIMILARITY_LEVELS, String(value)) ? String(value) as SimilarityLevel : fallback;
}

export function getSimilarityLevelFromPercent(value: unknown, fallback: SimilarityLevel): SimilarityLevel {
  const threshold = value === null || value === "" ? NaN : Number(value);
  if (!Number.isFinite(threshold)) return fallback;
  const matchingLevels = Object.entries(SIMILARITY_LEVELS)
    .filter(([, { legacyThresholdMinimum }]) => legacyThresholdMinimum !== undefined && threshold >= legacyThresholdMinimum);
  return matchingLevels.at(-1)?.[0] as SimilarityLevel || Object.keys(SIMILARITY_LEVELS)[0] as SimilarityLevel;
}

export const DEFAULT_SIMILARITY_WINDOW_HOURS = SIMILARITY_LEVELS["somewhat-similar"].rules.maxTimeDifferenceHours;
export const MAX_SIMILARITY_WINDOW_HOURS = 168;

/** Valida la ventana de «Similares» guardada: horas enteras entre 1 y {@link MAX_SIMILARITY_WINDOW_HOURS}. */
export function normalizeSimilarityWindowHours(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_SIMILARITY_WINDOW_HOURS ? value : DEFAULT_SIMILARITY_WINDOW_HOURS;
}

/** Horas máximas entre publicaciones que aplica un nivel; solo «Similares» usa la ventana del usuario. */
export function getEffectiveWindowHours(level: SimilarityLevel, windowHours: unknown): number | null {
  return level === "somewhat-similar" ? normalizeSimilarityWindowHours(windowHours) : SIMILARITY_LEVELS[level].rules.maxTimeDifferenceHours;
}

/** Umbral de titulares (0–1) definido por cada nivel. */
export function getEffectiveSimilarityThreshold(level: SimilarityLevel): number | null {
  return SIMILARITY_LEVELS[level].rules.similarityThreshold;
}
