import { Worker } from 'node:worker_threads';
import { FormFairError } from './types.js';

export interface WorkerRun {
  /** JavaScript source for an eval worker. It must post `{ ok: true, value }` or `{ ok: false, error }`. */
  source: string;
  data: unknown;
  timeoutMs: number;
  /** Message used when the worker is terminated for running too long. */
  timeoutMessage: string;
  /**
   * When true the worker does not inherit Node flags from the host process.
   * Needed for CommonJS eval sources, which break under `--input-type=module`.
   */
  isolateFlags?: boolean;
}

type WorkerReply<T> = { ok: true; value: T } | { ok: false; error: string };

/** Runs code in a worker thread so that a runaway computation can be terminated. */
export function runInWorker<T>(run: WorkerRun): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(run.source, {
      eval: true,
      workerData: run.data,
      ...(run.isolateFlags ? { execArgv: [] } : {}),
    });
    let settled = false;
    const finish = (action: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      action();
    };
    const timer = setTimeout(() => finish(() => reject(new FormFairError(run.timeoutMessage))), run.timeoutMs);

    worker.once('message', (reply: WorkerReply<T>) => {
      finish(() => (reply.ok ? resolve(reply.value) : reject(new FormFairError(reply.error))));
    });
    worker.once('error', (error) => finish(() => reject(new FormFairError(`worker failed: ${error.message}`))));
    worker.once('exit', (code) => {
      finish(() => reject(new FormFairError(`worker exited unexpectedly (code ${code})`)));
    });
  });
}
