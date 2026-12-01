// @ts-check
import globals from 'globals';
import tseslint from 'typescript-eslint';

import { base } from './base.js';

/**
 * Node.js / NestJS packages.
 *
 * @param {{ tsconfigRootDir: string }} options
 */
export function node(options) {
  return tseslint.config(...base(options), {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      // NestJS DI relies on runtime class references emitted via decorator metadata,
      // so type-only import enforcement would break injection.
      '@typescript-eslint/consistent-type-imports': 'off',
      // Nest modules / DTOs are frequently empty classes.
      '@typescript-eslint/no-extraneous-class': 'off',
    },
  });
}
