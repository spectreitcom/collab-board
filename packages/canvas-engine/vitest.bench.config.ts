import { defineConfig } from 'vitest/config';

/**
 * Benchmarks (`pnpm bench`): a separate config so `pnpm test` never runs them. They measure the built `dist/` loaded
 * natively by Node (not through the Vite module runner, whose export getters distort hot loops), so build first.
 */
export default defineConfig({
  test: {
    include: [],
    environment: 'node',
    benchmark: { enabled: true, include: ['bench/**/*.bench.ts'] },
    server: { deps: { external: [/\/canvas-engine\/dist\//] } },
  },
});
