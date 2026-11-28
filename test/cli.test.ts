import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const run = (...args: string[]) =>
  spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });

describe('cli', () => {
  it('exits 1 and explains when valid values are rejected', () => {
    const r = run('check', '--field', 'family-name', '--regex', '^[A-Za-z]{2,30}$');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('FAIL');
    expect(r.stdout).toContain('apostrophe');
    expect(r.stdout).toContain('How to fix');
  });

  it('exits 0 when everything is accepted', () => {
    const r = run('check', '--field', 'family-name', '--regex', "/^[\\p{L}\\p{M}'\\u2019 .-]+$/u");
    expect(r.stdout).toContain('PASS');
    expect(r.status).toBe(0);
  });

  it('honours --fail-on none', () => {
    expect(run('check', '--field', 'email', '--regex', '^x$', '--fail-on', 'none').status).toBe(0);
  });

  it('emits valid JSON', () => {
    const r = run('check', '--field', 'postal-code', '--regex', '^\\d{5}$', '--format', 'json');
    const report = JSON.parse(r.stdout) as { rejected: number; rejectedCases: { value: string }[] };
    expect(report.rejected).toBe(report.rejectedCases.length);
    expect(report.rejectedCases.map((c) => c.value)).toContain('SW1A 1AA');
  });

  it('warns about unanchored patterns', () => {
    expect(run('check', '--field', 'email', '--regex', '@').stdout).toContain('not anchored');
  });

  it('exits 2 with a clean message on bad usage', () => {
    for (const args of [['check', '--field', 'nope', '--regex', 'a'], ['check', '--field', 'email'], ['check', '--field', 'email', '--regex', '(']]) {
      const r = run(...args);
      expect(r.status, args.join(' ')).toBe(2);
      expect(r.stderr, args.join(' ')).toMatch(/^formfair: /);
    }
  });

  it('works as a library when the host process runs in ES module eval mode', () => {
    const lib = new URL('../dist/index.js', import.meta.url).href;
    const code = `import { check, regexValidator } from ${JSON.stringify(lib)};
      const r = await check(regexValidator('^.+$'), { field: 'email' });
      console.log(r.total > 0 && r.rejected === 0 ? 'ok' : 'bad');`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.stdout.trim()).toBe('ok');
  });

  it('runs the module, html and json-schema targets', () => {
    const fx = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
    const mod = run('check', '--field', 'family-name', '--module', `${fx('validators.mjs')}#thrower`);
    expect(mod.status).toBe(1);
    expect(mod.stdout).toContain('note: ');
    expect(mod.stdout).toContain('apostrophe');

    const form = run('check', '--field', 'postal-code', '--html', fx('form.html'), '--input', 'zip', '--format', 'json');
    const parsed = JSON.parse(form.stdout) as { target: string; notes: string[]; rejected: number };
    expect(parsed.target).toContain('type=number');
    expect(parsed.notes.length).toBe(1);
    expect(parsed.rejected).toBeGreaterThan(10);

    const js = run('check', '--field', 'postal-code', '--json-schema', fx('schema.json'), '--pointer', '/properties/postalCode');
    expect(js.status).toBe(1);
    expect(js.stdout).toContain('json-schema /properties/postalCode');
  });

  it('rejects zero or several targets and unreadable files', () => {
    const cases: [string[], RegExp][] = [
      [['check', '--field', 'email', '--regex', 'a', '--html', 'x.html'], /only one target/],
      [['check', '--field', 'email', '--html', 'does-not-exist.html'], /cannot read HTML file/],
      [['check', '--field', 'email', '--json-schema', fileURLToPath(new URL('./fixtures/form.html', import.meta.url))], /not valid JSON/],
      [['check', '--field', 'email', '--module', 'does-not-exist.mjs'], /module not found/],
    ];
    for (const [args, message] of cases) {
      const r = run(...args);
      expect(r.status, args.join(' ')).toBe(2);
      expect(r.stderr, args.join(' ')).toMatch(message);
    }
  });

  it('prints the corpus', () => {
    const r = run('corpus', '--field', 'full-name');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('"John Smith"');
  });
});
