import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { htmlValidator, parseInputs } from '../src/adapters/html.js';
import { jsonSchemaValidator, resolvePointer } from '../src/adapters/json-schema.js';
import { moduleValidator, parseModuleSpec } from '../src/adapters/module.js';
import { check } from '../src/runner.js';
import { FormFairError } from '../src/types.js';

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const html = readFileSync(fixture('form.html'), 'utf8');
const schema: unknown = JSON.parse(readFileSync(fixture('schema.json'), 'utf8'));

describe('module adapter', () => {
  const mjs = fixture('validators.mjs');

  it('splits file#export', () => {
    expect(parseModuleSpec('a/b.js#check')).toEqual({ file: 'a/b.js', exportName: 'check' });
    expect(parseModuleSpec('a/b.js')).toEqual({ file: 'a/b.js' });
  });

  it('uses the default export', async () => {
    const v = moduleValidator(mjs);
    expect(await v.validateAll(['Smith', "O'Brien", 'Müller'])).toEqual([true, false, false]);
    expect(v.notes).toEqual([]);
  });

  it('awaits async validators', async () => {
    expect(await moduleValidator(`${mjs}#asyncOk`).validateAll(['a'])).toEqual([true]);
  });

  it('understands Zod-style schemas, RegExp exports and { valid } results', async () => {
    expect(await moduleValidator(mjs, { exportName: 'zodLike' }).validateAll(['short', 'a'.repeat(11)])).toEqual([true, false]);
    // The exported RegExp has the stateful g flag; results must not depend on call order.
    expect(await moduleValidator(mjs, { exportName: 'pattern' }).validateAll(["O'Brien", "O'Brien", '王'])).toEqual([true, true, true]);
    expect(await moduleValidator(mjs, { exportName: 'validShape' }).validateAll(["O'Brien", 'Smith'])).toEqual([false, true]);
  });

  it('counts a throw as a rejection and says so', async () => {
    const v = moduleValidator(mjs, { exportName: 'thrower' });
    expect(await v.validateAll(["O'Brien", 'Smith'])).toEqual([false, true]);
    expect(v.notes?.[0]).toMatch(/1 value\(s\) were rejected because the validator threw.*apostrophes/);
  });

  it('loads CommonJS modules and finds a "validate" export', async () => {
    expect(await moduleValidator(fixture('validators.cjs')).validateAll(['a', 'ab'])).toEqual([false, true]);
  });

  it('refuses ambiguous return values instead of guessing', async () => {
    await expect(moduleValidator(mjs, { exportName: 'returnsString' }).validateAll(['abcdef'])).rejects.toThrow(
      /returned undefined; it must return a boolean/,
    );
  });

  it('reports a missing export, a missing file and URLs', async () => {
    await expect(moduleValidator(mjs, { exportName: 'nope' }).validateAll(['a'])).rejects.toThrow(/no export named "nope"/);
    expect(() => moduleValidator(fixture('missing.mjs'))).toThrow(/module not found/);
    expect(() => moduleValidator('https://example.com/v.js')).toThrow(/never a URL/);
  });

  it('terminates a validator that never returns', async () => {
    const v = moduleValidator(mjs, { exportName: 'spins', timeoutMs: 400 });
    await expect(v.validateAll(['a'])).rejects.toThrow(/did not finish within 400 ms/);
  });

  it('plugs into check()', async () => {
    const report = await check(moduleValidator(mjs), { field: 'family-name' });
    expect(report.target).toContain('validators.mjs');
    expect(report.features.find((f) => f.feature === 'apostrophe')?.always).toBe(true);
  });
});

describe('html adapter', () => {
  it('parses inputs, skipping comments and decoding entities', () => {
    const inputs = parseInputs(html);
    expect(inputs.map((i) => i.attributes['name'])).not.toContain('ghost');
    expect(inputs.find((i) => i.attributes['name'] === 'post')?.attributes['pattern']).toBe('[A-Z0-9 &-]{3,10}');
    expect(inputs.find((i) => i.attributes['name'] === 'family')?.attributes).toMatchObject({ minlength: '2', maxlength: '12' });
  });

  it('anchors the pattern like a browser and honours required', async () => {
    const v = htmlValidator(html, { input: 'given' });
    expect(await v.validateAll(['Ana', 'A', 'José', 'Mary Ann', ''])).toEqual([true, false, false, false, false]);
    expect(v.description).toContain('required');
  });

  it('applies minlength and maxlength in UTF-16 code units and lets an optional field stay empty', async () => {
    const v = htmlValidator(html, { input: 'family' });
    expect(await v.validateAll(['O', 'Ng', 'Wickramasinghe', '', 'García'])).toEqual([false, true, false, true, true]);
  });

  it('emulates type=email, including punycode conversion of the domain', async () => {
    const v = htmlValidator(html, { input: 'mail' });
    expect(
      await v.validateAll(['first+tag@example.com', "o'brien@example.com", 'user@bücher.example', 'josé@example.com', 'nope', '']),
    ).toEqual([true, true, true, false, false, false]);
  });

  it('shows what type=number does to postal codes', async () => {
    const v = htmlValidator(html, { input: 'zip' });
    expect(await v.validateAll(['10001', '02134', 'SW1A 1AA', '100-0001'])).toEqual([true, true, false, false]);
    expect(v.notes?.join(' ')).toMatch(/leading zeros/);
  });

  it('ignores an invalid pattern, as browsers do, and notes it', async () => {
    const v = htmlValidator(html, { input: 'bad' });
    expect(await v.validateAll(['anything'])).toEqual([true]);
    expect(v.notes?.join(' ')).toMatch(/browsers ignore it/);
  });

  it('asks which input to use and lists the choices', () => {
    expect(() => htmlValidator(html)).toThrow(/choose one with --input.*given.*family/);
    expect(() => htmlValidator(html, { input: 'csrf' })).toThrow(/no text input with name or id "csrf"/);
    expect(() => htmlValidator('<p>none</p>')).toThrow(/no text input/);
  });

  it('picks the only input automatically', async () => {
    const v = htmlValidator('<input name=code pattern="\\d{5}">');
    expect(await v.validateAll(['10001', 'K1A 0B1'])).toEqual([true, false]);
  });
});

describe('json-schema adapter', () => {
  it('resolves JSON Pointers', () => {
    expect(resolvePointer({ a: { 'b/c': [1, { '~': 2 }] } }, '/a/b~1c/1/~0')).toBe(2);
    expect(() => resolvePointer({}, '/x')).toThrow(/does not exist/);
    expect(() => resolvePointer({}, 'x')).toThrow(/must start with/);
  });

  it('evaluates pattern', async () => {
    const v = jsonSchemaValidator(schema, { pointer: '/properties/postalCode' });
    expect(await v.validateAll(['10001', 'SW1A 1AA', '0150'])).toEqual([true, false, false]);
    expect(v.notes).toEqual([]);
  });

  it('counts length in code points, not UTF-16 units', async () => {
    const v = jsonSchemaValidator(schema, { pointer: '/properties/familyName' });
    // Three astral characters are 6 UTF-16 units but 3 code points.
    expect(await v.validateAll(['O', 'Ng', 'Wu1', 'Smith', '𠮷𠮷𠮷'])).toEqual([false, true, true, false, true]);
  });

  it('reports format and unsupported keywords instead of pretending to evaluate them', async () => {
    const v = jsonSchemaValidator(schema, { pointer: '/properties/email' });
    expect(await v.validateAll(['not an email'])).toEqual([true]);
    expect(v.notes?.join(' | ')).toMatch(/"format": "email" is not evaluated/);
    expect(v.notes?.join(' | ')).toMatch(/not evaluated: anyOf/);
  });

  it('rejects every string when the type excludes strings', async () => {
    const v = jsonSchemaValidator(schema, { pointer: '/properties/age' });
    expect(await v.validateAll(['42'])).toEqual([false]);
    expect(v.notes?.join(' ')).toMatch(/every string is rejected/);
  });

  it('evaluates enum, type arrays and unanchored patterns', async () => {
    expect(await jsonSchemaValidator(schema, { pointer: '/properties/country' }).validateAll(['10001', '10115'])).toEqual([true, false]);
    const loose = jsonSchemaValidator(schema, { pointer: '/properties/loose' });
    expect(await loose.validateAll(['SW1A 1AA', 'ABC'])).toEqual([true, false]);
    expect(loose.notes?.join(' ')).toMatch(/not anchored/);
  });

  it('rejects malformed schemas with a clear error', () => {
    expect(() => jsonSchemaValidator({ pattern: '([a-z' })).toThrow(FormFairError);
    expect(() => jsonSchemaValidator({ minLength: -1 })).toThrow(/non-negative integer/);
    expect(() => jsonSchemaValidator(true)).toThrow(/accepts everything/);
    expect(() => jsonSchemaValidator(schema, { pointer: '/properties/postalCode/pattern' })).toThrow(/must be an object/);
  });

  it('carries notes into the report', async () => {
    const report = await check(jsonSchemaValidator(schema, { pointer: '/properties/email' }), { field: 'email' });
    expect(report.rejected).toBe(0);
    expect(report.notes.length).toBe(2);
  });
});
