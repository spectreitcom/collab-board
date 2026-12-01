# ADR-001 – Monorepo with Turborepo and pnpm

- **Status:** Accepted
- **Date:** 2026-12-01

## Context

The application consists of a NestJS backend, a TanStack Start frontend and framework-independent shared code
(contracts, canvas geometry, API client, UI components). Contracts must stay in sync between backend and frontend,
and the whole system must be built, tested and released together.

## Decision

- One repository with **pnpm workspaces** (`apps/*`, `packages/*`) and **Turborepo** as the task runner
  (`build`, `dev`, `lint`, `typecheck`, `test`, `test:integration`), with task dependencies on `^build`.
- Shared configuration packages: `@board/typescript-config` (`base`, `node`, `nest`, `react`, `library`) and
  `@board/eslint-config` (flat config factories `base`, `node`, `react`, type-aware `typescript-eslint`); Prettier at the root.
- **Toolchain versions:**
  - Node.js **≥ 24.15** (`engines`, `.nvmrc` = 24). Required by `@nestjs/schematics` 12 and `jsdom` 30+.
  - pnpm 10.22, `engine-strict=true`.
  - **TypeScript 6.0.3**, not 7.x: `typescript-eslint` 8.74 declares `typescript >=4.8.4 <6.1.0`.
- **Module formats:**
  - Library packages (`contracts`, `utils`, `canvas-engine`, `api-client`) are compiled with `tsc` to **ESM**
    (`module: NodeNext`, explicit `.js` specifiers) into `dist/`.
  - `@board/ui` is a source-only package (TSX consumed directly by Vite).
  - `apps/api` is **CommonJS** (`module: nodenext`, no `"type": "module"`), following the official NestJS 12
    application template. NestJS 12 packages are ESM-only and are loaded through Node's `require(esm)`, which also
    loads the ESM workspace packages. Jest runs with `--experimental-vm-modules` and `ts-jest`, as in the template.
  - ESLint config files in CommonJS packages use the `.mjs` extension.

## Alternatives

- **Nx** — more features (generators, graph UI) but heavier and more opinionated than needed.
- **npm/yarn workspaces** — pnpm's strict `node_modules` catches undeclared dependencies and is faster.
- **API as native ESM** — diverges from the NestJS 12 template and tooling (`nest build`, `ts-jest` defaults);
  `require(esm)` makes it unnecessary.
- **TypeScript 7** — blocked by `typescript-eslint`; revisit when it supports 7.x.
- **Vitest for the API** — the specification requires Jest for the backend.

## Consequences

- Shared packages must be built before dependants are type-checked or tested (`dependsOn: ["^build"]`).
- Relative imports inside library packages need `.js` extensions.
- Developers need Node ≥ 24.15 (`nvm use`); Docker images pin a matching Node 24 image.
- Upgrading to TypeScript 7 is tracked as a follow-up once tooling supports it.
