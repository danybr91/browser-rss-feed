/** Niveles disponibles, su presentación y todas las reglas que aplica el agrupador. */
export type SimilarityRules = {
  similarityThreshold: number | null;
  maxTimeDifferenceHours: number | null;
  urlOnly: boolean;
  includeCategories: boolean;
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
    description: "Usa el mismo criterio amplio de titulares que «Parecidas» y también agrupa entradas con categorías RSS compartidas.",
    legacyThresholdMinimum: 0,
    rules: {
      similarityThreshold: 0.3,
      maxTimeDifferenceHours: null,
      urlOnly: false,
      includeCategories: true,
      differentFeedsOnly: false,
      weightCommonFragments: true,
      avoidChains: true
    }
  },
  "slightly-similar": {
    labelKey: "somewhatSimilar",
    label: "Parecidas",
    descriptionKey: "similarityBroad",
    description: "Compara titulares con un criterio amplio y admite coincidencias dentro de una misma fuente.",
    legacyThresholdMinimum: 30,
    rules: {
      similarityThreshold: 0.5,
      maxTimeDifferenceHours: null,
      urlOnly: false,
      includeCategories: false,
      differentFeedsOnly: false,
      weightCommonFragments: true,
      avoidChains: true
    }
  },
  "somewhat-similar": {
    labelKey: "similar",
    label: "Similares",
    descriptionKey: "similarityMedium",
    description: "Usa el mismo criterio amplio de titulares que «Parecidas», limitado a publicaciones separadas por un máximo de 48 horas.",
    legacyThresholdMinimum: 35,
    rules: {
      similarityThreshold: 0.6,
      maxTimeDifferenceHours: 48,
      urlOnly: false,
      includeCategories: false,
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

export function normalizeSimilarityThresholdPercent(value: unknown, level: SimilarityLevel): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100
    ? value
    : Math.round((SIMILARITY_LEVELS[level].rules.similarityThreshold ?? SIMILARITY_LEVELS[DEFAULT_SIMILARITY_LEVEL].rules.similarityThreshold) * 100);
}
