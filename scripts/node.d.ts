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
  export function tmpdir(): string;
}

declare const process: { argv: string[]; exitCode?: number };

declare module "node:fs" {
  export function readFileSync(path: string): Uint8Array;
  export function existsSync(path: string): boolean;
  export function writeFileSync(path: string, data: Uint8Array): void;
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  export function mkdtempSync(prefix: string): string;
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
}

declare module "node:path" {
  export function join(...parts: string[]): string;
}

declare module "node:child_process" {
  export function execFileSync(file: string, args: string[]): Uint8Array;
}
