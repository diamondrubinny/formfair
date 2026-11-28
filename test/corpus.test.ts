import { describe, expect, it } from 'vitest';
import { CORPUS_NAMES, casesForField, loadCorpus, parseCorpus } from '../src/corpus.js';
import { featuresOf } from '../src/features.js';
import { FIELDS } from '../src/types.js';

const common = (name: (typeof CORPUS_NAMES)[number]) => loadCorpus(name).filter((c) => c.confidence === 'common');

describe('shipped corpus', () => {
  it.each(CORPUS_NAMES)('%s parses and is non-trivial', (name) => {
    expect(loadCorpus(name).length).toBeGreaterThanOrEqual(30);
  });

  it('every field has cases', () => {
    for (const field of FIELDS) expect(casesForField(field).length).toBeGreaterThan(0);
  });

  it('every case has an https source and a note', () => {
    for (const name of CORPUS_NAMES) {
      for (const c of loadCorpus(name)) {
        expect(c.source, c.id).toMatch(/^https:\/\//);
        expect(c.note.length, c.id).toBeGreaterThan(5);
      }
    }
  });

  it('names contain no digits and are NFC unless the case is about decomposition', () => {
    for (const c of loadCorpus('name')) {
      expect(c.value, c.id).not.toMatch(/\d/);
      if (!featuresOf(c).includes('decomposed-unicode')) expect(c.value, c.id).toBe(c.value.normalize('NFC'));
    }
  });

  it('the pattern FormFair recommends for names accepts every common name', () => {
    const recommended = /^[\p{L}\p{M}'’ʻ .-]+$/u;
    for (const c of common('name')) expect(recommended.test(c.value), c.id).toBe(true);
  });

  it('common emails are structurally sane and within RFC 5321 limits', () => {
    for (const c of common('email')) {
      expect(c.value, c.id).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
      expect(c.value.slice(0, c.value.lastIndexOf('@')).length, c.id).toBeLessThanOrEqual(64);
      expect(c.value, c.id).not.toMatch(/\.\./);
    }
  });

  it('phone numbers respect the E.164 15-digit maximum and use only dialable characters', () => {
    for (const c of common('phone')) {
      const digits = c.value.replace(/\D/g, '').length;
      expect(digits, c.id).toBeLessThanOrEqual(c.value.startsWith('00') ? 17 : 15);
      expect(digits, c.id).toBeGreaterThanOrEqual(7);
      expect(c.value, c.id).toMatch(/^[+(\d][\d ().-]*$/);
    }
  });

  it('postal codes are short alphanumerics with at most spaces and hyphens', () => {
    for (const c of common('postal-code')) {
      expect(c.value, c.id).toMatch(/^[A-Z0-9][A-Z0-9 -]{1,9}$/);
    }
  });
});

describe('parseCorpus', () => {
  const base = { corpus: 'email', sources: { s: 'https://example.org/' } };
  const ok = { value: 'a@example.com', regions: [], note: 'A note.', source: 's' };

  it('accepts a minimal valid document and defaults confidence to common', () => {
    const [c] = parseCorpus('email', { ...base, cases: [ok] });
    expect(c?.confidence).toBe('common');
    expect(c?.source).toBe('https://example.org/');
  });

  it.each([
    ['duplicate values', [ok, ok], /duplicate/],
    ['a lower-case region', [{ ...ok, regions: ['ie'] }], /regions/],
    ['an unknown source key', [{ ...ok, source: 'nope' }], /source/],
    ['a missing note', [{ ...ok, note: ' ' }], /note/],
    ['surrounding whitespace', [{ ...ok, value: ' a@example.com' }], /whitespace/],
    ['an unknown confidence', [{ ...ok, confidence: 'sure' }], /confidence/],
    ['a name part outside the name corpus', [{ ...ok, part: 'given' }], /part/],
  ])('rejects %s', (_label, cases, message) => {
    expect(() => parseCorpus('email', { ...base, cases })).toThrow(message);
  });

  it('rejects a non-https source URL', () => {
    expect(() => parseCorpus('email', { corpus: 'email', sources: { s: 'http://x.test' }, cases: [] })).toThrow(/https/);
  });
});
