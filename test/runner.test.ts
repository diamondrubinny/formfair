import { describe, expect, it } from 'vitest';
import { regexValidator } from '../src/adapters/regex.js';
import { check } from '../src/runner.js';
import type { Validator } from '../src/types.js';

const acceptAll: Validator = { description: 'accept all', validateAll: async (v) => v.map(() => true) };

describe('check', () => {
  it('passes a validator that accepts everything', async () => {
    const report = await check(acceptAll, { field: 'family-name' });
    expect(report.rejected).toBe(0);
    expect(report.features).toEqual([]);
    expect(report.regionsAffected).toEqual([]);
  });

  it('shows what an ASCII-only name pattern excludes', async () => {
    const report = await check(regexValidator('^[A-Za-z]{2,30}$'), { field: 'family-name' });
    const rejected = report.results.filter((r) => !r.accepted).map((r) => r.case.value);
    expect(rejected).toEqual(expect.arrayContaining(["O'Brien", 'Müller', '王', 'van Dijk', 'O']));
    expect(rejected).not.toContain('Smith');
    expect(rejected).not.toContain('McDonald');

    const byName = Object.fromEntries(report.features.map((f) => [f.feature, f]));
    expect(byName['apostrophe']).toMatchObject({ always: true });
    expect(byName['non-latin-script']).toMatchObject({ always: true });
    expect(byName['apostrophe']?.hint).toBeDefined();
    expect(byName['inner-capital']).toBeUndefined();
    expect(report.regionsAffected).toEqual(expect.arrayContaining(['IE', 'CN', 'DE']));
    expect(report.accepted + report.rejected).toBe(report.total);
  });

  it('lists always-rejected features before partially rejected ones', async () => {
    const report = await check(regexValidator('^[A-Za-z]{2,30}$'), { field: 'family-name' });
    const flags = report.features.map((f) => f.always);
    expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)));
  });

  it('keeps edge cases out unless asked', async () => {
    const base = await check(acceptAll, { field: 'email' });
    const withEdge = await check(acceptAll, { field: 'email', includeEdge: true });
    expect(withEdge.total).toBeGreaterThan(base.total);
    expect(base.results.every((r) => r.case.confidence === 'common')).toBe(true);
  });

  it('filters by region but keeps universal cases', async () => {
    const report = await check(acceptAll, { field: 'postal-code', regions: ['ie'] });
    expect(report.results.map((r) => r.case.value)).toEqual(['D02 AF30', 'A65 F4E2']);
    const emails = await check(acceptAll, { field: 'email', regions: ['IE'] });
    expect(emails.results.some((r) => r.case.value === 'user@example.com')).toBe(true);
  });

  it('offers mononyms to given-name and full-name boxes only', async () => {
    const values = async (field: 'given-name' | 'family-name' | 'full-name') =>
      (await check(acceptAll, { field })).results.map((r) => r.case.value);
    expect(await values('given-name')).toContain('Budi');
    expect(await values('full-name')).toContain('Budi');
    expect(await values('family-name')).not.toContain('Budi');
  });

  it('fails loudly when filters leave nothing to test', async () => {
    await expect(check(acceptAll, { field: 'postal-code', regions: ['ZZ'] })).rejects.toThrow(/no corpus cases/);
  });

  it('rejects a validator that returns the wrong number of results', async () => {
    const broken: Validator = { description: 'broken', validateAll: async () => [true] };
    await expect(check(broken, { field: 'email' })).rejects.toThrow(/returned 1 results/);
  });
});
