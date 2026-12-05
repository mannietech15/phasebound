/**
 * The few Node APIs the scripts use, declared by hand. Installing Node's full types would let
 * game code use Node-only APIs by accident, and the game must also run in a browser.
 */
declare module "node:worker_threads" {
  export const isMainThread: boolean;
  export const workerData: unknown;
  export const parentPort: { postMessage(value: unknown): void } | null;
  export class Worker {
    constructor(url: URL, options?: { workerData?: unknown });
    on(event: "message", listener: (value: unknown) => void): this;
    on(event: "error", listener: (error: Error) => void): this;
    on(event: "exit", listener: (code: number) => void): this;
  }
}

declare module "node:os" {
  export function availableParallelism(): number;
}

declare const process: { argv: string[]; exitCode?: number };
