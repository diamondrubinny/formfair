import { FormFairError, type Validator } from '../types.js';
import { DEFAULT_TIMEOUT_MS, testInWorker } from './regex.js';

export interface JsonSchemaOptions {
  /** JSON Pointer (RFC 6901) to the string subschema, e.g. `/properties/postalCode`. Default: the root. */
  pointer?: string;
  /** Abort a runaway `pattern` after this many milliseconds. Default 5000. */
  timeoutMs?: number;
}

/** Keywords that are evaluated. */
const EVALUATED = new Set(['type', 'pattern', 'minLength', 'maxLength', 'enum', 'const']);
/** Keywords that never affect whether a string is accepted. */
const ANNOTATIONS = new Set([
  '$schema', '$id', '$comment', '$anchor', '$defs', 'definitions', 'title', 'description', 'default',
  'examples', 'deprecated', 'readOnly', 'writeOnly', 'contentEncoding', 'contentMediaType',
]);
/** Keywords that only constrain non-string instances. */
const NON_STRING = new Set([
  'properties', 'required', 'additionalProperties', 'patternProperties', 'propertyNames', 'minProperties',
  'maxProperties', 'dependentRequired', 'dependentSchemas', 'unevaluatedProperties', 'items', 'prefixItems',
  'contains', 'minItems', 'maxItems', 'uniqueItems', 'minContains', 'maxContains', 'unevaluatedItems',
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Resolves an RFC 6901 JSON Pointer. */
export function resolvePointer(document: unknown, pointer: string): unknown {
  if (pointer === '' || pointer === '/') return document;
  if (!pointer.startsWith('/')) throw new FormFairError(`JSON Pointer must start with "/": ${pointer}`);
  let node: unknown = document;
  for (const raw of pointer.slice(1).split('/')) {
    const token = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (Array.isArray(node) && /^\d+$/.test(token)) node = node[Number(token)];
    else if (isRecord(node) && Object.hasOwn(node, token)) node = node[token];
    else throw new FormFairError(`JSON Pointer "${pointer}" does not exist in the schema (stopped at "${token}")`);
  }
  return node;
}

function nonNegativeInteger(schema: Record<string, unknown>, key: string): number | undefined {
  const value = schema[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new FormFairError(`"${key}" must be a non-negative integer`);
  }
  return value;
}

/**
 * Evaluates the string keywords of one JSON Schema subschema: `type`, `pattern`, `minLength`,
 * `maxLength`, `enum` and `const`. `format` and schema composition are reported, not evaluated.
 */
export function jsonSchemaValidator(document: unknown, options: JsonSchemaOptions = {}): Validator {
  const pointer = options.pointer ?? '';
  const schema = resolvePointer(document, pointer);
  if (schema === true) throw new FormFairError('the schema is `true`, which accepts everything; nothing to test');
  if (!isRecord(schema)) throw new FormFairError(`the schema at "${pointer || '/'}" must be an object`);

  const notes: string[] = [];
  const types = schema['type'] === undefined ? undefined : [schema['type']].flat();
  const allowsString = types === undefined || types.includes('string');
  if (!allowsString) notes.push(`"type" is ${JSON.stringify(schema['type'])}, so every string is rejected`);

  const minLength = nonNegativeInteger(schema, 'minLength');
  const maxLength = nonNegativeInteger(schema, 'maxLength');

  let pattern: string | undefined;
  if (schema['pattern'] !== undefined) {
    if (typeof schema['pattern'] !== 'string') throw new FormFairError('"pattern" must be a string');
    pattern = schema['pattern'];
    try {
      new RegExp(pattern, 'u');
    } catch (error) {
      throw new FormFairError(`"pattern" is not a valid regular expression: ${(error as Error).message}`);
    }
    if (!(pattern.startsWith('^') && pattern.endsWith('$'))) {
      notes.push('"pattern" is not anchored; JSON Schema accepts any string that contains a match');
    }
  }

  const allowed: unknown[] | undefined = Array.isArray(schema['enum'])
    ? schema['enum']
    : 'const' in schema
      ? [schema['const']]
      : undefined;

  if (typeof schema['format'] === 'string') {
    notes.push(`"format": "${schema['format']}" is not evaluated; whether it is enforced depends on your validator library`);
  }
  const unsupported = Object.keys(schema).filter(
    (key) => key !== 'format' && !EVALUATED.has(key) && !ANNOTATIONS.has(key) && !NON_STRING.has(key),
  );
  if (unsupported.length > 0) {
    notes.push(`not evaluated: ${unsupported.join(', ')}. The real schema may be stricter than this report`);
  }

  const passesStatic = (value: string): boolean => {
    if (!allowsString) return false;
    // JSON Schema counts string length in Unicode code points.
    const length = [...value].length;
    if (minLength !== undefined && length < minLength) return false;
    if (maxLength !== undefined && length > maxLength) return false;
    if (allowed !== undefined && !allowed.includes(value)) return false;
    return true;
  };

  return {
    description: `json-schema ${pointer || '/'}`,
    notes,
    async validateAll(values) {
      const staticOk = values.map(passesStatic);
      if (pattern === undefined) return staticOk;
      const matches = await testInWorker(pattern, 'u', values, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      return values.map((_, i) => staticOk[i] === true && matches[i] === true);
    },
  };
}
