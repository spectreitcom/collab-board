import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'auth:isPublic';

/**
 * Opts a route out of the global authentication guard (secure by default).
 * A valid access token is still attached to the request when present.
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);
