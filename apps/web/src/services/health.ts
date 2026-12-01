import { HealthCheckResponseSchema } from '@board/contracts';
import { queryOptions } from '@tanstack/react-query';

import { apiClient } from './api-client';

export const healthQueryOptions = queryOptions({
  queryKey: ['health', 'ready'],
  queryFn: ({ signal }) =>
    apiClient.request('GET', 'health/ready', { schema: HealthCheckResponseSchema, signal }),
  retry: false,
  refetchInterval: 30_000,
});
