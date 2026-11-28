import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  FormFairError,
  type Confidence,
  type CorpusCase,
  type CorpusName,
  type Field,
  type NamePart,
} from './types.js';

export const CORPUS_NAMES: readonly CorpusName[] = ['name', 'email', 'phone', 'postal-code'];

const NAME_PARTS: readonly NamePart[] = ['given', 'family', 'full', 'mononym'];
const CONFIDENCES: readonly Confidence[] = ['common', 'edge'];
const REGION = /^[A-Z]{2}$/;

/** Which name parts each name field accepts. A mononym is the whole name, so it fits any single box except "family name". */
const NAME_FIELD_PARTS: Record<'given-name' | 'family-name' | 'full-name', readonly NamePart[]> = {
  'given-name': ['given', 'mononym'],
  'family-name': ['family'],
  'full-name': ['full', 'mononym'],
};

interface RawCase {
  value?: unknown;
  part?: unknown;
  regions?: unknown;
  note?: unknown;
  source?: unknown;
  confidence?: unknown;
}

interface RawCorpus {
  corpus?: unknown;
  sources?: unknown;
  cases?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates the shape of a raw corpus document and returns normalized cases.
 * Throws FormFairError naming the first offending entry.
 */
export function parseCorpus(name: CorpusName, raw: unknown): CorpusCase[] {
  if (!isRecord(raw)) throw new FormFairError(`corpus ${name}: root must be an object`);
  const doc = raw as RawCorpus;
  if (doc.corpus !== name) {
    throw new FormFairError(`corpus ${name}: "corpus" must be "${name}"`);
  }
  if (!isRecord(doc.sources)) throw new FormFairError(`corpus ${name}: "sources" must be an object`);
  const sources = doc.sources;
  for (const [key, url] of Object.entries(sources)) {
    if (typeof url !== 'string' || !/^https:\/\//.test(url)) {
      throw new FormFairError(`corpus ${name}: source "${key}" must be an https URL`);
    }
  }
  if (!Array.isArray(doc.cases)) throw new FormFairError(`corpus ${name}: "cases" must be an array`);

  const seen = new Set<string>();
  const cases: CorpusCase[] = [];

  doc.cases.forEach((entry: unknown, index: number) => {
    const where = `corpus ${name}, case #${index + 1}`;
    if (!isRecord(entry)) throw new FormFairError(`${where}: must be an object`);
    const c = entry as RawCase;

    if (typeof c.value !== 'string') throw new FormFairError(`${where}: "value" must be a string`);
    const value = c.value;
    const label = `${where} (${JSON.stringify(value)})`;

    // An empty value is only meaningful for postal codes (regions without a postal code system).
    if (value === '' && name !== 'postal-code') throw new FormFairError(`${label}: empty value`);
    if (value !== value.trim()) throw new FormFairError(`${label}: leading or trailing whitespace`);

    let part: NamePart | undefined;
    if (name === 'name') {
      if (typeof c.part !== 'string' || !NAME_PARTS.includes(c.part as NamePart)) {
        throw new FormFairError(`${label}: "part" must be one of ${NAME_PARTS.join(', ')}`);
      }
      part = c.part as NamePart;
    } else if (c.part !== undefined) {
      throw new FormFairError(`${label}: "part" is only allowed in the name corpus`);
    }

    const key = `${part ?? ''}\u0000${value}`;
    if (seen.has(key)) throw new FormFairError(`${label}: duplicate case`);
    seen.add(key);

    if (!Array.isArray(c.regions) || !c.regions.every((r) => typeof r === 'string' && REGION.test(r))) {
      throw new FormFairError(`${label}: "regions" must be an array of ISO 3166-1 alpha-2 codes`);
    }
    if (typeof c.note !== 'string' || c.note.trim() === '') {
      throw new FormFairError(`${label}: "note" is required`);
    }
    if (typeof c.source !== 'string' || typeof sources[c.source] !== 'string') {
      throw new FormFairError(`${label}: "source" must be a key of "sources"`);
    }
    const confidence = c.confidence === undefined ? 'common' : c.confidence;
    if (typeof confidence !== 'string' || !CONFIDENCES.includes(confidence as Confidence)) {
      throw new FormFairError(`${label}: "confidence" must be one of ${CONFIDENCES.join(', ')}`);
    }

    cases.push({
      id: `${name}/${part ? `${part}/` : ''}${value}`,
      corpus: name,
      value,
      ...(part ? { part } : {}),
      regions: c.regions as string[],
      note: c.note,
      source: sources[c.source] as string,
      confidence: confidence as Confidence,
    });
  });

  return cases;
}

const cache = new Map<CorpusName, CorpusCase[]>();

/** Loads and validates one corpus file shipped with the package. */
export function loadCorpus(name: CorpusName): CorpusCase[] {
  const cached = cache.get(name);
  if (cached) return cached;
  // Works from both src/ (tests) and dist/ (published build): the corpus folder is a sibling of each.
  const path = fileURLToPath(new URL(`../corpus/${name}.json`, import.meta.url));
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new FormFairError(`cannot read corpus "${name}": ${(error as Error).message}`);
  }
  const cases = parseCorpus(name, raw);
  cache.set(name, cases);
  return cases;
}

/** Returns the corpus cases that apply to a user-facing field. */
export function casesForField(field: Field): CorpusCase[] {
  if (field === 'given-name' || field === 'family-name' || field === 'full-name') {
    const parts = NAME_FIELD_PARTS[field];
    return loadCorpus('name').filter((c) => c.part !== undefined && parts.includes(c.part));
  }
  return loadCorpus(field);
}
