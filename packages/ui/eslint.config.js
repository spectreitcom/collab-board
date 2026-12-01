// @ts-check
import { react } from '@board/eslint-config/react';

export default [
  ...react({ tsconfigRootDir: import.meta.dirname }),
  {
    // shadcn/ui components co-export variant helpers (e.g. `buttonVariants`) by convention.
    files: ['src/components/**/*.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
];
