export { check } from './runner.js';
export { loadCorpus, casesForField, parseCorpus, CORPUS_NAMES } from './corpus.js';
export { featuresOf } from './features.js';
export { regexValidator, parseRegex, isUnanchored } from './adapters/regex.js';
export type { RegexOptions, ParsedRegex } from './adapters/regex.js';
export { formatPretty } from './reporters/pretty.js';
export { formatJson } from './reporters/json.js';
export { FIELDS, FormFairError } from './types.js';
export type {
  CaseResult,
  CheckOptions,
  Confidence,
  CorpusCase,
  CorpusName,
  FeatureStat,
  Field,
  NamePart,
  Report,
  Validator,
} from './types.js';
