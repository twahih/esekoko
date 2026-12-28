declare module 'bun:test' {
  export function describe(name: string, fn: () => void | Promise<void>): void;
  export function it(name: string, fn: () => void | Promise<void>): void;
  export const test: typeof it;

  export interface Matchers<T = unknown> {
    toBe(expected: T): void;
    toEqual(expected: unknown): void;
    toBeTruthy(): void;
    toBeFalsy(): void;
    toContain(item: unknown): void;
    toBeInstanceOf(ctor: unknown): void;
    readonly rejects: {
      toBeInstanceOf(ctor: unknown): Promise<void>;
    };
  }

  export function expect<T>(value: T): Matchers<T>;
}
