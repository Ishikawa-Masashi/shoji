import js from '@eslint/js'
import globals from 'globals'

// typescript-eslint was removed so the toolchain could move to TypeScript 7,
// which it does not yet support. Without its parser ESLint cannot read .ts/.tsx,
// so those files are ignored here — type safety is enforced by `tsc` (see the
// typecheck scripts). Consider Biome for linting the TypeScript sources.
export default [
  {
    ignores: [
      'dist',
      'dist-tauri',
      'out',
      '.auto-claude',
      'target/**',
      'target-*/**',
      'src-tauri/target/**',
      // Runtime-injected browser scripts, deliberately not standard-linted
      'src-tauri/resources/**',
      '**/*.ts',
      '**/*.tsx'
    ]
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser }
    }
  }
]
