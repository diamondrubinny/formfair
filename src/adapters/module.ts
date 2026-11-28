import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FormFairError, type Validator } from '../types.js';
import { runInWorker } from '../worker.js';
import { DEFAULT_TIMEOUT_MS } from './regex.js';

export interface ModuleOptions {
  /** Named export to use. Defaults to the default export, then `validate`, then `schema`. */
  exportName?: string;
  /** Abort after this many milliseconds. Default 5000. */
  timeoutMs?: number;
  /** Directory relative paths are resolved against. Default: process.cwd(). */
  cwd?: string;
}

interface ModuleRunResult {
  results: boolean[];
  threw: number;
  firstError: string | null;
}

/**
 * Worker source. It uses only dynamic import so it runs whether Node evaluates it as CommonJS or as an
 * ES module, and it inherits the host's flags so loaders such as `--import tsx` keep working.
 *
 * Contract for the user's export:
 *   - a function (sync or async) returning a boolean, or an object with a boolean `success` or `valid`;
 *   - a RegExp;
 *   - an object with `safeParse(value)` (Zod and compatible libraries).
 * A thrown error or rejected promise counts as "rejected".
 */
const WORKER_SOURCE = `
function interpret(result) {
  if (typeof result === 'boolean') return result;
  if (result !== null && typeof result === 'object') {
    if (typeof result.success === 'boolean') return result.success;
    if (typeof result.valid === 'boolean') return result.valid;
  }
  const kind = result === null ? 'null' : typeof result;
  throw new Error(
    'the validator returned ' + kind + '; it must return a boolean or an object with a boolean "success" or "valid"',
  );
}

import('node:worker_threads').then(async ({ parentPort, workerData }) => {
  try {
    const mod = await import(workerData.url);
    const name = workerData.exportName;
    const fallback = mod.default;
    let target;
    if (name) {
      target = mod[name];
      if (target === undefined && fallback && typeof fallback === 'object') target = fallback[name];
      if (target === undefined) throw new Error('the module has no export named "' + name + '"');
    } else {
      target = fallback ?? mod.validate ?? mod.schema;
      if (target && typeof target === 'object' && !(target instanceof RegExp) && typeof target.safeParse !== 'function') {
        target = target.default ?? target.validate ?? target.schema ?? target;
      }
      if (target === undefined) {
        throw new Error('the module has no default, "validate" or "schema" export; pass --export <name>');
      }
    }

    let call;
    if (typeof target === 'function') {
      call = target;
    } else if (target instanceof RegExp) {
      const re = new RegExp(target.source, target.flags.replace(/[gy]/g, ''));
      call = (value) => re.test(value);
    } else if (target && typeof target.safeParse === 'function') {
      call = (value) => target.safeParse(value);
    } else {
      throw new Error('the export must be a function, a RegExp, or an object with safeParse()');
    }

    const results = [];
    let threw = 0;
    let firstError = null;
    for (const value of workerData.values) {
      let raw;
      let failed = false;
      try {
        raw = await call(value);
      } catch (error) {
        failed = true;
        threw++;
        if (firstError === null) firstError = String((error && error.message) || error);
      }
      results.push(failed ? false : interpret(raw));
    }
    parentPort.postMessage({ ok: true, value: { results, threw, firstError } });
  } catch (error) {
    parentPort.postMessage({ ok: false, error: String((error && error.message) || error) });
  }
});
`;

/** Splits `path/to/file.js#exportName` into its two halves. */
export function parseModuleSpec(spec: string): { file: string; exportName?: string } {
  const hash = spec.lastIndexOf('#');
  if (hash <= 0) return { file: spec };
  const exportName = spec.slice(hash + 1);
  return exportName ? { file: spec.slice(0, hash), exportName } : { file: spec.slice(0, hash) };
}

/**
 * Uses a validator exported from a local JavaScript module.
 *
 * SECURITY: this executes the module. Only point it at code you trust. The file must be local;
 * URLs are refused.
 */
export function moduleValidator(spec: string, options: ModuleOptions = {}): Validator {
  const parsed = parseModuleSpec(spec);
  const exportName = options.exportName ?? parsed.exportName;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(parsed.file) || parsed.file.startsWith('data:')) {
    throw new FormFairError('--module accepts only a local file path, never a URL');
  }
  const path = resolve(options.cwd ?? process.cwd(), parsed.file);
  if (!existsSync(path)) throw new FormFairError(`module not found: ${path}`);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const notes: string[] = [];

  return {
    description: `module ${parsed.file}${exportName ? `#${exportName}` : ''}`,
    notes,
    async validateAll(values) {
      const run = await runInWorker<ModuleRunResult>({
        source: WORKER_SOURCE,
        data: { url: pathToFileURL(path).href, exportName: exportName ?? null, values: [...values] },
        timeoutMs,
        timeoutMessage: `the module did not finish within ${timeoutMs} ms`,
      });
      notes.length = 0;
      if (run.threw > 0) {
        notes.push(
          `${run.threw} value(s) were rejected because the validator threw (first error: ${run.firstError ?? 'unknown'})`,
        );
      }
      return run.results;
    },
  };
}
