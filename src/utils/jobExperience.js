const EXPERIENCE_LEVEL_RANGES = {
  entry: { min: 0, max: 2 },
  mid: { min: 2, max: 5 },
  senior: { min: 5, max: 8 },
  lead: { min: 8, max: Number.POSITIVE_INFINITY },
};

const makeRange = (min, max) => (
  Number.isFinite(min) && max >= min ? { min, max } : null
);

export const parseExperienceRange = (value) => {
  if (typeof value !== 'string' || value.trim() === '') return null;

  const normalized = value.replace(/,/g, '').trim();
  const minimum = normalized.match(/minimum experience\s*:\s*(\d+(?:\.\d+)?)/i);
  const maximum = normalized.match(/maximum experience\s*:\s*(\d+(?:\.\d+)?)/i);
  if (minimum || maximum) {
    const minYears = minimum ? Number(minimum[1]) : 0;
    const maxYears = maximum ? Number(maximum[1]) : Number.POSITIVE_INFINITY;
    return makeRange(minYears, maxYears);
  }

  const boundedRange = normalized.match(/(\d+(?:\.\d+)?)\s*(?:-|–|—|\bto\b)\s*(\d+(?:\.\d+)?)(?:\s*(?:years?|yrs?))?/i);
  if (boundedRange) {
    return makeRange(Number(boundedRange[1]), Number(boundedRange[2]));
  }

  const upTo = normalized.match(/(?:up to|under|less than)\s*(\d+(?:\.\d+)?)/i);
  if (upTo) return makeRange(0, Number(upTo[1]));

  const openEnded = normalized.match(/(\d+(?:\.\d+)?)\s*\+\s*(?:years?|yrs?)?/i);
  if (openEnded) return makeRange(Number(openEnded[1]), Number.POSITIVE_INFINITY);

  const minimumYears = normalized.match(/(\d+(?:\.\d+)?)\s*(?:years?|yrs?)\b/i);
  if (minimumYears) return makeRange(Number(minimumYears[1]), Number.POSITIVE_INFINITY);

  return null;
};

const experienceRangesOverlap = (first, second) => (
  first.min <= second.max && second.min <= first.max
);

export const selectExperienceLevel = (currentLevel, nextLevel) => (
  currentLevel === nextLevel ? '' : nextLevel
);

export const getExperienceLevelForYears = (years) => {
  if (years <= 2) return 'entry';
  if (years <= 5) return 'mid';
  if (years <= 8) return 'senior';
  return 'lead';
};

export const jobMatchesExperienceFilters = (value, selectedLevels = [], yearsSelected = null) => {
  const hasLevelFilter = selectedLevels.length > 0;
  const hasYearsFilter = Number.isFinite(yearsSelected);
  if (!hasLevelFilter && !hasYearsFilter) return true;

  const jobRange = parseExperienceRange(value);
  if (!jobRange) return false;

  const matchesLevel = !hasLevelFilter || selectedLevels.some((level) => {
    const band = EXPERIENCE_LEVEL_RANGES[level];
    return band && experienceRangesOverlap(jobRange, band);
  });
  const matchesYears = !hasYearsFilter || experienceRangesOverlap(jobRange, { min: 0, max: yearsSelected });
  return matchesLevel && matchesYears;
};