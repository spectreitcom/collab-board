import { createCsrfMiddleware, createStart } from '@tanstack/react-start';

/** Rejects cross-site calls to server functions (Fetch Metadata / Origin checks). */
export const startInstance = createStart(() => ({
  requestMiddleware: [
    createCsrfMiddleware({
      filter: (ctx) => ctx.handlerType === 'serverFn',
    }),
  ],
}));
