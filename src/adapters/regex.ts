import { Worker } from 'node:worker_threads';
import { FormFairError, type Validator } from '../types.js';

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

const DEFAULT_TIMEOUT_MS = 5000;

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

// Runs in a worker so a runaway pattern can be terminated. Eval workers are CommonJS.
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const re = new RegExp(workerData.source, workerData.flags);
parentPort.postMessage(workerData.values.map((value) => re.test(value)));
`;

/** Wraps a regular expression as a validator. Matching uses `RegExp.prototype.test`, like application code does. */
export function regexValidator(pattern: string, options: RegexOptions = {}): Validator {
  const { source, flags } = parseRegex(pattern, options.flags);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    description: `regex /${source}/${flags}`,
    validateAll(values) {
      return new Promise<boolean[]>((resolve, reject) => {
        const worker = new Worker(WORKER_SOURCE, {
          eval: true,
          // Do not inherit flags such as --input-type=module, which would make the eval source an ES module.
          execArgv: [],
          workerData: { source, flags, values: [...values] },
        });
        const timer = setTimeout(() => {
          void worker.terminate();
          reject(
            new FormFairError(
              `the pattern did not finish within ${timeoutMs} ms; it probably backtracks catastrophically (ReDoS)`,
            ),
          );
        }, timeoutMs);
        worker.once('message', (result: boolean[]) => {
          clearTimeout(timer);
          void worker.terminate();
          resolve(result);
        });
        worker.once('error', (error) => {
          clearTimeout(timer);
          reject(new FormFairError(`regex worker failed: ${error.message}`));
        });
      });
    },
  };
}
