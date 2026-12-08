export const PILLAR_WEIGHTS = {
  seo: 0.3,
  aeo: 0.2,
  aio: 0.15,
  geo: 0.15,
  eeat: 0.2,
} as const;

export function computeWeightedOverallScore(scores: {
  seo: number | null;
  aeo: number | null;
  aio: number | null;
  geo: number | null;
  eeat: number | null;
}): { overall: number | null; incompleteDataNote: string | null } {
  const entries: Array<[keyof typeof PILLAR_WEIGHTS, number | null]> = [
    ['seo', scores.seo],
    ['aeo', scores.aeo],
    ['aio', scores.aio],
    ['geo', scores.geo],
    ['eeat', scores.eeat],
  ];

  const available = entries.filter(
    ([, val]) => typeof val === 'number' && !Number.isNaN(val)
  ) as Array<[keyof typeof PILLAR_WEIGHTS, number]>;
  const unavailable = entries
    .filter(([, val]) => val === null)
    .map(([k]) => k.toUpperCase());

  if (available.length === 0) {
    return { overall: null, incompleteDataNote: null };
  }

  const activeWeightSum = available.reduce(
    (sum, [key]) => sum + PILLAR_WEIGHTS[key],
    0
  );
  const weightedTotal = available.reduce(
    (sum, [key, val]) => sum + val * (PILLAR_WEIGHTS[key] / activeWeightSum),
    0
  );

  const incompleteDataNote =
    unavailable.length > 0
      ? `Incomplete data for ${unavailable.join(', ')} (Not Available). Weighted across ${available.length} available pillars.`
      : null;

  return {
    overall: Math.max(0, Math.min(100, Math.round(weightedTotal))),
    incompleteDataNote,
  };
}
