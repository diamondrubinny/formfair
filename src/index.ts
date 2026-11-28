export { check } from './runner.js';
export { loadCorpus, casesForField, parseCorpus, CORPUS_NAMES } from './corpus.js';
export { featuresOf } from './features.js';
export { regexValidator, parseRegex, isUnanchored } from './adapters/regex.js';
export type { RegexOptions, ParsedRegex } from './adapters/regex.js';
export { moduleValidator, parseModuleSpec } from './adapters/module.js';
export type { ModuleOptions } from './adapters/module.js';
export { htmlValidator, parseInputs } from './adapters/html.js';
export type { HtmlOptions, InputElement } from './adapters/html.js';
export { jsonSchemaValidator, resolvePointer } from './adapters/json-schema.js';
export type { JsonSchemaOptions } from './adapters/json-schema.js';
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
