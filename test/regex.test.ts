import { describe, expect, it } from 'vitest';
import { isUnanchored, parseRegex, regexValidator } from '../src/adapters/regex.js';
import { FormFairError } from '../src/types.js';

describe('parseRegex', () => {
  it('reads bare patterns and /literal/flags', () => {
    expect(parseRegex('^[a-z]+$')).toEqual({ source: '^[a-z]+$', flags: '' });
    expect(parseRegex('^[a-z]+$', 'i')).toEqual({ source: '^[a-z]+$', flags: 'i' });
    expect(parseRegex('/^[a-z]+$/iu')).toEqual({ source: '^[a-z]+$', flags: 'iu' });
  });
  it('drops the stateful g and y flags', () => {
    expect(parseRegex('/a/gi').flags).toBe('i');
    expect(parseRegex('a', 'gy').flags).toBe('');
  });
  it('reports an invalid pattern as a FormFairError', () => {
    expect(() => parseRegex('([a-z')).toThrow(FormFairError);
  });
  it('knows when a pattern is anchored', () => {
    expect(isUnanchored('^a$')).toBe(false);
    expect(isUnanchored('a$')).toBe(true);
    expect(isUnanchored('[a-z]+')).toBe(true);
  });
});

describe('regexValidator', () => {
  it('tests each value independently', async () => {
    const v = regexValidator('/^[a-z]+$/g');
    expect(await v.validateAll(['abc', 'abc', 'ABC', 'abc'])).toEqual([true, true, false, true]);
  });
  it('terminates a catastrophically backtracking pattern', async () => {
    const v = regexValidator('^(a+)+$', { timeoutMs: 300 });
    await expect(v.validateAll(['a'.repeat(60) + '!'])).rejects.toThrow(/backtracks/);
  });
});
