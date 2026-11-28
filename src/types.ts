/** Corpus files on disk. */
export type CorpusName = 'name' | 'email' | 'phone' | 'postal-code';

/** Fields a user can check. The three name variants are views over the `name` corpus. */
export type Field =
  | 'given-name'
  | 'family-name'
  | 'full-name'
  | 'email'
  | 'phone'
  | 'postal-code';

export const FIELDS: readonly Field[] = [
  'given-name',
  'family-name',
  'full-name',
  'email',
  'phone',
  'postal-code',
];

export type NamePart = 'given' | 'family' | 'full' | 'mononym';

/**
 * `common`: valid input that ordinary people really type; a general-purpose form should accept it.
 * `edge`: valid by the relevant standard, but a form may defensibly reject it. Opt-in via `includeEdge`.
 */
export type Confidence = 'common' | 'edge';

/** One valid real-world input. */
export interface CorpusCase {
  /** Stable identifier: `<corpus>/<value>`. */
  id: string;
  corpus: CorpusName;
  value: string;
  /** Only for the `name` corpus. */
  part?: NamePart;
  /** ISO 3166-1 alpha-2 codes where this form is typical. Empty means "everywhere". */
  regions: string[];
  /** Why this input is valid. */
  note: string;
  /** URL of the reference backing the case. */
  source: string;
  confidence: Confidence;
}

/** A validator under test: answers "do you accept this value?" for a batch of values. */
export interface Validator {
  /** Human-readable description shown in reports. */
  readonly description: string;
  /** Caveats about the target, read after validateAll() resolves and copied into the report. */
  readonly notes?: readonly string[];
  validateAll(values: readonly string[]): Promise<boolean[]>;
}

export interface CheckOptions {
  field: Field;
  /** Keep only cases typical for these ISO regions (universal cases are always kept). */
  regions?: readonly string[];
  /** Also run `edge` cases. Default false. */
  includeEdge?: boolean;
}

export interface CaseResult {
  case: CorpusCase;
  accepted: boolean;
  features: string[];
}

export interface FeatureStat {
  feature: string;
  /** Cases in this run that have the feature. */
  total: number;
  /** How many of those were rejected. */
  rejected: number;
  /** True when every case with the feature was rejected. */
  always: boolean;
  /** Up to a few rejected values. */
  examples: string[];
  /** Suggested remedy, when one is known. */
  hint?: string;
}

export interface Report {
  field: Field;
  target: string;
  /** Caveats about the target that affect how the result should be read. */
  notes: string[];
  total: number;
  accepted: number;
  rejected: number;
  /** Features present in at least one rejected case, most damaging first. */
  features: FeatureStat[];
  /** ISO regions with at least one rejected case. */
  regionsAffected: string[];
  results: CaseResult[];
}

export class FormFairError extends Error {
  override readonly name = 'FormFairError';
}
