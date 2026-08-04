/**
 * lint-staged configuration
 * Runs ESLint on staged JS files only (uses bunx, consistent with the bun-based
 * toolchain). TypeScript/TSX are no longer linted by ESLint — typescript-eslint
 * was removed for TS 7 support — so tsc (run separately in the pre-commit hook)
 * is what guards those files.
 */
export default {
  // `--no-warn-ignored` because lint-staged passes whatever is staged, including
  // files eslint is configured to ignore; without it that notice is a warning,
  // and `--max-warnings=0` turns it into a failed commit.
  '*.{js,jsx,mjs,cjs}': 'bunx eslint --max-warnings=0 --no-warn-ignored',
}
