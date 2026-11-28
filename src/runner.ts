import { casesForField } from './corpus.js';
import { featuresOf } from './features.js';
import { hintFor } from './hints.js';
import {
  FormFairError,
  type CaseResult,
  type CheckOptions,
  type CorpusCase,
  type FeatureStat,
  type Report,
  type Validator,
} from './types.js';

const MAX_EXAMPLES = 3;

function selectCases(options: CheckOptions): CorpusCase[] {
  const wanted = options.regions?.map((r) => r.toUpperCase());
  return casesForField(options.field).filter((c) => {
    if (c.confidence === 'edge' && !options.includeEdge) return false;
    if (!wanted || wanted.length === 0) return true;
    // Universal cases (no regions) apply everywhere.
    return c.regions.length === 0 || c.regions.some((r) => wanted.includes(r));
  });
}

function featureStats(results: readonly CaseResult[]): FeatureStat[] {
  const stats = new Map<string, { total: number; rejected: number; examples: string[] }>();
  for (const result of results) {
    for (const feature of result.features) {
      const stat = stats.get(feature) ?? { total: 0, rejected: 0, examples: [] };
      stat.total++;
      if (!result.accepted) {
        stat.rejected++;
        if (stat.examples.length < MAX_EXAMPLES) stat.examples.push(result.case.value);
      }
      stats.set(feature, stat);
    }
  }

  const corpus = results[0]?.case.corpus;
  const list: FeatureStat[] = [];
  for (const [feature, stat] of stats) {
    if (stat.rejected === 0) continue;
    const hint = corpus ? hintFor(corpus, feature) : undefined;
    list.push({
      feature,
      total: stat.total,
      rejected: stat.rejected,
      always: stat.rejected === stat.total,
      examples: stat.examples,
      ...(hint ? { hint } : {}),
    });
  }
  // Features that are always rejected explain the most; then by how many people they hit.
  return list.sort(
    (a, b) => Number(b.always) - Number(a.always) || b.rejected - a.rejected || a.feature.localeCompare(b.feature),
  );
}

/** Runs a validator against the corpus for one field and summarizes who gets rejected. */
export async function check(validator: Validator, options: CheckOptions): Promise<Report> {
  const cases = selectCases(options);
  if (cases.length === 0) {
    throw new FormFairError(`no corpus cases match field "${options.field}" with the given filters`);
  }

  const verdicts = await validator.validateAll(cases.map((c) => c.value));
  if (verdicts.length !== cases.length) {
    throw new FormFairError(`validator returned ${verdicts.length} results for ${cases.length} values`);
  }

  const results: CaseResult[] = cases.map((c, i) => ({
    case: c,
    accepted: verdicts[i] === true,
    features: featuresOf(c),
  }));

  const rejectedResults = results.filter((r) => !r.accepted);
  const regionsAffected = [...new Set(rejectedResults.flatMap((r) => r.case.regions))].sort();

  return {
    field: options.field,
    target: validator.description,
    notes: [...(validator.notes ?? [])],
    total: results.length,
    accepted: results.length - rejectedResults.length,
    rejected: rejectedResults.length,
    features: featureStats(results),
    regionsAffected,
    results,
  };
}
