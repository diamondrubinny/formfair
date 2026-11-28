import { describe, expect, it } from 'vitest';
import { featuresOf } from '../src/features.js';

const name = (value: string) => featuresOf({ corpus: 'name', value });
const email = (value: string) => featuresOf({ corpus: 'email', value });
const phone = (value: string) => featuresOf({ corpus: 'phone', value });
const postal = (value: string) => featuresOf({ corpus: 'postal-code', value });

describe('name features', () => {
  it('separates diacritics from non-Latin scripts', () => {
    expect(name('José')).toContain('diacritics');
    expect(name('José')).not.toContain('non-latin-script');
    expect(name('王秀英')).toContain('non-latin-script');
    expect(name('王秀英')).not.toContain('diacritics');
    expect(name('Smith')).toEqual([]);
  });
  it('detects punctuation, casing and length', () => {
    expect(name("O'Brien")).toEqual(['apostrophe']);
    expect(name('O’Brien')).toEqual(['typographic-apostrophe']);
    expect(name('Kaʻiulani')).toEqual(['typographic-apostrophe']);
    expect(name('Jean-Luc')).toEqual(['hyphen']);
    expect(name('van Dijk')).toEqual(['space', 'lowercase-initial']);
    expect(name('McDonald')).toEqual(['inner-capital']);
    expect(name('St. Clair')).toEqual(['space', 'period']);
    expect(name('O')).toEqual(['single-character']);
    expect(name('Ng')).toEqual(['two-characters']);
  });
  it('counts graphemes, not code units', () => {
    expect(name('प्रिया')).toContain('combining-marks');
    expect(name('José')).toEqual(expect.arrayContaining(['combining-marks', 'decomposed-unicode']));
    expect(name('伟')).toContain('single-character');
  });
});

describe('email features', () => {
  it('describes the local part and the domain', () => {
    expect(email('user@example.com')).toEqual([]);
    expect(email('first+tag@example.com')).toEqual(['plus-tag']);
    expect(email("o'brien@example.com")).toEqual(['apostrophe-in-local']);
    expect(email('user@example.museum')).toEqual(['tld-longer-than-4']);
    expect(email('user@example.technology')).toEqual(['tld-longer-than-6']);
    expect(email('user@a.b.example.com')).toEqual(['subdomain']);
    expect(email('user@[192.0.2.1]')).toEqual(['ip-literal-domain']);
  });
});

describe('phone features', () => {
  it('describes prefix, separators and length', () => {
    expect(phone('+12025550143')).toEqual(['plus-prefix', 'no-separators']);
    expect(phone('(202) 555-0143')).toEqual(['national-format', 'spaces', 'hyphens', 'parentheses']);
    expect(phone('+45 32 12 34 56')).toEqual(['plus-prefix', 'spaces', '10-or-fewer-digits']);
    expect(phone('+54 9 11 2345 6789')).toContain('13-or-more-digits');
    expect(phone('0044 20 7946 0958')).toContain('00-prefix');
  });
});

describe('postal code features', () => {
  it('describes shape and length', () => {
    expect(postal('10001')).toEqual(['digits-only', '5-characters']);
    expect(postal('02134')).toEqual(['digits-only', 'leading-zero', '5-characters']);
    expect(postal('SW1A 1AA')).toEqual(['letters', 'space', '7-or-more-characters']);
    expect(postal('101')).toEqual(['digits-only', '4-or-fewer-characters']);
    expect(postal('')).toEqual(['no-postal-code']);
  });
});
