declare module 'node:test' {
  export function describe(name: string, fn: () => void | Promise<void>): void;
  export function it(name: string, fn: () => void | Promise<void>): void;
  export function before(fn: () => void | Promise<void>): void;
  export function after(fn: () => void | Promise<void>): void;
}

declare module 'node:assert/strict' {
  function assert(value: unknown, message?: string): asserts value;
  namespace assert {
    export function ok(value: unknown, message?: string): asserts value;
    export function equal<T>(actual: unknown, expected: T, message?: string): asserts actual is T;
    export function deepEqual(actual: unknown, expected: unknown, message?: string): void;
    export function rejects(
      block: (() => Promise<unknown>) | Promise<unknown>,
      error?: ((err: unknown) => boolean) | RegExp,
      message?: string
    ): Promise<void>;
    export function fail(message?: string): never;
  }
  export default assert;
}
