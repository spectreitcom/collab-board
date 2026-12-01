// @ts-check
import { node } from '@board/eslint-config/node';

export default [
  { ignores: ['src/generated/**'] },
  ...node({ tsconfigRootDir: import.meta.dirname }),
];
