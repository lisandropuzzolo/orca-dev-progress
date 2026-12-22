// Minimal Node types the worker and tests use. The plugin has no npm dependencies, so it does
// not pull in @types/node: only the functions in use are declared.
declare namespace NodeJS {
  interface ErrnoException extends Error {
    code?: string
  }
}
declare const process: { env: Record<string, string | undefined> }
declare module 'node:fs' {
  export interface FSWatcher {
    close(): void
  }
  export function watch(dir: string, listener: (event: string, filename: string | null) => void): FSWatcher
  export function mkdirSync(path: string): void
  export function mkdtempSync(prefix: string): string
  export function rmSync(path: string, options: { recursive: boolean; force: boolean }): void
  export function writeFileSync(path: string, data: string): void
  export function readFileSync(path: string | URL, encoding: 'utf8'): string
  export function readdirSync(path: string): string[]
}
declare module 'node:fs/promises' {
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function stat(path: string): Promise<{ size: number }>
  export function writeFile(path: string, data: string, encoding: 'utf8'): Promise<void>
  export function rename(from: string, to: string): Promise<void>
  export function unlink(path: string): Promise<void>
}
declare module 'node:os' {
  export function homedir(): string
  export function tmpdir(): string
}
declare module 'node:path' {
  export function join(...paths: string[]): string
  export function basename(path: string): string
  export function dirname(path: string): string
}
