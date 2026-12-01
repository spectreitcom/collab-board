// @ts-check
import { react } from '@board/eslint-config/react';

export default [
  {
    ignores: [
      'src/routeTree.gen.ts',
      'dist/**',
      '.tanstack/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  ...react({ tsconfigRootDir: import.meta.dirname }),
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      // TanStack Router control flow: `throw redirect()` / `throw notFound()`.
      '@typescript-eslint/only-throw-error': [
        'error',
        {
          allow: [
            { from: 'package', package: '@tanstack/router-core', name: 'Redirect' },
            { from: 'package', package: '@tanstack/router-core', name: 'NotFoundError' },
          ],
        },
      ],
    },
  },
  {
    // TanStack Router file routes export a `Route` object next to their components;
    // the router plugin's code splitting handles HMR for them.
    files: ['src/routes/**/*.tsx'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
];
