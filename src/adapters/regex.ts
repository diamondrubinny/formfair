import { FormFairError, type Validator } from '../types.js';
import { runInWorker } from '../worker.js';

export interface RegexOptions {
  /** Regex flags. Ignored when the pattern is given as a /literal/flags string. */
  flags?: string;
  /** Abort after this many milliseconds (guards against catastrophic backtracking). Default 5000. */
  timeoutMs?: number;
}

export interface ParsedRegex {
  source: string;
  flags: string;
}

export const DEFAULT_TIMEOUT_MS = 5000;

/**
 * Accepts either a bare pattern (`^[a-z]+$`) or a JS literal (`/^[a-z]+$/i`).
 * The stateful flags `g` and `y` are dropped: they make `test()` depend on previous calls.
 */
export function parseRegex(input: string, flags = ''): ParsedRegex {
  let source = input;
  let resolvedFlags = flags;
  const literal = /^\/(.+)\/([a-z]*)$/s.exec(input);
  if (literal && literal[1] !== undefined) {
    source = literal[1];
    resolvedFlags = literal[2] ?? '';
  }
  resolvedFlags = [...new Set(resolvedFlags.replace(/[gy]/g, ''))].join('');
  try {
    new RegExp(source, resolvedFlags);
  } catch (error) {
    throw new FormFairError(`invalid regular expression: ${(error as Error).message}`);
  }
  return { source, flags: resolvedFlags };
}

/** True when the pattern is not anchored at both ends, so it accepts any string *containing* a match. */
export function isUnanchored(source: string): boolean {
  return !(source.startsWith('^') && source.endsWith('$'));
}

// CommonJS eval source; run with isolated flags so `--input-type=module` on the host cannot break it.
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const re = new RegExp(workerData.source, workerData.flags);
parentPort.postMessage({ ok: true, value: workerData.values.map((value) => re.test(value)) });
`;

/** Tests values against a pattern in a worker thread, with a timeout. */
export function testInWorker(
  source: string,
  flags: string,
  values: readonly string[],
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<boolean[]> {
  return runInWorker<boolean[]>({
    source: WORKER_SOURCE,
    data: { source, flags, values: [...values] },
    timeoutMs,
    timeoutMessage: `the pattern did not finish within ${timeoutMs} ms; it probably backtracks catastrophically (ReDoS)`,
    isolateFlags: true,
  });
}

/** Wraps a regular expression as a validator. Matching uses `RegExp.prototype.test`, like application code does. */
export function regexValidator(pattern: string, options: RegexOptions = {}): Validator {
  const { source, flags } = parseRegex(pattern, options.flags);
  const notes = isUnanchored(source)
    ? ['pattern is not anchored with ^ and $, so it accepts any text that contains a match']
    : [];
  return {
    description: `regex /${source}/${flags}`,
    notes,
    validateAll: (values) => testInWorker(source, flags, values, options.timeoutMs),
  };
}
