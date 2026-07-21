/// <reference types="vitest" />
// Node globals (global, __dirname) and built-in module types for the test
// files compiled under tsconfig.web. TS 7 no longer auto-includes @types/node
// here, so reference it explicitly.
/// <reference types="node" />
import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers'

declare module 'vitest' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface Assertion<T> extends TestingLibraryMatchers<T, unknown> {}
}

export {}
