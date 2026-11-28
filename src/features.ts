import type { CorpusCase } from './types.js';

/**
 * Features are derived from the value itself, never hand-tagged, so the corpus cannot
 * drift out of sync with what a case really contains.
 */

const has = (re: RegExp, value: string): boolean => re.test(value);

function graphemeCount(value: string): number {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let count = 0;
  for (const _ of segmenter.segment(value)) count++;
  return count;
}

function nameFeatures(value: string): string[] {
  const f: string[] = [];
  const letters = value.replace(/[^\p{L}]/gu, '');
  const nonLatin = has(/\p{L}/u, value) && has(/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u, letters);

  if (nonLatin) f.push('non-latin-script');
  else if (has(/[^\u0000-\u007F]/u, letters.replace(/\u02BB/gu, ''))) f.push('diacritics');
  if (has(/\p{M}/u, value)) f.push('combining-marks');
  if (value !== value.normalize('NFC')) f.push('decomposed-unicode');
  if (value.includes("'")) f.push('apostrophe');
  if (has(/[’ʻ]/u, value)) f.push('typographic-apostrophe');
  if (has(/[-־]/u, value)) f.push('hyphen');
  if (value.includes(' ')) f.push('space');
  if (value.includes('.')) f.push('period');
  if (has(/\p{Ll}\p{Lu}/u, value)) f.push('inner-capital');
  if (has(/^\p{Ll}/u, value)) f.push('lowercase-initial');

  const length = graphemeCount(value);
  if (length === 1) f.push('single-character');
  else if (length === 2) f.push('two-characters');
  if (length > 30) f.push('longer-than-30');
  else if (length > 20) f.push('longer-than-20');
  return f;
}

function emailFeatures(value: string): string[] {
  const f: string[] = [];
  const at = value.lastIndexOf('@');
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const labels = domain.split('.');
  const tld = labels[labels.length - 1] ?? '';

  if (local.includes('+')) f.push('plus-tag');
  if (local.includes('.')) f.push('dot-in-local');
  if (local.includes('-')) f.push('hyphen-in-local');
  if (local.includes('_')) f.push('underscore-in-local');
  if (local.includes("'")) f.push('apostrophe-in-local');
  if (has(/[!#$%&*/=?^`{|}~]/, local)) f.push('special-char-in-local');
  if (has(/^\d+$/, local)) f.push('digits-only-local');
  if (local.length === 1) f.push('single-char-local');
  if (local.length >= 25) f.push('long-local');
  if (local.startsWith('"')) f.push('quoted-local');
  if (has(/[^\u0000-\u007F]/, local)) f.push('non-ascii-local');
  if (has(/[A-Z]/, value)) f.push('uppercase');

  if (domain.startsWith('[')) {
    f.push('ip-literal-domain');
    return f;
  }
  if (labels.length >= 3) f.push('subdomain');
  if (domain.includes('-')) f.push('hyphen-in-domain');
  if (labels.slice(0, -1).some((label) => /^\d+$/.test(label))) f.push('digits-only-domain-label');
  if (has(/[^\u0000-\u007F]/, domain)) f.push('unicode-domain');
  if (domain.toLowerCase().includes('xn--')) f.push('punycode-domain');
  if (tld.length > 6) f.push('tld-longer-than-6');
  else if (tld.length > 4) f.push('tld-longer-than-4');
  return f;
}

function phoneFeatures(value: string): string[] {
  const f: string[] = [];
  const digits = value.replace(/\D/g, '').length;
  const international = value.startsWith('+') || value.startsWith('00');

  if (value.startsWith('+')) f.push('plus-prefix');
  else if (value.startsWith('00')) f.push('00-prefix');
  else f.push('national-format');
  if (value.includes(' ')) f.push('spaces');
  if (value.includes('-')) f.push('hyphens');
  if (value.includes('.')) f.push('dots');
  if (value.includes('/')) f.push('slash');
  if (value.includes('(')) f.push('parentheses');
  if (has(/ext|x\d/i, value)) f.push('extension');
  if (!has(/[^\d+]/, value)) f.push('no-separators');
  if (international && value.startsWith('+')) {
    if (digits <= 10) f.push('10-or-fewer-digits');
    if (digits >= 13) f.push('13-or-more-digits');
  }
  return f;
}

function postalFeatures(value: string): string[] {
  const f: string[] = [];
  if (value === '') return ['no-postal-code'];
  if (has(/[A-Za-z]/, value)) f.push('letters');
  else f.push('digits-only');
  if (has(/[a-z]/, value)) f.push('lowercase');
  if (value.includes(' ')) f.push('space');
  if (value.includes('-')) f.push('hyphen');
  if (value.startsWith('0')) f.push('leading-zero');
  const length = value.length;
  if (length <= 4) f.push('4-or-fewer-characters');
  else if (length === 5) f.push('5-characters');
  else if (length === 6) f.push('6-characters');
  else f.push('7-or-more-characters');
  return f;
}

/** Derives the list of features a corpus case exhibits. */
export function featuresOf(c: Pick<CorpusCase, 'corpus' | 'value'>): string[] {
  switch (c.corpus) {
    case 'name':
      return nameFeatures(c.value);
    case 'email':
      return emailFeatures(c.value);
    case 'phone':
      return phoneFeatures(c.value);
    case 'postal-code':
      return postalFeatures(c.value);
  }
}
